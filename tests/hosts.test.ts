import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, type PreviewOptions, type Settings } from '../src/core/model';
import { factorOf } from '../src/core/scaling';
import { screen, type Item, type Spec } from './fake/document';
import { figmaMock } from './fake/figma';
import { mastergoMock } from './fake/mastergo';
import { sketchMock } from './fake/sketch';
import { load, until } from './fake/run';

const web = vi.hoisted(() => ({ sketch: {} as any, sent: [] as string[], receive: undefined as undefined | ((json: string) => void) }));
vi.mock('sketch', () => ({ default: new Proxy({}, { get: (_, k) => web.sketch[k] }) }));
vi.mock('sketch-module-web-view/remote', () => ({ isWebviewPresent: () => web.receive !== undefined, sendToWebview: (_: string, script: string) => web.sent.push(script) }));
vi.mock('sketch-module-web-view', () => ({ default: class { webContents = { on: (name: string, run: (json: string) => void) => { if (name === 'appdimens') web.receive = run; } }; on() {} show() {} loadURL() {} } }));

interface Tool { root: Item; messages: any[]; send(message: unknown): void; select(...names: string[]): void; mock: any }
const sketchHost = await import('../src/hosts/sketch');

const tools: Record<string, (specs: Spec[]) => Tool> = {
  figma(specs) { const m = figmaMock(specs); load('figma/code.js', { figma: m.api }); return { ...m, send: (x) => m.api.ui.onmessage(x), mock: m }; },
  pixso(specs) { const m = figmaMock(specs, { pixso: true }); load('pixso/code.js', { pixso: m.api }); return { ...m, send: (x) => m.api.ui.onmessage(x), mock: m }; },
  mastergo(specs) { const m = mastergoMock(specs); load('mastergo/code.js', { mg: m.api }); return { ...m, send: (x) => m.api.ui.onmessage(x), mock: m }; },
  sketch(specs) {
    const m = sketchMock(specs);
    Object.assign(web, { sketch: m.sketch, sent: [], receive: undefined });
    sketchHost.onRun();
    return { ...m, get messages() { return web.sent.map((s) => JSON.parse(/appdimens\((.*)\)$/s.exec(s)![1]!)); }, send: (x) => web.receive!(JSON.stringify(x)), mock: m };
  },
};
const T = { id: 't', name: 'T', width: 360, height: 640 };
async function preview(tool: Tool, settings: Partial<Settings> = {}, options: Partial<PreviewOptions> = {}): Promise<any> {
  const before = tool.messages.filter((m) => m.type === 'previewed' || m.type === 'error').length;
  const answers = () => tool.messages.filter((m) => m.type === 'previewed' || m.type === 'error').slice(before);
  tool.send({ type: 'preview', settings: { ...DEFAULT_SETTINGS, ...settings }, options: { infer: true, keepInstances: false, screens: [T], ...options } });
  await until(() => answers().length, 'preview');
  const answer = answers()[0];
  expect(answer.type, answer.message).toBe('previewed');
  return answer;
}
/** The same numbers Penpot itself gave for this screen (see docs/testing.md); only the widths of texts differ. */
const EXPECTED = `Home · T 360×640
  Logo 14.77,22.15 36.92×36.92 r 7.38
  Bell 315.69,25.85 29.54×29.54
  Title 14.77,73.85 155.08×31.38 font 25.85/31.38
  List 14.77,129.23 330.46×173.54 gap 11.08 pad 14.77 14.77 14.77 14.77 r 14.77
    Card 0 14.77,14.77 300.92×66.46 gap 7.38 pad 11.08 11.08 11.08 11.08 r 11.08
      Photo 11.08,11.08 44.31×44.31
      Name 62.77,11.08 66.46×17.72 font 14.77
    Card 1 14.77,92.31 300.92×66.46 gap 7.38 pad 11.08 11.08 11.08 11.08 r 11.08
      Photo 11.08,11.08 44.31×44.31
      Name 62.77,11.08 66.46×17.72 font 14.77
  Wide 14.77,369.23 330.46×55.38
    Badge 293.54,9.23 27.69×27.69
  Copy 92.31,443.08 110.77×36.92 gap 0 pad 9.23 9.23 9.23 9.23
    Label 9.23,9.23 19.38×15.51 font 12.92
  Mixed 14.77,498.46 330.46×53.17 font 22.15+14.77
  Group 92.31,488.62 64.62×46.15
    A 0,0 46.15×46.15
    B 36.92,9.23 27.69×27.69
  Icon [fixed] 183.08,487.08 20×20
  Line 0,579.92 360×1
  Bar 0,580.92 360×59.08`.split('\n');
