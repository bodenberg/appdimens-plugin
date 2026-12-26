/** MasterGo: close to Figma's API, with its own names for automatic layout, styles and variables. */
import { connect, type Copy, type Host } from './common';
import type { DesignNode, Pin, Prop, Props, Sizing, TextRange, TokenTable, ToHost } from '../core/model';

const PIN: Record<ConstraintType, Pin> = { START: 'start', END: 'end', CENTER: 'center', STARTANDEND: 'stretch', SCALE: 'scale' };
const FIELD: Partial<Record<Prop, string>> = {
  gap: 'itemSpacing', crossGap: 'crossAxisSpacing', padTop: 'paddingTop', padRight: 'paddingRight', padBottom: 'paddingBottom', padLeft: 'paddingLeft',
  radiusTL: 'topLeftRadius', radiusTR: 'topRightRadius', radiusBR: 'bottomRightRadius', radiusBL: 'bottomLeftRadius',
  minWidth: 'minWidth', maxWidth: 'maxWidth', minHeight: 'minHeight', maxHeight: 'maxHeight', paragraphSpacing: 'paragraphSpacing',
};
/** Style or variable behind a group of properties. */
const STYLE: Partial<Record<Prop, string>> = {
  gap: 'spacingStyleId', crossGap: 'crossSpacingStyleId', padTop: 'paddingStyleId', padRight: 'paddingStyleId', padBottom: 'paddingStyleId', padLeft: 'paddingStyleId',
  radiusTL: 'cornerRadiusStyleId', radiusTR: 'cornerRadiusStyleId', radiusBR: 'cornerRadiusStyleId', radiusBL: 'cornerRadiusStyleId', fontSize: 'textStyleId',
};

type Frame = FrameNode | ComponentNode | ComponentSetNode | InstanceNode;
type Bag = Record<string, unknown>;
const isFrame = (n: { type: string }): n is Frame => n.type === 'FRAME' || n.type === 'COMPONENT' || n.type === 'COMPONENT_SET' || n.type === 'INSTANCE';
const flexOf = (n: { type: string } | null): 'NONE' | 'HORIZONTAL' | 'VERTICAL' => (n && isFrame(n) ? n.flexMode : 'NONE');
const childrenOf = (n: SceneNode): readonly SceneNode[] => (isFrame(n) || n.type === 'GROUP' ? n.children : []);
const isNumber = (v: unknown): v is number => typeof v === 'number';
const parentOf = (n: SceneNode) => (n.parent ?? null) as (SceneNode | PageNode | null);

/** The frame positions are measured from; groups do not count. */
function frameOf(n: SceneNode): SceneNode | null {
  let p = parentOf(n);
  while (p && p.type === 'GROUP') p = parentOf(p as SceneNode);
  return p && p.type !== 'PAGE' ? (p as SceneNode) : null;
}
const topLeft = (n: SceneNode) => n.absoluteBoundingBox;
function positionIn(n: SceneNode, from: SceneNode | null) {
  const a = topLeft(n);
  const b = from ? topLeft(from) : { x: 0, y: 0 };
  return { x: a.x - b.x, y: a.y - b.y };
}
const flows = (n: SceneNode) => flexOf(parentOf(n)) !== 'NONE' && !('layoutPositioning' in n && n.layoutPositioning === 'ABSOLUTE');

function sizing(n: SceneNode, horizontal: boolean): Sizing {
  if (n.type === 'TEXT') {
    const mode = n.textAutoResize;
    if (mode === 'WIDTH_AND_HEIGHT' || mode === 'TRUNCATE_AND_AUTO_WIDTH') return 'hug';
    if (!horizontal && (mode === 'HEIGHT' || mode === 'TRUNCATE_AND_AUTO_HEIGHT')) return 'hug';
  }
  if (flows(n)) {
    const along = (flexOf(parentOf(n)) === 'HORIZONTAL') === horizontal;
    if (along ? 'flexGrow' in n && n.flexGrow === 1 : 'alignSelf' in n && n.alignSelf === 'STRETCH') return 'fill';
  }
  if (isFrame(n) && n.flexMode !== 'NONE') return ((n.flexMode === 'HORIZONTAL') === horizontal ? n.mainAxisSizingMode : n.crossAxisSizingMode) === 'AUTO' ? 'hug' : 'fixed';
  return 'fixed';
}

