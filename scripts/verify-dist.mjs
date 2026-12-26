// Checks what the tests of the hosts cannot see: that every folder of dist/ is one its tool accepts.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = fileURLToPath(new URL('../dist/', import.meta.url));
const problems = [];
const need = (ok, what) => { if (!ok) problems.push(what); };
const read = (path) => readFileSync(join(root, path), 'utf8');
const files = (dir) => readdirSync(join(root, dir)).flatMap((f) => (statSync(join(root, dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));

const bundle = 'sketch/AppDimens.sketchplugin/Contents';
const expected = {
  figma: ['code.js', 'manifest.json', 'ui.html'], pixso: ['code.js', 'manifest.json', 'ui.html'], mastergo: ['code.js', 'manifest.json', 'ui.html'],
  penpot: ['icon.png', 'manifest.json', 'plugin.js', 'ui.html'], framer: ['framer.json', 'icon.svg', 'index.html'],
  [bundle]: ['Resources/icon.png', 'Resources/ui.html', 'Sketch/manifest.json', 'Sketch/plugin.js'],
};
for (const [dir, list] of Object.entries(expected)) {
  need(existsSync(join(root, dir)), `${dir} is missing`);
  const found = files(dir).map((f) => f.slice(dir.length + 1)).sort();
  need(found.join() === list.join(), `${dir} holds ${found.join(', ')}`);
}

// Every file a manifest names must be there.
for (const tool of ['figma', 'pixso', 'mastergo']) { const m = JSON.parse(read(`${tool}/manifest.json`)); for (const key of ['main', 'ui']) need(existsSync(join(root, tool, m[key])), `${tool}: ${key} ${m[key]}`); }
const figma = JSON.parse(read('figma/manifest.json'));
need(figma.networkAccess.allowedDomains.join() === 'none', 'figma: must not ask for network access');
need(figma.documentAccess === 'dynamic-page', 'figma: documentAccess');
need(figma.codegenLanguages.length === new Set(figma.codegenLanguages.map((l) => l.value)).size, 'figma: codegen languages repeat');
const penpot = JSON.parse(read('penpot/manifest.json'));
for (const key of ['code', 'icon']) need(existsSync(join(root, 'penpot', penpot[key])), `penpot: ${key}`);
const sketch = JSON.parse(read(`${bundle}/Sketch/manifest.json`));
const script = read(`${bundle}/Sketch/plugin.js`);
for (const command of sketch.commands) {
  need(existsSync(join(root, bundle, 'Sketch', command.script)), `sketch: ${command.script}`);
  for (const handler of [command.handler, ...Object.values(command.handlers?.actions ?? {})].filter(Boolean)) need(new RegExp(`\\b${handler} ?=`).test(script), `sketch: no handler ${handler}`);
}
for (const id of sketch.menu.items) need(sketch.commands.some((c) => c.identifier === id), `sketch: menu item ${id}`);

for (const path of files('.')) {
  const text = read(path);
  if (path.endsWith('.js')) { try { new vm.Script(text); } catch (e) { problems.push(`${path}: ${e.message}`); } }
  if (/\/(code|plugin)\.js$/.test(path) && !path.startsWith('sketch')) need(!/\?\?|\?\.[A-Za-z_[(]/.test(text.replace(/"[^"]*"/g, '')) || path.startsWith('penpot'), `${path}: syntax too new for the engine`);
  if (path.endsWith('.html')) {
    need((text.match(/<script/g) ?? []).length === 1 && (text.match(/<\/script>/g) ?? []).length === 1, `${path}: the script breaks the page`);
    need(!/<(script|link|img)[^>]+(src|href)=/.test(text.split('<script')[0]), `${path}: loads something from outside`);
    need(!/\*CSS\*|\*JS\*/.test(text), `${path}: a placeholder was left`);
    if (!path.startsWith('framer')) need(!/\bfetch\(|XMLHttpRequest|WebSocket/.test(text), `${path}: uses the network`);
  }
  if (/\/(code|plugin)\.js$/.test(path) && !path.startsWith('sketch')) need(!/\bfetch\(|XMLHttpRequest|WebSocket/.test(text), `${path}: uses the network`);
}
for (const p of problems) console.error(`FAIL ${p}`);
if (!problems.length) console.log('dist/: every folder is complete');
process.exit(problems.length ? 1 : 0);
