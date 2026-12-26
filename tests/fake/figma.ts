/** Figma's plugin API over the fake document, with the rules that make real plugins fail: strict objects, fonts, async getters. */
import { Item, page, strict, type Mode, type Pin, type Spec } from './document';

const PIN: Record<Pin, string> = { start: 'MIN', end: 'MAX', center: 'CENTER', stretch: 'STRETCH', scale: 'SCALE' };
const SIZE: Record<Mode, string> = { fixed: 'FIXED', hug: 'HUG', fill: 'FILL' };
const back = <T extends string>(map: Record<T, string>, value: string): T => {
  const hit = (Object.keys(map) as T[]).find((k) => map[k] === value);
  if (!hit) throw new Error(`invalid value ${value}`);
  return hit;
};
const TYPE = { frame: 'FRAME', group: 'GROUP', text: 'TEXT', rect: 'RECTANGLE', instance: 'INSTANCE', component: 'COMPONENT', section: 'SECTION' };

export function figmaMock(specs: Spec[], { pixso = false, editorType = 'figma', mode = 'default', maxModes = Infinity, missingFont = '' } = {}) {
  const root = page(...specs);
  const wrappers = new Map<Item, any>();
  const loaded = new Set<string>();
  const messages: any[] = [];
  const handlers: Record<string, (...a: any[]) => any> = {};
  let selection: any[] = [];
  let undo = 0;
  const FONT = { family: 'Inter', style: 'Regular' };
  const mixed = Symbol('mixed');
  const pageNode: any = {
    type: 'PAGE', id: '0:1', name: 'Page', parent: null,
    get children() { return root.children.map(wrap); },
    get selection() { return selection; }, set selection(v) { selection = v; },
    appendChild(n: any) { root.add(items.get(n)!); },
    findAll(test: (n: any) => boolean) { const out: any[] = []; root.walk((i) => { if (i !== root && test(wrap(i))) out.push(wrap(i)); }); return out; },
  };
  const items = new Map<any, Item>();

  function wrap(i: Item): any {
    if (i === root) return pageNode;
    const known = wrappers.get(i);
    if (known) return known;
    const get = <T>(run: () => T, set?: (v: any) => void) => ({ get: run, ...(set ? { set: (v: any) => { alive(); set(v); i.changed(); } } : {}), enumerable: true, configurable: true });
    const alive = () => { if (i.removed) throw new Error(`The node "${i.name}" does not exist`); };
    const node: any = {};
    const define = (props: Record<string, PropertyDescriptor>) => Object.defineProperties(node, props);
    define({
      id: get(() => i.id), type: get(() => TYPE[i.type]), removed: get(() => i.removed), parent: get(() => (i.parent ? wrap(i.parent) : null)),
      name: get(() => i.name, (v) => { i.name = v; }), width: get(() => i.w), height: get(() => i.h), rotation: get(() => i.rotation, () => {}),
      x: get(() => i.inFrame().x, (v) => i.moveInFrame(v, i.inFrame().y)), y: get(() => i.inFrame().y, (v) => i.moveInFrame(i.inFrame().x, v)),
      layoutPositioning: get(() => (i.absolute ? 'ABSOLUTE' : 'AUTO'), () => {}),
      strokes: get(() => (i.stroke ? [{}] : [])), strokeWeight: get(() => i.stroke, () => {}),
      ...(pixso ? {} : { boundVariables: get(() => Object.fromEntries(Object.entries(i.bound).map(([k, id]) => [k, { type: 'VARIABLE_ALIAS', id }]))) }),
    });
    Object.assign(node, {
      resize(w: number, h: number) {
        alive();
        if (w < 0.01 || h < 0.01) throw new Error('resize: at least 0.01');
        if (i.type === 'text') needFont();
        i.resize(w, h);
        // Resizing a side by hand makes both sides fixed.
        i.mode = ['fixed', 'fixed'];
        i.changed();
      },
      rescale(f: number) { alive(); i.rescale(f); },
      clone() { alive(); return wrap(i.clone()); },
      remove() { alive(); i.walk((c) => { c.removed = true; }); i.remove(); },
      setBoundVariable(field: string, variable: any) { if (variable !== null) throw new Error('not expected'); delete i.bound[field]; },
    });
    const needFont = () => { if (!loaded.has('Inter/Regular')) throw new Error('in set: Cannot write to node with unloaded font "Inter Regular". Please call figma.loadFontAsync'); };
    if (i.type !== 'group') {
      define({
        constraints: get(() => ({ horizontal: PIN[i.pin[0]], vertical: PIN[i.pin[1]] }), (v) => { i.pin = [back(PIN, v.horizontal), back(PIN, v.vertical)]; }),
      });
      if (i.type !== 'section') define(Object.fromEntries((['Horizontal', 'Vertical'] as const).map((side, k) => [`layoutSizing${side}`, get(
        () => (i.type === 'text' && (i.auto === 'both' || (i.auto === 'height' && k === 1)) ? 'HUG' : SIZE[i.mode[k as 0 | 1]]),
        (v) => {
          if (v === 'HUG' && !i.stack && i.type !== 'text') throw new Error('HUG can only be set on auto-layout frames and text');
          if (v === 'FILL' && !i.flows) throw new Error('FILL can only be set on children of auto-layout frames');
          i.mode[k as 0 | 1] = back(SIZE, v);
        })])));
    }
    if (i.container) define({ children: get(() => i.children.map(wrap)) }), node.appendChild = (n: any) => i.add(items.get(n)!);
    if (i.container && i.type !== 'group' && i.type !== 'section') {
      const s = <K extends 'gap' | 'crossGap'>(key: K) => get(() => i.stack?.[key] ?? 0, (v) => { if (i.stack) i.stack[key] = v; });
      define({
        layoutMode: get(() => (i.stack ? (i.stack.row ? 'HORIZONTAL' : 'VERTICAL') : 'NONE')), layoutWrap: get(() => (i.stack?.wrap ? 'WRAP' : 'NO_WRAP')),
        primaryAxisAlignItems: get(() => (i.stack?.between ? 'SPACE_BETWEEN' : 'MIN')), counterAxisAlignContent: get(() => 'AUTO'),
        itemSpacing: s('gap'), ...(pixso ? {} : { counterAxisSpacing: s('crossGap') }),
        ...Object.fromEntries(['Top', 'Right', 'Bottom', 'Left'].map((side, k) => [`padding${side}`, get(() => i.stack?.pad[k] ?? 0, (v) => { if (i.stack) i.stack.pad[k] = v; })])),
      });
    }
    if (i.type !== 'text' && i.type !== 'group' && i.type !== 'section') define(Object.fromEntries(['topLeft', 'topRight', 'bottomRight', 'bottomLeft'].map((c, k) => [`${c}Radius`, get(() => i.radius[k], (v) => { i.radius[k] = v; })])));
    define(Object.fromEntries(['minWidth', 'maxWidth', 'minHeight', 'maxHeight'].map((k) => [k, get(() => null, () => {})])));
    if (i.type === 'text') {
      const one = (key: 'fontSize') => (i.runs.every((r) => r[key] === i.runs[0]![key]) ? i.runs[0]![key] : mixed);
      const missing = i.name === missingFont;
      define({
        characters: get(() => i.text), hasMissingFont: get(() => missing), fontName: get(() => FONT), textStyleId: get(() => ''), fontSize: get(() => one('fontSize'), (v) => { needFont(); for (const r of i.runs) r.fontSize = v; }),
        lineHeight: get(() => ({ unit: 'AUTO' })), letterSpacing: get(() => ({ unit: 'PERCENT', value: 0 })),
        paragraphSpacing: get(() => i.paragraph, (v) => { needFont(); i.paragraph = v; }),
        textAutoResize: get(() => ({ both: 'WIDTH_AND_HEIGHT', height: 'HEIGHT', none: 'NONE' })[i.auto], (v) => { needFont(); i.auto = v === 'HEIGHT' ? 'height' : v === 'NONE' ? 'none' : 'both'; }),
      });
      const range = (run: (r: Item['runs'][number], v: any) => void) => (start: number, end: number, v: any) => {
        if (missing) throw new Error('missing font');
        needFont();
        const hit = i.runs.filter((r) => r.start >= start && r.end <= end);
        if (!hit.length) throw new Error('range does not match');
        for (const r of hit) run(r, v);
        i.changed();
      };
      Object.assign(node, {
        getRangeAllFontNames: () => [FONT],
        getStyledTextSegments: () => i.runs.map((r) => ({ start: r.start, end: r.end, characters: i.text.slice(r.start, r.end), fontName: FONT, fontSize: r.fontSize,
          lineHeight: r.lineHeight === null ? { unit: 'AUTO' } : { unit: 'PIXELS', value: r.lineHeight }, letterSpacing: { unit: 'PIXELS', value: r.letterSpacing } })),
        setRangeFontSize: range((r, v) => { if (v < 1) throw new Error('font size'); r.fontSize = v; }),
        setRangeLineHeight: range((r, v) => { r.lineHeight = v.value; }),
        setRangeLetterSpacing: range((r, v) => { r.letterSpacing = v.value; }),
      });
    }
    if (i.type === 'instance') node.detachInstance = () => { i.type = 'frame'; wrappers.delete(i); return wrap(i); };
    if (i.type === 'component') node.createInstance = () => { const c = i.clone(); c.type = 'instance'; root.add(c); return wrap(c); };
    const made = strict(node, i.name);
    wrappers.set(i, made);
    items.set(made, i);
    return made;
  }

  const collections: any[] = [];
  const variables: any[] = [];
  const data = new Map<string, string>();
  const api: any = {
    editorType, mode, mixed, currentPage: pageNode,
    root: { getSharedPluginData: (n: string, k: string) => data.get(`${n}/${k}`) ?? '', setSharedPluginData: (n: string, k: string, v: string) => { data.set(`${n}/${k}`, v); } },
    ui: { postMessage: (m: any) => messages.push(structuredClone(m)), resize() {}, onmessage: undefined },
    viewport: { scrollAndZoomIntoView(n: unknown) { if (!Array.isArray(n)) throw new Error('array'); } },
    showUI() {}, commitUndo() { undo++; },
    on(name: string, run: any) { handlers[name] = run; },
    async loadFontAsync(f: any) { loaded.add(`${f.family}/${f.style}`); },
    codegen: { on(name: string, run: any) { handlers[`codegen.${name}`] = run; } },
    getNodeById() { throw new Error('Cannot call with documentAccess: dynamic-page. Use figma.getNodeByIdAsync instead.'); },
    ...(pixso ? { getStyleById: () => null } : { getStyleByIdAsync: async () => null }),
    variables: {
      getVariableByIdAsync: async (id: string) => variables.find((v) => v.id === id) ?? null,
      getLocalVariablesAsync: async () => [...variables], getLocalVariableCollectionsAsync: async () => [...collections],
      createVariableCollection(name: string) {
        const c: any = { id: `c${collections.length}`, name, modes: [{ modeId: `m${collections.length}.0`, name: 'Mode 1' }], variableIds: [] as string[],
          get defaultModeId() { return c.modes[0].modeId; },
          renameMode(id: string, n: string) { c.modes.find((m: any) => m.modeId === id).name = n; },
          addMode(n: string) { if (c.modes.length >= maxModes) throw new Error(`Limited to ${maxModes} modes only`); const modeId = `${c.id}.${c.modes.length}`; c.modes.push({ modeId, name: n }); return modeId; } };
        collections.push(c);
        return c;
      },
      createVariable(name: string, collection: any, type: string) {
        if (typeof collection === 'string') throw new Error('Pass the collection, not its id');
        if (/[.{}]/.test(name)) throw new Error(`invalid variable name ${name}`);
        const v: any = { id: `v${variables.length}`, name, resolvedType: type, variableCollectionId: collection.id, valuesByMode: {}, scopes: ['ALL_SCOPES'], setValueForMode(m: string, x: number) { v.valuesByMode[m] = x; } };
        variables.push(v);
        collection.variableIds.push(v.id);
        return v;
      },
    },
  };
  return { api, root, messages, handlers, wrap, collections, variables, data, items, get undo() { return undo; }, select(...names: string[]) { selection = names.map((n) => { let hit: Item | undefined; root.walk((i) => { if (!hit && i.name === n) hit = i; }); return wrap(hit!); }); } };
}
