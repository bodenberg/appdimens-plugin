/**
 * Works out what a screen looks like on another device: every drawn size is turned into the AppDimens number that gives it
 * on the base screen, and that number is resolved on the target. Pure: the hosts only carry out the result.
 */
import { customId, factorOf, readCustomStrategies, type CustomStrategies, type Scale, type Screen } from './scaling';
import { TEXT_PROPS, type DesignNode, type Pin, type Prop, type Props, type Settings, type TextRange } from './model';

/** Lines and dividers: at or below this a side keeps its size (same limit as the AppDimens lint). */
export const HAIRLINE = 2;

export type SizeRule =
  | { rule: 'auto' } // the tool decides: hug, or fill inside an automatic layout
  | { rule: 'set'; size: number }
  | { rule: 'inner' }; // as large as the inside of the parent

export type PlaceRule =
  | { at: 'flow' }
  | { at: 'start' | 'end' | 'center'; offset: number }
  | { at: 'stretch'; start: number; end: number }
  | { at: 'scale'; start: number; size: number };

export interface NodePlan {
  props: Props;
  ranges?: TextRange[];
  tracks?: number[];
  width: SizeRule;
  height: SizeRule;
  x: PlaceRule;
  y: PlaceRule;
  /** Scale the whole layer by this instead of touching what is inside. */
  uniform?: number;
}

export interface Plan {
  nodes: Map<string, NodePlan>;
  root: { width: number; height: number; hugHeight: boolean };
  layoutFactor: number;
  textFactor: number;
}

export interface PlanOptions {
  infer: boolean;
  /** Ids to scale as one piece (component copies that must stay linked). */
  uniform?: ReadonlySet<string>;
}

export const layoutScale = (s: Settings): Scale => ({ strategy: s.layout, axis: s.axis, aspect: s.aspect });
export const textScale = (s: Settings): Scale => ({ strategy: s.text, axis: s.axis, aspect: s.aspect });
export const customOf = (s: Settings): CustomStrategies | undefined =>
  s.custom.trim() ? readCustomStrategies(s.custom).strategies : undefined;
export { customId };

const isFixed = (name: string) => /\[fixed(-scale)?\]/i.test(name);
const near = (a: number, b: number) => Math.abs(a - b) <= 1;

function scaleProps(props: Props, layout: number, text: number): Props {
  const out: Props = {};
  for (const [k, v] of Object.entries(props) as [Prop, number][]) out[k] = v * (TEXT_PROPS.has(k) ? text : layout);
  return out;
}

/** The side a layer visually belongs to, for designs that never set constraints. */
function inferPin(start: number, size: number, parent: number, vertical: boolean): Pin {
  const end = parent - start - size;
  if (near(start, end)) return size >= parent / 2 ? 'stretch' : 'center';
  // Content is read from the top, so only something close to the bottom (a tab bar, a main button) belongs there.
  if (vertical) return end >= -1 && end * 4 < start ? 'end' : 'start';
  return end >= -1 && end < start ? 'end' : 'start';
}

function placeFree(pin: Pin, start: number, size: number, parent: number, factor: number): PlaceRule {
  const end = parent - start - size;
  switch (pin) {
    case 'end': return { at: 'end', offset: end * factor };
    case 'center': return { at: 'center', offset: (start + size / 2 - parent / 2) * factor };
    case 'stretch': return { at: 'stretch', start: start * factor, end: end * factor };
    case 'scale': return parent > 0 ? { at: 'scale', start: start / parent, size: size / parent } : { at: 'start', offset: start * factor };
    default: return { at: 'start', offset: start * factor };
  }
}

