// Builds dist/<tool>/: a folder each tool can load as it is.
import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const pkg = JSON.parse(readFileSync(`${root}package.json`, 'utf8'));
const NAME = 'AppDimens';
const ABOUT = 'See a screen on other devices and turn its sizes into AppDimens code.';

async function bundle(entry, host, { define, ...options } = {}) {
  const result = await build({
    entryPoints: [`${root}${entry}`], bundle: true, write: false, format: 'iife', minify: true, legalComments: 'none', charset: 'ascii', supported: { destructuring: true }, // lost only to a corner case of old Safari
    define: { HOST: JSON.stringify(host), 'process.env.NODE_ENV': '"production"', ...define }, logLevel: 'warning', ...options,
  });
  return result.outputFiles[0].text;
}
/** One file with everything inside: these tools give the interface no address to load anything from. */
async function page(host) {
  const module = host === 'framer'; // its library waits at the top level, which only a module can do
  const script = (await bundle('src/ui/ui.ts', host, { target: ['chrome93', 'safari15.4'], ...(module ? { format: 'esm' } : {}) })).replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
  const css = readFileSync(`${root}src/ui/style.css`, 'utf8');
  return readFileSync(`${root}src/ui/index.html`, 'utf8').replace('/*CSS*/', () => `\n${css}`).replace('<script>/*JS*/', () => `<script${module ? ' type="module"' : ''}>${script}`);
}
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
function save(folder, files) {
  mkdirSync(`${root}dist/${folder}`, { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(`${root}dist/${folder}/${name}`, text);
}

// The code tab's list of libraries, shown by Figma in Dev Mode.
const codeModule = await build({ entryPoints: [`${root}src/core/code.ts`], bundle: true, write: false, format: 'esm', platform: 'neutral' });
const { PLATFORMS } = await import(`data:text/javascript;base64,${Buffer.from(codeModule.outputFiles[0].text).toString('base64')}`);

rmSync(`${root}dist`, { recursive: true, force: true });
// The plugin side runs in a small engine of each tool: old syntax, and no function newer than that.
const main = { target: 'es2017', define: { 'Object.hasOwn': 'hasOwn_' }, banner: { js: 'var hasOwn_=function(o,k){return Object.prototype.hasOwnProperty.call(o,k)};' } };

save('figma', {
  'manifest.json': json({
    name: NAME, id: 'appdimens', api: '1.0.0', main: 'code.js', ui: 'ui.html', editorType: ['figma', 'dev'], capabilities: ['inspect', 'codegen'],
    codegenLanguages: PLATFORMS.map((p) => ({ label: p.label, value: p.id })), documentAccess: 'dynamic-page', networkAccess: { allowedDomains: ['none'] },
  }),
  'code.js': await bundle('src/hosts/figma.ts', 'figma', main),
  'ui.html': await page('figma'),
});
save('pixso', {
  'manifest.json': json({ name: NAME, id: 'appdimens', api: '1.0.0', main: 'code.js', ui: 'ui.html', editorType: ['pixso'] }),
  'code.js': await bundle('src/hosts/figma.ts', 'pixso', main),
  'ui.html': await page('pixso'),
});
save('mastergo', {
  'manifest.json': json({ name: NAME, api: '1.0.0', main: 'code.js', ui: 'ui.html' }),
  'code.js': await bundle('src/hosts/mastergo.ts', 'mastergo', main),
  'ui.html': await page('mastergo'),
});
save('penpot', {
  'manifest.json': json({
    name: NAME, description: ABOUT, version: 2, code: 'plugin.js', icon: 'icon.png',
    permissions: ['content:read', 'content:write', 'library:read', 'library:write'],
  }),
  'plugin.js': await bundle('src/hosts/penpot.ts', 'penpot', { target: 'es2020' }),
  'ui.html': await page('penpot'),
});
cpSync(`${root}assets/icon.png`, `${root}dist/penpot/icon.png`);
save('framer', {
  'framer.json': json({ id: 'appdim', name: NAME, modes: ['canvas'], icon: '/icon.svg' }),
  'index.html': await page('framer'),
  'icon.svg': readFileSync(`${root}assets/icon.svg`),
});
const sketch = `sketch/${NAME}.sketchplugin/Contents`;
save(`${sketch}/Sketch`, {
  'manifest.json': json({
    name: NAME, identifier: 'com.appdimens.sketch', version: pkg.version, description: ABOUT, author: pkg.author, homepage: 'https://github.com/bodenberg/appdimens-plugin',
    compatibleVersion: '2025.1', bundleVersion: 1, icon: 'icon.png', disableCocoaScriptPreprocessor: true,
    commands: [
      { name: NAME, identifier: 'appdimens', script: 'plugin.js', handler: 'onRun' },
      { name: 'Selection changed', identifier: 'appdimens-selection', script: 'plugin.js', isInternal: true, handlers: { actions: { 'SelectionChanged.finish': 'onSelectionChanged' } } },
    ],
    menu: { title: NAME, isRoot: true, items: ['appdimens'] },
  }),
  // Sketch calls the handlers by name, as globals of the script.
  'plugin.js': await bundle('src/hosts/sketch.ts', 'sketch', {
    target: 'safari15.4', external: ['sketch', 'sketch/*'], globalName: 'appdimensPlugin',
    footer: { js: 'var onRun = appdimensPlugin.onRun, onSelectionChanged = appdimensPlugin.onSelectionChanged;' },
  }),
});
save(`${sketch}/Resources`, { 'ui.html': await page('sketch') });
cpSync(`${root}assets/icon.png`, `${root}dist/${sketch}/Resources/icon.png`);
console.log(`dist/: figma, pixso, mastergo, penpot, sketch, framer (${pkg.version})`);
