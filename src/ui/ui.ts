import { PLATFORMS, projectConfig, themeFile, tokenFor, type ThemeEntry } from '../core/code';
import { rowsOf, scaleOf, type Row } from '../core/inspect';
import { DEFAULT_SETTINGS, type Capabilities, type DesignNode, type PreviewOptions, type PreviewResult, type Settings, type TargetScreen, type ToUi } from '../core/model';
import { customOf, layoutScale, textScale } from '../core/plan';
import { factorOf, readCustomStrategies, readsAxis, round, STRATEGIES, type Kind, type Screen } from '../core/scaling';
import { baseOf, looksLikePhysicalPx, screenById, SCREENS } from '../core/screens';
import { parseTokens as parse } from '../vendor/kit/tokens.mjs';
import { openBridge } from './bridge';
import { copyText, h } from './dom';
import { isKey, setLocale, t, type Key } from './i18n';

type Tab = 'preview' | 'code' | 'tokens';
interface Tokens { text: string; ext: string; mode: string | undefined }

interface ParsedTokens { modes: string[]; tokens: ThemeEntry[]; skipped: { name: string; reason: string }[] }
const parseTokens = parse as unknown as (text: string, options: { ext: string; mode?: string }) => ParsedTokens;

let capabilities: Capabilities = { host: 'figma', preview: true, keepInstances: true, writeTokens: null };
let settings: Settings = { ...DEFAULT_SETTINGS };
let selection: Extract<ToUi, { type: 'selection' }> = { type: 'selection', nodes: [], root: null, truncated: false };
let tab: Tab = 'preview';
let options: Omit<PreviewOptions, 'screens'> = { infer: true, keepInstances: false };
let working = false;
let results: PreviewResult[] | null = null;
let tokens: Tokens | null = null;
let wrote: string[] | null = null;
let error: string | null = null;
let moreOpen = false;
let ownSize = false;
let customDraft: string | null = null;

const app = document.getElementById('app')!;
const send = openBridge(receive);

const size = (s: { width: number; height: number }) => `${round(s.width)}×${round(s.height)}`;
const shortName = (name: string) => name.replace(/\s*\(.*\)$/, '').replace(/^Compose Devices\./, 'Compose ').replace(/^Figma "(.*)"$/, 'Figma $1');
const base = (): (Screen & { id?: string; name?: string }) | null => baseOf(settings, selection.root);
const targets = (): TargetScreen[] => settings.targets.map(screenById).filter((s): s is TargetScreen => s !== null);
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));

let saving: ReturnType<typeof setTimeout> | undefined;
function change(next: Partial<Settings>): void {
  settings = { ...settings, ...next };
  results = null;
  wrote = null;
  error = null;
  clearTimeout(saving);
  saving = setTimeout(() => send({ type: 'save', settings }), 300);
  render();
}

function receive(message: ToUi): void {
  switch (message.type) {
    case 'init':
      capabilities = message.capabilities;
      if (message.settings) settings = message.settings;
      setLocale(message.locale ?? navigator.language);
      if (!capabilities.preview) tab = 'code';
      break;
    case 'selection': selection = message; error = null; break;
    case 'previewed': working = false; results = message.results; break;
    case 'tokens': tokens = { text: message.json, ext: '.json', mode: undefined }; break;
    case 'wroteTokens': wrote = message.collections; break;
    case 'theme': told = message.theme; return readTheme();
    case 'error': working = false; error = message.message; break;
  }
  render();
}

// ------------------------------------------------------------------------------------------------ parts

