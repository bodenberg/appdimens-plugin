/**
 * Figma, and Pixso, whose plugin API has the same shape under another global. The build sets HOST, and `api` is the only
 * place that knows which one is running.
 */
import { connect, readSettings, type Copy, type Host } from './common';
import { tokenFor, themeFile, PLATFORMS } from '../core/code';
import { rowsOf, scaleOf } from '../core/inspect';
import { baseOf } from '../core/screens';
import { DEFAULT_SETTINGS, type DesignNode, type Pin, type Prop, type Props, type Sizing, type TextRange, type TokenTable, type ToHost } from '../core/model';

declare const HOST: 'figma' | 'pixso';
declare const pixso: PluginAPI;
const api: PluginAPI = HOST === 'pixso' ? pixso : figma;

const PIN: Record<ConstraintType, Pin> = { MIN: 'start', MAX: 'end', CENTER: 'center', STRETCH: 'stretch', SCALE: 'scale' };
const FIELD = {
  gap: 'itemSpacing', crossGap: 'counterAxisSpacing', padTop: 'paddingTop', padRight: 'paddingRight', padBottom: 'paddingBottom', padLeft: 'paddingLeft',
  // Only Penpot has margins.
  marTop: '', marRight: '', marBottom: '', marLeft: '',
  radiusTL: 'topLeftRadius', radiusTR: 'topRightRadius', radiusBR: 'bottomRightRadius', radiusBL: 'bottomLeftRadius',
  minWidth: 'minWidth', maxWidth: 'maxWidth', minHeight: 'minHeight', maxHeight: 'maxHeight',
  fontSize: 'fontSize', lineHeight: 'lineHeight', letterSpacing: 'letterSpacing', paragraphSpacing: 'paragraphSpacing',
} as const satisfies Record<Prop, string>;

type Frame = FrameNode | ComponentNode | ComponentSetNode | InstanceNode;
type Container = Frame | GroupNode;
const isFrame = (n: BaseNode): n is Frame => n.type === 'FRAME' || n.type === 'COMPONENT' || n.type === 'COMPONENT_SET' || n.type === 'INSTANCE';
const isContainer = (n: BaseNode): n is Container => isFrame(n) || n.type === 'GROUP';
const layoutOf = (n: BaseNode | null): 'NONE' | 'HORIZONTAL' | 'VERTICAL' | 'GRID' => (n && isFrame(n) ? n.layoutMode : 'NONE');
const isNumber = (v: unknown): v is number => typeof v === 'number';

function sizing(node: SceneNode, side: 'Horizontal' | 'Vertical'): Sizing {
  if (node.type === 'TEXT') {
    if (node.textAutoResize === 'WIDTH_AND_HEIGHT' || (node.textAutoResize === 'HEIGHT' && side === 'Vertical')) return 'hug';
  }
  const value = 'layoutSizingHorizontal' in node ? node[`layoutSizing${side}`] : 'FIXED';
  return value === 'FILL' ? 'fill' : value === 'HUG' ? 'hug' : 'fixed';
}

function textProps(size: number, line: LineHeight, letter: LetterSpacing): Props {
  // Percentages and "auto" already follow the font size.
  return {
    fontSize: size,
    ...(line.unit === 'PIXELS' ? { lineHeight: line.value } : {}),
    ...(letter.unit === 'PIXELS' && letter.value !== 0 ? { letterSpacing: letter.value } : {}),
  };
}

const segmentsOf = (node: TextNode) => node.getStyledTextSegments(['fontName', 'fontSize', 'lineHeight', 'letterSpacing']);

