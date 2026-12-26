/** Writes converted sizes the way each AppDimens library spells them. */
import { customId, readsAxis, round, strategyDef, toBase, toXml, type Kind, type Screen } from './scaling';
import { customOf, layoutScale, textScale } from './plan';
import type { Settings } from './model';

export interface Token {
  /** Drawn size. */
  value: number;
  /** Number in the code. */
  base: number;
  /** Size that number gives on the base screen. */
  onBase: number;
  /** Ready to paste, or null when this library has no such call. */
  code: string | null;
}

export interface ThemeEntry {
  name: string;
  value: number;
  kind: 'space' | 'radius' | 'text' | 'fixed';
}

interface Platform {
  id: string;
  label: string;
  /** Rounding of the number: 1 where the library only takes whole numbers. */
  step: number;
  file: string;
  /** `unit` is the family name, such as `asdp`; `id` a custom strategy. */
  call(n: string, unit: string, id: string | null): string | null;
  theme(rows: ThemeRow[], ctx: ThemeContext): string;
}
interface ThemeRow { id: string; code: string; kind: ThemeEntry['kind']; value: number; note: string }
interface ThemeContext { header: string; layoutUnit: string; textUnit: string; strategies: string[]; custom: string[] }

const words = (name: string) =>
  name.replace(/([a-z\d])([A-Z])/g, '$1 $2').normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^A-Za-z\d]+/).filter(Boolean).map((w) => w.toLowerCase());
const safe = (w: string[]) => (w.length === 0 ? ['size'] : /^\d/.test(w[0]!) ? ['size', ...w] : w);
const camel = (name: string) => safe(words(name)).map((w, i) => (i ? w[0]!.toUpperCase() + w.slice(1) : w)).join('');
const pascal = (name: string) => { const c = camel(name); return c[0]!.toUpperCase() + c.slice(1); };
const snake = (name: string) => safe(words(name)).join('_');
const kebab = (name: string) => words(name).join('-') || 'size';

const num = (n: number) => String(round(n, 0.0001));
const dot = (n: string) => (n.startsWith('-') ? `(${n})` : n);
const isText = (r: { kind: string }) => r.kind === 'text';
const quote = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
/** `asdp` → `ASdp`, `ftsdp` → `FTSdp`: the prefix in capitals and the first letter of the kind too. */
const dotnet = (unit: string) => unit.replace(/^(pw|log|dg|pr|ft|fl|a|p|f|i|d)?([shw])(dp|sp|em)(a?)$/, (_, p = '', axis: string, kind: string, a: string) => p.toUpperCase() + axis.toUpperCase() + kind + a);
/** Kotlin/Dart package of a strategy: `auto` → `.auto`, `scaled` → nothing. */
const kotlinImports = (root: string, ctx: ThemeContext) => [
  'import androidx.compose.runtime.Composable',
  'import androidx.compose.ui.unit.Dp',
  'import androidx.compose.ui.unit.TextUnit',
  ...ctx.strategies.map((s) => `import ${root}${s === 'scaled' ? '' : `.${s}`}.*`),
];

/** Macros src/lv_appdimens.h declares; anything else goes through the text form. */
const LVGL = new Set(['sdp', 'hdp', 'wdp', 'sdpa', 'ssp', 'sem', 'asdp', 'assp', 'ftsdp', 'flsdp', 'pwsdp', 'logsdp', 'dgsdp', 'fsdp']);

const compose = (root: string) => (rows: ThemeRow[], ctx: ThemeContext) => [
  `// ${ctx.header}`,
  ...kotlinImports(root, ctx),
  ...ctx.custom.map((id) => `// ${camel(id)}: the "${id}" strategy, loaded from your strategies JSON`),
  '',
  'object Dimens {',
  ...rows.map((r) => (r.kind === 'fixed'
    ? `    val ${camel(r.id)}: Dp = ${r.code}  // ${r.note}`
    : `    val ${camel(r.id)}: ${isText(r) ? 'TextUnit' : 'Dp'} @Composable get() = ${r.code}  // ${r.note}`)),
  '}',
].join('\n').replace(/^import androidx\.compose\.ui\.unit\.TextUnit$/m, (m) => (rows.some((r) => r.kind === 'fixed') ? `${m}\nimport androidx.compose.ui.unit.dp` : m));

const FIXED: Record<string, (n: string) => string> = {
  'android-compose': (n) => `${dot(n)}.dp`, kmp: (n) => `${dot(n)}.dp`, 'android-xml': (n) => `${n}dp`, web: (n) => `${n}px`, gtk: (n) => `"${n}px"`,
};

