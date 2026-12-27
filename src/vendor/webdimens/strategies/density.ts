// Copied by scripts/sync-vendor.mjs from bodenberg/appdimens-web@89a0f39 src/strategies/density.ts. Do not edit here.
import { defineStrategy, type StrategyDef } from '../core/strategy';

/** Density — `value × density` (devicePixelRatio on the web; axis independent). */
export const DENSITY: StrategyDef = defineStrategy({
  id: 'density',
  prefix: 'd',
  ar: 'multiply',
  axisFree: true,
  scale: (m) => m.density,
});
