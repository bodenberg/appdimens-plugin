/** Penpot. Positions in its API are those of the page, so they are turned into positions inside the frame here. */
import type { Board, FlexLayout, GridLayout, Penpot, Shape, Text, TextRange as PenpotRange, TokenProperty } from '@penpot/plugin-types';
import { connect, scaleTree, type Copy, type Host } from './common';
import type { DesignNode, Pin, Prop, Props, Sizing, TextRange, TokenTable, ToHost } from '../core/model';

declare const penpot: Penpot;

const PIN: Record<string, Pin> = { left: 'start', top: 'start', right: 'end', bottom: 'end', center: 'center', leftright: 'stretch', topbottom: 'stretch', scale: 'scale' };
const SIZING: Record<string, Sizing> = { fix: 'fixed', fill: 'fill', auto: 'hug' };
const LAYOUT = { padTop: 'topPadding', padRight: 'rightPadding', padBottom: 'bottomPadding', padLeft: 'leftPadding' } as const;
const RADIUS = { radiusTL: 'borderRadiusTopLeft', radiusTR: 'borderRadiusTopRight', radiusBR: 'borderRadiusBottomRight', radiusBL: 'borderRadiusBottomLeft' } as const;
const CHILD = {
  marTop: 'topMargin', marRight: 'rightMargin', marBottom: 'bottomMargin', marLeft: 'leftMargin',
  minWidth: 'minWidth', maxWidth: 'maxWidth', minHeight: 'minHeight', maxHeight: 'maxHeight',
} as const;
const TOKEN: Partial<Record<Prop, TokenProperty>> = {
  padTop: 'paddingTop', padRight: 'paddingRight', padBottom: 'paddingBottom', padLeft: 'paddingLeft',
  marTop: 'marginTop', marRight: 'marginRight', marBottom: 'marginBottom', marLeft: 'marginLeft', ...RADIUS,
  minWidth: 'layoutItemMinW', maxWidth: 'layoutItemMaxW', minHeight: 'layoutItemMinH', maxHeight: 'layoutItemMaxH',
  fontSize: 'fontSize', letterSpacing: 'letterSpacing',
};

const isBoard = (s: Shape): s is Board => s.type === 'board';
const childrenOf = (s: Shape): Shape[] => (s.type === 'board' || s.type === 'group' ? s.children : []);
const layoutOf = (s: Shape | null): FlexLayout | GridLayout | undefined => (s && isBoard(s) ? s.flex ?? s.grid : undefined);
const isRow = (l: FlexLayout | GridLayout) => l.dir.startsWith('row');
const number = (v: unknown): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : undefined;
};

function textProps(t: Text | PenpotRange): Props {
  // The line height is a multiple of the font size, so it follows by itself.
  const fontSize = number(t.fontSize);
  const letterSpacing = number(t.letterSpacing);
  return { ...(fontSize ? { fontSize } : {}), ...(letterSpacing ? { letterSpacing } : {}) };
}

function rangesOf(text: Text): TextRange[] | undefined {
  if (text.fontSize !== 'mixed' && text.letterSpacing !== 'mixed') return undefined;
  const out: TextRange[] = [];
  for (let i = 0; i < text.characters.length; i++) {
    const props = textProps(text.getRange(i, i + 1));
    const last = out[out.length - 1];
    if (last && JSON.stringify(last.props) === JSON.stringify(props)) last.end = i + 1;
    else out.push({ start: i, end: i + 1, props });
  }
  return out;
}

