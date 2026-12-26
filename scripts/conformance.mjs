// Runs the shared AppDimens cases (bodenberg/appdimens, conformance/) against the math of this plugin.
//
//   npm run conformance                     downloads the pinned kit into .cache
//   npm run conformance -- --kit <folder>   uses a checkout of bodenberg/appdimens
import { build } from 'esbuild';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const KIT_COMMIT = '8939c4127c8d557fbb13186ad537576a9407e872';
/** Physical units, radius from circumference, text fitting and window percentages are not in the plugin. */
const UNSUPPORTED = 36 + 120 + 16 + 55 + 11;

const run = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { stdio: 'inherit', ...opts });
  if (r.status !== 0 && !opts.allowFail) process.exit(r.status ?? 1);
  return r;
};
const at = process.argv.indexOf('--kit');
let kit = at > 0 ? process.argv[at + 1] : `.cache/hub-${KIT_COMMIT.slice(0, 7)}`;
if (at < 0 && !existsSync(join(kit, 'conformance/run.py'))) {
  rmSync(kit, { recursive: true, force: true });
  mkdirSync(kit, { recursive: true });
  run('git', ['init', '-q', kit]);
  run('git', ['-C', kit, 'fetch', '-q', '--depth', '1', 'https://github.com/bodenberg/appdimens.git', KIT_COMMIT]);
  run('git', ['-C', kit, 'checkout', '-q', 'FETCH_HEAD']);
}
mkdirSync('.cache', { recursive: true });
await build({ entryPoints: ['tests/conformance-adapter.ts'], outfile: '.cache/adapter.mjs', bundle: true, platform: 'node', format: 'esm', logLevel: 'warning' });
const r = run('python3', [join(kit, 'conformance/run.py'), '--allow-unsupported', '--', 'node', '.cache/adapter.mjs'], { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8', allowFail: true });
process.stdout.write(r.stdout);
if (r.status !== 0) process.exit(r.status ?? 1);
// A case that silently becomes "unsupported" must not look like a pass.
const n = Number(/(\d+) not supported\s*$/.exec(r.stdout.trim())?.[1]);
if (n !== UNSUPPORTED) {
  console.error(`expected ${UNSUPPORTED} unsupported cases, got ${n}`);
  process.exit(1);
}