export const PLATFORMS: readonly Platform[] = [
  {
    id: 'android-compose', label: 'Android · Compose', step: 0.01, file: 'Dimens.kt',
    call: (n, unit, id) => `${dot(n)}.${unit}${id === null ? '' : `(${camel(id)})`}`,
    theme: compose('com.appdimens.dynamic.compose'),
  },
  {
    id: 'android-views', label: 'Android · Views (Kotlin)', step: 0.01, file: 'Dimens.kt',
    call: (n, unit, id) => (id === null ? `${dot(n)}.${unit}(context)` : null),
    theme: (rows, ctx) => [
      `// ${ctx.header}. Pixels.`,
      'import android.content.Context',
      ...ctx.strategies.map((s) => `import com.appdimens.dynamic.code${s === 'scaled' ? '' : `.${s}`}.*`),
      '',
      'object Dimens {',
      ...rows.map((r) => (r.kind === 'fixed'
        ? `    fun ${camel(r.id)}(context: Context): Float = ${r.code}f * context.resources.displayMetrics.density  // ${r.note}`
        : `    fun ${camel(r.id)}(context: Context): Float = ${r.code}  // ${r.note}`)),
      '}',
    ].join('\n'),
  },
  {
    id: 'android-xml', label: 'Android · XML', step: 1, file: 'dimens.xml',
    call: (n, unit, id) => (id === null && /^[shw](dp|sp)$/.test(unit) ? `@dimen/_${n.replace('-', 'minus')}${unit}` : null),
    theme: (rows, ctx) => ['<?xml version="1.0" encoding="utf-8"?>', `<!-- ${ctx.header} -->`, '<resources>',
      ...rows.map((r) => `    <dimen name="${snake(r.id)}">${r.code}</dimen> <!-- ${r.note} -->`), '</resources>'].join('\n'),
  },
  {
    id: 'kmp', label: 'Kotlin Multiplatform', step: 0.01, file: 'Dimens.kt',
    call: (n, unit, id) => `${dot(n)}.${unit}${id === null ? '' : `(${camel(id)})`}`,
    theme: compose('com.appdimens.kmp.compose'),
  },
  {
    id: 'apple', label: 'Apple · Swift', step: 0.01, file: 'Dimens.swift',
    call: (n, unit, id) => `${dot(n)}.${unit}${id === null ? '' : `(${camel(id)})`}`,
    theme: (rows, ctx) => [`// ${ctx.header}`, 'import CoreGraphics', 'import AppDimens',
      ...ctx.strategies.filter((s) => s !== 'scaled').map((s) => `import AppDimens${s[0]!.toUpperCase()}${s.slice(1)}`), '',
      'enum Dimens {', ...rows.map((r) => `    static var ${camel(r.id)}: CGFloat { ${r.code} }  // ${r.note}`), '}'].join('\n'),
  },
  {
    id: 'flutter', label: 'Flutter', step: 0.01, file: 'dimens.dart',
    call: (n, unit, id) => `${dot(n)}.${unit}${id === null ? '' : `(${camel(id)})`}`,
    theme: (rows, ctx) => [`// ${ctx.header}`, "import 'package:appdimens_flutter/appdimens.dart';",
      ...ctx.strategies.filter((s) => s !== 'scaled').map((s) => `import 'package:appdimens_${s}/appdimens_${s}.dart';`), '',
      'abstract final class Dimens {', ...rows.map((r) => `  static double get ${camel(r.id)} => ${r.code}; // ${r.note}`), '}'].join('\n'),
  },
  {
    id: 'react-native', label: 'React Native', step: 0.01, file: 'dimens.ts',
    call: (n, unit, id) => `${unit}(${n}${id === null ? '' : `, ${camel(id)}`})`,
    theme: (rows, ctx) => {
      const from = (path: string, units: string[]) => (units.length ? [`import { ${units.join(', ')} } from 'appdimens-react-native${path}';`] : []);
      const used = [...new Set(rows.filter((r) => r.kind !== 'fixed').map((r) => (isText(r) ? ctx.textUnit : ctx.layoutUnit)))];
      const pathOf = (u: string) => { const s = ctx.strategies.find((x) => strategyDef(x) && u.startsWith(strategyDef(x)!.prefix) && /^[shw](dp|sp)a?$/.test(u.slice(strategyDef(x)!.prefix.length))); return !s || s === 'scaled' ? '' : `/${s}`; };
      return [`// ${ctx.header}`, ...[...new Set(used.map(pathOf))].flatMap((p) => from(p, used.filter((u) => pathOf(u) === p))), '',
        '/** Call it inside createDimenStyles, so the values follow the window. */', 'export const dimens = () => ({',
        ...rows.map((r) => `  ${camel(r.id)}: ${r.code}, // ${r.note}`), '});'].join('\n');
    },
  },
  {
    id: 'web', label: 'Web · CSS', step: 0.01, file: 'dimens.css',
    call: (n, unit, id) => `calc(${n} * var(--${id === null ? unit : `${unit}-${id.replace(/[^A-Za-z0-9_-]/g, '_')}`}))`,
    theme: (rows, ctx) => [`/* ${ctx.header} */`,
      ...(ctx.strategies.some((s) => s !== 'scaled') ? [`/* webdimens: install({ strategies: [${ctx.strategies.filter((s) => s !== 'scaled').map(quote).join(', ')}] }) */`] : []),
      ':root {', ...rows.map((r) => `  --${kebab(r.id)}: ${r.code}; /* ${r.note} */`), '}'].join('\n'),
  },
  {
    id: 'dotnet', label: '.NET · C#', step: 0.01, file: 'Dimens.cs',
    call: (n, unit, id) => (id === null ? `${dot(n)}.${dotnet(unit)}()` : null),
    theme: (rows, ctx) => [`// ${ctx.header}`,
      ...(ctx.strategies.some((s) => s !== 'scaled') ? ['// Fractions with a strategy need AppDimens.Net newer than 3.6.1; on 3.6.1 use 11.68.ToAutoDp(context).'] : []),
      'public static class Dimens', '{',
      ...rows.map((r) => `    public static float ${pascal(r.id)} => ${r.kind === 'fixed' ? `${r.code}f` : r.code}; // ${r.note}`), '}'].join('\n'),
  },
  {
    id: 'qt', label: 'Qt · QML', step: 0.01, file: 'Dimens.qml',
    call: (n, unit, id) => (id === null ? `AppDimens.${unit}(${n})` : null),
    theme: (rows, ctx) => [`// ${ctx.header}`, 'pragma Singleton', 'import QtQuick 2.12', 'import AppDimens 1.0', '', 'QtObject {',
      ...rows.map((r) => `    readonly property real ${camel(r.id)}: ${r.code} // ${r.note}`), '}'].join('\n'),
  },
  {
    id: 'gtk', label: 'GTK · C', step: 0.01, file: 'dimens.h',
    call: (n, unit, id) => (id === null ? `"${n}${unit}"` : null),
    theme: (rows, ctx) => [`/* ${ctx.header}. Use: appdimens_scope_px(scope, SPACE_16), or the same text in responsive CSS. */`, '#pragma once',
      ...rows.map((r) => `#define ${snake(r.id).toUpperCase()} ${r.code} /* ${r.note} */`)].join('\n'),
  },
  {
    id: 'lvgl', label: 'LVGL · C', step: 1, file: 'dimens.h',
    call: (n, unit, id) => (id !== null ? null : LVGL.has(unit) ? `lv_ad_${unit}(${n})` : `lv_ad_dimen("${n}${unit}", ${n})`),
    theme: (rows, ctx) => [`/* ${ctx.header} */`, '#pragma once', '#include "lv_appdimens.h"',
      ...rows.map((r) => `#define ${snake(r.id).toUpperCase()} ${r.code} /* ${r.note} */`)].join('\n'),
  },
  {
    id: 'roku', label: 'Roku · BrightScript', step: 0.01, file: 'Dimens.brs',
    call: (n, unit, id) => (id === null ? `ad.${unit}(${n})` : null),
    theme: (rows, ctx) => [`' ${ctx.header}`, 'function Dimens() as object', '    ad = AppDimens()', '    return {',
      ...rows.map((r) => `        ${camel(r.id)}: ${r.code} ' ${r.note}`), '    }', 'end function'].join('\n'),
  },
  {
    id: 'python', label: 'Python', step: 0.01, file: 'dimens.py',
    call: (n, unit, id) => (id === null ? `ad.${unit}(${n})` : null),
    theme: (rows, ctx) => [`# ${ctx.header}`, 'import appdimens as ad', '', '', 'def dimens():', '    """Read it again when the window changes."""', '    return {',
      ...rows.map((r) => `        "${snake(r.id)}": ${r.code},  # ${r.note}`), '    }'].join('\n'),
  },
];
export const platformOf = (id: string): Platform => PLATFORMS.find((p) => p.id === id) ?? PLATFORMS[0]!;

