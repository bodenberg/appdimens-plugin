import { devices, looksLikePhysicalPx } from '../vendor/kit/devices.mjs';
import type { Settings, TargetScreen } from './model';
import type { Screen } from './scaling';

interface Device { id: string; name: string; platform: string; width: number; height: number; density?: number; class?: string }
const catalog = devices as Device[];

export const SCREENS: readonly TargetScreen[] = catalog.map((d) => ({
  id: d.id, name: d.name, width: d.width, height: d.height,
  ...(d.density ? { density: d.density } : {}), ...(d.class === 'tv' ? { device: 'tv' as const } : {}),
}));
export { looksLikePhysicalPx };

/** A catalog id, or `800x600` for a size of one's own. */
export function screenById(id: string): TargetScreen | null {
  const known = SCREENS.find((s) => s.id === id);
  if (known) return known;
  const m = /^(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)$/.exec(id);
  const [width, height] = m ? [Number(m[1]), Number(m[2])] : [0, 0];
  return width > 0 && height > 0 ? { id, name: `${width}×${height}`, width, height } : null;
}

/**
 * The device a frame was drawn for. A page taller than any phone is a scrolling page, so its height says nothing: the
 * catalog device of the same width gives the height, or a 19.5:9 screen when there is none.
 */
export function baseOf(settings: Settings, frame: { width: number; height: number } | null): (Screen & { id?: string; name?: string }) | null {
  if (settings.base) return settings.base;
  if (!frame || !(frame.width > 0) || !(frame.height > 0)) return null;
  const width = frame.width / settings.drawnAt;
  const height = frame.height / settings.drawnAt;
  const same = SCREENS.filter((s) => Math.abs(s.width - width) < 0.5);
  const exact = same.find((s) => Math.abs(s.height - height) < 0.5);
  if (exact) return exact;
  if (height / width > 2.4) return same.find((s) => s.height > s.width && s.height <= height) ?? { width, height: Math.round((width * 19.5) / 9) };
  // A desktop or tablet page: same width as a known landscape screen, but longer.
  const longer = same.find((s) => s.width > s.height && height > s.height);
  return longer ?? { width, height };
}
