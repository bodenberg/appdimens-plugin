/**
 * One entry to the AppDimens math for the whole plugin. The formulas themselves are the files in src/vendor, copied from
 * appdimens-web and appdimens-skills by scripts/sync-vendor.mjs.
 */
import buckets from '../vendor/kit/xml-buckets.json';
import { DpQualifier, Inverter } from '../vendor/webdimens/core/enums';
import { DimenMetrics } from '../vendor/webdimens/core/metrics';
import { SCALED } from '../vendor/webdimens/core/scaled';
import { computeFactor, type StrategyDef } from '../vendor/webdimens/core/strategy';
import {
  BUILT_IN_SPECS, configFromSpec, DEFAULT_CONFIG, isValueDependent, parseStrategiesDocument, PRESET_SPECS, resolveScaling, screenSnapshot,
  type DeviceClass, type ScalingConfig,
} from '../vendor/webdimens/custom/engine';
import { AUTO } from '../vendor/webdimens/strategies/auto';
import { DENSITY } from '../vendor/webdimens/strategies/density';
import { DIAGONAL } from '../vendor/webdimens/strategies/diagonal';
import { FILL } from '../vendor/webdimens/strategies/fill';
import { FIT } from '../vendor/webdimens/strategies/fit';
import { FLUID } from '../vendor/webdimens/strategies/fluid';
import { INTERPOLATED } from '../vendor/webdimens/strategies/interpolated';
import { LOGARITHMIC } from '../vendor/webdimens/strategies/logarithmic';
import { PERCENT } from '../vendor/webdimens/strategies/percent';
import { PERIMETER } from '../vendor/webdimens/strategies/perimeter';
import { POWER } from '../vendor/webdimens/strategies/power';

/** In the order the interface lists them: the usual ones first. */
export const STRATEGIES: readonly StrategyDef[] = [
  AUTO, SCALED, FLUID, POWER, INTERPOLATED, LOGARITHMIC, PERCENT, DIAGONAL, PERIMETER, FIT, FILL, DENSITY,
];
const byId = new Map(STRATEGIES.map((s) => [s.id, s]));

export type Axis = 's' | 'w' | 'h';
export type Kind = 'dp' | 'sp';

export interface Screen {
  width: number;
  height: number;
  density?: number;
  fontScale?: number;
  device?: DeviceClass;
}

export interface Scale {
  /** A built-in id, or `custom:<id>`. */
  strategy: string;
  axis: Axis;
  /** The `a` suffix: the aspect ratio also counts. */
  aspect: boolean;
}

export type CustomStrategies = ReadonlyMap<string, ScalingConfig>;

export const customId = (strategy: string): string | null => (strategy.startsWith('custom:') ? strategy.slice(7) : null);
export const strategyDef = (id: string): StrategyDef | undefined => byId.get(id);
/** Strategies that read one side of the screen; the others read all of it and ignore the axis. */
export const readsAxis = (id: string): boolean => byId.get(id)?.axisFree !== true;

const QUALIFIER = { s: DpQualifier.SMALL_WIDTH, w: DpQualifier.WIDTH, h: DpQualifier.HEIGHT } as const;

const named = (id: string): ScalingConfig | undefined => {
  const spec = BUILT_IN_SPECS[id] ?? PRESET_SPECS[id];
  return spec && configFromSpec(spec, DEFAULT_CONFIG, id);
};

/** Reads a strategies document, the same JSON every AppDimens library loads. Throws with the reason when it is not valid. */
export function readCustomStrategies(json: string): { strategies: Map<string, ScalingConfig>; defaultId?: string } {
  const { configs, defaultId } = parseStrategiesDocument(json, named);
  if (defaultId !== undefined && !configs.has(defaultId) && !named(defaultId)) throw new Error(`Unknown default strategy "${defaultId}"`);
  return { strategies: configs, defaultId };
}

function customConfig(id: string, custom?: CustomStrategies): ScalingConfig {
  const config = custom?.get(id) ?? named(id);
  if (!config) throw new Error(`Unknown custom strategy "${id}"`);
  if (isValueDependent(config)) {
    throw new Error(`"${id}" gives each value its own factor (value limits, or a formula that is not base * (…)), so a drawn size cannot be converted back`);
  }
  return config;
}

/** What one unit becomes on a screen. For text it includes the font scale of that screen. */
export function factorOf(scale: Scale, screen: Screen, kind: Kind = 'dp', custom?: CustomStrategies): number {
  if (!(screen.width > 0) || !(screen.height > 0)) throw new Error('The screen needs a width and a height');
  const id = customId(scale.strategy);
  let factor: number;
  if (id !== null) {
    const resolved = resolveScaling(customConfig(id, custom), screenSnapshot({
      widthDp: screen.width, heightDp: screen.height, density: screen.density, fontScale: screen.fontScale, device: screen.device,
    }));
    factor = kind === 'sp' ? resolved.scaleSpDp(1) : resolved.scale(1);
  } else {
    const def = byId.get(scale.strategy);
    if (!def) throw new Error(`Unknown strategy "${scale.strategy}"`);
    const metrics = new DimenMetrics({
      screenWidthDp: screen.width, screenHeightDp: screen.height, density: screen.density, fontScale: screen.fontScale,
    });
    factor = computeFactor(def, metrics, QUALIFIER[scale.axis], Inverter.DEFAULT, false, scale.aspect);
    if (kind === 'sp') factor *= metrics.fontScale;
  }
  if (!(factor > 0) || !Number.isFinite(factor)) throw new Error(`"${scale.strategy}" gives no usable factor on ${screen.width}×${screen.height}`);
  return factor;
}

export const round = (value: number, step = 0.01): number => {
  const v = Math.round(value / step) * step;
  return Math.round(v * 1e4) / 1e4 || 0; // removes 11.680000000000001 and -0
};

export interface Converted {
  /** The number to write in the code. */
  base: number;
  /** What that number gives on the base screen: the drawn size, within the rounding. */
  onBase: number;
}

/** Drawn size → the number that gives it back on the base screen. */
export function toBase(value: number, scale: Scale, screen: Screen, kind: Kind, custom?: CustomStrategies, step = 0.01): Converted {
  const factor = factorOf(scale, screen, kind, custom);
  const base = round(value / factor, step);
  return { base, onBase: round(base * factor) };
}

/**
 * Android XML has one folder per width and the system takes the largest that fits, so its factor is that folder ÷ 300
 * and only whole numbers exist.
 */
export function toXml(value: number, axis: Axis, screen: Screen): Converted {
  const side = axis === 'h' ? screen.height : axis === 'w' ? screen.width : Math.min(screen.width, screen.height);
  let bucket = 300;
  const list = buckets[axis === 's' ? 'sw' : axis];
  if (side >= list[0]!) for (const b of list) if (b <= side) bucket = b;
  const base = Math.round((value * 300) / bucket) || 0;
  return { base, onBase: round((base * bucket) / 300) };
}