/** `asdp`, `hssp`…: the family name of a scale. Custom strategies have one name per kind. */
export function unitOf(settings: Settings, kind: Kind): { unit: string; id: string | null } {
  const strategy = kind === 'sp' ? settings.text : settings.layout;
  const id = customId(strategy);
  if (id !== null) return { unit: kind === 'sp' ? 'csp' : 'cdp', id };
  const axis = readsAxis(strategy) ? settings.axis : 's';
  return { unit: `${strategyDef(strategy)?.prefix ?? ''}${axis}${kind}${settings.aspect ? 'a' : ''}`, id: null };
}

export function tokenFor(value: number, kind: Kind, settings: Settings, base: Screen): Token {
  const platform = platformOf(settings.platform);
  const { unit, id } = unitOf(settings, kind);
  if (platform.id === 'android-xml') {
    // XML only has the plain family, whatever strategy the project uses in code.
    const axis = settings.axis;
    const c = toXml(value, axis, base);
    const exists = c.base >= (kind === 'sp' ? 1 : -300) && c.base <= 600 && c.base !== 0;
    return { value, ...c, code: exists ? platform.call(num(c.base), `${axis}${kind}`, null) : null };
  }
  const scale = kind === 'sp' ? textScale(settings) : layoutScale(settings);
  const c = toBase(value, scale, base, kind, customOf(settings), platform.step);
  return { value, ...c, code: platform.call(num(c.base), unit, id) };
}