export function planScreen(root: DesignNode, settings: Settings, base: Screen, target: Screen, options: PlanOptions): Plan {
  const custom = customOf(settings);
  const ratio = (kind: 'dp' | 'sp') => {
    const scale = kind === 'sp' ? textScale(settings) : layoutScale(settings);
    return factorOf(scale, target, kind, custom) / factorOf(scale, base, kind, custom);
  };
  const L = ratio('dp');
  const T = ratio('sp');
  const nodes = new Map<string, NodePlan>();

  const visit = (node: DesignNode, parent: DesignNode): void => {
    const fixed = isFixed(node.name);
    const l = fixed ? 1 : L;
    const t = fixed ? 1 : T;
    const side = (horizontal: boolean): { size: SizeRule; place: PlaceRule } => {
      const mode = horizontal ? node.widthMode : node.heightMode;
      const start = horizontal ? node.x : node.y;
      const size = horizontal ? node.width : node.height;
      const parentSize = horizontal ? parent.width : parent.height;
      const scaled: SizeRule = { rule: 'set', size: size <= HAIRLINE ? size : size * l };
      if (!node.free) {
        if (mode !== 'fixed') return { size: { rule: 'auto' }, place: { at: 'flow' } };
        // A fixed width that covers the parent was meant to fill it.
        const across = parent.layout === (horizontal ? 'column' : 'row');
        const [a, b] = horizontal ? ['padLeft', 'padRight'] as const : ['padTop', 'padBottom'] as const;
        const inner = parentSize - (parent.props[a] ?? 0) - (parent.props[b] ?? 0);
        const parentMode = parent === root ? 'fixed' : horizontal ? parent.widthMode : parent.heightMode;
        const fills = across && !node.rotated && parentMode !== 'hug' && size > HAIRLINE && near(size, inner);
        return { size: fills ? { rule: 'inner' } : scaled, place: { at: 'flow' } };
      }
      let pin = horizontal ? node.pinX : node.pinY;
      if (node.rotated) pin = 'start'; // its box is not its size, so the other sides cannot be measured
      else if (pin === 'start' && options.infer) pin = inferPin(start, size, parentSize, !horizontal);
      if (mode === 'hug' && (pin === 'stretch' || pin === 'scale')) pin = pin === 'stretch' ? 'center' : 'start';
      const place = placeFree(pin, start, size, parentSize, L);
      return { size: mode === 'hug' ? { rule: 'auto' } : scaled, place };
    };
    const h = side(true);
    const v = side(false);
    const plan: NodePlan = { props: scaleProps(node.props, l, t), width: h.size, height: v.size, x: h.place, y: v.place };
    if (node.ranges) plan.ranges = node.ranges.map((r) => ({ ...r, props: scaleProps(r.props, l, t) }));
    if (node.tracks) plan.tracks = node.tracks.map((v) => v * l);
    if (options.uniform?.has(node.id)) {
      plan.uniform = l;
      nodes.set(node.id, plan);
      return;
    }
    nodes.set(node.id, plan);
    for (const child of node.children) visit(child, node);
  };

  nodes.set(root.id, {
    props: scaleProps(root.props, L, T), ...(root.tracks ? { tracks: root.tracks.map((v) => v * L) } : {}), width: { rule: 'set', size: target.width }, height: { rule: 'auto' }, x: { at: 'flow' }, y: { at: 'flow' },
  });
  for (const child of root.children) visit(child, root);

  // A frame taller than the screen is a page that scrolls: its height follows the content.
  const scrolls = root.height > base.height + 1;
  return {
    nodes,
    root: {
      width: target.width,
      height: scrolls ? Math.max(target.height, root.height * L) : target.height,
      hugHeight: scrolls && root.heightMode === 'hug',
    },
    layoutFactor: L,
    textFactor: T,
  };
}

export interface Box { x: number; y: number; width: number; height: number }

/** Final position and size of a free layer, once the size of its parent is known. */
export function resolvePlace(place: PlaceRule, size: number, parent: number): { start: number; size: number } {
  switch (place.at) {
    case 'end': return { start: parent - place.offset - size, size };
    case 'center': return { start: parent / 2 + place.offset - size / 2, size };
    case 'stretch': return { start: place.start, size: Math.max(0, parent - place.start - place.end) };
    case 'scale': return { start: place.start * parent, size: place.size * parent };
    case 'start': return { start: place.offset, size };
    default: return { start: 0, size };
  }
}

/** Layers that were inside their parent before and stick out after. Both trees have the same shape. */
export function findOverflow(before: DesignNode, after: DesignNode): string[] {
  const out: string[] = [];
  const outside = (n: DesignNode, p: DesignNode) => n.x < -1 || n.y < -1 || n.x + n.width > p.width + 1 || n.y + n.height > p.height + 1;
  const walk = (a: DesignNode, b: DesignNode) => {
    b.children.forEach((child, i) => {
      const old = a.children[i];
      if (!old) return;
      if (b.kind !== 'group' && !child.rotated && outside(child, b) && !outside(old, a)) out.push(child.name);
      else walk(old, child);
    });
  };
  walk(before, after);
  return out;
}
