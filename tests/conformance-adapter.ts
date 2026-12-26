/** Answers the shared AppDimens cases with the same functions the plugin uses (see scripts/conformance.mjs). */
import { readFileSync, writeFileSync } from 'node:fs';
import { readCustomStrategies, factorOf, strategyDef } from '../src/core/scaling';
import { unitOf } from '../src/core/code';
import { DEFAULT_SETTINGS } from '../src/core/model';
import { DpQualifier, Inverter, Orientation } from '../src/vendor/webdimens/core/enums';
import { DimenMetrics } from '../src/vendor/webdimens/core/metrics';
import { computeFactor } from '../src/vendor/webdimens/core/strategy';
import { DEFAULT_CONFIG, resolveScaling, screenSnapshot } from '../src/vendor/webdimens/custom/engine';
import { ScalingExpression, FORMULA_VARIABLES } from '../src/vendor/webdimens/custom/expression';

const [requests, answers] = process.argv.slice(2) as [string, string];

const metrics = (s: any) => new DimenMetrics({
  screenWidthDp: s.width, screenHeightDp: s.height, smallestScreenWidthDp: s.smallestWidth, density: s.density, fontScale: s.fontScale,
  orientation: s.landscape ? Orientation.LANDSCAPE : Orientation.PORTRAIT, isInMultiWindowMode: s.multiWindow,
});
const snapshot = (s: any) => screenSnapshot({
  widthDp: s.width, heightDp: s.height, smallestWidthDp: s.smallestWidth, density: s.density, fontScale: s.fontScale,
  isLandscape: s.landscape, isMultiWindow: s.multiWindow, device: s.device,
});
const TOKEN: Record<string, Record<string, Inverter>> = {
  s: { Ph: Inverter.SW_TO_PH, Lh: Inverter.SW_TO_LH, Pw: Inverter.SW_TO_PW, Lw: Inverter.SW_TO_LW },
  h: { Lw: Inverter.PH_TO_LW, Pw: Inverter.LH_TO_PW },
  w: { Lh: Inverter.PW_TO_LH, Ph: Inverter.LW_TO_PH },
};
const AXIS: any = { s: DpQualifier.SMALL_WIDTH, w: DpQualifier.WIDTH, h: DpQualifier.HEIGHT };
/** Screens a design tool can describe: one window, whole device, orientation from its sides. */
const plain = (s: any) => !s.multiWindow && s.smallestWidth === Math.min(s.width, s.height) && s.landscape === s.width > s.height;
const value = (v: number) => (Number.isFinite(v) ? { value: v } : { nonFinite: true });
const same = (a: number, b: number, what: string) => {
  if (Math.abs(a - b) > 1e-9 * Math.max(1, Math.abs(b))) throw new Error(`factorOf differs from the formula in ${what}: ${a} ≠ ${b}`);
};
const documents = new Map<string, ReturnType<typeof readCustomStrategies>>();
let viaPlugin = 0;

function answer(op: string, c: any): object {
  switch (op) {
    case 'factor':
    case 'name':
    case 'size': {
      const def = strategyDef(c.strategy)!;
      const axis = c.axis ?? ({ SMALL_WIDTH: 's', WIDTH: 'w', HEIGHT: 'h' } as any)[c.qualifier] ?? 's';
      const inverter = c.inverter ?? (c.token ? TOKEN[axis]![c.token]! : Inverter.DEFAULT);
      const m = metrics(c.screen);
      const f = computeFactor(def, m, AXIS[axis], inverter, c.ignoreMultiWindow ?? false, c.aspectRatio ?? false, c.sensitivity ?? null);
      // Where the case is something the plugin offers, its own entry point must give the same number and name.
      if (inverter === Inverter.DEFAULT && !c.ignoreMultiWindow && c.sensitivity == null && plain(c.screen) && f > 0) {
        same(factorOf({ strategy: c.strategy, axis, aspect: c.aspectRatio ?? false }, c.screen), f, JSON.stringify(c));
        viaPlugin++;
        if (op === 'name') {
          const { unit } = unitOf({ ...DEFAULT_SETTINGS, layout: c.strategy, axis, aspect: c.aspectRatio }, 'dp');
          const expected = def.axisFree ? c.name.replace(/[shw]dp/, 'sdp') : c.name;
          if (unit !== expected) throw new Error(`name ${unit} ≠ ${expected}`);
        }
      }
      if (op === 'factor') return value(f);
      if (op === 'name') return value(c.base * f);
      return value(c.base * f * (c.kind === 'sp' ? c.screen.fontScale : 1) * (c.px ? c.screen.density : 1));
    }
    case 'expression':
      try {
        const formula = ScalingExpression.parse(c.formula, FORMULA_VARIABLES);
        return value(resolveScaling({ ...DEFAULT_CONFIG, formula }, snapshot(c.screen)).scale(c.base));
      } catch {
        return { error: true };
      }
    case 'document':
      try {
        readCustomStrategies(c.document);
        return { accepted: true };
      } catch {
        return { accepted: false };
      }
    case 'custom': {
      if (!documents.has(c.document)) documents.set(c.document, readCustomStrategies(c.document));
      const r = resolveScaling(documents.get(c.document)!.strategies.get(c.strategy)!, snapshot(c.screen));
      return { factor: r.factor, dp: r.scale(c.base), spDp: r.scaleSpDp(c.base), rules: r.appliedRules };
    }
    default:
      return { unsupported: 'not something a design plugin computes' };
  }
}

writeFileSync(answers, readFileSync(requests, 'utf8').trim().split('\n').map((line) => {
  const { id, op, in: given } = JSON.parse(line);
  return `${JSON.stringify({ ...answer(op, given), id })}\n`;
}).join(''));
if (viaPlugin < 1000) throw new Error(`only ${viaPlugin} cases went through the plugin's own entry point`);
console.error(`${viaPlugin} cases also checked through the plugin's own entry point`);
