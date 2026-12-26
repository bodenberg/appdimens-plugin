/**
 * A small design document that behaves like the tools do where it matters to a preview: stacks place and size their children,
 * a plain frame moves its children by their constraints when it is resized, a group is as large as what is inside, and a
 * text is as large as its characters. The tools' own APIs are put on top of it in the other files of this folder.
 */
export type Mode = 'fixed' | 'hug' | 'fill';
export type Pin = 'start' | 'end' | 'center' | 'stretch' | 'scale';
export interface Run { start: number; end: number; fontSize: number; lineHeight: number | null; letterSpacing: number }

export interface Spec {
  type?: 'frame' | 'group' | 'text' | 'rect' | 'instance' | 'component' | 'section';
  name: string;
  x?: number; y?: number; w?: number; h?: number;
  stack?: { row?: boolean; gap?: number; pad?: [number, number, number, number]; wrap?: boolean; crossGap?: number; between?: boolean };
  mode?: [Mode, Mode];
  absolute?: boolean;
  pin?: [Pin, Pin];
  radius?: number | [number, number, number, number];
  text?: string; size?: number; line?: number; letter?: number; runs?: Omit<Run, 'end'>[];
  auto?: 'both' | 'height' | 'none';
  rotation?: number;
  stroke?: number;
  children?: Spec[];
}

let last = 0;
export class Item {
  id = `1:${++last}`;
  type: NonNullable<Spec['type']>;
  name: string;
  parent: Item | null = null;
  children: Item[] = [];
  /** Inside the parent, groups included. */
  x: number; y: number; w: number; h: number;
  stack: Required<Omit<NonNullable<Spec['stack']>, 'pad'>> & { pad: [number, number, number, number] } | null;
  mode: [Mode, Mode];
  absolute: boolean;
  pin: [Pin, Pin];
  radius: [number, number, number, number];
  text: string; runs: Run[]; paragraph = 0;
  auto: 'both' | 'height' | 'none';
  rotation: number;
  stroke: number;
  removed = false;
  data = new Map<string, string>();
  bound: Record<string, string> = {};

  constructor(s: Spec) {
    this.type = s.type ?? (s.text !== undefined ? 'text' : s.children || s.stack ? 'frame' : 'rect');
    this.name = s.name;
    [this.x, this.y, this.w, this.h] = [s.x ?? 0, s.y ?? 0, s.w ?? 0, s.h ?? 0];
    this.stack = s.stack ? { row: false, gap: 0, wrap: false, crossGap: 0, between: false, ...s.stack, pad: [...(s.stack.pad ?? [0, 0, 0, 0])] } : null;
    this.mode = s.mode ?? ['fixed', 'fixed'];
    this.absolute = s.absolute ?? false;
    this.pin = s.pin ?? ['start', 'start'];
    this.radius = typeof s.radius === 'number' ? [s.radius, s.radius, s.radius, s.radius] : s.radius ?? [0, 0, 0, 0];
    this.text = s.text ?? '';
    const base = { fontSize: s.size ?? 16, lineHeight: s.line ?? null, letterSpacing: s.letter ?? 0 };
    this.runs = s.runs ? s.runs.map((r, i, all) => ({ ...r, end: all[i + 1]?.start ?? this.text.length })) : [{ start: 0, end: this.text.length, ...base }];
    this.auto = s.auto ?? (this.type === 'text' ? 'both' : 'none');
    this.rotation = s.rotation ?? 0;
    this.stroke = s.stroke ?? 0;
    for (const c of s.children ?? []) this.add(new Item(c));
  }
  add(child: Item): void {
    child.parent?.children.splice(child.parent.children.indexOf(child), 1);
    child.parent = this;
    this.children.push(child);
  }
  remove(): void {
    this.parent?.children.splice(this.parent.children.indexOf(this), 1);
    this.parent = null;
    this.removed = true;
  }
  clone(): Item {
    const copy: Item = Object.assign(Object.create(Item.prototype) as Item, this, {
      id: `1:${++last}`, parent: null, children: [], stack: this.stack && { ...this.stack, pad: [...this.stack.pad] }, mode: [...this.mode], pin: [...this.pin],
      radius: [...this.radius], runs: this.runs.map((r) => ({ ...r })), data: new Map(this.data), bound: { ...this.bound },
    });
    for (const c of this.children) copy.add(c.clone());
    this.parent?.add(copy);
    return copy;
  }
  get container(): boolean { return this.type !== 'text' && this.type !== 'rect'; }
  get flows(): boolean { return !!this.parent?.stack && !this.absolute; }
  /** From the nearest frame, as Figma counts. */
  get frame(): Item | null { let p = this.parent; while (p && p.type === 'group') p = p.parent; return p; }
  inFrame(): { x: number; y: number } {
    let { x, y } = this;
    for (let p = this.parent; p && p.type === 'group'; p = p.parent) { x += p.x; y += p.y; }
    return { x, y };
  }
  moveInFrame(x: number, y: number): void {
    if (this.flows) return;
    const now = this.inFrame();
    this.x += x - now.x;
    this.y += y - now.y;
    this.changed();
  }
  walk(run: (item: Item) => void): void { run(this); for (const c of [...this.children]) c.walk(run); }