type Option = [value: string, label: string] | { group: string; options: [string, string][] };
function select(id: string, label: string, value: string, choices: Option[], pick: (value: string) => void, disabled = false): HTMLElement {
  const option = ([v, text]: [string, string]) => h('option', { value: v, selected: v === value }, text);
  return h('label', { class: 'field' }, h('span', {}, label),
    h('select', { id, disabled, onchange: (e: Event) => pick((e.target as HTMLSelectElement).value) },
      choices.map((c) => (Array.isArray(c) ? option(c) : h('optgroup', { label: c.group }, c.options.map(option))))));
}
function number(id: string, label: string, value: number, pick: (value: number) => void): HTMLElement {
  return h('label', { class: 'field' }, h('span', {}, label), h('input', { id, type: 'number', min: '1', step: 'any', value: String(value), onchange: (e: Event) => {
    const n = Number((e.target as HTMLInputElement).value);
    if (n > 0 && Number.isFinite(n)) pick(n);
    else render();
  } }));
}
function check(id: string, label: string, checked: boolean, pick: (value: boolean) => void, hint?: string): HTMLElement {
  return h('label', { class: 'check' }, h('input', { id, type: 'checkbox', checked, onchange: (e: Event) => pick((e.target as HTMLInputElement).checked) }),
    h('span', {}, label, hint ? h('span', { class: 'soft' }, h('br'), hint) : null));
}
function copyButton(id: string, label: string, text: () => string): HTMLElement {
  return h('button', { id, class: 'plain', type: 'button', onclick: (e: Event) => {
    const button = e.currentTarget as HTMLButtonElement;
    if (!copyText(text())) return;
    button.textContent = t('copied');
    setTimeout(() => { button.textContent = label; }, 1200);
  } }, label);
}
const note = (kind: '' | 'warn' | 'bad', ...children: Parameters<typeof h>[2][]) => h('div', { class: `note ${kind}`, role: kind === 'bad' ? 'alert' : 'status' }, ...children);

