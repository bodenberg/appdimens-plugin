/** MasterGo's plugin API over the fake document. */
import { Item, page, strict, type Pin, type Spec } from './document';

const PIN: Record<Pin, string> = { start: 'START', end: 'END', center: 'CENTER', stretch: 'STARTANDEND', scale: 'SCALE' };
const TYPE = { frame: 'FRAME', group: 'GROUP', text: 'TEXT', rect: 'RECTANGLE', instance: 'INSTANCE', component: 'COMPONENT', section: 'SECTION' };
const AUTO = { both: 'WIDTH_AND_HEIGHT', height: 'HEIGHT', none: 'NONE' } as const;

export function mastergoMock(specs: Spec[], { maxModes = Infinity } = {}) {
  const root = page(...specs);
  const wrappers = new Map<Item, any>();
  const items = new Map<any, Item>();
  const messages: any[] = [];
  const handlers: Record<string, (...a: any[]) => any> = {};
  const loaded = new Set<string>();
  const storage = new Map<string, unknown>();
  let selection: any[] = [];
  const FONT = { family: 'Source Han Sans', style: 'Regular' };
  const pageNode: any = { type: 'PAGE', id: '0:1', parent: null, get children() { return root.children.map(wrap); }, get selection() { return selection; }, set selection(v) { selection = v; }, appendChild(n: any) { root.add(items.get(n)!); } };

  function wrap(i: Item): any {
    if (i === root) return pageNode;
    const known = wrappers.get(i);
    if (known) return known;
    const node: any = {};
    const get = (run: () => unknown, set?: (v: any) => void) => ({ get: run, ...(set ? { set: (v: any) => { set(v); i.changed(); } } : {}), enumerable: true, configurable: true });
    const define = (props: Record<string, PropertyDescriptor>) => Object.defineProperties(node, props);
    const absolute = () => { let { x, y } = i; for (let p = i.parent; p && p !== root; p = p.parent) { x += p.x; y += p.y; } return { x, y, width: i.w, height: i.h }; };
    const needFont = () => { if (!loaded.has(FONT.family)) throw new Error('font not loaded'); };
    define({
      id: get(() => i.id), type: get(() => TYPE[i.type]), removed: get(() => i.removed), parent: get(() => (i.parent ? wrap(i.parent) : null)),
      name: get(() => i.name, (v) => { i.name = v; }), width: get(() => i.w), height: get(() => i.h), rotation: get(() => i.rotation), absoluteBoundingBox: get(absolute),
      // Measured from the parent here, a group included: the plugin must not depend on which one it is.
      x: get(() => i.x, (v) => { if (!i.flows) i.x = v; }), y: get(() => i.y, (v) => { if (!i.flows) i.y = v; }),
      layoutPositioning: get(() => (i.absolute ? 'ABSOLUTE' : 'AUTO')), constraints: get(() => ({ horizontal: PIN[i.pin[0]], vertical: PIN[i.pin[1]] })),
      strokes: get(() => (i.stroke ? [{}] : [])), strokeWeight: get(() => i.stroke),
      flexGrow: get(() => { const row = i.parent?.stack?.row; return i.mode[row ? 0 : 1] === 'fill' ? 1 : 0; }),
      alignSelf: get(() => { const row = i.parent?.stack?.row; return i.mode[row ? 1 : 0] === 'fill' ? 'STRETCH' : 'INHERIT'; }),
    });
    Object.assign(node, {
      resize(w: number, h: number) { if (i.type === 'text') needFont(); const fill = i.mode.map((m) => m === 'fill'); i.resize(w, h); i.mode = i.mode.map((m, k) => (fill[k] ? m : 'fixed')) as Item['mode']; i.changed(); },
      rescale(f: number, o: any) { if (o?.scaleCenter !== 'TOPLEFT') throw new Error('scales from the center'); i.rescale(f); },
      clone() { const c = i.clone(); if (i.type === 'component') c.type = 'instance'; return wrap(c); },
      remove() { i.walk((c) => { c.removed = true; }); i.remove(); },
    });
    if (i.container) { define({ children: get(() => i.children.map(wrap)) }); node.appendChild = (n: any) => i.add(items.get(n)!); }
    if (i.container && i.type !== 'group' && i.type !== 'section') {
      const axis = (main: boolean) => { const k = (i.stack?.row ? main : !main) ? 0 : 1; return get(() => (i.mode[k] === 'hug' ? 'AUTO' : 'FIXED'), (v) => { i.mode[k] = v === 'AUTO' ? 'hug' : i.mode[k] === 'fill' ? 'fill' : 'fixed'; }); };
      define({
        flexMode: get(() => (i.stack ? (i.stack.row ? 'HORIZONTAL' : 'VERTICAL') : 'NONE')), flexWrap: get(() => (i.stack?.wrap ? 'WRAP' : 'NO_WRAP')), mainAxisAlignItems: get(() => (i.stack?.between ? 'SPACING_BETWEEN' : 'FLEX_START')),
        mainAxisSizingMode: axis(true), crossAxisSizingMode: axis(false),
        itemSpacing: get(() => i.stack?.gap ?? 0, (v) => { if (i.stack) i.stack.gap = v; }), crossAxisSpacing: get(() => i.stack?.crossGap ?? 0, (v) => { if (i.stack) i.stack.crossGap = v; }),
        ...Object.fromEntries(['Top', 'Right', 'Bottom', 'Left'].map((side, k) => [`padding${side}`, get(() => i.stack?.pad[k] ?? 0, (v) => { if (i.stack) i.stack.pad[k] = v; })])),
      });
    }
    if (i.type !== 'text' && i.type !== 'group') define(Object.fromEntries(['topLeft', 'topRight', 'bottomRight', 'bottomLeft'].map((c, k) => [`${c}Radius`, get(() => i.radius[k], (v) => { i.radius[k] = v; })])));
    if (i.type === 'text') {
      const range = (run: (r: Item['runs'][number], v: any) => void) => (start: number, end: number, v: any) => { needFont(); for (const r of i.runs) if (r.start >= start && r.end <= end) run(r, v); i.changed(); };
      define({
        characters: get(() => i.text), hasMissingFont: get(() => false), paragraphSpacing: get(() => i.paragraph, (v) => { i.paragraph = v; }),
        textAutoResize: get(() => AUTO[i.auto], (v) => { i.auto = v === 'HEIGHT' ? 'height' : v === 'NONE' ? 'none' : 'both'; }),
        textStyles: get(() => i.runs.map((r) => ({ start: r.start, end: r.end, textStyleId: '', textStyle: { fontSize: r.fontSize, fontName: FONT, lineHeight: r.lineHeight === null ? { unit: 'AUTO' } : { unit: 'PIXELS', value: r.lineHeight }, letterSpacing: { unit: 'PIXELS', value: r.letterSpacing } } }))),
      });
      Object.assign(node, { setRangeFontSize: range((r, v) => { r.fontSize = v; }), setRangeLineHeight: range((r, v) => { r.lineHeight = v.value; }), setRangeLetterSpacing: range((r, v) => { r.letterSpacing = v.value; }) });
    }
    if (i.type === 'instance') node.detachInstance = () => { i.type = 'frame'; wrappers.delete(i); return wrap(i); };
    const made = strict(node, i.name);
    wrappers.set(i, made);
    items.set(made, i);
    return made;
  }

  const collections: any[] = [];
  const variables: any[] = [];
  const api: any = {
    themeColor: 'dark', document: { id: 'doc1', currentPage: pageNode }, commitUndo() {}, showUI() {}, viewport: { scrollAndZoomIntoView() {} },
    ui: { postMessage: (m: any) => messages.push(structuredClone(m)), resize() {}, onmessage: undefined },
    on(name: string, run: any) { handlers[name] = run; },
    async loadFontAsync(f: any) { loaded.add(f.family); },
    getStyleById: () => null, getNodeById: (id: string) => { let hit: any = null; root.walk((i) => { if (i.id === id) hit = wrap(i); }); return hit; },
    clientStorage: { getAsync: async (k: string) => storage.get(k), setAsync: async (k: string, v: unknown) => { storage.set(k, v); } },
    variables: {
      getCollections: () => collections, getVariableById: () => null, getModes: (id: string) => collections.find((c) => c.id === id).modes,
      async createCollection(name: string) { const c = { id: `c${collections.length}`, name, isExternal: false, modes: [{ id: `c${collections.length}.0`, name: '模式 1' }] }; collections.push(c); return c; },
      renameMode(id: string, mode: string, name: string) { collections.find((c) => c.id === id).modes.find((m: any) => m.id === mode).name = name; },
      async addMode(id: string, name: string) { const c = collections.find((x) => x.id === id); if (c.modes.length >= maxModes) throw new Error('limit'); const m = { id: `${id}.${c.modes.length}`, name }; c.modes.push(m); return m; },
      getVariables: ({ collectionId }: any) => variables.filter((v) => v.collectionId === collectionId),
      async createVariable({ name, type, value, collectionId }: any) { const v = { id: `v${variables.length}`, name, type, collectionId, modes: { [collections.find((c) => c.id === collectionId).modes[0].id]: value } }; variables.push(v); return v; },
      async setVariableValue({ id, value, modeId }: any) { variables.find((v) => v.id === id).modes[modeId] = value; },
    },
  };
  return { api, root, messages, handlers, collections, variables, storage, select(...names: string[]) { selection = names.map((n) => { let hit: Item | undefined; root.walk((i) => { if (!hit && i.name === n) hit = i; }); return wrap(hit!); }); } };
}