  resize(w: number, h: number): void {
    if (!(w >= 0) || !(h >= 0)) throw new Error(`${this.name}: bad size ${w}×${h}`);
    if (this.type === 'group') { this.scaleInside(w / this.w, h / this.h); return this.changed(); }
    const [oldW, oldH] = [this.w, this.h];
    [this.w, this.h] = [w, h];
    if (this.type === 'text' && this.auto !== 'none') this.auto = Math.abs(w - oldW) > 0.001 && Math.abs(h - oldH) <= 0.001 ? 'height' : 'none';
    this.constrain(oldW, oldH);
    this.changed();
  }
  private scaleInside(fx: number, fy: number): void {
    for (const c of this.children) { c.x *= fx; c.y *= fy; c.resize(c.w * fx, c.h * fy); }
  }
  /** What the tool does by itself to the children of a plain frame. */
  private constrain(oldW: number, oldH: number): void {
    if (this.type === 'group') return;
    for (const c of this.children) {
      if (this.stack && !c.absolute) continue;
      const side = (pin: Pin, start: number, size: number, before: number, now: number): [number, number] =>
        pin === 'end' ? [start + now - before, size] : pin === 'center' ? [start + (now - before) / 2, size]
          : pin === 'stretch' ? [start, Math.max(0, size + now - before)] : pin === 'scale' ? [(start * now) / before, (size * now) / before] : [start, size];
      const [x, w] = side(c.pin[0], c.x, c.w, oldW, this.w);
      const [y, h] = side(c.pin[1], c.y, c.h, oldH, this.h);
      [c.x, c.y] = [x, y];
      if (w !== c.w || h !== c.h) { const [a, b] = [c.w, c.h]; [c.w, c.h] = [w, h]; c.constrain(a, b); }
    }
  }
  rescale(f: number): void {
    this.walk((i) => {
      if (i !== this) { i.x *= f; i.y *= f; }
      i.w *= f; i.h *= f; i.stroke *= f; i.paragraph *= f;
      i.radius = i.radius.map((r) => r * f) as Item['radius'];
      if (i.stack) { i.stack.gap *= f; i.stack.crossGap *= f; i.stack.pad = i.stack.pad.map((p) => p * f) as Item['radius']; }
      for (const r of i.runs) { r.fontSize *= f; if (r.lineHeight !== null) r.lineHeight *= f; r.letterSpacing *= f; }
    });
    this.changed();
  }
  changed(): void {
    let top: Item = this;
    while (top.parent) top = top.parent;
    top.layout();
  }