const GROUPS: [string, (s: TargetScreen) => boolean][] = [
  ['Android', (s) => /android|phone \(|compose|tablet \(/i.test(s.name) && s.device !== 'tv'],
  ['Apple', (s) => /^ip/.test(s.id)],
  ['Web', (s) => s.id.startsWith('web')],
  ['TV', (s) => s.device === 'tv'],
];
/** The catalog names some sizes twice (a device and its Compose or Figma preset); one of each is enough to choose from. */
const grouped = () => GROUPS.map(([group, has]) => ({ group, screens: SCREENS.filter(has).filter((s, i, all) => all.findIndex((x) => size(x) === size(s)) === i) }));

// ------------------------------------------------------------------------------------------------ setup

function strategies(): Option[] {
  let custom: string[] = [];
  try { custom = settings.custom.trim() ? [...readCustomStrategies(settings.custom).strategies.keys()] : []; } catch { /* told where it is typed */ }
  return [
    ...STRATEGIES.map((s): [string, string] => [s.id, s.id]),
    ...custom.map((id): [string, string] => [`custom:${id}`, t('customOption', { id })]),
  ];
}

function applyCustom(json: string): void {
  let ids: string[] = [];
  customDraft = json;
  try {
    ids = json.trim() ? [...readCustomStrategies(json).strategies.keys()] : [];
  } catch {
    return render();
  }
  customDraft = null;
  // A strategy that is no longer in the file cannot stay chosen.
  const keep = (s: string) => (s.startsWith('custom:') && !ids.includes(s.slice(7)) ? 'auto' : s);
  change({ custom: json, layout: keep(settings.layout), text: keep(settings.text) });
}

function setup(): HTMLElement {
  const known = settings.base?.id && screenById(settings.base.id) ? settings.base.id : settings.base ? 'own' : '';
  const value = ownSize ? 'own' : known;
  const fromSelection = selection.root ? t('fromSelectionSize', { size: size(selection.root) }) : t('fromSelection');
  const current = base() ?? { width: 390, height: 844 };
  const setOwn = (next: Partial<Screen>) => change({ base: { width: current.width, height: current.height, ...next } });
  const physical = selection.root && settings.drawnAt === 1 && !settings.base && looksLikePhysicalPx(selection.root);
  const density = physical ? guessDensity(selection.root!) : null;
  let customError: string | null = null;
  if (customDraft !== null) try { readCustomStrategies(customDraft); } catch (e) { customError = reason(e); }
  const usesAxis = readsAxis(settings.layout) || readsAxis(settings.text);

  return h('section', { class: 'setup' },
    select('base', t('baseScreen'), value, [['', fromSelection], ...grouped().map((g) => ({ group: g.group, options: g.screens.map((s): [string, string] => [s.id, `${shortName(s.name)} · ${size(s)}`]) })), ['own', t('ownSize')]], (id) => {
      ownSize = id === 'own';
      if (id === 'own') return setOwn({});
      const s = screenById(id);
      change({ base: s && { id: s.id, name: s.name, width: s.width, height: s.height, ...(s.density ? { density: s.density } : {}), ...(s.device ? { device: s.device } : {}) } });
    }),
    value === 'own' ? h('div', { class: 'pair' }, number('base-width', t('width'), current.width, (width) => setOwn({ width })), number('base-height', t('height'), current.height, (height) => setOwn({ height }))) : null,
    density ? note('warn', h('div', { class: 'row apart' }, h('span', {}, t('physical', { size: size(selection.root!) })),
      h('button', { id: 'use-density', class: 'plain', type: 'button', onclick: () => change({ drawnAt: density }) }, t('use', { n: density })))) : null,
    h('div', { class: 'pair' },
      select('layout', t('layoutStrategy'), settings.layout, strategies(), (layout) => change({ layout })),
      select('text', t('textStrategy'), settings.text, strategies(), (text) => change({ text }))),
    h('details', { open: moreOpen, ontoggle: (e: Event) => { moreOpen = (e.target as HTMLDetailsElement).open; } },
      h('summary', {}, t('more')),
      h('div', { class: 'stack' },
        h('div', { class: 'pair' },
          select('axis', t('axis'), settings.axis, [['s', t('axisS')], ['w', t('axisW')], ['h', t('axisH')]], (axis) => change({ axis: axis as Settings['axis'] }), !usesAxis),
          select('drawn-at', t('drawnAt'), String(settings.drawnAt), [...new Set([1, 1.5, 2, 2.625, 3, 3.5, 4, settings.drawnAt])].sort((a, b) => a - b).map((n): [string, string] => [String(n), n === 1 ? t('drawnAt1') : t('drawnAtValue', { n })]), (n) => change({ drawnAt: Number(n) }))),
        check('aspect', t('aspect'), settings.aspect, (aspect) => change({ aspect })),
        h('label', { class: 'field' }, h('span', {}, t('custom')),
          h('textarea', { id: 'custom', spellcheck: false, value: customDraft ?? settings.custom, 'aria-invalid': customError ? 'true' : undefined, onchange: (e: Event) => applyCustom((e.target as HTMLTextAreaElement).value) })),
        customError ? note('bad', customError) : h('p', { class: 'soft' }, t('customHint')))));
}

/** The density that turns the drawn size into a screen people have. */
function guessDensity(root: { width: number; height: number }): number {
  const score = (d: number) => Math.min(...SCREENS.map((s) => Math.abs(s.width - root.width / d) + Math.abs(s.height - root.height / d) / 10));
  return [3, 2, 1.5, 2.625, 3.5, 4].reduce((best, d) => (score(d) < score(best) - 0.01 ? d : best));
}

// ------------------------------------------------------------------------------------------------ preview

/** Every chosen screen to scale, sharing a corner with the base one. */
function sizesDrawing(from: Screen, list: TargetScreen[]): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const all = [from, ...list];
  const w = Math.max(...all.map((s) => s.width));
  const hh = Math.max(...all.map((s) => s.height));
  const svg = document.createElementNS(NS, 'svg');
  const pad = Math.max(w, hh) * 0.01;
  svg.setAttribute('viewBox', `${-pad} ${-pad} ${w + pad * 2} ${hh + pad * 2}`);
  svg.setAttribute('preserveAspectRatio', 'xMidYMax meet');
  svg.setAttribute('class', 'sizes');
  svg.setAttribute('aria-hidden', 'true');
  for (const [i, s] of all.map((x, n) => [n, x] as const).sort((a, b) => b[1].width * b[1].height - a[1].width * a[1].height)) {
    const rect = document.createElementNS(NS, 'rect');
    for (const [k, v] of Object.entries({ x: 0, y: hh - s.height, width: s.width, height: s.height, rx: Math.max(w, hh) * 0.012, class: i === 0 ? 'base' : 'on' })) rect.setAttribute(k, String(v));
    svg.append(rect);
  }
  return svg;
}

function previewPanel(): Node[] {
  const from = base();
  if (!selection.root || !from) return [h('p', { class: 'empty' }, t('previewEmpty'))];
  const chosen = new Set(settings.targets);
  const own = targets().filter((s) => !SCREENS.some((d) => d.id === s.id));
  const factor = (s: Screen): string => {
    try {
      const custom = customOf(settings);
      return `×${(factorOf(layoutScale(settings), s, 'dp', custom) / factorOf(layoutScale(settings), from, 'dp', custom)).toFixed(2)}`;
    } catch { return '–'; }
  };
  const toggle = (id: string, on: boolean) => change({ targets: on ? [...settings.targets, id] : settings.targets.filter((x) => x !== id) });
  const list = (screens: readonly TargetScreen[]) => h('ul', { class: 'devices' }, screens.map((s) => h('li', {}, h('label', {},
    h('input', { id: `t-${s.id}`, type: 'checkbox', checked: chosen.has(s.id), onchange: (e: Event) => toggle(s.id, (e.target as HTMLInputElement).checked) }),
    h('span', { class: 'name' }, shortName(s.name)), h('span', { class: 'num' }, size(s)), h('span', { class: 'num' }, factor(s))))));
  // Not a form: some tools show this page in a frame that may not submit one.
  const add = () => {
    const id = `${Number(added.width.value)}x${Number(added.height.value)}`;
    if (screenById(id) && !chosen.has(id)) toggle(id, true);
  };
  const onkeydown = (e: Event) => { if ((e as KeyboardEvent).key === 'Enter') add(); };
  const added = { width: h('input', { id: 'add-width', onkeydown, type: 'number', min: '1', placeholder: t('width'), 'aria-label': t('width') }), height: h('input', { id: 'add-height', onkeydown, type: 'number', min: '1', placeholder: t('height'), 'aria-label': t('height') }) };
  return [
    h('h2', { class: 'name' }, selection.root.name),
    sizesDrawing(from, targets()),
    ...(own.length ? [list(own)] : []),
    ...grouped().map((g) => h('div', {}, h('h2', {}, g.group), list(g.screens))),
    h('div', { class: 'stack' }, h('h2', {}, t('addSize')), h('div', { style: 'display:grid;grid-template-columns:1fr 1fr auto;gap:8px' }, added.width, added.height, h('button', { id: 'add', class: 'plain', type: 'button', onclick: add }, t('add')))),
    check('infer', t('infer'), options.infer, (infer) => { options = { ...options, infer }; }, t('inferHint')),
    ...(capabilities.keepInstances ? [check('keep', t('keep'), options.keepInstances, (keepInstances) => { options = { ...options, keepInstances }; }, t('keepHint'))] : []),
  ];
}

function previewFoot(): HTMLElement | null {
  if (!selection.root) return null;
  const screens = targets();
  const problems = (results ?? []).flatMap((r) => [
    ...(r.overflow.length ? [note('warn', t('overflow', { screen: r.screen }), names(r.overflow))] : []),
    ...(r.missingFonts.length ? [note('warn', t('fonts', { screen: r.screen }), names(r.missingFonts))] : []),
  ]);
  return h('footer', { class: 'foot' },
    results ? h('div', { class: 'stack', style: 'max-height:160px;overflow:auto' }, note('', results.length === 1 ? t('done1') : t('doneN', { n: results.length })), problems) : null,
    h('button', { id: 'create', class: 'primary', type: 'button', disabled: working || !screens.length, onclick: () => {
      working = true;
      results = null;
      error = null;
      send({ type: 'preview', settings, options: { ...options, screens } });
      render();
    } }, working ? t('working') : screens.length === 1 ? t('create1') : t('createN', { n: screens.length })),
    h('p', { class: 'soft' }, t('untouched')));
}
const names = (list: string[]) => h('ul', {}, list.slice(0, 12).map((n) => h('li', {}, n)), list.length > 12 ? h('li', {}, '…') : null);

// ------------------------------------------------------------------------------------------------ code

const platformSelect = () => select('platform', t('platform'), settings.platform, PLATFORMS.map((p): [string, string] => [p.id, p.label]), (platform) => change({ platform }));

function codeCell(code: string | null): HTMLElement {
  if (code === null) return h('span', { class: 'soft' }, t('noCall'));
  return h('button', { class: 'token', type: 'button', title: t('copy'), onclick: (e: Event) => {
    const button = e.currentTarget as HTMLButtonElement;
    if (!copyText(code)) return;
    button.textContent = t('copied');
    setTimeout(() => { button.textContent = code; }, 900);
  } }, code);
}

function sizesTable(rows: Row[], from: Screen): HTMLElement {
  return h('table', {}, h('tbody', {}, rows.map((r) => {
    const value = round(r.value / settings.drawnAt);
    const cell = r.mode ? h('span', { class: 'soft' }, t(r.mode === 'fill' ? 'fillsParent' : 'followsContent'))
      : r.kind === 'fixed' ? h('span', { class: 'soft' }, t('keepsSize', { n: value }))
        : codeCell(tokenFor(value, r.kind === 'text' ? 'sp' : 'dp', settings, from).code);
    return h('tr', {}, h('th', { scope: 'row', class: 'name' }, t(`l_${r.label}` as Key), r.bound ? h('span', { class: 'soft' }, h('br'), r.bound) : null), h('td', { class: 'num' }, String(value)), h('td', { class: 'code' }, cell));
  })));
}

function themeBlock(entries: ThemeEntry[], from: Screen): Node[] {
  const theme = themeFile(entries, settings, from);
  return [
    ...(theme.clashes.length ? [note('warn', t('clashes', { names: theme.clashes.join(', ') }))] : []),
    ...(theme.missing.length ? [note('warn', t('missing', { n: theme.missing.length }))] : []),
    h('div', { class: 'row apart' }, h('h2', {}, theme.file), copyButton('copy-theme', t('copy'), () => theme.text)),
    h('pre', { tabIndex: 0 }, theme.text),
  ];
}

function codePanel(): Node[] {
  const from = base();
  if (!selection.nodes.length) return [platformSelect(), h('p', { class: 'empty' }, t('codeEmpty'))];
  if (!from) return [platformSelect(), note('', t('needBase'))];
  const isScreen = (n: DesignNode) => n.kind === 'frame' && !!selection.root && n.name === selection.root.name && n.width === selection.root.width && n.height === selection.root.height;
  const scale = scaleOf(selection.nodes, selection.nodes.some(isScreen)).map((e) => ({ ...e, name: nameOf(e.kind, e.value / settings.drawnAt), value: e.value / settings.drawnAt }));
  const source = { host: capabilities.host, ...(selection.root ? { name: selection.root.name } : {}), ...(from.id ? { deviceId: from.id } : {}) };
  return [
    platformSelect(),
    ...(selection.truncated ? [note('warn', t('truncated'))] : []),
    ...selection.nodes.slice(0, 20).map((n) => {
      const rows = rowsOf(n, isScreen(n));
      return h('div', { class: 'stack' }, h('h2', { class: 'name' }, n.name), rows.length ? sizesTable(rows, from) : h('p', { class: 'soft' }, t('noSizes')));
    }),
    ...(scale.length ? [h('div', { class: 'stack' }, h('h2', {}, t('sizesUsed')), themeBlock(scale, from))] : []),
    h('div', {}, copyButton('copy-config', t('copyConfig'), () => projectConfig(settings, from, source))),
  ];
}
const nameOf = (kind: string, value: number) => `${kind}-${String(round(value)).replace('.', 'p').replace('-', 'minus-')}`;

// ------------------------------------------------------------------------------------------------ tokens

function tokensPanel(): Node[] {
  const from = base();
  const open = h('input', { id: 'token-file', type: 'file', accept: '.json,.css,.scss,.sass,.less,.pcss,.pen,.tokens', hidden: true, onchange: async (e: Event) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    tokens = { text: await file.text(), ext: /\.[^.]+$/.exec(file.name)?.[0] ?? '.json', mode: undefined };
    wrote = null;
    error = null;
    render();
  } });
  const top = [
    h('div', { class: 'stack' }, h('div', { class: 'row' },
      h('button', { id: 'read-tokens', class: 'plain', type: 'button', onclick: () => { wrote = null; error = null; send({ type: 'readTokens' }); } }, t('readTokens')),
      h('button', { id: 'open-tokens', class: 'plain', type: 'button', onclick: () => open.click() }, t('openFile')), open),
    h('p', { class: 'soft' }, t('tokensHint'))),
  ];
  if (!tokens) return top;
  let parsed: ParsedTokens;
  try {
    parsed = parseTokens(tokens.text, { ext: tokens.ext, ...(tokens.mode ? { mode: tokens.mode } : {}) });
  } catch (e) {
    return [...top, note('bad', t('badFile', { why: reason(e) }))];
  }
  if (!parsed.tokens.length) return [...top, h('p', { class: 'empty' }, t('tokensEmpty'))];
  if (!from) return [...top, note('', t('needBase'))];
  const entries = parsed.tokens.map((e) => ({ ...e, value: e.value / settings.drawnAt }));
  const can = capabilities.writeTokens;
  return [
    ...top,
    ...(parsed.modes.length > 1 ? [select('mode', t('mode'), tokens.mode ?? '', [...(tokens.mode ? [] : [['', '–'] as [string, string]]), ...parsed.modes.map((m): [string, string] => [m, m])], (mode) => { tokens = { ...tokens!, mode }; render(); })] : []),
    platformSelect(),
    h('table', {}, h('tbody', {}, entries.map((e) => h('tr', {}, h('th', { scope: 'row', class: 'name' }, e.name), h('td', { class: 'num' }, String(round(e.value))),
      h('td', { class: 'code' }, e.kind === 'fixed' || e.value === 0 ? h('span', { class: 'soft' }, t('keepsSize', { n: round(e.value) })) : codeCell(tokenFor(e.value, e.kind === 'text' ? 'sp' : 'dp', settings, from).code)))))),
    ...(parsed.skipped.length ? [h('details', {}, h('summary', {}, t('skipped', { n: parsed.skipped.length })), h('ul', { class: 'soft' }, parsed.skipped.map((s) => h('li', { class: 'name' }, `${s.name}: ${s.reason}`))))] : []),
    h('div', { class: 'stack' }, themeBlock(entries, from)),
    ...(can ? [h('div', { class: 'stack' },
      h('button', { id: 'write-tokens', class: 'primary', type: 'button', onclick: () => writeTokens(entries, from) }, t(can === 'variables' ? 'writeVariables' : 'writeSets')),
      h('p', { class: 'soft' }, t('writeHint')),
      wrote ? note('', t('wrote', { names: wrote.join(', ') })) : null)] : []),
  ];
}

