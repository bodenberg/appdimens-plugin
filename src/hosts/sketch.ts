/**
 * Sketch. The plugin runs on the Mac side and its window is a web view. Selection changes arrive as separate runs of this
 * same file, so everything they need is read again from Sketch.
 */
import sketch from 'sketch';
import type { Artboard, Document, Group, Layer, Page, Style, SymbolInstance, Text } from 'sketch/dom';
import BrowserWindow from 'sketch-module-web-view';
import { isWebviewPresent, sendToWebview } from 'sketch-module-web-view/remote';
import { connect, scaleTree, type Copy, type Host } from './common';
import type { DesignNode, Pin, Prop, Props, Sizing, ToHost, ToUi } from '../core/model';

const WINDOW = 'com.appdimens.plugin.window';
const SETTINGS = 'appdimens-settings';
const PIN: Record<string, Pin> = { None: 'start', Min: 'start', Max: 'end', Both: 'stretch' };
const SIZING: Record<string, Sizing> = { Fixed: 'fixed', Relative: 'fixed', Fit: 'hug', Fill: 'fill' };
const PADDING = { padTop: 'top', padRight: 'right', padBottom: 'bottom', padLeft: 'left' } as const;
const BETWEEN = 3;

const isGroup = (l: Layer | Document | null): l is Group => !!l && ['Group', 'Artboard', 'SymbolMaster', 'Page'].includes(l.type);
/** A frame: an old artboard, a symbol's source or a group that behaves as one. */
const isFrame = (l: Layer | Document | null): l is Group => isGroup(l) && l.type !== 'Page' && (l.type !== 'Group' || l.isFrame || l.isGraphicFrame);
const isText = (l: Layer): l is Text => l.type === 'Text';
const styleOf = (l: Layer): Style | undefined => (l as unknown as { style?: Style }).style;
const stackOf = (l: Layer | Document | null) => (isFrame(l) ? l.stackLayout : null);
const flows = (l: Layer) => !!stackOf(l.parent) && !l.ignoresStackLayout;

function paddingOf(value: unknown): { top: number; right: number; bottom: number; left: number } {
  if (typeof value === 'number') return { top: value, right: value, bottom: value, left: value };
  const p = (value ?? {}) as Partial<Record<'top' | 'right' | 'bottom' | 'left' | 'vertical' | 'horizontal', number>>;
  return { top: p.top ?? p.vertical ?? 0, right: p.right ?? p.horizontal ?? 0, bottom: p.bottom ?? p.vertical ?? 0, left: p.left ?? p.horizontal ?? 0 };
}

function radiiOf(l: Layer): number[] | null {
  const radii = styleOf(l)?.corners?.radii;
  if (typeof radii === 'number') return [radii, radii, radii, radii];
  if (!radii || !radii.length) return null;
  return radii.length === 4 ? [...radii] : [radii[0]!, radii[0]!, radii[0]!, radii[0]!];
}

function propsOf(l: Layer): Props {
  const props: Props = {};
  const stack = stackOf(l);
  if (stack) {
    if (stack.justifyContent !== BETWEEN) props.gap = stack.gap;
    if (stack.wraps) props.crossGap = stack.crossAxisGap;
    const p = paddingOf(stack.padding);
    for (const [prop, side] of Object.entries(PADDING) as [Prop, 'top'][]) props[prop] = p[side];
  }
  if (isFrame(l) || l.type === 'ShapePath' || l.type === 'Image') {
    const r = radiiOf(l);
    if (r) [props.radiusTL, props.radiusTR, props.radiusBR, props.radiusBL] = r;
  }
  if (isText(l)) {
    const s = l.style as Style;
    props.fontSize = s.fontSize;
    if (s.lineHeight) props.lineHeight = s.lineHeight;
    if (s.kerning) props.letterSpacing = s.kerning;
    if (s.paragraphSpacing) props.paragraphSpacing = s.paragraphSpacing;
  }
  return props;
}

