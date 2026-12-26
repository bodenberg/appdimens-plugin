import { describe, expect, it } from 'vitest';
import { PLATFORMS, projectConfig, themeFile, tokenFor } from '../src/core/code';
import { rowsOf, scaleOf } from '../src/core/inspect';
import { DEFAULT_SETTINGS, type DesignNode, type Settings } from '../src/core/model';
import { findOverflow, planScreen } from '../src/core/plan';
import { factorOf, readCustomStrategies, STRATEGIES, toBase, toXml } from '../src/core/scaling';
import { baseOf, screenById, SCREENS } from '../src/core/screens';
import { freeSpot } from '../src/hosts/common';

const BASE = { width: 390, height: 844 };
const settings = (s: Partial<Settings> = {}): Settings => ({ ...DEFAULT_SETTINGS, ...s });
const node = (n: Partial<DesignNode>): DesignNode => ({
  id: n.name ?? 'n', name: 'n', kind: 'shape', x: 0, y: 0, width: 0, height: 0, rotated: false, layout: 'none', widthMode: 'fixed', heightMode: 'fixed', free: true, pinX: 'start', pinY: 'start', props: {}, children: [], ...n,
});

describe('conversion', () => {
  it.each(STRATEGIES.map((s) => s.id))('%s: the number in the code gives the drawn size on the base screen', (strategy) => {
    for (const axis of ['s', 'w', 'h'] as const) for (const aspect of [false, true]) for (const screen of SCREENS) for (const value of [1, 8, 16, 24.5, 390, -12]) {
      const scale = { strategy, axis, aspect };
      const { base, onBase } = toBase(value, scale, screen, 'dp', undefined, 0.01);
      const f = factorOf(scale, screen);
      expect(Math.abs(base * f - value), `${strategy} ${axis} ${screen.id} ${value}`).toBeLessThanOrEqual(0.005 * f + 1e-6);
      expect(onBase).toBeCloseTo(base * f, 1);
    }
  });
  it('counts the font scale in text only', () => {
    const scale = { strategy: 'auto', axis: 's', aspect: false } as const;
    const big = { ...BASE, fontScale: 1.5 };
    expect(factorOf(scale, big, 'sp') / factorOf(scale, BASE, 'sp')).toBeCloseTo(1.5);
    expect(factorOf(scale, big, 'dp')).toBe(factorOf(scale, BASE, 'dp'));
  });
  it('takes the folder Android would take in XML', () => {
    expect(toXml(16, 's', { width: 360, height: 640 })).toEqual({ base: 13, onBase: 15.6 });
  });
  it('refuses a strategy it cannot turn back, with the reason', () => {
    const { strategies } = readCustomStrategies(JSON.stringify({ strategies: [{ id: 'odd', formula: 'base * 1.1 + 4' }] }));
    expect(() => factorOf({ strategy: 'custom:odd', axis: 's', aspect: false }, BASE, 'dp', strategies)).toThrow(/cannot be converted back/);
  });
  it('says when a strategy is unknown', () => {
    expect(() => factorOf({ strategy: 'nope', axis: 's', aspect: false }, BASE)).toThrow('Unknown strategy "nope"');
    expect(() => readCustomStrategies('{')).toThrow();
  });
});

describe('base screen', () => {
  it('is the device of that size, or of that width when the page scrolls', () => {
    expect(baseOf(settings(), BASE)).toMatchObject({ width: 390, height: 844 });
    expect(baseOf(settings(), { width: 390, height: 3000 })).toMatchObject({ height: 844 });
    expect(baseOf(settings(), { width: 395, height: 3000 })).toEqual({ width: 395, height: 856 });
    expect(baseOf(settings({ drawnAt: 3 }), { width: 1170, height: 2532 })).toMatchObject(BASE);
    expect(baseOf(settings(), null)).toBeNull();
  });
  it('reads a size of one\'s own', () => {
    expect(screenById('800x600')).toMatchObject({ width: 800, height: 600 });
    for (const bad of ['0x600', 'x', '800', '1x2x3']) expect(screenById(bad)).toBeNull();
  });
});