function writeTokens(entries: ThemeEntry[], from: Screen & { name?: string }): void {
  error = null;
  try {
    const custom = customOf(settings);
    const screens = [{ ...from, name: from.name ?? size(from) }, ...targets().filter((s) => s.width !== from.width || s.height !== from.height)];
    const f = (screen: Screen, kind: Kind) => factorOf(kind === 'sp' ? textScale(settings) : layoutScale(settings), screen, kind, custom);
    const ratios = screens.map((s) => ({ dp: f(s, 'dp') / f(from, 'dp'), sp: f(s, 'sp') / f(from, 'sp') }));
    send({ type: 'writeTokens', table: {
      name: 'AppDimens',
      screens: screens.map((s) => `${shortName(s.name)} ${size(s)}`),
      tokens: entries.map((e) => ({
        name: tokenName(e.name), kind: e.kind,
        values: ratios.map((r) => round(e.value * settings.drawnAt * (e.kind === 'fixed' ? 1 : e.kind === 'text' ? r.sp : r.dp))),
      })),
    } });
  } catch (e) {
    error = reason(e);
    render();
  }
}
/** Variables are grouped by "/" and cannot have dots or braces; Penpot's tokens are grouped by "." and take few other characters. */
const tokenName = (name: string) => (capabilities.writeTokens === 'variables'
  ? name.replace(/\./g, '/').replace(/[{}]/g, '')
  : name.replace(/\/+/g, '.').replace(/[^\w$.-]+/g, '-'));

