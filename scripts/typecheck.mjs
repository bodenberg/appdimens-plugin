// Each tool declares its own globals (`figma`, `mg`, `penpot`…), and they clash, so every host is checked on its own.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const hosts = readdirSync(`${root}src/hosts`).filter((f) => /^tsconfig\..+\.json$/.test(f)).map((f) => `src/hosts/${f}`);
let failed = 0;
for (const project of ['tsconfig.json', 'src/ui/tsconfig.json', 'tests/tsconfig.json', ...hosts]) {
  const { status } = spawnSync(process.execPath, [`${root}node_modules/typescript/bin/tsc`, '-p', project], { cwd: root, stdio: 'inherit' });
  console.log(`${status === 0 ? 'ok  ' : 'FAIL'} ${project}`);
  if (status !== 0) failed++;
}
process.exit(failed ? 1 : 0);
