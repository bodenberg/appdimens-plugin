/** The interface as each tool shows it: the built page in a real browser, talking the way that tool talks. */
import { mkdirSync, readFileSync } from 'node:fs';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Capabilities, DesignNode, ToUi } from '../src/core/model';
import { dist } from './fake/run';

let browser: Browser;
beforeAll(async () => { browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}); mkdirSync('.cache/shots', { recursive: true }); });
afterAll(() => browser?.close());

const node = (n: Partial<DesignNode>): DesignNode => ({
  id: n.name!, name: '', kind: 'shape', x: 0, y: 0, width: 0, height: 0, rotated: false, layout: 'none', widthMode: 'fixed', heightMode: 'fixed', free: false, pinX: 'start', pinY: 'start', props: {}, children: [], ...n,
});
const card = node({
  name: 'Product card', kind: 'frame', layout: 'column', width: 358, height: 220, widthMode: 'fill', heightMode: 'hug', stroke: 1, bound: { gap: 'space/md' },
  props: { gap: 12, padTop: 16, padRight: 16, padBottom: 16, padLeft: 16, radiusTL: 12, radiusTR: 12, radiusBR: 12, radiusBL: 12 },
  children: [node({ name: 'Title', kind: 'text', width: 200, height: 24, props: { fontSize: 20, lineHeight: 28 } })],
});
const selection = (more: Partial<Extract<ToUi, { type: 'selection' }>> = {}): ToUi => ({ type: 'selection', nodes: [card], root: { name: 'Home', width: 390, height: 844 }, truncated: false, ...more });
const TOOLS: Record<string, { page: string; can: Omit<Capabilities, 'host'> }> = {
  figma: { page: 'figma/ui.html', can: { preview: true, keepInstances: true, writeTokens: 'variables' } },
  pixso: { page: 'pixso/ui.html', can: { preview: true, keepInstances: true, writeTokens: 'variables' } },
  mastergo: { page: 'mastergo/ui.html', can: { preview: true, keepInstances: true, writeTokens: 'variables' } },
  penpot: { page: 'penpot/ui.html', can: { preview: true, keepInstances: true, writeTokens: 'tokens' } },
  sketch: { page: 'sketch/AppDimens.sketchplugin/Contents/Resources/ui.html', can: { preview: true, keepInstances: false, writeTokens: null } },
};

interface Ui { page: Page; sent(): Promise<any[]>; say(message: ToUi): Promise<void>; errors: string[] }
/** The page inside a frame of another origin, as the tools do it, with the little each of them adds. */
async function open(tool: string, { locale = 'en-US', scheme = 'light' as 'light' | 'dark' } = {}): Promise<Ui> {
  const context = await browser.newContext({ viewport: { width: 380, height: 640 }, locale, colorScheme: scheme });context.setDefaultTimeout(3000);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const html = readFileSync(dist(TOOLS[tool]!.page), 'utf8');
  await page.route('http://tool.test/**', (r) => r.fulfill({ contentType: 'text/html', body: tool === 'sketch' ? html : '<body style="margin:0"><script>window.got=[];addEventListener("message",e=>got.push(e.data))</script><iframe sandbox="allow-scripts" style="border:0;width:100%;height:100vh;display:block"></iframe>' }));
  if (tool === 'sketch') await page.addInitScript(() => { (window as any).got = []; (window as any).postMessage = (name: string, json: string) => (window as any).got.push([name, JSON.parse(json)]); });
  await page.goto('http://tool.test/');
  if (tool !== 'sketch') await page.evaluate((h) => { document.querySelector('iframe')!.srcdoc = h; }, html);
  await page.waitForFunction(() => (window as any).got.length > 0);
  const wrapped = tool === 'figma' || tool === 'pixso';
  const ui: Ui = {
    page, errors,
    sent: async () => (await page.evaluate(() => (window as any).got) as any[]).map((m) => (tool === 'sketch' ? (expect(m[0]).toBe('appdimens'), m[1]) : wrapped ? m.pluginMessage : m)),
    say: (message) => page.evaluate(([m, t, w]) => { if (t === 'sketch') (window as any).appdimens(m); else (document.querySelector('iframe') as HTMLIFrameElement).contentWindow!.postMessage(w ? { pluginMessage: m } : m, '*'); }, [message, tool, wrapped] as const),
  };
  expect((await ui.sent())[0]).toEqual({ type: 'ready' });
  await ui.say({ type: 'init', capabilities: { host: tool as Capabilities['host'], ...TOOLS[tool]!.can }, settings: null });
  return ui;
}
const inside = (ui: Ui) => ui.page.frames().at(-1)!;
const last = async (ui: Ui, type: string) => { await expect.poll(async () => (await ui.sent()).some((m) => m.type === type)).toBe(true); return (await ui.sent()).filter((m) => m.type === type).at(-1); };