function propsOf(n: SceneNode): { props: Props; ranges?: TextRange[] } {
  const props: Props = {};
  const bag = n as unknown as Bag;
  const put = (...list: Prop[]) => { for (const p of list) { const v = bag[FIELD[p]!]; if (isNumber(v)) props[p] = v; } };
  if (isFrame(n) && n.flexMode !== 'NONE') {
    if (n.mainAxisAlignItems !== 'SPACING_BETWEEN') put('gap');
    if (n.flexWrap === 'WRAP') put('crossGap');
    put('padTop', 'padRight', 'padBottom', 'padLeft');
  }
  put('radiusTL', 'radiusTR', 'radiusBR', 'radiusBL', 'minWidth', 'maxWidth', 'minHeight', 'maxHeight');
  if (n.type !== 'TEXT') return { props };
  if (n.paragraphSpacing) props.paragraphSpacing = n.paragraphSpacing;
  const ranges = n.textStyles.map(({ start, end, textStyle: s }) => ({
    start, end,
    props: {
      fontSize: s.fontSize,
      ...(s.lineHeight.unit === 'PIXELS' ? { lineHeight: s.lineHeight.value } : {}),
      ...(s.letterSpacing.unit === 'PIXELS' && s.letterSpacing.value ? { letterSpacing: s.letterSpacing.value } : {}),
    } as Props,
  }));
  const first = ranges[0];
  if (first && ranges.every((r) => JSON.stringify(r.props) === JSON.stringify(first.props))) return { props: { ...props, ...first.props } };
  return { props, ranges };
}

function read(n: SceneNode, budget: { left: number }): DesignNode {
  budget.left--;
  const parent = parentOf(n);
  const { props, ranges } = propsOf(n);
  const bag = n as unknown as Bag;
  const bound: Partial<Record<Prop, string>> = {};
  for (const [prop, key] of Object.entries(STYLE) as [Prop, string][]) {
    const id = props[prop] === undefined ? undefined : n.type === 'TEXT' ? n.textStyles[0]?.textStyleId : bag[key];
    const name = typeof id === 'string' && id ? mg.getStyleById(id)?.name ?? mg.variables?.getVariableById(id)?.name : undefined;
    if (name) bound[prop] = name;
  }
  const pins = 'constraints' in n ? n.constraints : null;
  const flex = flexOf(n);
  const at = positionIn(n, parent && parent.type !== 'PAGE' ? (parent as SceneNode) : null);
  const stroke = 'strokes' in n && n.strokes.length && isNumber(bag.strokeWeight) ? bag.strokeWeight : 0;
  const children: DesignNode[] = [];
  for (const child of childrenOf(n)) if (budget.left > 0) children.push(read(child, budget));
  return {
    id: n.id, name: n.name, kind: n.type === 'TEXT' ? 'text' : n.type === 'GROUP' ? 'group' : isFrame(n) ? 'frame' : 'shape',
    x: at.x, y: at.y, width: n.width, height: n.height, rotated: 'rotation' in n && Math.abs(n.rotation) > 0.01,
    layout: flex === 'HORIZONTAL' ? 'row' : flex === 'VERTICAL' ? 'column' : 'none',
    widthMode: sizing(n, true), heightMode: sizing(n, false), free: !flows(n),
    pinX: pins ? PIN[pins.horizontal] : 'start', pinY: pins ? PIN[pins.vertical] : 'start',
    props, ...(ranges ? { ranges } : {}), ...(Object.keys(bound).length ? { bound } : {}), ...(stroke ? { stroke } : {}),
    children,
  };
}

async function copy(node: SceneNode, name: string, x: number, y: number, keepInstances: boolean): Promise<Copy> {
  const clone = (node as FrameNode).clone() as SceneNode; // a main component gives an instance
  try {
    return await prepare(clone, node, name, x, y, keepInstances);
  } catch (error) {
    if (!clone.removed) clone.remove();
    throw error;
  }
}

