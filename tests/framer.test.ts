import { expect, it, vi } from 'vitest';
import type { ToUi } from '../src/core/model';

const data = vi.hoisted(() => {
  const node = (id: string, kind: string, parent: string | null, rect: number[], more: object = {}) => ({ id, kind, parentId: parent, rect: { x: rect[0], y: rect[1], width: rect[2], height: rect[3] }, name: id, position: 'relative', ...more });
  const nodes = [
    node('page', 'page', null, [0, 0, 0, 0]),
    node('Desktop', 'frame', 'page', [100, 50, 1440, 1024], { layout: 'stack', stackDirection: 'vertical', gap: '20px', padding: '40px 60px 40px 60px', width: '1440px', height: 'fit-content', borderRadius: null }),
    node('Card', 'frame', 'Desktop', [160, 90, 1320, 200], { layout: 'grid', gap: '10px 24px', padding: '16px', width: '1fr', height: '200px', borderRadius: '12px', maxWidth: '1400px' }),
    node('Heading', 'text', 'Card', [176, 106, 300, 48], { width: 'fit-content', height: 'fit-content', inlineTextStyle: { path: 'Titles/H1', fontSize: '40px', lineHeight: '1.2em', letterSpacing: '-1px', paragraphSpacing: 0 } }),
    node('Pinned', 'component', 'Card', [1400, 100, 40, 40], { position: 'absolute', right: '10px', top: '10px', width: '40px', height: '40px' }),
  ];
  const by = (id: string) => nodes.find((n) => n.id === id) ?? null;
  return { nodes, by, selected: [by('Card')!], listener: undefined as undefined | ((n: unknown[]) => void), saved: null as string | null };
});
vi.mock('@framer/plugin', () => {
  const has = (key: string) => (n: object) => key in n;
  return {
    framer: {
      showUI: async () => {}, getPluginData: async () => data.saved, setPluginData: async (_: string, v: string) => { data.saved = v; }, isAllowedTo: () => true, getSelection: async () => data.selected,
      subscribeToSelection: (run: typeof data.listener) => { data.listener = run; }, getRect: async (id: string) => data.by(id)?.rect ?? null, getParent: async (id: string) => data.by(data.by(id)?.parentId ?? ''),
      getChildren: async (id: string) => data.nodes.filter((n) => n.parentId === id), getTextStyles: async () => [{ path: '/Titles/H1', name: 'H1', fontSize: '40px' }],
    },
    isFrameNode: (n: any) => n.kind === 'frame', isTextNode: (n: any) => n.kind === 'text', isComponentInstanceNode: (n: any) => n.kind === 'component',
    supportsLayout: has('layout'), supportsBorderRadius: has('borderRadius'), supportsPins: has('top'), supportsPosition: has('position'), supportsRotation: has('rotation'), supportsSize: has('width'), supportsSizeConstraints: has('maxWidth'),
  };
});

it('reads a page and follows the selection', async () => {
  const { start } = await import('../src/hosts/framer');
  const got: ToUi[] = [];
  const send = start((m) => got.push(m));
  send({ type: 'ready' });
  await vi.waitFor(() => expect(got).toHaveLength(2));
  expect(got[0]).toMatchObject({ type: 'init', capabilities: { host: 'framer', preview: false, writeTokens: null }, settings: null });
  expect(got[1]).toMatchObject({ type: 'selection', root: { name: 'Desktop', width: 1440, height: 1024 }, nodes: [{
    name: 'Card', kind: 'frame', layout: 'grid', widthMode: 'fill', heightMode: 'fixed', free: false,
    props: { gap: 10, crossGap: 24, padTop: 16, padLeft: 16, radiusTL: 12, radiusBL: 12, maxWidth: 1400 },
    children: [
      { name: 'Heading', kind: 'text', x: 16, y: 16, widthMode: 'hug', props: { fontSize: 40, letterSpacing: -1 }, bound: { fontSize: 'Titles/H1' } },
      { name: 'Pinned', free: true, pinX: 'end', pinY: 'start' },
    ] }] });
  data.listener!([data.by('Heading')]);
  await vi.waitFor(() => expect(got).toHaveLength(3));
  expect(got[2]).toMatchObject({ nodes: [{ name: 'Heading' }], root: { name: 'Desktop' } });
  send({ type: 'readTokens' });
  await vi.waitFor(() => expect(got).toHaveLength(4));
  expect(got[3]).toEqual({ type: 'tokens', json: '{"text":{"/Titles/H1":{"$type":"dimension","$value":"40px"}}}' });
});
