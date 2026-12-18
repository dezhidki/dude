// @ts-check
// The looks window's (looks.ts) one bridge: the worker's code and the port its jobs come by, to its page (looks.html)
const { ipcRenderer } = require('electron');

const page = /** @type {{ postMessage(m: unknown, origin: string, ports: unknown[]): void }} */ (
  /** @type {unknown} */ (globalThis)
);
ipcRenderer.on('dude:looks', (e, code) => page.postMessage(code, '*', e.ports));