function sizing(l: Layer, horizontal: boolean): Sizing {
  const value = horizontal ? l.horizontalSizing : l.verticalSizing;
  if (isText(l)) {
    if (!l.fixedWidth) return 'hug';
    if (!horizontal && value !== 'Fill' && value !== 'Fixed') return 'hug';
  }
  if (value === 'Fill' && !flows(l)) return 'fixed'; // outside a stack, "fill" is a layer pinned to both sides
  return SIZING[value] ?? 'fixed';
}
function pin(l: Layer, horizontal: boolean): Pin {
  const size = horizontal ? l.horizontalSizing : l.verticalSizing;
  if (!flows(l) && size === 'Fill') return 'stretch';
  if (size === 'Relative') return 'scale';
  return PIN[horizontal ? l.horizontalPins : l.verticalPins] ?? 'start';
}

function read(l: Layer, budget: { left: number }): DesignNode {
  budget.left--;
  const stack = stackOf(l);
  const style = styleOf(l);
  const border = style?.borders?.find((b) => b.enabled)?.thickness;
  const shared = isText(l) ? l.sharedStyle?.name : undefined;
  const { x, y, width, height } = l.frame;
  const children: DesignNode[] = [];
  if (isGroup(l)) for (const child of l.layers) if (budget.left > 0) children.push(read(child, budget));
  return {
    id: l.id, name: l.name, kind: isFrame(l) ? 'frame' : isGroup(l) ? 'group' : isText(l) ? 'text' : 'shape',
    x, y, width, height, rotated: Math.abs(l.transform?.rotation ?? 0) > 0.01,
    layout: !stack ? 'none' : stack.direction === 0 ? 'row' : 'column',
    widthMode: sizing(l, true), heightMode: sizing(l, false), free: !flows(l), pinX: pin(l, true), pinY: pin(l, false),
    props: propsOf(l), ...(shared ? { bound: { fontSize: shared } } : {}), ...(border ? { stroke: border } : {}),
    children,
  };
}

function copy(node: Layer, name: string, x: number, y: number): Copy {
  let root = node.duplicate() as Group;
  // The source of a symbol would become a second symbol; a preview only needs the frame.
  if (root.type === 'SymbolMaster') root = (root as unknown as { toArtboard(): Artboard }).toArtboard();
  const layers = new Map<string, Layer>();
  const visit = (l: Layer) => {
    const own = l.type === 'SymbolInstance' ? (l as unknown as SymbolInstance).detach({ recursively: true }) ?? l : l;
    layers.set(own.id, own);
    if (isGroup(own)) [...own.layers].forEach(visit);
  };
  try {
    visit(root);
    root.name = name;
    root.frame.x = x;
    root.frame.y = y;
  } catch (error) {
    root.remove();
    throw error;
  }
  const get = (id: string): Layer => layers.get(id)!;
  /** A group is as large as what is inside; from the inside out, once that has moved. */
  const fitGroups = (l: Layer) => {
    if (!isGroup(l)) return;
    l.layers.forEach(fitGroups);
    if (l.type === 'Group' && !l.isFrame && !l.isGraphicFrame) l.adjustToFit();
  };
  let changed = false;
  const result: Copy = {
    groupsAreTransparent: false,
    rootId: root.id,
    linked: new Set(),
    missingFonts: [],
    read() { if (changed) fitGroups(root); return read(root, { left: Infinity }); },
    setProps(id, props) {
      changed = true;
      const l = get(id);
      const style = styleOf(l);
      if (isText(l) && style) {
        if (props.fontSize !== undefined) style.fontSize = Math.max(1, props.fontSize);
        if (props.lineHeight !== undefined) style.lineHeight = props.lineHeight;
        if (props.letterSpacing !== undefined) style.kerning = props.letterSpacing;
        if (props.paragraphSpacing !== undefined) style.paragraphSpacing = props.paragraphSpacing;
        return;
      }
      const stack = stackOf(l);
      if (stack) {
        if (props.gap !== undefined) stack.gap = props.gap;
        if (props.crossGap !== undefined) stack.crossAxisGap = props.crossGap;
        if (props.padTop !== undefined) stack.padding = { top: props.padTop, right: props.padRight ?? 0, bottom: props.padBottom ?? 0, left: props.padLeft ?? 0 } as typeof stack.padding;
      }
      if (style && props.radiusTL !== undefined) {
        const r = [props.radiusTL, props.radiusTR ?? 0, props.radiusBR ?? 0, props.radiusBL ?? 0];
        if (r.some((v) => v > 0)) style.corners.radii = r.every((v) => v === r[0]) ? r[0]! : r;
      }
    },
    resize(id, width, height) {
      const l = get(id);
      l.frame.width = Math.max(0.01, width);
      l.frame.height = Math.max(0.01, height);
    },
    resizeRoot(id, width, height, hugHeight) {
      const l = get(id);
      l.horizontalSizing = 'Fixed';
      if (!hugHeight) l.verticalSizing = 'Fixed';
      l.frame.width = width;
      if (!hugHeight) l.frame.height = height;
    },
    move(id, left, top) {
      const l = get(id);
      l.frame.x = left;
      l.frame.y = top;
    },
    async scale(_, factor) { await scaleTree(result, read(root, { left: Infinity }), factor); },
    box(id) {
      const { x: left, y: top, width, height } = get(id).frame;
      return { x: left, y: top, width, height };
    },
    settle(id) {
      const l = get(id);
      if (isText(l) && sizing(l, false) === 'hug') l.adjustToFit();
      stackOf(l)?.apply();
    },
    remove() { root.remove(); },
    finish() {},
  };
  return result;
}

