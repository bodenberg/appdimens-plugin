// Zips each folder of dist/ into release/, the files a person downloads.
import { zipSync } from 'fflate';
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const { version } = JSON.parse(readFileSync(`${root}package.json`, 'utf8'));
rmSync(`${root}release`, { recursive: true, force: true });
mkdirSync(`${root}release`);
const collect = (dir, prefix = '') => Object.assign({}, ...readdirSync(dir).map((name) => (statSync(`${dir}/${name}`).isDirectory() ? collect(`${dir}/${name}`, `${prefix}${name}/`) : { [`${prefix}${name}`]: new Uint8Array(readFileSync(`${dir}/${name}`)) })));
for (const tool of readdirSync(`${root}dist`)) {
  const files = { ...collect(`${root}dist/${tool}`) };
  // Sketch opens what it finds at the top of the zip; the others get a folder to import from. Framer's upload wants the files themselves.
  const wrap = tool === 'sketch' || tool === 'framer' ? '' : `appdimens-${tool}/`;
  const name = `appdimens-${tool}-${version}.zip`;
  const zip = zipSync(Object.fromEntries(Object.entries({ ...files, ...(tool === 'framer' ? {} : { 'LICENSE.txt': new Uint8Array(readFileSync(`${root}LICENSE`)) }) }).map(([k, v]) => [wrap + k, v])), { level: 9, mtime: new Date('2026-01-01T00:00:00Z') });
  writeFileSync(`${root}release/${name}`, zip);
  console.log(`${name}  ${(zip.length / 1024).toFixed(0)} KB`);
}