function propsOf(s: Shape): { props: Props; ranges?: TextRange[]; tracks?: number[] } {
  const props: Props = {};
  const put = (prop: Prop, value: unknown) => { const n = number(value); if (n !== undefined) props[prop] = n; };
  const layout = layoutOf(s);
  let tracks: number[] | undefined;
  if (layout) {
    const board = s as Board;
    // The main gap goes along the direction of a flex; a grid counts from row to row.
    const row = !board.grid && isRow(layout);
    put('gap', row ? layout.columnGap : layout.rowGap);
    if (board.grid || (layout as FlexLayout).wrap === 'wrap') put('crossGap', row ? layout.rowGap : layout.columnGap);
    for (const [p, field] of Object.entries(LAYOUT) as [Prop, 'topPadding'][]) put(p, layout[field]);
    if (board.grid) tracks = [...board.grid.rows, ...board.grid.columns].map((t) => (t.type === 'fixed' ? t.value ?? 0 : 0));
  }
  if (s.type === 'board' || s.type === 'rectangle' || s.type === 'image') for (const [p, field] of Object.entries(RADIUS) as [Prop, 'borderRadiusTopLeft'][]) put(p, s[field]);
  if (layoutOf(s.parent) && s.layoutChild) for (const [p, field] of Object.entries(CHILD) as [Prop, 'topMargin'][]) put(p, s.layoutChild[field]);
  if (s.type === 'text') {
    const ranges = rangesOf(s);
    if (ranges) return { props, ranges };
    Object.assign(props, textProps(s));
  }
  return { props, ...(tracks ? { tracks } : {}) };
}

function sizing(s: Shape, side: 'horizontal' | 'vertical'): Sizing {
  if (s.type === 'text' && (s.growType === 'auto-width' || (s.growType === 'auto-height' && side === 'vertical'))) return 'hug';
  const inLayout = layoutOf(s.parent) && s.layoutChild && !s.layoutChild.absolute;
  const own = layoutOf(s);
  const value = inLayout ? s.layoutChild![`${side}Sizing`] : own ? own[`${side}Sizing`] : 'fix';
  // "auto" only means something for a board with a layout.
  return value === 'auto' && !own ? 'fixed' : SIZING[value] ?? 'fixed';
}

function read(s: Shape, budget: { left: number }): DesignNode {
  budget.left--;
  const parent = s.parent;
  const { props, ranges, tracks } = propsOf(s);
  const layout = layoutOf(s);
  const flows = !!layoutOf(parent) && !s.layoutChild?.absolute;
  const applied = s.tokens as Partial<Record<TokenProperty, string>>;
  const bound: Partial<Record<Prop, string>> = {};
  for (const prop of Object.keys(props) as Prop[]) {
    const row = layout && !(s as Board).grid && isRow(layout);
    const key = prop === 'gap' ? (row ? 'columnGap' : 'rowGap') : prop === 'crossGap' ? (row ? 'rowGap' : 'columnGap') : TOKEN[prop];
    const name = key && applied[key];
    if (name) bound[prop] = name;
  }
  const children: DesignNode[] = [];
  for (const child of childrenOf(s)) if (budget.left > 0) children.push(read(child, budget));
  return {
    id: s.id, name: s.name, kind: isBoard(s) ? 'frame' : s.type === 'group' ? 'group' : s.type === 'text' ? 'text' : 'shape',
    x: parent ? s.x - parent.x : s.x, y: parent ? s.y - parent.y : s.y, width: s.width, height: s.height,
    rotated: Math.abs(s.rotation || 0) > 0.01,
    layout: !layout ? 'none' : (s as Board).grid ? 'grid' : isRow(layout) ? 'row' : 'column',
    widthMode: sizing(s, 'horizontal'), heightMode: sizing(s, 'vertical'), free: !flows,
    pinX: PIN[s.constraintsHorizontal] ?? 'start', pinY: PIN[s.constraintsVertical] ?? 'start',
    props, ...(ranges ? { ranges } : {}), ...(tracks ? { tracks } : {}), ...(Object.keys(bound).length ? { bound } : {}),
    ...(s.strokes?.[0]?.strokeWidth ? { stroke: s.strokes[0].strokeWidth } : {}),
    children,
  };
}

const ROOT = '00000000-0000-0000-0000-000000000000';
/** The board, not the group, that positions are measured from. */
function frameOf(s: Shape): Shape | null {
  let p = s.parent;
  while (p && p.type === 'group') p = p.parent;
  return p && p.id !== ROOT ? p : null;
}

