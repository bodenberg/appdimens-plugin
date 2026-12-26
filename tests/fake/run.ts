import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

export const dist = (path: string) => fileURLToPath(new URL(`../../dist/${path}`, import.meta.url));
/** Runs a built plugin with only the globals its tool has. */
export function load(path: string, globals: Record<string, unknown>): Record<string, any> {
  const context = vm.createContext({ console, __html__: '<html>', ...globals });
  vm.runInContext(readFileSync(dist(path), 'utf8'), context, { filename: path });
  return context;
}
export async function until(test: () => unknown, what = 'an answer'): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (test()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error(`no ${what}`);
}