function propsOf(node: SceneNode): { props: Props; ranges?: TextRange[]; tracks?: number[] } {
  const props: Props = {};
  const put = (prop: Prop, value: unknown) => { if (isNumber(value)) props[prop] = value; };
  let tracks: number[] | undefined;
  if (isFrame(node) && node.layoutMode !== 'NONE') {
    if (node.layoutMode === 'GRID') {
      put('gap', node.gridRowGap);
      put('crossGap', node.gridColumnGap);
      const size = (t: GridTrackSize) => (t.type === 'FIXED' ? t.value ?? 0 : 0);
      tracks = [...node.gridRowSizes.map(size), ...node.gridColumnSizes.map(size)];
    } else {
      if (node.primaryAxisAlignItems !== 'SPACE_BETWEEN') put('gap', node.itemSpacing);
      if (node.layoutWrap === 'WRAP' && node.counterAxisAlignContent !== 'SPACE_BETWEEN') put('crossGap', node.counterAxisSpacing);
    }
    for (const p of ['padTop', 'padRight', 'padBottom', 'padLeft'] as const) put(p, node[FIELD[p]]);
  }
  if ('topLeftRadius' in node) for (const p of ['radiusTL', 'radiusTR', 'radiusBR', 'radiusBL'] as const) put(p, node[FIELD[p]]);
  else if ('cornerRadius' in node && isNumber(node.cornerRadius)) props.radiusTL = props.radiusTR = props.radiusBR = props.radiusBL = node.cornerRadius;
  if ('minWidth' in node) for (const p of ['minWidth', 'maxWidth', 'minHeight', 'maxHeight'] as const) put(p, node[FIELD[p]]);
  if (node.type !== 'TEXT') return { props, ...(tracks ? { tracks } : {}) };
  if (isNumber(node.paragraphSpacing) && node.paragraphSpacing) props.paragraphSpacing = node.paragraphSpacing;
  const segments = segmentsOf(node).map((s) => ({ start: s.start, end: s.end, props: textProps(s.fontSize, s.lineHeight, s.letterSpacing) }));
  const first = segments[0];
  if (!first) {
    // An empty text still has a size.
    if (isNumber(node.fontSize) && node.lineHeight !== api.mixed && node.letterSpacing !== api.mixed) Object.assign(props, textProps(node.fontSize, node.lineHeight, node.letterSpacing));
    return { props };
  }
  if (segments.every((s) => JSON.stringify(s.props) === JSON.stringify(first.props))) return { props: { ...props, ...first.props } };
  return { props, ranges: segments };
}

/** Names of the variables and text styles behind the numbers. */
async function boundOf(node: SceneNode): Promise<DesignNode['bound']> {
  const out: Partial<Record<Prop, string>> = {};
  const bound = (node.boundVariables ?? {}) as Record<string, VariableAlias | VariableAlias[] | undefined>;
  for (const [prop, field] of Object.entries(FIELD) as [Prop, string][]) {
    const alias = field ? bound[field] : undefined;
    const id = (Array.isArray(alias) ? alias[0] : alias)?.id;
    const variable = id ? await api.variables.getVariableByIdAsync(id) : null;
    if (variable) out[prop] = variable.name;
  }
  if (node.type === 'TEXT' && !out.fontSize && typeof node.textStyleId === 'string' && node.textStyleId) {
    // Pixso only has the synchronous form.
    const style = api.getStyleByIdAsync ? await api.getStyleByIdAsync(node.textStyleId) : api.getStyleById(node.textStyleId);
    if (style) out.fontSize = style.name;
  }
  return Object.keys(out).length ? out : undefined;
}