function copy(node: Shape, name: string, x: number, y: number, keepInstances: boolean): Copy {
  const root = node.clone();
  const nodes = new Map<string, Shape>();
  const visit = (s: Shape) => {
    if (!keepInstances && s.isComponentInstance() && s.isComponentHead()) s.detach();
    nodes.set(s.id, s);
    childrenOf(s).forEach(visit);
  };
  try {
    visit(root);
    root.name = name;
    root.x = x;
    root.y = y;
  } catch (error) {
    root.remove();
    throw error;
  }
  const get = (id: string): Shape => nodes.get(id)!;
  const setText = (t: Text | PenpotRange, props: Props) => {
    if (props.fontSize !== undefined) t.fontSize = String(Math.max(1, Math.round(props.fontSize * 100) / 100));
    if (props.letterSpacing !== undefined) t.letterSpacing = String(Math.round(props.letterSpacing * 100) / 100);
  };
  const result: Copy = {
    groupsAreTransparent: true,
    rootId: root.id,
    linked: new Set(), // sizes can be changed inside a copy, so nothing has to be scaled as one piece
    missingFonts: [],
    read: () => read(root, { left: Infinity }),
    setProps(id, props, ranges, tracks) {
      const s = get(id);
      if (s.type === 'text') {
        if (ranges) for (const r of ranges) setText(s.getRange(r.start, r.end), r.props);
        else setText(s, props);
      }
      const layout = layoutOf(s);
      if (layout) {
        const grid = (s as Board).grid;
        const row = !grid && isRow(layout);
        if (props.gap !== undefined) layout[row ? 'columnGap' : 'rowGap'] = props.gap;
        if (props.crossGap !== undefined) layout[row ? 'rowGap' : 'columnGap'] = props.crossGap;
        for (const [p, field] of Object.entries(LAYOUT) as [Prop, 'topPadding'][]) if (props[p] !== undefined) layout[field] = props[p]!;
        if (grid && tracks) {
          const rows = grid.rows.length;
          tracks.forEach((v, i) => { if (v > 0) (i < rows ? grid.setRow(i, 'fixed', v) : grid.setColumn(i - rows, 'fixed', v)); });
        }
      }
      for (const [p, field] of Object.entries(RADIUS) as [Prop, 'borderRadiusTopLeft'][]) if (props[p]) s[field] = props[p]!;
      if (s.layoutChild) for (const [p, field] of Object.entries(CHILD) as [Prop, 'topMargin'][]) if (props[p] !== undefined) s.layoutChild[field] = props[p]!;
    },
    resize(id, width, height) {
      const s = get(id);
      const grow = s.type === 'text' ? s.growType : null;
      const keep = { h: sizing(s, 'horizontal'), v: sizing(s, 'vertical'), w: s.width, height: s.height };
      s.resize(Math.max(0.01, width), Math.max(0.01, height));
      if (s.type === 'text') { if (grow && s.growType !== grow) s.growType = grow; return; }
      // Resizing fixes both sides; give the one that did not change its behaviour back.
      const back = (side: 'horizontalSizing' | 'verticalSizing', mode: Sizing, changed: boolean) => {
        if (changed || mode === 'fixed') return;
        const value = mode === 'hug' ? 'auto' : 'fill';
        if (layoutOf(s.parent) && s.layoutChild) s.layoutChild[side] = value;
        else if (value === 'auto') { const own = layoutOf(s); if (own) own[side] = value; }
      };
      back('horizontalSizing', keep.h, Math.abs(keep.w - width) > 0.001);
      back('verticalSizing', keep.v, Math.abs(keep.height - height) > 0.001);
    },
    resizeRoot(id, width, height, hugHeight) {
      const s = get(id);
      const layout = layoutOf(s);
      if (layout) {
        layout.horizontalSizing = 'fix';
        if (!hugHeight) layout.verticalSizing = 'fix';
      }
      s.resize(width, hugHeight ? s.height : height);
      if (hugHeight && layout) layout.verticalSizing = 'auto';
    },
    move(id, left, top) {
      const s = get(id);
      const frame = frameOf(s);
      s.x = (frame?.x ?? 0) + left;
      s.y = (frame?.y ?? 0) + top;
    },
    async scale(_, factor) { await scaleTree(result, read(root, { left: Infinity }), factor); },
    box(id) {
      const s = get(id);
      const frame = id === root.id ? null : frameOf(s);
      return { x: s.x - (frame?.x ?? 0), y: s.y - (frame?.y ?? 0), width: s.width, height: s.height };
    },
    async settle(id) {
      const s = get(id);
      if (layoutOf(s) || id === root.id) await s.waitForLayoutUpdate(3000);
    },
    remove() { root.remove(); },
    finish() {},
  };
  return result;
}