describe.each(Object.keys(TOOLS))('%s', (tool) => {
  it('goes from the selection to a preview and back', async () => {
    const ui = await open(tool);
    const f = inside(ui);
    await f.getByText('Select a screen, or anything inside one').waitFor();
    await ui.say(selection());
    await f.getByRole('heading', { name: 'Home' }).waitFor();
    expect(await f.locator('#keep').count()).toBe(TOOLS[tool]!.can.keepInstances ? 1 : 0);
    await f.locator('#t-small-phone').uncheck();
    await f.locator('#add-width').fill('800');
    await f.locator('#add-height').fill('600');
    await f.locator('#add').click();
    await f.getByRole('button', { name: 'Create 3 previews' }).click();
    const sent = await last(ui, 'preview');
    expect(sent.options.screens.map((s: any) => s.id)).toEqual(['iphone-16-pro-max', 'ipad-pro-11', '800x600']);
    expect((await last(ui, 'save')).settings.targets).toEqual(['iphone-16-pro-max', 'ipad-pro-11', '800x600']);
    expect(await f.locator('#create').isDisabled()).toBe(true);
    await ui.say({ type: 'previewed', results: [{ screen: 'Home · iPad', overflow: ['Button'], missingFonts: [] }] });
    await f.getByText('Home · iPad: no longer fits inside its parent').waitFor();
    await ui.page.screenshot({ path: `.cache/shots/${tool}.png` });
    expect(ui.errors).toEqual([]);
    await ui.page.context().close();
  });
});

