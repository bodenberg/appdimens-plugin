/** Sketch's API over the fake document: live `frame` objects, positions inside the parent, groups that need `adjustToFit`. */
import { Item, page, strict, type Mode, type Pin, type Spec } from './document';

const PIN: Record<Pin, string> = { start: 'None', end: 'Max', center: 'None', stretch: 'Both', scale: 'None' };
const SIZE: Record<Mode, string> = { fixed: 'Fixed', hug: 'Fit', fill: 'Fill' };

export function sketchMock(specs: Spec[]) {
  const root = page(...specs);
  const wrappers = new Map<Item, any>();
  const sent: any[] = [];
  const settings = new Map<string, unknown>();
  let selected: any[] = [];
  const doc: any = {
    type: 'Document', selectedLayers: { get layers() { return selected; }, set layers(v) { selected = v; } }, sharedTextStyles: [{ name: 'Body/Large', style: { fontSize: 18 } }],
    centerOnLayer() {}, get selectedPage() { return wrap(root); },
  };
  function wrap(i: Item): any {
    const known = wrappers.get(i);
    if (known) return known;
    const get = (run: () => unknown, set?: (v: any) => void) => ({ get: run, ...(set ? { set: (v: any) => { set(v); i.changed(); } } : {}), enumerable: true, configurable: true });
    const frame = Object.defineProperties({}, {
      x: get(() => i.x, (v) => { if (!i.flows) i.x = v; }), y: get(() => i.y, (v) => { if (!i.flows) i.y = v; }),
      width: get(() => i.w, (v) => { i.resize(v, i.h); if (i.mode[0] === 'hug') i.mode[0] = 'fixed'; }), height: get(() => i.h, (v) => { const auto = i.auto; i.resize(i.w, v); if (auto === 'height') i.auto = 'height'; }),
    });
    const node: any = {};
    const run = (key: 'fontSize' | 'lineHeight' | 'letterSpacing') => get(() => i.runs[0]![key], (v) => { for (const r of i.runs) (r as any)[key] = v; });
    Object.defineProperties(node, {
      id: get(() => i.id), type: get(() => (i === root ? 'Page' : i.type === 'text' ? 'Text' : i.type === 'instance' ? 'SymbolInstance' : i.type === 'rect' ? 'ShapePath' : i.parent === root ? 'Artboard' : 'Group')),
      name: get(() => i.name, (v) => { i.name = v; }), parent: get(() => (i.parent ? wrap(i.parent) : doc)), frame: get(() => frame), transform: get(() => ({ rotation: i.rotation })),
      horizontalSizing: get(() => (i.pin[0] === 'scale' ? 'Relative' : SIZE[i.mode[0]]), (v) => { i.mode[0] = v === 'Fixed' ? 'fixed' : v === 'Fit' ? 'hug' : 'fill'; }),
      verticalSizing: get(() => (i.type === 'text' && i.auto !== 'none' ? 'Fit' : SIZE[i.mode[1]]), (v) => { i.mode[1] = v === 'Fixed' ? 'fixed' : v === 'Fit' ? 'hug' : 'fill'; }),
      horizontalPins: get(() => PIN[i.pin[0]]), verticalPins: get(() => PIN[i.pin[1]]), ignoresStackLayout: get(() => i.absolute),
      style: get(() => style),
    });
    const style: any = Object.defineProperties({}, {
      corners: get(() => corners), borders: get(() => (i.stroke ? [{ enabled: true, thickness: i.stroke }] : [])),
      fontSize: run('fontSize'), lineHeight: run('lineHeight'), kerning: run('letterSpacing'), paragraphSpacing: get(() => i.paragraph, (v) => { i.paragraph = v; }),
    });
    const corners = Object.defineProperties({}, { radii: get(() => i.radius[0], (v) => { i.radius = Array.isArray(v) ? v as Item['radius'] : [v, v, v, v]; }) });
    if (i.container && i.type !== 'instance') Object.defineProperties(node, {
      layers: get(() => i.children.map(wrap)), isFrame: get(() => i.type === 'frame'), isGraphicFrame: get(() => false),
      stackLayout: get(() => (i.stack ? stack : null)),
    });
    const stack = strict(Object.defineProperties({ apply() { i.changed(); } }, {
      direction: get(() => (i.stack!.row ? 0 : 1)), justifyContent: get(() => (i.stack!.between ? 3 : 0)), wraps: get(() => i.stack!.wrap),
      gap: get(() => i.stack!.gap, (v) => { i.stack!.gap = v; }), crossAxisGap: get(() => i.stack!.crossGap, (v) => { i.stack!.crossGap = v; }),
      padding: get(() => { const [top, right, bottom, left] = i.stack!.pad; return { top, right, bottom, left }; }, (p) => { i.stack!.pad = [p.top, p.right, p.bottom, p.left]; }),
    }), 'stack');
    if (i.type === 'text') Object.defineProperties(node, { fixedWidth: get(() => i.auto !== 'both'), sharedStyle: get(() => null) });
    Object.assign(node, {
      duplicate() { return wrap(i.clone()); }, remove() { i.removed = true; i.remove(); }, adjustToFit() { i.changed(); return node; },
      detach() { i.type = 'frame'; wrappers.delete(i); return wrap(i); },
    });
    const made = strict(node, i.name);
    wrappers.set(i, made);
    return made;
  }
  const sketch: any = {
    getSelectedDocument: () => doc,
    Settings: { documentSettingForKey: (_: unknown, k: string) => settings.get(k), setDocumentSettingForKey: (_: unknown, k: string, v: unknown) => { settings.set(k, v); } },
  };
  return { sketch, root, sent, settings, wrap, select(...names: string[]) { selected = names.map((n) => { let hit: Item | undefined; root.walk((i) => { if (!hit && i.name === n) hit = i; }); return wrap(hit!); }); } };
}
