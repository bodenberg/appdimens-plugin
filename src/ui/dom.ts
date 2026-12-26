type Child = Node | string | null | undefined | false | Child[];
type Attributes = Record<string, unknown>;

/** Creates an element: `on…` are listeners, other values are properties when the element has them, attributes when not. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attributes: Attributes = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes)) {
    if (value === undefined || value === null) continue;
    if (key.startsWith('on')) element.addEventListener(key.slice(2), value as EventListener);
    else if (key === 'class') element.className = String(value);
    else if (key in element && !key.startsWith('aria')) (element as unknown as Attributes)[key] = value;
    else element.setAttribute(key, String(value));
  }
  const add = (child: Child): void => {
    if (Array.isArray(child)) child.forEach(add);
    else if (child !== null && child !== undefined && child !== false) element.append(child);
  };
  children.forEach(add);
  return element;
}

/** The clipboard API is refused inside the frames these tools use, so this goes through a selection. */
export function copyText(text: string): boolean {
  const area = h('textarea', { value: text, style: 'position:fixed;opacity:0' });
  const before = document.activeElement as HTMLElement | null;
  document.body.append(area);
  area.select();
  const done = document.execCommand('copy');
  area.remove();
  before?.focus?.();
  return done;
}