async function read(node: SceneNode, budget: { left: number }, names = true): Promise<DesignNode> {
  budget.left--;
  const parent = node.parent;
  const inGroup = parent?.type === 'GROUP';
  const flows = layoutOf(parent) !== 'NONE' && !('layoutPositioning' in node && node.layoutPositioning === 'ABSOLUTE');
  const { props, ranges, tracks } = propsOf(node);
  const layout = layoutOf(node);
  const pins = 'constraints' in node ? node.constraints : null;
  const stroke = 'strokes' in node && node.strokes.length && isNumber(node.strokeWeight) ? node.strokeWeight : 0;
  const bound = names ? await boundOf(node) : undefined;
  const children: DesignNode[] = [];
  if (isContainer(node)) for (const child of node.children) if (budget.left > 0) children.push(await read(child, budget, names));
  return {
    id: node.id, name: node.name,
    kind: node.type === 'TEXT' ? 'text' : node.type === 'GROUP' ? 'group' : isFrame(node) ? 'frame' : 'shape',
    x: node.x - (inGroup ? parent.x : 0), y: node.y - (inGroup ? parent.y : 0), width: node.width, height: node.height,
    rotated: 'rotation' in node && Math.abs(node.rotation) > 0.01,
    layout: layout === 'HORIZONTAL' ? 'row' : layout === 'VERTICAL' ? 'column' : layout === 'GRID' ? 'grid' : 'none',
    widthMode: sizing(node, 'Horizontal'), heightMode: sizing(node, 'Vertical'),
    free: !flows, pinX: pins ? PIN[pins.horizontal] : 'start', pinY: pins ? PIN[pins.vertical] : 'start',
    props, ...(ranges ? { ranges } : {}), ...(tracks ? { tracks } : {}), ...(bound ? { bound } : {}), ...(stroke ? { stroke } : {}),
    children,
  };
}

/** Detaches every component copy inside, the outermost first: detaching one also detaches those around it. */
function detachAll(node: SceneNode): SceneNode {
  const own = node.type === 'INSTANCE' ? node.detachInstance() : node;
  if (isContainer(own)) for (const child of [...own.children]) detachAll(child);
  return own;
}

async function copy(node: SceneNode, name: string, x: number, y: number, keepInstances: boolean): Promise<Copy> {
  // Cloning a main component would create a second component.
  const clone: SceneNode | null = node.type === 'COMPONENT' ? node.createInstance() : node.clone();
  if (!clone) throw new Error(`"${node.name}" cannot be copied`); // Pixso answers null
  try {
    return await prepare(clone, node, name, x, y, keepInstances);
  } catch (error) {
    if (!clone.removed) clone.remove();
    throw error;
  }
}