const current = (): Document | undefined => sketch.getSelectedDocument();
/** JSON is valid inside a script except for these two line ends in older web views. */
const literal = (message: ToUi) => JSON.stringify(message).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const post = (message: ToUi) => sendToWebview(WINDOW, `window.appdimens && window.appdimens(${literal(message)})`);

const host: Host<Layer> = {
  capabilities: { host: 'sketch', preview: true, keepInstances: false, writeTokens: null },
  post,
  loadSettings() {
    const doc = current();
    const value = doc && sketch.Settings.documentSettingForKey<unknown>(doc, SETTINGS);
    return typeof value === 'string' ? value : null;
  },
  saveSettings(json) {
    const doc = current();
    if (doc) sketch.Settings.setDocumentSettingForKey(doc, SETTINGS, json);
  },
  selection: () => current()?.selectedLayers.layers ?? [],
  screenOf(node) {
    let screen: Layer | null = null;
    for (let l: Layer | Document | null = node; l && l.type !== 'Page' && l.type !== 'Document'; l = (l as Layer).parent) if (isFrame(l)) screen = l;
    return screen;
  },
  describe(l) { const { x, y, width, height } = l.frame; return { id: l.id, name: l.name, x, y, width, height }; },
  beside: (l) => (isGroup(l.parent) ? l.parent.layers : []).map(({ frame: { x, y, width, height } }) => ({ x, y, width, height })),
  read,
  copy,
  done(ids) {
    const doc = current();
    if (!doc) return;
    const made = (doc.selectedPage as Page).layers.filter((l) => ids.includes(l.id));
    if (!made.length) return;
    doc.centerOnLayer(made[0]!);
  },
  /** Sketch has no number variables; its text styles are the only sizes with a name. */
  readTokens() {
    const text: Record<string, unknown> = {};
    for (const s of current()?.sharedTextStyles ?? []) text[s.name] = { $type: 'dimension', $value: `${s.style.fontSize}px` };
    return JSON.stringify({ text });
  },
};
const link = connect(host);

export function onRun(): void {
  if (isWebviewPresent(WINDOW)) {
    BrowserWindow.fromId(WINDOW).show();
    return;
  }
  // Its typings leave out that both are event emitters.
  type Emitter = { on(name: string, run: (data: string) => void): void };
  const win = new BrowserWindow({
    identifier: WINDOW, title: 'AppDimens', width: 380, height: 640, minWidth: 320, minHeight: 420,
    show: false, alwaysOnTop: true, remembersWindowFrame: true, maximizable: false, minimizable: false,
  });
  (win as unknown as Emitter).on('ready-to-show', () => win.show());
  (win.webContents as unknown as Emitter).on('appdimens', (json) => void link.receive(JSON.parse(json) as ToHost));
  win.loadURL('ui.html');
}

export function onSelectionChanged(): void {
  if (isWebviewPresent(WINDOW)) void link.selectionChanged();
}
