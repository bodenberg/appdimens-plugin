// Copies the AppDimens math from the repositories that own it, so this plugin never has its own version of a formula.
//
//   node scripts/sync-vendor.mjs            download the pinned commits and rewrite src/vendor
//   node scripts/sync-vendor.mjs --check    fail if src/vendor is not exactly that
//   node scripts/sync-vendor.mjs --from <folder with the checkouts>
//
// To update: change the commits below, run it, then `npm run check` and `npm run conformance`.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PINS = {
  'appdimens-web': '89a0f390838fef83a43ccf5e14ed597bd9e8d665',
  'appdimens-skills': 'd92bd8a683a13959e8962d0535bf491468daf2fa',
};

const strategies = ['auto', 'density', 'diagonal', 'fill', 'fit', 'fluid', 'interpolated', 'logarithmic', 'percent', 'perimeter', 'power'];
const FILES = [
  ...['constants', 'enums', 'metrics', 'scaled', 'strategy'].map((f) => ['appdimens-web', `src/core/${f}.ts`, `webdimens/core/${f}.ts`]),
  ...strategies.map((f) => ['appdimens-web', `src/strategies/${f}.ts`, `webdimens/strategies/${f}.ts`]),
  ...['engine', 'expression'].map((f) => ['appdimens-web', `src/custom/${f}.ts`, `webdimens/custom/${f}.ts`]),
  ['appdimens-skills', 'tools/appdimens-kit/lib/devices.mjs', 'kit/devices.mjs'],
  ['appdimens-skills', 'tools/appdimens-kit/lib/xml-buckets.json', 'kit/xml-buckets.json'],
  // A plugin has no file system: drop the two Node imports and the one function that needs them.
  ['appdimens-skills', 'tools/appdimens-kit/lib/tokens.mjs', 'kit/tokens.mjs', (text) =>
    cut(cut(cut(text, "import { readFileSync } from 'node:fs';\n"), "import { extname } from 'node:path';\n"),
      "export const readTokens = (file, opts = {}) => parseTokens(readFileSync(file, 'utf8'), { ext: extname(file), ...opts });\n")],
];

function cut(text, part) {
  if (!text.includes(part)) throw new Error(`sync-vendor: expected to find and remove: ${part.trim()}`);
  return text.replace(part, '');
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const vendor = join(root, 'src/vendor');
const args = process.argv.slice(2);
const from = args.includes('--from') ? args[args.indexOf('--from') + 1] : null;

async function read(repo, path) {
  const sha = PINS[repo];
  if (from) return execFileSync('git', ['-C', join(from, repo), 'show', `${sha}:${path}`], { encoding: 'utf8', maxBuffer: 1 << 26 });
  const res = await fetch(`https://raw.githubusercontent.com/bodenberg/${repo}/${sha}/${path}`);
  if (!res.ok) throw new Error(`sync-vendor: ${repo}/${path}: HTTP ${res.status}`);
  return res.text();
}

const header = (repo, path) => `// Copied by scripts/sync-vendor.mjs from bodenberg/${repo}@${PINS[repo].slice(0, 7)} ${path}. Do not edit here.\n`;
const wanted = new Map();
for (const [repo, path, target, edit] of FILES) {
  const text = await read(repo, path);
  wanted.set(target, (target.endsWith('.json') ? '' : header(repo, path)) + (edit ? edit(text) : text));
}

if (args.includes('--check')) {
  const present = existsSync(vendor) ? readdirSync(vendor, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name).slice(vendor.length + 1)) : [];
  const wrong = [...[...wanted].filter(([f, t]) => !existsSync(join(vendor, f)) || readFileSync(join(vendor, f), 'utf8') !== t).map(([f]) => f), ...present.filter((f) => !wanted.has(f))];
  if (wrong.length) {
    console.error(`src/vendor differs from the pinned sources: ${wrong.join(', ')}`);
    process.exit(1);
  }
  console.log(`src/vendor: ${wanted.size} files match the pinned sources`);
} else {
  rmSync(vendor, { recursive: true, force: true });
  for (const [f, t] of wanted) {
    mkdirSync(dirname(join(vendor, f)), { recursive: true });
    writeFileSync(join(vendor, f), t);
  }
  console.log(`src/vendor: ${wanted.size} files written`);
}