async function prepare(clone: SceneNode, node: SceneNode, name: string, x: number, y: number, keepInstances: boolean): Promise<Copy> {
  let root = clone.type === 'INSTANCE' ? clone.detachInstance() : clone;
  const parent = node.parent;
  if (parent && 'appendChild' in parent && root.parent !== parent) (parent as ChildrenMixin).appendChild(root);
  if (!keepInstances) root = detachAll(root) as typeof root;
  root.name = name;
  root.x = x;
  root.y = y;

  const nodes = new Map<string, SceneNode>();
  const linked = new Set<string>();
  const missingFonts: string[] = [];
  const fonts = new Map<string, FontName>();
  const visit = (n: SceneNode) => {
    nodes.set(n.id, n);
    if (n.type === 'INSTANCE') return void linked.add(n.id);
    if (n.type === 'TEXT') {
      const names = n.characters.length ? n.getRangeAllFontNames(0, n.characters.length) : n.fontName === api.mixed ? [] : [n.fontName];
      if (n.hasMissingFont) missingFonts.push(n.name);
      else for (const f of names) fonts.set(`${f.family}/${f.style}`, f);
    }
    if (isContainer(n)) n.children.forEach(visit);
  };
  visit(root);
  await Promise.all([...fonts.values()].map((f) => api.loadFontAsync(f)));
  const get = (id: string): SceneNode => nodes.get(id)!;

  const setText = (n: TextNode, props: Props, ranges?: TextRange[]) => {
    if (n.hasMissingFont) return;
    const bound = (n.boundVariables ?? {}) as Record<string, unknown>;
    for (const field of ['fontSize', 'lineHeight', 'letterSpacing', 'paragraphSpacing'] as const) if (bound[field]) n.setBoundVariable(field, null);
    if (props.paragraphSpacing !== undefined) n.paragraphSpacing = props.paragraphSpacing;
    const length = n.characters.length;
    for (const r of ranges ?? (length ? [{ start: 0, end: length, props }] : [])) {
      if (r.props.fontSize !== undefined) n.setRangeFontSize(r.start, r.end, Math.max(1, r.props.fontSize));
      if (r.props.lineHeight !== undefined) n.setRangeLineHeight(r.start, r.end, { unit: 'PIXELS', value: r.props.lineHeight });
      if (r.props.letterSpacing !== undefined) n.setRangeLetterSpacing(r.start, r.end, { unit: 'PIXELS', value: r.props.letterSpacing });
    }
    if (!length && props.fontSize !== undefined) n.fontSize = Math.max(1, props.fontSize);
  };

  return {
    groupsAreTransparent: true,
    rootId: root.id,
    linked,
    missingFonts,
    read: () => read(root, { left: Infinity }, false),
    setProps(id, props, ranges, tracks) {
      const n = get(id);
      if (n.type === 'TEXT') return setText(n, props, ranges);
      const bound = (n.boundVariables ?? {}) as Record<string, unknown>;
      const free = (field: string) => { if (bound[field] && 'setBoundVariable' in n) n.setBoundVariable(field as VariableBindableNodeField, null); };
      const target = n as unknown as Record<string, number>;
      const { radiusTL } = props;
      if (radiusTL !== undefined && !('topLeftRadius' in n)) {
        free('cornerRadius');
        target.cornerRadius = radiusTL;
      }
      for (const [prop, value] of Object.entries(props) as [Prop, number][]) {
        let field: string = FIELD[prop];
        if (prop.startsWith('radius') && !('topLeftRadius' in n)) continue;
        if (isFrame(n) && n.layoutMode === 'GRID') field = prop === 'gap' ? 'gridRowGap' : prop === 'crossGap' ? 'gridColumnGap' : field;
        free(field);
        target[field] = value;
      }
      if (tracks && isFrame(n) && n.layoutMode === 'GRID') {
        [...n.gridRowSizes, ...n.gridColumnSizes].forEach((track, i) => { if (track.type === 'FIXED' && tracks[i]) track.value = tracks[i]!; });
      }
    },
    resize(id, width, height) {
      const n = get(id);
      if (!('resize' in n)) return;
      const modes = { Horizontal: sizing(n, 'Horizontal'), Vertical: sizing(n, 'Vertical') };
      const changes = { Horizontal: Math.abs(n.width - width) > 0.001, Vertical: Math.abs(n.height - height) > 0.001 };
      const autoResize = n.type === 'TEXT' ? n.textAutoResize : null;
      if (n.type === 'TEXT' && n.hasMissingFont) return;
      const bound = (n.boundVariables ?? {}) as Record<string, unknown>;
      if ('setBoundVariable' in n) for (const [side, field] of [['Horizontal', 'width'], ['Vertical', 'height']] as const) if (changes[side] && bound[field]) n.setBoundVariable(field, null);
      // A line has no height, and the smallest side of anything else is 0.01.
      n.resize(Math.max(0.01, width), n.type === 'LINE' ? 0 : Math.max(0.01, height));
      // Resizing makes both sides fixed; give the untouched side its behaviour back.
      if (n.type === 'TEXT') { if (autoResize && n.textAutoResize !== autoResize) n.textAutoResize = autoResize; return; }
      for (const side of ['Horizontal', 'Vertical'] as const) {
        if (!changes[side] && modes[side] !== 'fixed' && 'layoutSizingHorizontal' in n) n[`layoutSizing${side}`] = modes[side] === 'hug' ? 'HUG' : 'FILL';
      }
    },
    resizeRoot(id, width, height, hugHeight) {
      const n = get(id);
      if (!isFrame(n)) return;
      if (n.layoutMode !== 'NONE') {
        n.layoutSizingHorizontal = 'FIXED';
        if (!hugHeight) n.layoutSizingVertical = 'FIXED';
      }
      n.resize(width, hugHeight ? n.height : height);
      if (hugHeight && n.layoutMode !== 'NONE') n.layoutSizingVertical = 'HUG';
    },
    move(id, left, topEdge) {
      const n = get(id);
      n.x = left;
      n.y = topEdge;
    },
    scale(id, factor) {
      const n = get(id);
      if ('rescale' in n) n.rescale(factor);
    },
    box(id) {
      const n = get(id);
      return { x: n.x, y: n.y, width: n.width, height: n.height };
    },
    settle() {}, // Figma recalculates while the plugin runs
    remove() { if (!root.removed) root.remove(); },
    finish() {},
  };
}