/** A whole theme file. Returns the names that would clash after conversion too, so the person can rename them. */
export function themeFile(entries: readonly ThemeEntry[], settings: Settings, base: Screen): { file: string; text: string; clashes: string[]; missing: string[] } {
  const platform = platformOf(settings.platform);
  const missing: string[] = [];
  const rows: ThemeRow[] = [];
  for (const e of entries) {
    if (e.kind === 'fixed' || e.value === 0) {
      const n = num(e.value);
      rows.push({ id: e.name, kind: 'fixed', value: e.value, code: (FIXED[platform.id] ?? ((x) => x))(n), note: 'fixed' });
      continue;
    }
    const t = tokenFor(e.value, e.kind === 'text' ? 'sp' : 'dp', settings, base);
    if (t.code === null) missing.push(e.name);
    else rows.push({ id: e.name, kind: e.kind, value: e.value, code: t.code, note: `${num(e.value)} → ${num(round(t.onBase))}` });
  }
  const ids = rows.map((r) => camel(r.id));
  const clashes = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
  const used = [...(rows.some((r) => !isText(r) && r.kind !== 'fixed') ? [settings.layout] : []), ...(rows.some(isText) ? [settings.text] : [])];
  const xml = platform.id === 'android-xml';
  const strategies = [...new Set(used.filter((s) => customId(s) === null))];
  const label = xml ? 'scaled' : settings.layout === settings.text ? settings.layout : `${settings.layout}, text ${settings.text}`;
  const text = platform.theme(rows, {
    header: `AppDimens: base screen ${num(base.width)}×${num(base.height)}, ${label}`,
    layoutUnit: unitOf(settings, 'dp').unit,
    textUnit: unitOf(settings, 'sp').unit,
    strategies,
    custom: [...new Set(used.map(customId).filter((x): x is string => x !== null))],
  });
  return { file: platform.file, text: `${text}\n`, clashes, missing };
}

/** The project contract the AppDimens skills and lint read (appdimens.config.json). */
export function projectConfig(settings: Settings, base: Screen, source: { host: string; name?: string; deviceId?: string }): string {
  const TARGET: Record<string, [string, string]> = {
    'android-compose': ['android-compose', 'appdimens-dynamic'], 'android-views': ['android-views', 'appdimens-dynamic'], 'android-xml': ['android-xml', 'appdimens-sdps'],
    kmp: ['kmp', 'appdimens-kmp'], apple: ['apple', 'appdimens-ios'], flutter: ['flutter', 'appdimens-flutter'], 'react-native': ['react-native', 'appdimens-react-native'],
    web: ['web', 'webdimens'], dotnet: ['dotnet-maui', 'appdimens-net'], qt: ['qt', 'appdimens-qt'], gtk: ['gtk', 'appdimens-gtk'], lvgl: ['lvgl', 'appdimens-lvgl'],
    roku: ['roku', 'appdimens-roku'], python: ['python', 'appdimens-py'],
  };
  const [platform, library] = TARGET[platformOf(settings.platform).id]!;
  const xml = platform === 'android-xml';
  const usesCustom = !xml && (customId(settings.layout) ?? customId(settings.text)) !== null;
  return `${JSON.stringify({
    targets: [{ platform, library }],
    strategy: xml ? { layout: 'scaled', text: 'scaled' } : { layout: settings.layout, text: settings.text },
    ...(usesCustom ? { customStrategies: { file: 'design/appdimens-strategies.json' } } : {}),
    design: {
      source: ['figma', 'penpot', 'sketch', 'framer'].includes(source.host) ? source.host : 'other',
      normalization: 'match-base',
      rounding: platformOf(settings.platform).step,
      baseScreen: {
        ...(source.deviceId ? { id: source.deviceId } : {}),
        width: base.width, height: base.height,
        ...(base.density && base.density !== 1 ? { density: base.density } : {}),
        orientation: base.width > base.height ? 'landscape' : 'portrait',
        ...(source.name ? { source: `${source.host}: ${source.name}` } : {}),
      },
    },
  }, null, 2)}\n`;
}
