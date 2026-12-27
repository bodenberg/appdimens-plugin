// Copied by scripts/sync-vendor.mjs from bodenberg/appdimens-web@89a0f39 src/strategies/perimeter.ts. Do not edit here.
import { defineStrategy, type StrategyDef } from '../core/strategy';

/** Perimeter — `value × (min + max) / 833` (axis independent). */
export const PERIMETER: StrategyDef = defineStrategy({
  id: 'perimeter',
  prefix: 'pr',
  ar: 'multiply',
  axisFree: true,
  scale: (m) => m.perimeterScale,
});
