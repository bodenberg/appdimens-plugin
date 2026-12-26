/** What every design tool shares: the conversation with the interface and the steps of a preview. */
import { applyPlan, type Canvas } from '../core/apply';
import { DEFAULT_SETTINGS, type Capabilities, type DesignNode, type PreviewResult, type Props, type Settings, type TokenTable, type ToHost, type ToUi } from '../core/model';
import { findOverflow, planScreen, type Box } from '../core/plan';
import { baseOf } from '../core/screens';

/** A copy of a screen that is being adapted. */
export interface Copy extends Canvas {
  readonly rootId: string;
  read(): DesignNode | Promise<DesignNode>;
  /** Component copies to scale as one piece. */
  readonly linked: ReadonlySet<string>;
  readonly missingFonts: string[];
  remove(): void;
  finish(): void;
}

export interface Host<N> {
  capabilities: Capabilities;
  locale?: string;
  post(message: ToUi): void;
  loadSettings(): string | null;
  saveSettings(json: string): void;
  selection(): readonly N[];
  /** The screen a layer belongs to: its outermost frame. */
  screenOf(node: N): N | null;
  describe(node: N): { id: string; name: string; x: number; y: number; width: number; height: number };
  read(node: N, budget: { left: number }): DesignNode | Promise<DesignNode>;
  /** Copies `node` next to the original, at (x, y), and unlinks component copies unless `keepInstances`. */
  copy(node: N, name: string, x: number, y: number, keepInstances: boolean): Copy | Promise<Copy>;
  /** Everything beside a screen, itself included, so that previews never land on something. Same coordinates as `describe`. */
  beside(node: N): { x: number; y: number; width: number; height: number }[];
  /** Shows the new screens and closes the undo step. The selection stays, so the person can adjust and try again. */
  done(ids: string[]): void;
  readTokens(): string | Promise<string>;
  writeTokens?(table: TokenTable): string[] | Promise<string[]>;
  resize?(width: number, height: number): void;
}

/** Enough for any screen; keeps the tool responsive when somebody selects a whole page of screens. */
export const NODE_BUDGET = 3000;
const MARGIN = 80;

/** The first place from `x` to the right where a screen fits with a margin around it. */
export function freeSpot(taken: readonly Box[], x: number, y: number, width: number, height: number): number {
  let at = x;
  for (;;) {
    const hit = taken.filter((b) => b.x < at + width + MARGIN && b.x + b.width + MARGIN > at && b.y < y + height + MARGIN && b.y + b.height + MARGIN > y);
    if (!hit.length) return at;
    at = Math.max(...hit.map((b) => b.x + b.width + MARGIN));
  }
}

export function readSettings(json: string | null | undefined): Settings | null {
  if (!json) return null;
  try {
    const value: unknown = JSON.parse(json);
    return value && typeof value === 'object' ? { ...DEFAULT_SETTINGS, ...value } : null;
  } catch {
    return null;
  }
}

/** Scales a whole screen as one piece, for the tools that have no such command. */
export async function scaleTree(canvas: Canvas, root: DesignNode, factor: number): Promise<void> {
  const times = (props: Props): Props => Object.fromEntries(Object.entries(props).map(([k, v]) => [k, v * factor]));
  const visit = async (node: DesignNode, isRoot: boolean, from: { x: number; y: number }): Promise<void> => {
    await canvas.setProps(node.id, times(node.props), node.ranges?.map((r) => ({ ...r, props: times(r.props) })), node.tracks?.map((t) => t * factor));
    if (isRoot) await canvas.resizeRoot(node.id, node.width * factor, node.height * factor, node.heightMode === 'hug');
    else if (node.kind !== 'group') {
      const now = canvas.box(node.id);
      await canvas.resize(node.id, node.widthMode === 'fixed' || node.free && node.kind !== 'text' ? node.width * factor : now.width, node.heightMode === 'fixed' ? node.height * factor : now.height);
    }
    const at = { x: from.x + node.x * factor, y: from.y + node.y * factor };
    if (!isRoot && node.free && (node.kind !== 'group' || !canvas.groupsAreTransparent)) await canvas.move(node.id, at.x, at.y);
    const inner = node.kind === 'group' && canvas.groupsAreTransparent ? at : { x: 0, y: 0 };
    for (const child of node.children) await visit(child, false, inner);
  };
  await visit(root, true, { x: 0, y: 0 });
}