describe('plan', () => {
  const root = node({ name: 'root', kind: 'frame', ...BASE });
  const plan = (child: Partial<DesignNode>, infer = true) => planScreen({ ...root, children: [node({ name: 'c', ...child })] }, settings({ layout: 'scaled', text: 'scaled' }), BASE, { width: 780, height: 1688 }, { infer }).nodes.get('c')!;
  it('follows what the design says, and guesses only when it says nothing', () => {
    expect(plan({ x: 340, width: 40, height: 40 }).x).toEqual({ at: 'end', offset: 20 });
    expect(plan({ x: 340, width: 40, height: 40 }, false).x).toEqual({ at: 'start', offset: 680 });
    expect(plan({ x: 175, width: 40, height: 40 }).x).toEqual({ at: 'center', offset: 0 });
    expect(plan({ x: 16, width: 358, height: 40 }).x).toEqual({ at: 'stretch', start: 32, end: 32 });
    expect(plan({ x: 340, width: 40, height: 40, pinX: 'scale' }).x).toMatchObject({ at: 'scale' });
    expect(plan({ x: 340, width: 40, height: 40, rotated: true }).x).toEqual({ at: 'start', offset: 680 });
  });
  it('keeps hairlines, [fixed] layers, and the height of what follows its content', () => {
    expect(plan({ width: 100, height: 1 }).height).toEqual({ rule: 'set', size: 1 });
    expect(plan({ name: 'c', width: 100, height: 50, heightMode: 'hug' }).height).toEqual({ rule: 'auto' });
  });
  it('lets a page that scrolls keep growing', () => {
    const long = planScreen({ ...root, height: 2000, heightMode: 'hug' }, settings(), BASE, { width: 360, height: 640 }, { infer: true });
    expect(long.root).toMatchObject({ width: 360, hugHeight: true });
    expect(planScreen(root, settings(), BASE, { width: 360, height: 640 }, { infer: true }).root).toEqual({ width: 360, height: 640, hugHeight: false });
  });
  it('names only what newly sticks out', () => {
    const at = (x: number) => ({ ...root, children: [node({ name: 'in', x, width: 50, height: 50 }), node({ name: 'out', x: -20, width: 50, height: 50 })] });
    expect(findOverflow(at(0), at(360))).toEqual(['in']);
  });
  it('finds a free place', () => {
    expect(freeSpot([], 10, 0, 100, 100)).toBe(10);
    expect(freeSpot([{ x: 0, y: 0, width: 200, height: 50 }, { x: 300, y: 500, width: 10, height: 10 }], 10, 0, 100, 100)).toBe(280);
  });
});

describe('code', () => {
  it('spells a size the way each library does', () => {
    const token = (platform: string, kind: 'dp' | 'sp' = 'dp', more: Partial<Settings> = {}) => tokenFor(16, kind, settings({ platform, ...more }), BASE).code;
    expect(Object.fromEntries(PLATFORMS.map((p) => [p.id, token(p.id)]))).toMatchInlineSnapshot(`
      {
        "android-compose": "12.31.asdp",
        "android-views": "12.31.asdp(context)",
        "android-xml": "@dimen/_12sdp",
        "apple": "12.31.asdp",
        "dotnet": "12.31.ASdp()",
        "flutter": "12.31.asdp",
        "gtk": ""12.31asdp"",
        "kmp": "12.31.asdp",
        "lvgl": "lv_ad_asdp(12)",
        "python": "ad.asdp(12.31)",
        "qt": "AppDimens.asdp(12.31)",
        "react-native": "asdp(12.31)",
        "roku": "ad.asdp(12.31)",
        "web": "calc(12.31 * var(--asdp))",
      }
    `);
    expect(token('android-compose', 'sp', { text: 'fluid', axis: 'w' })).toMatchInlineSnapshot(`"18.55.fwsp"`);
    expect(token('flutter', 'dp', { layout: 'custom:mine', custom: '{"strategies":[{"id":"mine","extends":"power"}]}' })).toMatchInlineSnapshot(`"13.14.cdp(mine)"`);
  });
  it.each(PLATFORMS.map((p) => p.id))('%s theme file', (platform) => {
    const entries = [{ name: 'space-16', value: 16, kind: 'space' }, { name: 'Título/Grande', value: 24, kind: 'text' }, { name: '2xl', value: 32, kind: 'radius' }, { name: 'border.thin', value: 1, kind: 'fixed' }] as const;
    expect(themeFile(entries, settings({ platform }), BASE).text).toMatchSnapshot();
  });
  it('tells which names would clash', () => {
    expect(themeFile([{ name: 'a-b', value: 1, kind: 'space' }, { name: 'aB', value: 2, kind: 'space' }], settings(), BASE).clashes).toEqual(['aB']);
  });
  it('writes the contract of the project', () => {
    expect(JSON.parse(projectConfig(settings({ platform: 'flutter' }), BASE, { host: 'pixso', name: 'Home' }))).toMatchObject({ targets: [{ platform: 'flutter', library: 'appdimens-flutter' }], strategy: { layout: 'auto', text: 'auto' }, design: { source: 'other', baseScreen: { width: 390, orientation: 'portrait', source: 'pixso: Home' } } });
  });
});

describe('inspect', () => {
  const card = node({ name: 'Card', kind: 'frame', width: 300, height: 1, widthMode: 'fill', props: { gap: 8, crossGap: 8, padTop: 12, padBottom: 12, padLeft: 16, padRight: 16, radiusTL: 999, radiusTR: 999, radiusBR: 999, radiusBL: 999 }, stroke: 1, bound: { gap: 'space/sm' } });
  it('joins equal sides and marks what is not converted', () => {
    expect(rowsOf(card).map((r) => [r.label, r.value, r.mode ?? r.kind, r.bound ?? ''])).toEqual([
      ['width', 300, 'fill', ''], ['height', 1, 'fixed', ''], ['gap', 8, 'space', 'space/sm'], ['paddingX', 16, 'space', ''], ['paddingY', 12, 'space', ''], ['radius', 999, 'fixed', ''], ['stroke', 1, 'fixed', '']]);
  });
  it('lists each size once, with how often it is used', () => {
    expect(scaleOf([card, card]).map((e) => [e.name, e.uses])).toEqual([['space-8', 2], ['space-12', 2], ['space-16', 2]]);
  });
});