async function prepare(clone: SceneNode, node: SceneNode, name: string, x: number, y: number, keepInstances: boolean): Promise<Copy> {
  const detachAll = (n: SceneNode): SceneNode => {
    const own = n.type === 'INSTANCE' ? n.detachInstance() : n;
    for (const child of [...childrenOf(own)]) detachAll(child);
    return own;
  };
  const root = keepInstances ? (clone.type === 'INSTANCE' ? clone.detachInstance() : clone) : detachAll(clone);
  const parent = parentOf(node);
  if (parent && 'appendChild' in parent && parentOf(root)?.id !== parent.id) parent.appendChild(root);
  root.name = name;

  const nodes = new Map<string, SceneNode>();
  const linked = new Set<string>();
  const missingFonts: string[] = [];
  const fonts = new Map<string, FontName>();
  const visit = (n: SceneNode) => {
    nodes.set(n.id, n);
    if (n.type === 'INSTANCE') return void linked.add(n.id);
    if (n.type === 'TEXT') {
      if (n.hasMissingFont) missingFonts.push(n.name);
      else for (const s of n.textStyles) fonts.set(JSON.stringify(s.textStyle.fontName), s.textStyle.fontName);
    }
    childrenOf(n).forEach(visit);
  };
  visit(root);
  await Promise.all([...fonts.values()].map((f) => mg.loadFontAsync(f)));
  const get = (id: string) => nodes.get(id)!;
  const move = (n: SceneNode, from: SceneNode | null, left: number, top: number) => {
    // By the difference, so it does not matter what a position inside a group is measured from.
    const now = positionIn(n, from);
    const box = n as unknown as { x: number; y: number };
    box.x += left - now.x;
    box.y += top - now.y;
  };
  move(root, frameOf(root), x, y);

  const setSizing = (n: Frame, horizontal: boolean, value: 'FIXED' | 'AUTO') => {
    if (n.flexMode === 'NONE') return;
    if ((n.flexMode === 'HORIZONTAL') === horizontal) n.mainAxisSizingMode = value;
    else n.crossAxisSizingMode = value;
  };
  return {
    groupsAreTransparent: true,
    rootId: root.id,
    linked,
    missingFonts,
    read: () => read(root, { left: Infinity }),
    setProps(id, props, ranges) {
      const n = get(id);
      const bag = n as unknown as Bag;
      if (n.type === 'TEXT') {
        if (n.hasMissingFont) return;
        const length = n.characters.length;
        for (const r of ranges ?? (length ? [{ start: 0, end: length, props }] : [])) {
          if (r.props.fontSize !== undefined) n.setRangeFontSize(r.start, r.end, Math.max(1, r.props.fontSize));
          if (r.props.lineHeight !== undefined) n.setRangeLineHeight(r.start, r.end, { unit: 'PIXELS', value: r.props.lineHeight });
          if (r.props.letterSpacing !== undefined) n.setRangeLetterSpacing(r.start, r.end, { unit: 'PIXELS', value: r.props.letterSpacing });
        }
        if (props.paragraphSpacing !== undefined) n.paragraphSpacing = props.paragraphSpacing;
        return;
      }
      for (const [prop, value] of Object.entries(props) as [Prop, number][]) {
        const field = FIELD[prop];
        const style = STYLE[prop];
        if (!field) continue;
        if (style && bag[style]) bag[style] = ''; // a linked value would come back
        bag[field] = value;
      }
    },
    resize(id, width, height) {
      const n = get(id);
      if (!('resize' in n)) return;
      if (n.type === 'TEXT' && n.hasMissingFont) return;
      const before = { w: n.width, h: n.height, mw: sizing(n, true), mh: sizing(n, false), auto: n.type === 'TEXT' ? n.textAutoResize : null };
      n.resize(Math.max(0.01, width), n.type === 'LINE' ? 0 : Math.max(0.01, height));
      if (n.type === 'TEXT') { if (before.auto && n.textAutoResize !== before.auto) n.textAutoResize = before.auto; return; }
      if (!isFrame(n)) return;
      if (before.mw === 'hug' && Math.abs(before.w - width) <= 0.001) setSizing(n, true, 'AUTO');
      if (before.mh === 'hug' && Math.abs(before.h - height) <= 0.001) setSizing(n, false, 'AUTO');
    },
    resizeRoot(id, width, height, hugHeight) {
      const n = get(id);
      if (!isFrame(n)) return;
      setSizing(n, true, 'FIXED');
      if (!hugHeight) setSizing(n, false, 'FIXED');
      n.resize(width, hugHeight ? n.height : height);
      if (hugHeight) setSizing(n, false, 'AUTO');
    },
    move(id, left, top) { const n = get(id); move(n, frameOf(n), left, top); },
    scale(id, factor) { const n = get(id); if ('rescale' in n) n.rescale(factor, { scaleCenter: 'TOPLEFT' }); },
    box(id) { const n = get(id); return { ...positionIn(n, id === root.id ? null : frameOf(n)), width: n.width, height: n.height }; },
    settle() {},
    remove() { if (!root.removed) root.remove(); },
    finish() {},
  };
}

const SIZE_VARIABLES: readonly VariableType[] = ['NUMBER', 'SPACING', 'CORNER_RADIUS', 'STROKE_WIDTH'];
const single = (v: unknown): number | undefined => (isNumber(v) ? v : Array.isArray(v) && v.length && v.every((x) => x === v[0]) ? single(v[0]) : undefined);

/** Number variables, in the shape of Figma's file so the same reader understands them. */
function readTokens(): string {
  const collections = mg.variables.getCollections().filter((c) => !c.isExternal);
  const variables: Bag = {};
  for (const c of collections) {
    for (const mode of c.modes) {
      for (const v of mg.variables.getVariables({ collectionId: c.id, resolve: { modeId: mode.id } })) {
        if (!SIZE_VARIABLES.includes(v.type)) continue;
        const value = single((v.resolvedValues?.[mode.id] as { value?: unknown } | undefined)?.value) ?? single(v.modes[mode.id]);
        if (value === undefined) continue;
        const scope = v.type === 'CORNER_RADIUS' ? ['CORNER_RADIUS'] : v.type === 'STROKE_WIDTH' ? ['STROKE_FLOAT'] : v.type === 'SPACING' ? ['GAP'] : ['ALL_SCOPES'];
        const entry = (variables[v.id] ??= { id: v.id, name: v.name, resolvedType: 'FLOAT', scopes: scope, variableCollectionId: c.id, valuesByMode: {} }) as { valuesByMode: Bag };
        entry.valuesByMode[mode.id] = value;
      }
    }
  }
  return JSON.stringify({
    variables,
    variableCollections: Object.fromEntries(collections.map((c) => [c.id, { id: c.id, name: c.name, modes: c.modes.map((m) => ({ modeId: m.id, name: m.name })), defaultModeId: c.modes[0]?.id }])),
  });
}