const TYPES = { space: 'dimension', radius: 'borderRadius', text: 'fontSizes', fixed: 'borderWidth' } as const;

/** A token set and a theme per screen, so choosing the theme shows the sizes of that screen. */
function writeTokens(table: TokenTable): string[] {
  const catalog = penpot.library.local.tokens;
  return table.screens.map((screen, i) => {
    const name = `${table.name}/${screen.replace(/\//g, '-')}`;
    const set = catalog.sets.find((s) => s.name === name) ?? catalog.addSet({ name });
    for (const token of table.tokens) {
      const value = String(token.values[i]!);
      const found = set.tokens.find((t) => t.name === token.name);
      if (found) (found as { value: string }).value = value;
      else set.addToken({ type: TYPES[token.kind], name: token.name, value });
    }
    if (!catalog.themes.some((t) => t.group === table.name && t.name === screen)) catalog.addTheme({ group: table.name, name: screen }).addSet(set);
    return name;
  });
}

/** Every token set as a W3C token file. */
function readTokens(): string {
  const file: Record<string, unknown> = {};
  // The sets this plugin wrote are results; converting them again would only repeat them.
  const all = penpot.library.local.tokens.sets;
  const own = all.filter((s) => !s.name.startsWith('AppDimens/'));
  for (const set of own.length ? own : all) {
    const tree: Record<string, unknown> = (file[set.name] = {});
    for (const token of set.tokens) {
      if (typeof token.value !== 'string') continue;
      const path = token.name.split('.');
      const last = path.pop()!;
      let at = tree;
      for (const part of path) at = (at[part] ??= {}) as Record<string, unknown>;
      at[last] = { $type: token.type, $value: token.value };
    }
  }
  return JSON.stringify(file);
}

const SETTINGS = 'appdimens-settings';
const host: Host<Shape> = {
  capabilities: { host: 'penpot', preview: true, keepInstances: true, writeTokens: 'tokens' },
  post: (message) => penpot.ui.sendMessage(message),
  loadSettings: () => penpot.currentFile?.getPluginData(SETTINGS) || null,
  saveSettings: (json) => penpot.currentFile?.setPluginData(SETTINGS, json),
  selection: () => penpot.selection,
  screenOf(node) {
    let screen: Shape | null = null;
    for (let s: Shape | null = node; s && s.id !== ROOT; s = s.parent) if (isBoard(s)) screen = s;
    return screen;
  },
  describe: (s) => ({ id: s.id, name: s.name, x: s.x, y: s.y, width: s.width, height: s.height }),
  beside: (s) => (s.parent && 'children' in s.parent ? s.parent.children : []).map(({ x, y, width, height }) => ({ x, y, width, height })),
  read,
  copy,
  done(ids) {
    const made = ids.map((id) => penpot.currentPage?.getShapeById(id)).filter((s): s is Shape => !!s);
    if (made.length) penpot.viewport.zoomIntoView(made);
  },
  readTokens,
  writeTokens,
  resize: (width, height) => penpot.ui.resize(width, height),
};

const link = connect(host);
/** One undo step for everything a message changes. */
async function inOneStep(message: ToHost): Promise<void> {
  const block = message.type === 'preview' || message.type === 'writeTokens' ? penpot.history.undoBlockBegin() : null;
  try {
    await link.receive(message);
  } finally {
    if (block) penpot.history.undoBlockFinish(block);
  }
}
penpot.ui.open('AppDimens', 'ui.html', { width: 380, height: 640 });
penpot.ui.onMessage((message: ToHost) => {
  if (message.type === 'ready') penpot.ui.sendMessage({ type: 'theme', theme: penpot.theme });
  void inOneStep(message);
});
penpot.on('selectionchange', () => void link.selectionChanged());
penpot.on('themechange', (theme) => penpot.ui.sendMessage({ type: 'theme', theme }));
