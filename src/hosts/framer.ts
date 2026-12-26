/**
 * Framer. The plugin and its interface are the same page, and every question to Framer is asynchronous. Framer sites already
 * answer to the window by themselves (breakpoints, percentages), so this only reads: code, sizes and text styles.
 */
import { framer, isComponentInstanceNode, isFrameNode, isTextNode, supportsBorderRadius, supportsLayout, supportsPins, supportsPosition, supportsRotation, supportsSize, supportsSizeConstraints, type AnyNode, type CanvasNode } from '@framer/plugin';
import { connect, type Host } from './common';
import type { DesignNode, Pin, Prop, Props, Sizing, ToHost, ToUi } from '../core/model';

const SETTINGS = 'settings';

/** "16px" → 16; anything that is not a plain number of pixels → undefined. */
function px(value: unknown): number | undefined {
  const m = typeof value === 'string' ? /^(-?[\d.]+)(px|rem)$/.exec(value.trim()) : null;
  return m ? Number(m[1]) * (m[2] === 'rem' ? 16 : 1) : undefined;
}
/** One, two or four values, the way CSS writes them. */
function sides(value: unknown): (number | undefined)[] {
  const v = typeof value === 'string' ? value.trim().split(/\s+/).map(px) : [];
  return v.length === 1 ? [v[0], v[0], v[0], v[0]] : v.length === 2 ? [v[0], v[1], v[0], v[1]] : v;
}

function propsOf(n: CanvasNode): { props: Props; bound?: string } {
  const props: Props = {};
  const put = (prop: Prop, value: number | undefined) => { if (value !== undefined) props[prop] = value; };
  if (supportsLayout(n) && n.layout) {
    const [first, second] = typeof n.gap === 'string' ? n.gap.split(/\s+/).map(px) : [];
    if (n.stackDistribution !== 'space-between') put('gap', first);
    if (second !== undefined || n.layout === 'grid' || n.stackWrapEnabled) put('crossGap', second ?? first);
    const [top, right, bottom, left] = sides(n.padding);
    put('padTop', top); put('padRight', right); put('padBottom', bottom); put('padLeft', left);
  }
  if (supportsBorderRadius(n)) {
    const [tl, tr, br, bl] = sides(n.borderRadius);
    put('radiusTL', tl); put('radiusTR', tr); put('radiusBR', br); put('radiusBL', bl);
  }
  if (supportsSizeConstraints(n)) {
    put('minWidth', px(n.minWidth)); put('maxWidth', px(n.maxWidth)); put('minHeight', px(n.minHeight)); put('maxHeight', px(n.maxHeight));
  }
  const style = isTextNode(n) ? n.inlineTextStyle : null;
  if (style) {
    put('fontSize', px(style.fontSize));
    put('lineHeight', px(style.lineHeight));
    put('letterSpacing', px(style.letterSpacing));
    if (style.paragraphSpacing) props.paragraphSpacing = style.paragraphSpacing;
  }
  return { props, ...(style ? { bound: style.path } : {}) };
}

const sizing = (value: string | null | undefined): Sizing => (value === 'fit-content' ? 'hug' : value && /(%|fr|vh)$/.test(value) ? 'fill' : 'fixed');
const pinOf = (start: unknown, end: unknown, center: unknown): Pin => (start && end ? 'stretch' : end ? 'end' : start ? 'start' : center ? 'center' : 'start');

async function read(n: CanvasNode, budget: { left: number }, parent: { x: number; y: number } | null = null): Promise<DesignNode> {
  budget.left--;
  const rect = (await framer.getRect(n.id)) ?? { x: 0, y: 0, width: 0, height: 0 };
  const { props, bound } = propsOf(n);
  const children: DesignNode[] = [];
  // What is inside a component belongs to the component.
  if (!isComponentInstanceNode(n) && !isTextNode(n)) for (const child of await framer.getChildren(n.id)) if (budget.left > 0) children.push(await read(child, budget, rect));
  const pins = supportsPins(n) ? n : null;
  const layout = supportsLayout(n) ? n.layout : null;
  return {
    id: n.id, name: ('name' in n && n.name) || (isTextNode(n) ? 'Text' : 'Layer'),
    kind: isFrameNode(n) ? 'frame' : isTextNode(n) ? 'text' : 'shape',
    x: rect.x - (parent?.x ?? 0), y: rect.y - (parent?.y ?? 0), width: rect.width, height: rect.height,
    rotated: supportsRotation(n) && Math.abs(n.rotation ?? 0) > 0.01,
    layout: layout === 'grid' ? 'grid' : layout === 'stack' && supportsLayout(n) ? (n.stackDirection === 'horizontal' ? 'row' : 'column') : 'none',
    widthMode: supportsSize(n) ? sizing(n.width) : 'fixed', heightMode: supportsSize(n) ? sizing(n.height) : 'fixed',
    free: !supportsPosition(n) || n.position !== 'relative',
    pinX: pins ? pinOf(pins.left, pins.right, pins.centerX) : 'start', pinY: pins ? pinOf(pins.top, pins.bottom, pins.centerY) : 'start',
    props, ...(bound && props.fontSize !== undefined ? { bound: { fontSize: bound } } : {}),
    children,
  };
}

let selection: readonly CanvasNode[] = [];
let screen: { node: CanvasNode; x: number; y: number; width: number; height: number } | null = null;
let settings: string | null = null;

/** The outermost frame around the first selected layer: a breakpoint of a page, or the frame of a component. */
async function findScreen(node: CanvasNode | undefined): Promise<typeof screen> {
  let found: CanvasNode | null = null;
  for (let n: AnyNode | null = node ?? null; n; n = await framer.getParent(n.id)) if (isFrameNode(n)) found = n;
  const rect = found && (await framer.getRect(found.id));
  return found && rect ? { node: found, ...rect } : null;
}

export function start(toUi: (message: ToUi) => void): (message: ToHost) => void {
  const host: Host<CanvasNode> = {
    capabilities: { host: 'framer', preview: false, keepInstances: false, writeTokens: null },
    post: toUi,
    loadSettings: () => settings,
    saveSettings(json) { settings = json; if (framer.isAllowedTo('setPluginData')) void framer.setPluginData(SETTINGS, json); },
    selection: () => selection,
    screenOf: () => screen?.node ?? null,
    describe: (n) => ({ id: n.id, name: ('name' in n && n.name) || 'Frame', x: screen!.x, y: screen!.y, width: screen!.width, height: screen!.height }),
    beside: () => [],
    read: (n, budget) => read(n, budget),
    copy() { throw new Error('Framer has no preview'); },
    done() {},
    async readTokens() {
      const text: Record<string, unknown> = {};
      for (const s of await framer.getTextStyles()) text[s.path || s.name] = { $type: 'dimension', $value: s.fontSize };
      return JSON.stringify({ text });
    },
  };
  const link = connect(host);
  const ready = (async () => {
    await framer.showUI({ width: 380, height: 640, minWidth: 320, minHeight: 420, resizable: true });
    settings = await framer.getPluginData(SETTINGS);
    selection = await framer.getSelection();
    screen = await findScreen(selection[0]);
    let turn = 0;
    framer.subscribeToSelection(async (nodes) => {
      const mine = ++turn;
      const found = await findScreen(nodes[0]);
      if (mine !== turn) return;
      selection = nodes;
      screen = found;
      await link.selectionChanged();
    });
  })();
  return (message) => void ready.then(() => link.receive(message), (error: unknown) => toUi({ type: 'error', message: String(error) }));
}