const made = (tool: Tool, name = 'Home · T') => tool.root.children.filter((c) => c.name === name);

describe.each(Object.keys(tools))('%s', (name) => {
  const open = (specs: Spec[] = [screen()]) => tools[name]!(specs);
  // Sketch cannot read the sizes inside one text; there the text takes the first one.
  const lines = (list: string[]) => (name === 'sketch' ? list.filter((l) => !l.includes('Mixed')) : list);

  it('adapts every kind of layer and leaves the original alone', async () => {
    const tool = open();
    const original = tool.root.children[0]!.print();
    tool.select('Home');
    const answer = await preview(tool);
    expect(answer.results).toEqual([{ screen: 'Home · T', overflow: [], missingFonts: [] }]);
    expect(lines(made(tool)[0]!.print())).toEqual(lines(EXPECTED));
    expect(tool.root.children[0]!.print()).toEqual(original);
  });

  it('gives the design back when the target is the base screen', async () => {
    const tool = open();
    tool.select('Card 1');
    await preview(tool, {}, { screens: [{ ...T, width: 390, height: 844 }] });
    const [title, ...rest] = tool.root.children[0]!.print();
    expect(lines(made(tool)[0]!.print())).toEqual(lines([title!.replace('Home', 'Home · T'), ...rest]));
  });

  it('divides a design drawn at 3 px per unit', async () => {
    const tool = open();
    tool.root.children[0]!.rescale(3);
    tool.root.children[0]!.children.find((c) => c.name.startsWith('Icon'))!.resize(20, 20);
    tool.select('Home');
    await preview(tool, { drawnAt: 3 });
    const skip = (l: string) => !/Icon|Line/.test(l); // drawn at 3 px a line is no longer a hairline
    expect(lines(made(tool)[0]!.print()).filter(skip)).toEqual(lines(EXPECTED).filter(skip));
  });

  it('never puts a preview on something else', async () => {
    const tool = open([screen(), { name: 'Other', x: 500, y: 100, w: 300, h: 300 }]);
    tool.select('Home');
    const screens = [T, { ...T, id: 'u', name: 'U', width: 834, height: 1194 }];
    await preview(tool, {}, { screens });
    await preview(tool, {}, { screens });
    const all = tool.root.children;
    expect(all).toHaveLength(6);
    for (const a of all) for (const b of all) if (a !== b) expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${a.name} / ${b.name}`).toBe(true);
  });

  it('says what no longer fits', async () => {
    const tool = open([{ name: 'Home', w: 390, h: 844, children: [{ name: 'Low', x: 20, y: 500, w: 100, h: 160 }] }]);
    tool.select('Home');
    expect((await preview(tool)).results[0].overflow).toEqual([]);
    expect((await preview(tool, {}, { screens: [{ ...T, height: 420 }] })).results[0].overflow).toEqual(['Low']);
  });

  it('answers the interface: settings, selection, errors', async () => {
    const tool = open();
    tool.send({ type: 'save', settings: { ...DEFAULT_SETTINGS, layout: 'fluid' } });
    tool.select('Card 0');
    tool.send({ type: 'ready' });
    await until(() => tool.messages.some((m) => m.type === 'selection'), 'selection');
    const init = tool.messages.find((m) => m.type === 'init');
    expect(init.settings.layout).toBe('fluid');
    expect(init.capabilities.host).toBe(name);
    const selection = tool.messages.find((m) => m.type === 'selection');
    expect(selection.root).toEqual({ name: 'Home', width: 390, height: 844 });
    expect(selection.nodes[0]).toMatchObject({ name: 'Card 0', layout: 'row', widthMode: 'fill', heightMode: 'hug', props: { gap: 8, padTop: 12, radiusTL: 12 } });
    tool.select();
    tool.send({ type: 'preview', settings: DEFAULT_SETTINGS, options: { infer: true, keepInstances: false, screens: [T] } });
    await until(() => tool.messages.some((m) => m.type === 'error'), 'error');
    expect(tool.messages.find((m) => m.type === 'error').message).toBe('noScreen');
  });

  it('leaves nothing behind when it fails', async () => {
    const tool = open();
    tool.select('Home');
    tool.send({ type: 'preview', settings: { ...DEFAULT_SETTINGS, layout: 'nope' }, options: { infer: true, keepInstances: false, screens: [T] } });
    await until(() => tool.messages.some((m) => m.type === 'error'), 'error');
    expect(tool.root.children).toHaveLength(1);
  });
});

describe('component copies', () => {
  it.each(['figma', 'pixso', 'mastergo'])('%s scales a linked copy as one piece', async (name) => {
    const tool = tools[name]!([screen()]);
    tool.select('Home');
    await preview(tool, {}, { keepInstances: true });
    const copy = made(tool)[0]!.children.find((c) => c.name === 'Copy')!;
    expect(copy.type).toBe('instance');
    expect(copy.print()[0]).toBe('Copy 110.77×36.92 gap 0 pad 9.23 9.23 9.23 9.23');
  });
  it.each(['figma', 'pixso', 'mastergo'])('%s never makes a second main component', async (name) => {
    const tool = tools[name]!([{ ...screen(), type: 'component' }]);
    tool.select('Home');
    await preview(tool);
    expect(made(tool)[0]!.type).toBe('frame');
  });
});

describe('figma', () => {
  it('names the texts whose font is missing and goes on', async () => {
    const m = figmaMock([screen()], { missingFont: 'Title' });
    load('figma/code.js', { figma: m.api });
    m.select('Home');
    const answer = await preview({ ...m, send: (x) => m.api.ui.onmessage(x), mock: m });
    expect(answer.results[0].missingFonts).toEqual(['Title']);
  });
  it('keeps a preview in the section of its screen', async () => {
    const m = figmaMock([{ name: 'Flow', type: 'section', w: 3000, h: 2000, children: [{ ...screen(), x: 50, y: 60 }] }]);
    load('figma/code.js', { figma: m.api });
    m.select('Home');
    await preview({ ...m, send: (x) => m.api.ui.onmessage(x), mock: m });
    expect(m.root.children[0]!.children.map((c) => [c.name, c.x, c.y])).toEqual([['Home', 50, 60], ['Home · T', 520, 60]]);
  });

  const table = { name: 'AppDimens', screens: ['Base', 'Tablet'], tokens: [{ name: 'space/md', kind: 'space', values: [16, 23.53] }, { name: 'font/body', kind: 'text', values: [14, 20.59] }] };
  it('writes one mode per screen, and again without duplicates', async () => {
    const m = figmaMock([]);
    load('figma/code.js', { figma: m.api });
    for (let i = 1; i <= 2; i++) {
      m.api.ui.onmessage({ type: 'writeTokens', table });
      await until(() => m.messages.filter((x) => x.type === 'wroteTokens').length === i, 'answer');
    }
    expect(m.collections.map((c) => [c.name, c.modes.map((x: any) => x.name)])).toEqual([['AppDimens', ['Base', 'Tablet']]]);
    expect(m.variables.map((v) => [v.name, Object.values(v.valuesByMode), v.scopes])).toEqual([['space/md', [16, 23.53], ['GAP', 'WIDTH_HEIGHT']], ['font/body', [14, 20.59], ['FONT_SIZE']]]);
  });
  it('uses one collection per screen when the plan allows a single mode', async () => {
    const m = figmaMock([], { maxModes: 1 });
    load('figma/code.js', { figma: m.api });
    m.api.ui.onmessage({ type: 'writeTokens', table });
    await until(() => m.messages.some((x) => x.type === 'wroteTokens'), 'answer');
    expect(m.collections.map((c) => c.name)).toEqual(['AppDimens', 'AppDimens · Tablet']);
  });

  it('writes the code in Dev Mode, with the settings of the file', async () => {
    const m = figmaMock([screen()], { editorType: 'dev', mode: 'codegen' });
    m.data.set('appdimens/settings', JSON.stringify({ ...DEFAULT_SETTINGS, layout: 'scaled', text: 'scaled' }));
    load('figma/code.js', { figma: m.api });
    m.select('Card 0');
    const parts = await m.handlers['codegen.generate']!({ node: m.api.currentPage.selection[0], language: 'android-compose' });
    expect(parts[0].title).toBe('AppDimens · 390×844 · scaled');
    expect(parts[0].code.split('\n')).toEqual(['gap: 6.15.sdp', 'padding: 9.23.sdp', 'radius: 9.23.sdp']);
    expect(parts[1].language).toBe('KOTLIN');
    expect(parts[1].code).toContain('object Dimens {');
  });
});

describe('mastergo', () => {
  it('writes modes, and collections where they are limited', async () => {
    const table = { name: 'AppDimens', screens: ['Base', 'Tablet'], tokens: [{ name: 'space/md', kind: 'space', values: [16, 23.53] }] };
    for (const [maxModes, names] of [[9, ['AppDimens']], [1, ['AppDimens', 'AppDimens · Tablet']]] as const) {
      const m = mastergoMock([], { maxModes });
      load('mastergo/code.js', { mg: m.api });
      m.api.ui.onmessage({ type: 'writeTokens', table });
      await until(() => m.messages.some((x) => x.type === 'wroteTokens'), 'answer');
      expect(m.collections.map((c) => c.name)).toEqual(names);
      expect(m.variables.flatMap((v) => Object.values(v.modes))).toEqual([16, 23.53]);
    }
  });
});

describe('sketch', () => {
  it('ships a script with the two handlers its manifest names', () => {
    const scripts: string[] = [];
    const view = { isKindOfClass: (c: string) => c === 'web', evaluateJavaScript_completionHandler: (s: string) => scripts.push(s) };
    const panel = { contentView: () => ({ subviews: () => [view] }) };
    const m = sketchMock([screen()]);
    m.select('Logo');
    const context = load('sketch/AppDimens.sketchplugin/Contents/Sketch/plugin.js', {
      require: (id: string) => { if (id !== 'sketch') throw new Error(`cannot require ${id}`); return m.sketch; }, module: { exports: {} }, exports: {},
      NSThread: { mainThread: () => ({ threadDictionary: () => ({ 'com.appdimens.plugin.window': panel }) }) }, WKInspectorWKWebView: 'inspector', WKWebView: 'web',
    });
    expect(typeof context.onRun).toBe('function');
    context.onSelectionChanged();
    return until(() => scripts.length, 'message').then(() => expect(scripts[0]).toContain('"name":"Logo"'));
  });
  it('reads the text styles as sizes', async () => {
    const tool = tools.sketch!([]);
    tool.send({ type: 'readTokens' });
    await until(() => tool.messages.length, 'tokens');
    expect(JSON.parse(tool.messages[0].json)).toEqual({ text: { 'Body/Large': { $type: 'dimension', $value: '18px' } } });
  });
});

it('the expected numbers are the AppDimens factor', () => {
  const s = { strategy: 'auto', axis: 's', aspect: false } as const;
  expect(16 * factorOf(s, T) / factorOf(s, { width: 390, height: 844 })).toBeCloseTo(14.77, 2);
});