describe('interface', () => {
  it('writes code for the chosen library and copies it', async () => {
    const ui = await open('figma', { locale: 'pt-BR', scheme: 'dark' });
    const f = inside(ui);
    await ui.say(selection());
    await f.getByRole('tab', { name: 'Código' }).click();
    const row = f.getByRole('row', { name: /Espaço entre itens/ });
    expect((await row.innerText()).replace(/\s+/g, ' ')).toBe('Espaço entre itens space/md 12 9.23.asdp');
    expect(await f.getByRole('row', { name: /^Largura/ }).innerText()).toContain('preenche');
    await f.locator('#platform').selectOption('react-native');
    await f.getByRole('button', { name: 'asdp(9.23)' }).first().click();
    await f.getByRole('button', { name: 'Copiado' }).waitFor();
    expect(await f.locator('pre').innerText()).toContain('export const dimens');
    expect(await f.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
    await ui.page.screenshot({ path: '.cache/shots/code.png' });
    expect(ui.errors).toEqual([]);
    await ui.page.context().close();
  });

  it('reads a token file and writes one mode per screen', async () => {
    const ui = await open('figma');
    const f = inside(ui);
    await ui.say(selection());
    await f.getByRole('tab', { name: 'Tokens' }).click();
    await f.locator('#token-file').setInputFiles({ name: 'tokens.css', mimeType: 'text/css', buffer: Buffer.from(':root{--space-md:16px;--font-size-body:14px;--border-thin:1px;--z-index:4}') });
    await f.getByRole('row', { name: /space-md/ }).waitFor();
    await f.getByRole('button', { name: 'Write one mode per screen' }).click();
    const { table } = await last(ui, 'writeTokens');
    expect(table.screens).toHaveLength(4);
    expect(table.tokens.find((t: any) => t.name === 'space-md')).toEqual({ name: 'space-md', kind: 'space', values: [16, 14.77, 18.05, 23.53] });
    expect(table.tokens.find((t: any) => t.name === 'border-thin').values).toEqual([1, 1, 1, 1]);
    await f.locator('#token-file').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{oops') });
    await f.getByRole('alert').waitFor();
    await ui.page.context().close();
  });

  it('explains a wrong custom file, and offers the strategies of a right one', async () => {
    const ui = await open('figma');
    const f = inside(ui);
    await ui.say(selection());
    await f.getByText('More settings').click();
    await f.locator('#custom').fill('{"strategies":[{"id":"mine","extends":"nothing"}]}');
    await f.locator('#custom').blur();
    await f.getByRole('alert').getByText("extends unknown strategy 'nothing'").waitFor();
    await f.locator('#custom').fill('{"strategies":[{"id":"mine","extends":"power"}]}');
    await f.locator('#custom').blur();
    await f.locator('#layout').selectOption('custom:mine');
    expect((await last(ui, 'save')).settings.custom).toContain('mine');
    await f.getByRole('tab', { name: 'Code' }).click();
    await f.getByRole('button', { name: /^[\d.]+\.cdp\(mine\)$/ }).first().waitFor();
    expect(ui.errors).toEqual([]);
    await ui.page.context().close();
  });

  it('offers to divide a design drawn in physical pixels', async () => {
    const ui = await open('penpot');
    const f = inside(ui);
    await ui.say(selection({ root: { name: 'Home', width: 1170, height: 2532 } }));
    await f.getByRole('button', { name: 'Use 3 px per unit' }).click();
    expect((await last(ui, 'save')).settings.drawnAt).toBe(3);
    // What is written back is in the design's own pixels, and the drawn screen keeps its exact values.
    await f.getByRole('tab', { name: 'Tokens' }).click();
    await f.locator('#token-file').setInputFiles({ name: 'tokens.css', mimeType: 'text/css', buffer: Buffer.from(':root{--space-md:8px;--border-thin:1px}') });
    await f.locator('#write-tokens').click();
    expect((await last(ui, 'writeTokens')).table.tokens.map((t: any) => t.values)).toEqual([[8, 7.38, 9.03, 11.76], [1, 1, 1, 1]]);
    await ui.page.context().close();
  });

  it('shows names from the design as text, never as markup', async () => {
    const ui = await open('figma');
    const f = inside(ui);
    await ui.say(selection({ root: { name: '<img src=x onerror=alert(1)>', width: 390, height: 844 } }));
    await f.getByRole('heading', { name: '<img src=x onerror=alert(1)>' }).waitFor();
    expect(await f.locator('img').count()).toBe(0);
    await ui.page.context().close();
  });

  it('works with the keyboard and gives every control a name', async () => {
    const ui = await open('figma');
    const f = inside(ui);
    await ui.say(selection());
    await f.getByRole('tab', { name: 'Preview' }).focus();
    await ui.page.keyboard.press('ArrowRight');
    expect(await f.getByRole('tab', { name: 'Code' }).getAttribute('aria-selected')).toBe('true');
    expect(await f.evaluate(() => document.activeElement?.id)).toBe('tab-code');
    const nameless = await f.evaluate(() => [...document.querySelectorAll('button,select,input:not([hidden]),textarea')].filter((e) => !(e.textContent?.trim() || e.getAttribute('aria-label') || (e as HTMLInputElement).labels?.[0]?.textContent?.trim())).map((e) => e.outerHTML));
    expect(nameless).toEqual([]);
    expect(await f.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await ui.page.context().close();
  });
});