const SCOPES: Record<TokenTable['tokens'][number]['kind'], VariableScope[]> = {
  space: ['GAP', 'WIDTH_HEIGHT'], radius: ['CORNER_RADIUS'], text: ['FONT_SIZE'], fixed: ['STROKE_FLOAT', 'WIDTH_HEIGHT'],
};

/** One collection with a mode per screen; one collection per screen where the plan of the file limits the modes. */
async function writeTokens(table: TokenTable): Promise<string[]> {
  const all = await api.variables.getLocalVariablesAsync('FLOAT');
  const collections = await api.variables.getLocalVariableCollectionsAsync();
  const used = new Set<string>();
  const collectionFor = (name: string) => {
    used.add(name);
    return collections.find((c) => c.name === name) ?? (() => { const c = api.variables.createVariableCollection(name); collections.push(c); return c; })();
  };
  const variable = (collection: VariableCollection, token: TokenTable['tokens'][number]) => {
    const found = all.find((v) => v.variableCollectionId === collection.id && v.name === token.name);
    if (found) return found;
    const v = api.variables.createVariable(token.name, collection, 'FLOAT');
    v.scopes = SCOPES[token.kind];
    all.push(v);
    return v;
  };
  const main = collectionFor(table.name);
  const known = new Set(table.screens);
  table.screens.forEach((screen, i) => {
    let target = main;
    let modeId = main.modes.find((m) => m.name === screen)?.modeId;
    if (!modeId) {
      // The first mode of a new collection is called "Mode 1": reuse it, but never one the person named.
      const spare = main.variableIds.length === 0 || i === 0 ? main.modes.find((m) => /^(Mode|模式) ?1$/.test(m.name) && !known.has(m.name)) : undefined;
      if (spare) {
        main.renameMode(spare.modeId, screen);
        modeId = spare.modeId;
      } else {
        try {
          modeId = main.addMode(screen);
        } catch {
          target = collectionFor(`${table.name} · ${screen}`);
          modeId = target.modes[0]!.modeId;
        }
      }
    }
    for (const token of table.tokens) variable(target, token).setValueForMode(modeId, token.values[i]!);
  });
  api.commitUndo();
  return [...used];
}

async function readTokens(): Promise<string> {
  const [variables, collections] = [await api.variables.getLocalVariablesAsync('FLOAT'), await api.variables.getLocalVariableCollectionsAsync()];
  return JSON.stringify({
    variables: Object.fromEntries(variables.map((v) => [v.id, {
      id: v.id, name: v.name, resolvedType: v.resolvedType, valuesByMode: v.valuesByMode, scopes: v.scopes, variableCollectionId: v.variableCollectionId,
    }])),
    variableCollections: Object.fromEntries(collections.map((c) => [c.id, { id: c.id, name: c.name, modes: c.modes, defaultModeId: c.defaultModeId }])),
  });
}

function screenOf(node: SceneNode): SceneNode | null {
  let screen: SceneNode | null = null;
  for (let n: BaseNode | null = node; n && n.type !== 'PAGE' && n.type !== 'DOCUMENT'; n = n.parent) {
    if (n.type === 'SECTION' || n.type === 'COMPONENT_SET') break; // they hold screens and variants, they are not one
    if (isFrame(n)) screen = n;
  }
  return screen;
}

