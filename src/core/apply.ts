/** Carries out a plan through the few operations each design tool has to offer. */
import type { DesignNode, Props, TextRange } from './model';
import { resolvePlace, type Box, type Plan } from './plan';

export interface Canvas {
  /** Children of a group are positioned from the frame around the group (Figma) instead of from the group. */
  readonly groupsAreTransparent: boolean;
  setProps(id: string, props: Props, ranges?: TextRange[], tracks?: number[]): void | Promise<void>;
  resize(id: string, width: number, height: number): void | Promise<void>;
  /** The screen itself: `hugHeight` keeps a height that follows the content. */
  resizeRoot(id: string, width: number, height: number, hugHeight: boolean): void | Promise<void>;
  move(id: string, x: number, y: number): void | Promise<void>;
  scale(id: string, factor: number): void | Promise<void>;
  /** Current box, x and y as `move` takes them. */
  box(id: string): Box;
  /** Waits until the tool has recalculated its automatic layouts. */
  settle(id: string): void | Promise<void>;
}

export async function applyPlan(canvas: Canvas, root: DesignNode, plan: Plan): Promise<void> {
  const get = (n: DesignNode) => plan.nodes.get(n.id)!;

  // 1. Numbers that do not depend on the size of anything else.
  const numbers = async (node: DesignNode): Promise<void> => {
    const p = get(node);
    if (p.uniform !== undefined) return void (await canvas.scale(node.id, p.uniform));
    await canvas.setProps(node.id, p.props, p.ranges, p.tracks);
    for (const child of node.children) await numbers(child);
  };
  await numbers(root);
  await canvas.resizeRoot(root.id, plan.root.width, plan.root.height, plan.root.hugHeight);
  await canvas.settle(root.id);

  // 2. From the outside in: a size may depend on the parent, never on what is inside.
  const groups = new Map<string, Box>();
  const size = async (node: DesignNode, parent: DesignNode, parentBox: Box): Promise<void> => {
    const p = get(node);
    const now = canvas.box(node.id);
    const target = (horizontal: boolean): number => {
      const rule = horizontal ? p.width : p.height;
      const place = horizontal ? p.x : p.y;
      const current = horizontal ? now.width : now.height;
      const outer = horizontal ? parentBox.width : parentBox.height;
      if (p.uniform !== undefined) return current;
      if (rule.rule === 'inner') {
        const props = get(parent).props;
        return Math.max(0, outer - (horizontal ? (props.padLeft ?? 0) + (props.padRight ?? 0) : (props.padTop ?? 0) + (props.padBottom ?? 0)));
      }
      const own = rule.rule === 'set' ? rule.size : current;
      return place.at === 'stretch' || place.at === 'scale' ? resolvePlace(place, own, outer).size : own;
    };
    const width = target(true);
    const height = target(false);
    if (node.kind !== 'group' && (Math.abs(width - now.width) > 0.001 || Math.abs(height - now.height) > 0.001)) {
      await canvas.resize(node.id, width, height);
    }
    if (p.uniform !== undefined) return;
    await canvas.settle(node.id);
    // A group has no size of its own; its children use the one it is meant to have.
    const box = node.kind === 'group' ? { ...now, width, height } : canvas.box(node.id);
    groups.set(node.id, box);
    for (const child of node.children) await size(child, node, box);
  };
  const rootBox = canvas.box(root.id);
  for (const child of root.children) await size(child, root, rootBox);
  await canvas.settle(root.id);

  // 3. Positions, now that every size is final.
  const position = async (node: DesignNode, parentBox: Box, origin: { x: number; y: number }): Promise<void> => {
    const p = get(node);
    const real = canvas.box(node.id);
    const box = node.kind === 'group' ? { ...real, width: groups.get(node.id)!.width, height: groups.get(node.id)!.height } : real;
    let x = box.x;
    let y = box.y;
    if (p.x.at !== 'flow' || p.y.at !== 'flow') {
      if (p.x.at !== 'flow') x = origin.x + resolvePlace(p.x, box.width, parentBox.width).start;
      if (p.y.at !== 'flow') y = origin.y + resolvePlace(p.y, box.height, parentBox.height).start;
      if (node.kind !== 'group' || !canvas.groupsAreTransparent) await canvas.move(node.id, x, y);
    }
    if (p.uniform !== undefined) return;
    const inner = node.kind === 'group' && canvas.groupsAreTransparent ? { x, y } : { x: 0, y: 0 };
    for (const child of node.children) await position(child, box, inner);
  };
  const finalRoot = canvas.box(root.id);
  for (const child of root.children) await position(child, finalRoot, { x: 0, y: 0 });
  await canvas.settle(root.id);
}
