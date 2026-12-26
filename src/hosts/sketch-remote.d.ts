declare module 'sketch-module-web-view/remote' {
  export function isWebviewPresent(identifier: string): boolean;
  export function sendToWebview(identifier: string, script: string): void;
}
