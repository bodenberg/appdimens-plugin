/** Lists the sizes of a selection, for the code tab and Figma's Dev Mode. */
import type { DesignNode, Prop, Props } from './model';
import { HAIRLINE } from './plan';
import type { ThemeEntry } from './code';

export type RowLabel =
  | 'width' | 'height' | 'gap' | 'crossGap' | 'padding' | 'paddingX' | 'paddingY' | 'padTop' | 'padRight' | 'padBottom' | 'padLeft'
  | 'marTop' | 'marRight' | 'marBottom' | 'marLeft' | 'radius' | 'radiusTL' | 'radiusTR' | 'radiusBR' | 'radiusBL' | 'minWidth' | 'maxWidth' | 'minHeight' | 'maxHeight'
  | 'fontSize' | 'lineHeight' | 'letterSpacing' | 'paragraphSpacing' | 'stroke';

export interface Row {
  label: RowLabel;
  value: number;
  kind: 'space' | 'radius' | 'text' | 'fixed';
  /** Not a number to convert: the layer fills its parent or follows its content. */
  mode?: 'fill' | 'hug';
  bound?: string;
}

const TEXT: readonly Prop[] = ['fontSize', 'lineHeight', 'letterSpacing', 'paragraphSpacing'];
const pillAt = 500;

export function rowsOf(node: DesignNode, isScreen = false): Row[] {
  const rows: Row[] = [];
  const p = node.props;
  const fixed = /\[fixed(-scale)?\]/i.test(node.name);
  const add = (label: RowLabel, value: number | undefined, kind: Row['kind'], prop?: Prop) => {
    if (value === undefined || value === 0) return;
    const pill = kind === 'radius' && value >= pillAt;
    const bound = prop && node.bound?.[prop];
    rows.push({ label, value, kind: fixed || pill ? 'fixed' : kind, ...(bound ? { bound } : {}) });
  };
  if (!isScreen && node.kind !== 'group') {
    for (const side of ['width', 'height'] as const) {
      const mode = side === 'width' ? node.widthMode : node.heightMode;
      const value = node[side];
      if (mode === 'fixed') add(side, value, value <= HAIRLINE ? 'fixed' : 'space');
      else rows.push({ label: side, value, kind: 'space', mode });
    }
  }
  add('gap', p.gap, 'space', 'gap');
  if (p.crossGap !== p.gap) add('crossGap', p.crossGap, 'space', 'crossGap');
  const { padTop: t = 0, padRight: r = 0, padBottom: b = 0, padLeft: l = 0 } = p;
  if (t === b && l === r) {
    if (t === l) add('padding', t, 'space', 'padTop');
    else { add('paddingX', l, 'space', 'padLeft'); add('paddingY', t, 'space', 'padTop'); }
  } else for (const k of ['padTop', 'padRight', 'padBottom', 'padLeft'] as const) add(k, p[k], 'space', k);
  for (const k of ['marTop', 'marRight', 'marBottom', 'marLeft'] as const) add(k, p[k], 'space', k);
  const radii = [p.radiusTL, p.radiusTR, p.radiusBR, p.radiusBL];
  if (radii.every((v) => v === radii[0])) add('radius', p.radiusTL, 'radius', 'radiusTL');
  else for (const k of ['radiusTL', 'radiusTR', 'radiusBR', 'radiusBL'] as const) add(k, p[k], 'radius', k);
  for (const k of ['minWidth', 'maxWidth', 'minHeight', 'maxHeight'] as const) add(k, p[k], 'space', k);
  const text = (props: Props) => { for (const k of TEXT) if (!rows.some((x) => x.label === k && x.value === props[k])) add(k, props[k], 'text', k); };
  text(p);
  for (const range of node.ranges ?? []) text(range.props);
  add('stroke', node.stroke, 'fixed');
  return rows;
}

/** Every distinct size used in the trees, named by its number, most used first within a kind. */
export function scaleOf(roots: readonly DesignNode[], screens = true): (ThemeEntry & { uses: number })[] {
  const found = new Map<string, ThemeEntry & { uses: number }>();
  const visit = (node: DesignNode, isRoot: boolean) => {
    for (const row of rowsOf(node, isRoot && screens)) {
      // Widths and heights belong to one component; a scale is made of spacing, corners and font sizes.
      if (row.mode || row.kind === 'fixed' || ['width', 'height', 'lineHeight', 'letterSpacing', 'paragraphSpacing'].includes(row.label) || /^(min|max)/.test(row.label)) continue;
      const value = Math.round(row.value * 100) / 100;
      const key = `${row.kind}-${value}`;
      const entry = found.get(key) ?? { name: `${row.kind}-${String(value).replace('.', 'p').replace('-', 'minus-')}`, value, kind: row.kind, uses: 0 };
      entry.uses++;
      found.set(key, entry);
    }
    for (const child of node.children) visit(child, false);
  };
  for (const root of roots) visit(root, true);
  const order = ['space', 'radius', 'text'];
  return [...found.values()].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.value - b.value);
}