  private measure(): void {
    if (this.auto === 'none') return;
    const wide = this.runs.reduce((n, r) => n + (r.end - r.start) * (r.fontSize * 0.5 + r.letterSpacing), 0);
    const line = Math.max(...this.runs.map((r) => r.lineHeight ?? r.fontSize * 1.2));
    if (this.auto === 'both') this.w = wide;
    this.h = Math.max(1, Math.ceil(wide / Math.max(1, this.w) - 0.001)) * line;
  }
  layout(): void {
    if (this.type === 'text') return this.measure();
    for (const c of this.children) c.layout();
    const s = this.stack;
    if (s) {
      const [m, k] = s.row ? [0, 1] as const : [1, 0] as const; // along and across
      const get = (i: Item, axis: 0 | 1) => (axis === 0 ? i.w : i.h);
      const set = (i: Item, axis: 0 | 1, v: number) => { if (axis === 0) i.w = v; else i.h = v; };
      const [t, r, b, l] = s.pad;
      const pad = [l + r, t + b] as const;
      const flow = this.children.filter((c) => !c.absolute);
      const gaps = s.gap * Math.max(0, flow.length - 1);
      const sum = () => flow.reduce((n, c) => n + get(c, m), 0);
      if (this.mode[m] === 'hug') set(this, m, sum() + gaps + pad[m]);
      if (this.mode[k] === 'hug') set(this, k, Math.max(0, ...flow.map((c) => get(c, k))) + pad[k]);
      const filling = flow.filter((c) => c.mode[m] === 'fill');
      if (filling.length && this.mode[m] !== 'hug') {
        const rest = get(this, m) - pad[m] - gaps - flow.filter((c) => c.mode[m] !== 'fill').reduce((n, c) => n + get(c, m), 0);
        for (const c of filling) set(c, m, Math.max(0, rest / filling.length));
      }
      for (const c of flow) if (c.mode[k] === 'fill') set(c, k, Math.max(0, get(this, k) - pad[k]));
      for (const c of flow) if (c.mode.includes('fill')) c.layout();
      if (this.mode[m] === 'hug') set(this, m, sum() + gaps + pad[m]);
      if (this.mode[k] === 'hug') set(this, k, Math.max(0, ...flow.map((c) => get(c, k))) + pad[k]);
      let at = m === 0 ? l : t;
      for (const c of flow) {
        if (m === 0) { c.x = at; c.y = t; } else { c.y = at; c.x = l; }
        at += get(c, m) + s.gap;
      }
    }
    if (this.type === 'group' && this.children.length) {
      const left = Math.min(...this.children.map((c) => c.x));
      const top = Math.min(...this.children.map((c) => c.y));
      this.x += left; this.y += top;
      for (const c of this.children) { c.x -= left; c.y -= top; }
      this.w = Math.max(...this.children.map((c) => c.x + c.w));
      this.h = Math.max(...this.children.map((c) => c.y + c.h));
    }
  }
  /** Every layer in a line, to compare. */
  print(depth = 0): string[] {
    const n = (v: number) => String(Math.round(v * 100) / 100);
    const s = this.stack;
    const size = this.type === 'text' ? ` font ${this.runs.map((r) => n(r.fontSize) + (r.lineHeight ? `/${n(r.lineHeight)}` : '')).join('+')}` : '';
    return [
      `${'  '.repeat(depth)}${this.name} ${depth ? `${n(this.x)},${n(this.y)} ` : ''}${n(this.w)}×${n(this.h)}${s ? ` gap ${n(s.gap)} pad ${s.pad.map(n).join(' ')}` : ''}${this.radius[0] ? ` r ${n(this.radius[0])}` : ''}${size}`,
      ...this.children.flatMap((c) => c.print(depth + 1)),
    ];
  }
}

export const page = (...specs: Spec[]): Item => {
  const root = new Item({ type: 'section', name: 'page', w: 1e5, h: 1e5, children: specs });
  root.layout();
  return root;
};

/** The object a tool hands out for a layer. Like the real ones, it refuses a property that does not exist. */
export function strict<T extends object>(target: T, name: string): T {
  return new Proxy(target, {
    set(o, key, value) {
      if (!(key in o)) throw new TypeError(`${name}: object is not extensible (${String(key)})`);
      return Reflect.set(o, key, value);
    },
  });
}

/** The same screen the live test in Penpot uses, and more: every kind of layer a preview has to deal with. */
export const screen = (): Spec => ({
  name: 'Home', w: 390, h: 844, children: [
    { name: 'Logo', x: 16, y: 24, w: 40, h: 40, radius: 8 },
    { name: 'Bell', x: 342, y: 28, w: 32, h: 32 },
    { name: 'Title', x: 16, y: 80, text: 'Good morning', size: 28, line: 34 },
    { name: 'List', x: 16, y: 140, w: 358, h: 1, radius: 16, mode: ['fixed', 'hug'], stack: { gap: 12, pad: [16, 16, 16, 16] }, children: [0, 1].map((i): Spec => (
      { name: `Card ${i}`, radius: 12, mode: ['fill', 'hug'], stack: { row: true, gap: 8, pad: [12, 12, 12, 12] }, children: [
        { name: 'Photo', w: 48, h: 48 }, { name: 'Name', text: `Product ${i}`, size: 16 },
      ] })) },
    { name: 'Wide', x: 16, y: 400, w: 358, h: 60, pin: ['stretch', 'start'], children: [{ name: 'Badge', x: 318, y: 10, w: 30, h: 30, pin: ['end', 'start'] }] },
    { name: 'Copy', type: 'instance', x: 100, y: 480, w: 120, h: 40, stack: { row: true, pad: [10, 10, 10, 10] }, children: [{ name: 'Label', text: 'Buy', size: 14 }] },
    { name: 'Mixed', x: 16, y: 540, w: 358, h: 1, auto: 'height', text: 'A long text that needs more than one line to be read', runs: [
      { start: 0, fontSize: 24, lineHeight: null, letterSpacing: 0 }, { start: 6, fontSize: 16, lineHeight: null, letterSpacing: 1 }] },
    { name: 'Group', type: 'group', children: [{ name: 'A', x: 100, y: 680, w: 50, h: 50 }, { name: 'B', x: 140, y: 690, w: 30, h: 30 }] },
    { name: 'Icon [fixed]', x: 200, y: 680, w: 20, h: 20 },
    { name: 'Line', x: 0, y: 779, w: 390, h: 1 },
    { name: 'Bar', x: 0, y: 780, w: 390, h: 64 },
  ],
});