const NAMESPACE = 'appdimens';
const editing = HOST === 'pixso' || api.editorType === 'figma';
const host: Host<SceneNode> = {
  capabilities: { host: HOST, preview: editing, keepInstances: true, writeTokens: editing ? 'variables' : null },
  post: (message) => api.ui.postMessage(message),
  loadSettings: () => api.root.getSharedPluginData(NAMESPACE, 'settings') || null,
  saveSettings(json) { if (editing) api.root.setSharedPluginData(NAMESPACE, 'settings', json); },
  selection: () => api.currentPage.selection,
  screenOf,
  describe: (n) => ({ id: n.id, name: n.name, x: n.x, y: n.y, width: n.width, height: n.height }),
  beside: (n) => ((n.parent && 'children' in n.parent ? n.parent.children : []) as readonly SceneNode[]).map(({ x, y, width, height }) => ({ x, y, width, height })),
  read,
  copy,
  done(ids) {
    const made = api.currentPage.findAll((n) => ids.includes(n.id));
    if (made.length) api.viewport.scrollAndZoomIntoView(made);
    api.commitUndo();
  },
  readTokens,
  writeTokens,
  resize: (width, height) => api.ui.resize(width, height),
};

/** Figma's Dev Mode: the code of the selected layer, in the panel Figma already has. */
async function codegen(event: CodegenEvent): Promise<CodegenResult[]> {
  const saved = readSettings(host.loadSettings()) ?? DEFAULT_SETTINGS;
  const platform = PLATFORMS.find((p) => p.id === event.language) ?? PLATFORMS[0]!;
  const settings = { ...saved, platform: platform.id };
  const screen = screenOf(event.node);
  const base = baseOf(settings, screen);
  const plain = (title: string, code: string): CodegenResult => ({ title, code, language: 'PLAINTEXT' });
  if (!base) return [plain('AppDimens', 'Select a layer inside a screen.')];
  try {
    const node = await read(event.node, { left: 400 });
    const lines = rowsOf(node, event.node === screen).filter((r) => !r.mode).map((r) => {
      const value = r.value / settings.drawnAt;
      const code = r.kind === 'fixed' ? `${value} (fixed)` : tokenFor(value, r.kind === 'text' ? 'sp' : 'dp', settings, base).code ?? `${value} (no token)`;
      return `${r.label}: ${code}${r.bound ? `  // ${r.bound}` : ''}`;
    });
    const scale = scaleOf([node], event.node === screen).map((e) => ({ ...e, value: e.value / settings.drawnAt }));
    const theme = themeFile(scale, settings, base);
    const language: CodegenResult['language'] = /Kotlin|Compose|Views/.test(platform.label) ? 'KOTLIN' : platform.id === 'apple' ? 'SWIFT' : platform.id === 'web' ? 'CSS'
      : platform.id === 'react-native' ? 'TYPESCRIPT' : platform.id === 'python' ? 'PYTHON' : platform.id === 'android-xml' ? 'HTML' : 'PLAINTEXT';
    return [
      plain(`AppDimens · ${Math.round(base.width)}×${Math.round(base.height)} · ${settings.layout}`, lines.join('\n') || 'No sizes in this layer.'),
      ...(scale.length ? [{ title: theme.file, code: theme.text, language }] : []),
    ];
  } catch (error) {
    return [plain('AppDimens', error instanceof Error ? error.message : String(error))];
  }
}

if (HOST === 'figma' && api.editorType === 'dev' && api.mode === 'codegen') {
  api.codegen.on('generate', codegen);
} else {
  const link = connect(host);
  api.showUI(__html__, { width: 380, height: 640, themeColors: true });
  api.ui.onmessage = (message: ToHost) => void link.receive(message);
  api.on('selectionchange', () => void link.selectionChanged());
}