async function writeTokens(table: TokenTable): Promise<string[]> {
  const used: string[] = [];
  const open = async (name: string): Promise<{ collection: Collection; isNew: boolean }> => {
    used.push(name);
    const found = mg.variables.getCollections().find((c) => c.name === name && !c.isExternal);
    const collection = found ?? await mg.variables.createCollection(name);
    if (!collection) throw new Error(`MasterGo did not create the collection "${name}"`);
    return { collection, isNew: !found };
  };
  const fill = async (collectionId: string, modeId: string, column: number) => {
    const present = mg.variables.getVariables({ collectionId });
    for (const token of table.tokens) {
      const value = token.values[column]!;
      const variable = present.find((v) => v.name === token.name) ?? await mg.variables.createVariable({ name: token.name, type: 'NUMBER', value, collectionId });
      if (!variable) throw new Error(`MasterGo did not create the variable "${token.name}"`);
      await mg.variables.setVariableValue({ id: variable.id, value, modeId });
    }
  };
  const main = await open(table.name);
  for (const [i, screen] of table.screens.entries()) {
    const modes = mg.variables.getModes(main.collection.id);
    let mode: CollectionMode | null | undefined = modes.find((m) => m.name === screen);
    if (!mode && i === 0 && main.isNew && modes[0]) {
      mg.variables.renameMode(main.collection.id, modes[0].id, screen);
      mode = modes[0];
    }
    mode ??= await mg.variables.addMode(main.collection.id, screen).catch(() => null);
    if (mode) await fill(main.collection.id, mode.id, i);
    else {
      // The plan of the file limits the modes: one collection per screen instead.
      const own = (await open(`${table.name} · ${screen}`)).collection;
      await fill(own.id, mg.variables.getModes(own.id)[0]!.id, i);
    }
  }
  mg.commitUndo();
  return used;
}

const SETTINGS = `settings-${mg.document.id}`;
let saved: string | null = null;
const host: Host<SceneNode> = {
  capabilities: { host: 'mastergo', preview: true, keepInstances: true, writeTokens: 'variables' },
  post(message) {
    mg.ui.postMessage(message, '*');
    if (message.type === 'init') mg.ui.postMessage({ type: 'theme', theme: mg.themeColor }, '*');
  },
  // Neither the document nor its pages can hold data here, so the settings stay with the person, by file.
  loadSettings: () => saved,
  saveSettings: (json) => { saved = json; void mg.clientStorage.setAsync(SETTINGS, json); },
  selection: () => mg.document.currentPage.selection,
  screenOf(node) {
    let screen: SceneNode | null = null;
    for (let n: SceneNode | PageNode | null = node; n && n.type !== 'PAGE'; n = parentOf(n as SceneNode)) {
      if (n.type === 'SECTION' || n.type === 'COMPONENT_SET') break;
      if (isFrame(n)) screen = n;
    }
    return screen;
  },
  describe(n) { const p = positionIn(n, frameOf(n)); return { id: n.id, name: n.name, ...p, width: n.width, height: n.height }; },
  beside: (n) => ((parentOf(n) as { children?: readonly SceneNode[] } | null)?.children ?? []).map((s) => ({ ...positionIn(s, frameOf(s)), width: s.width, height: s.height })),
  read,
  copy,
  done(ids) {
    const made = ids.map((id) => mg.getNodeById(id)).filter((n): n is SceneNode => !!n);
    if (made.length) mg.viewport.scrollAndZoomIntoView(made);
    mg.commitUndo();
  },
  readTokens,
  writeTokens,
  resize: (width, height) => mg.ui.resize(width, height),
};

const link = connect(host);
mg.showUI(__html__, { width: 380, height: 640 });
const loaded = mg.clientStorage.getAsync(SETTINGS).then((v: unknown) => { if (typeof v === 'string') saved ??= v; }, () => {});
mg.ui.onmessage = (message: ToHost) => void loaded.then(() => link.receive(message));
mg.on('themechange', () => mg.ui.postMessage({ type: 'theme', theme: mg.themeColor }, '*'));
mg.on('selectionchange', () => void link.selectionChanged());