export function connect<N>(host: Host<N>): { receive(message: ToHost): Promise<void>; selectionChanged(): Promise<void> } {
  let turn = 0;
  let previewing = false;

  async function selectionChanged(): Promise<void> {
    if (previewing) return;
    const mine = ++turn;
    const selected = host.selection();
    const budget = { left: NODE_BUDGET };
    const nodes: DesignNode[] = [];
    for (const node of selected) {
      if (budget.left <= 0) break;
      nodes.push(await host.read(node, budget));
      if (mine !== turn) return; // the selection changed meanwhile
    }
    const first = selected[0];
    const screen = first === undefined ? null : host.screenOf(first);
    const root = screen === null ? null : host.describe(screen);
    host.post({ type: 'selection', nodes, root: root && { name: root.name, width: root.width, height: root.height }, truncated: budget.left <= 0 });
  }

  async function preview(message: Extract<ToHost, { type: 'preview' }>): Promise<void> {
    const { settings, options } = message;
    const screens = new Map<string, N>();
    for (const node of host.selection()) {
      const screen = host.screenOf(node);
      if (screen !== null) screens.set(host.describe(screen).id, screen);
    }
    if (!screens.size) return host.post({ type: 'error', message: 'noScreen' });
    const results: PreviewResult[] = [];
    const made: string[] = [];
    for (const node of screens.values()) {
      const from = host.describe(node);
      const base = baseOf(settings, from)!;
      const right = from.x + from.width + MARGIN;
      const taken = host.beside(node);
      for (const screen of options.screens) {
        const copy = await host.copy(node, `${from.name} · ${screen.name}`, right, from.y, options.keepInstances);
        try {
          if (settings.drawnAt !== 1) {
            await copy.scale(copy.rootId, 1 / settings.drawnAt);
            await copy.settle(copy.rootId);
          }
          const before = await copy.read();
          await applyPlan(copy, before, planScreen(before, settings, base, screen, { infer: options.infer, uniform: copy.linked }));
          const after = await copy.read();
          const x = freeSpot(taken, right, from.y, after.width, after.height);
          await copy.move(copy.rootId, x, from.y);
          taken.push({ x, y: from.y, width: after.width, height: after.height });
          copy.finish();
          results.push({ screen: `${from.name} · ${screen.name}`, overflow: findOverflow(before, after), missingFonts: copy.missingFonts });
          made.push(copy.rootId);
        } catch (error) {
          copy.remove(); // never leave half an adapted screen behind
          throw error;
        }
      }
    }
    host.done(made);
    host.post({ type: 'previewed', results });
  }

  async function receive(message: ToHost): Promise<void> {
    try {
      switch (message.type) {
        case 'ready':
          host.post({ type: 'init', capabilities: host.capabilities, settings: readSettings(host.loadSettings()), ...(host.locale ? { locale: host.locale } : {}) });
          return await selectionChanged();
        case 'save':
          return host.saveSettings(JSON.stringify(message.settings));
        case 'preview':
          if (!host.capabilities.preview || previewing) return;
          previewing = true;
          try {
            await preview(message);
          } finally {
            previewing = false;
          }
          return await selectionChanged();
        case 'readTokens':
          return host.post({ type: 'tokens', json: await host.readTokens() });
        case 'writeTokens':
          if (host.writeTokens) host.post({ type: 'wroteTokens', collections: await host.writeTokens(message.table) });
          return;
        case 'resize':
          return host.resize?.(message.width, message.height);
      }
    } catch (error) {
      host.post({ type: 'error', message: error instanceof Error ? error.message : String(error) });
    }
  }
  return { receive, selectionChanged };
}
