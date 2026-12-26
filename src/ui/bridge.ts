/** How the interface reaches the plugin in each tool. HOST is set when the bundle is built. */
import type { ToHost, ToUi } from '../core/model';

declare const HOST: 'figma' | 'pixso' | 'mastergo' | 'penpot' | 'sketch' | 'framer';
const KINDS = new Set(['init', 'selection', 'previewed', 'tokens', 'wroteTokens', 'theme', 'error']);

export function openBridge(receive: (message: ToUi) => void): (message: ToHost) => void {
  if (HOST === 'sketch') {
    (window as unknown as { appdimens: typeof receive }).appdimens = receive;
    return (message) => (window as unknown as { postMessage(name: string, json: string): void }).postMessage('appdimens', JSON.stringify(message));
  }
  if (HOST === 'framer') {
    // Loaded apart, so the other bundles do not carry Framer's code.
    const ready = import('../hosts/framer').then((m) => m.start(receive));
    return (message) => void ready.then((send) => send(message));
  }
  window.addEventListener('message', (event: MessageEvent) => {
    const message = (event.data?.pluginMessage ?? event.data) as ToUi | undefined;
    if (message && typeof message === 'object' && KINDS.has(message.type)) receive(message);
  });
  const wrap = HOST === 'figma' || HOST === 'pixso';
  return (message) => parent.postMessage(wrap ? { pluginMessage: message } : message, '*');
}