// ------------------------------------------------------------------------------------------------ page

function panel(): Node[] {
  try {
    return tab === 'preview' ? previewPanel() : tab === 'code' ? codePanel() : tokensPanel();
  } catch (e) {
    return [note('bad', reason(e))]; // such as a strategy whose factor depends on each value
  }
}

function render(): void {
  // Everything is drawn again, so put the focus and the scroll back where the person had them.
  const active = document.activeElement?.id;
  const scroll = app.querySelector('.panel')?.scrollTop ?? 0;
  const shown = app.dataset.tab;
  const tabs: Tab[] = capabilities.preview ? ['preview', 'code', 'tokens'] : ['code', 'tokens'];
  const go = (next: Tab) => { tab = next; render(); document.getElementById(`tab-${next}`)?.focus(); };
  app.dataset.tab = tab;
  const content = h('main', { class: 'panel', role: 'tabpanel', id: 'panel', 'aria-labelledby': `tab-${tab}` },
    error ? note('bad', isKey(error) ? t(error) : error) : null, panel());
  app.replaceChildren(
    setup(),
    h('div', { class: 'tabs', role: 'tablist', onkeydown: (e: Event) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[(e as KeyboardEvent).key];
      if (step) go(tabs[(tabs.indexOf(tab) + step + tabs.length) % tabs.length]!);
    } }, tabs.map((id) => h('button', { id: `tab-${id}`, type: 'button', role: 'tab', 'aria-selected': String(id === tab), 'aria-controls': 'panel', tabIndex: id === tab ? 0 : -1, onclick: () => go(id) }, t(id)))),
    content,
    ...(tab === 'preview' ? [previewFoot()].filter((x) => x !== null) : []),
  );
  if (shown === tab) content.scrollTop = scroll;
  if (active) document.getElementById(active)?.focus();
}

// ------------------------------------------------------------------------------------------------ theme

/** What the tool itself said, by message. */
let told: string | undefined;
/** Each tool says its theme its own way; the system's is the fallback. */
function readTheme(): void {
  const root = document.documentElement;
  const said = root.classList.contains('figma-dark') || document.body.dataset.framerTheme === 'dark' ? 'dark'
    : root.classList.contains('figma-light') || document.body.dataset.framerTheme === 'light' ? 'light' : told;
  root.dataset.theme = said === 'dark' || said === 'light' ? said : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
readTheme();
const watcher = new MutationObserver(readTheme);
watcher.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
watcher.observe(document.body, { attributes: true, attributeFilter: ['data-framer-theme'] });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', readTheme);
setLocale(navigator.language);
render();
send({ type: 'ready' });
