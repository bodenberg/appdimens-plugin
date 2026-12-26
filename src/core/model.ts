/** What the hosts (Figma, Penpot, Sketch…) and the shared code agree on. Lengths are in the design's own units. */
import type { DeviceClass } from '../vendor/webdimens/custom/engine';
import type { Axis, Screen } from './scaling';

export const SIZE_PROPS = [
  'gap', 'crossGap', 'padTop', 'padRight', 'padBottom', 'padLeft',
  'marTop', 'marRight', 'marBottom', 'marLeft',
  'radiusTL', 'radiusTR', 'radiusBR', 'radiusBL',
  'minWidth', 'maxWidth', 'minHeight', 'maxHeight',
  'fontSize', 'lineHeight', 'letterSpacing', 'paragraphSpacing',
] as const;
export type Prop = (typeof SIZE_PROPS)[number];
export type Props = Partial<Record<Prop, number>>;
export const TEXT_PROPS: ReadonlySet<Prop> = new Set(['fontSize', 'lineHeight', 'letterSpacing', 'paragraphSpacing']);

export type Sizing = 'fixed' | 'hug' | 'fill';
/** What a layer without automatic layout is attached to. */
export type Pin = 'start' | 'end' | 'center' | 'stretch' | 'scale';

/** Part of a text with its own sizes. */
export interface TextRange {
  start: number;
  end: number;
  props: Props;
}

export interface DesignNode {
  id: string;
  name: string;
  kind: 'frame' | 'group' | 'text' | 'shape';
  /** Position inside the parent (a group counts as a parent). */
  x: number;
  y: number;
  width: number;
  height: number;
  rotated: boolean;
  layout: 'none' | 'row' | 'column' | 'grid';
  widthMode: Sizing;
  heightMode: Sizing;
  /** Out of the parent's automatic layout, or the parent has none. */
  free: boolean;
  pinX: Pin;
  pinY: Pin;
  props: Props;
  /** Border width. Shown, never scaled. */
  stroke?: number;
  /** Only when the text mixes sizes; then `props` has none of the mixed ones. */
  ranges?: TextRange[];
  /** Fixed rows and columns of a grid, rows first; 0 for the flexible ones. */
  tracks?: number[];
  /** Variable, token or style behind a value, by property. */
  bound?: Partial<Record<Prop, string>>;
  children: DesignNode[];
}

export interface TargetScreen extends Screen {
  id: string;
  name: string;
}

export interface Settings {
  /** null: the size of the selected frame. */
  base: (Screen & { id?: string; name?: string }) | null;
  layout: string;
  text: string;
  axis: Axis;
  aspect: boolean;
  /** Strategies document (JSON), or ''. */
  custom: string;
  /** Pixels per unit the design was drawn with: 1, or 3 for a phone drawn at 1170 px. */
  drawnAt: number;
  platform: string;
  /** Screens to preview on: catalog ids, or `800x600`. */
  targets: string[];
}

export const DEFAULT_SETTINGS: Settings = { base: null, layout: 'auto', text: 'auto', axis: 's', aspect: false, custom: '', drawnAt: 1, platform: 'android-compose', targets: ['small-phone', 'iphone-16-pro-max', 'ipad-pro-11'] };

export interface Capabilities {
  host: 'figma' | 'pixso' | 'mastergo' | 'penpot' | 'sketch' | 'framer';
  /** Can create a copy of a screen for another device. */
  preview: boolean;
  /** Component copies can stay linked to their component in the preview. */
  keepInstances: boolean;
  /** Where converted scales can be written: variables with modes, or token sets with themes. */
  writeTokens: 'variables' | 'tokens' | null;
}

export interface PreviewOptions {
  screens: TargetScreen[];
  /** Attach free layers to the side, the center or both sides when the design has no instruction. */
  infer: boolean;
  /** Scale component copies as one piece instead of detaching them. */
  keepInstances: boolean;
}

export interface PreviewResult {
  screen: string;
  /** Layers that stayed inside their parent on the base screen and no longer do. */
  overflow: string[];
  /** Texts left as they were because their font is not available here. */
  missingFonts: string[];
}

export interface TokenTable {
  name: string;
  screens: string[];
  tokens: { name: string; kind: 'space' | 'radius' | 'text' | 'fixed'; values: number[] }[];
}

export type ToHost =
  | { type: 'ready' }
  | { type: 'save'; settings: Settings }
  | { type: 'preview'; settings: Settings; options: PreviewOptions }
  | { type: 'readTokens' }
  | { type: 'writeTokens'; table: TokenTable }
  | { type: 'resize'; width: number; height: number };

export type ToUi =
  | { type: 'init'; capabilities: Capabilities; settings: Settings | null; locale?: string }
  | { type: 'selection'; nodes: DesignNode[]; root: { name: string; width: number; height: number } | null; truncated: boolean }
  | { type: 'previewed'; results: PreviewResult[] }
  /** A token file in one of the formats src/vendor/kit/tokens.mjs reads. */
  | { type: 'tokens'; json: string }
  | { type: 'wroteTokens'; collections: string[] }
  | { type: 'theme'; theme: string }
  | { type: 'error'; message: string };

export type { DeviceClass };
