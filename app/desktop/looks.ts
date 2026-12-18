// The window's looks worker (web/looks-worker.ts, as the ui build bundles it) runs in a hidden window of its own
// (looks.html): a sandboxed renderer with no Node and a capped heap, whose page lets the worker load nothing and reach no
// server. A crafted text whose parse wants gigabytes ends that renderer, and neither the window nor the mail engine
// grows; code a parser bug let in there reads no file, reaches no server and starts no process. The window reaches it
// through here by a MessagePort as it would a Web Worker (web/looks.ts). 'stop' (a job's 1 s ran out: Lezer can't be
// stopped any other way) ends that renderer, its memory with it, and starts another. Each end goes to the log, once a
// minute at most for a stop and for any other end: a renderer that keeps ending shows only as plain boxes.
import fs from 'node:fs';
import path from 'node:path';
import { BrowserWindow, MessageChannelMain, type MessagePortMain, session } from 'electron';

/** the looks of one page (bundle: the looks worker's file), by its port. Returns its end (the page is gone) */
export function looksProcess(
  bundle: string,
  port: MessagePortMain,
  log: (line: string) => void,
  heapMb = 256,
): () => void {
  const s = session.fromPartition('looks'); // in memory, and its own: no cookie, cache or permission of the window's
  // its page goes in as a data: page, which has no file's origin. Such a page loads and nothing else does (a file, http,
  // a WebSocket), whatever gets past looks.html's policy
  const page = `data:text/html;charset=utf-8,${encodeURIComponent(fs.readFileSync(path.join(import.meta.dirname, 'looks.html'), 'utf8'))}`;
  s.webRequest.onBeforeRequest((d, answer) =>
    answer({ cancel: d.resourceType !== 'mainFrame' || !d.url.startsWith('data:') }),
  );
  s.setPermissionRequestHandler((_w, _p, answer) => answer(false));
  let w: BrowserWindow | null = null,
    to: MessagePortMain | null = null;
  const said = { ended: 0, stopped: 0 }, // when each kind of end last went to the log
    say = (kind: keyof typeof said, line: string) => {
      if (Date.now() - said[kind] > 60e3) {
        said[kind] = Date.now();
        log(line);
      }
    },
    asked = new Map<number, unknown>(); // the jobs sent on and not yet answered, oldest first
  const start = () => {
    const c = new BrowserWindow({
      show: false,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        partition: 'looks',
        preload: path.join(import.meta.dirname, 'looks-preload.js'),
        additionalArguments: [`--js-flags=--max-old-space-size=${heapMb}`], // its renderer's alone
      },
    });
    const { port1, port2 } = new MessageChannelMain();
    port1.on('message', ({ data }) => {
      asked.delete(data.id);
      port.postMessage(data);
    });
    port1.start();
    c.webContents.on('render-process-gone', (_e, d) => {
      if (w === c) {
        say('ended', `looks ended: ${d.reason} ${d.exitCode}`);
        end(); // out of memory: the window's jobs in it get null at their 1 s, and the next job starts another
      }
    });
    const code = fs.readFileSync(bundle, 'utf8');
    c.webContents.once('did-finish-load', () => c.webContents.postMessage('dude:looks', code, [port2]));
    void c.loadURL(page);
    w = c;
    to = port1;
  };
  const end = () => {
    const c = w;
    w = null;
    to?.close();
    to = null;
    c?.destroy();
  };
  port.on('message', ({ data }) => {
    if (data === 'stop') {
      const [job] = asked.values(); // the oldest ran out: its size goes to the log, never its text
      say('stopped', `looks stopped: over 1 s, size ${job === undefined ? 0 : JSON.stringify(job).length}`);
      asked.clear(); // the window sends those still waiting again
      end();
      start();
    } else {
      if (!w) {
        start();
      }
      asked.set(data.id, data.ask);
      to?.postMessage(data);
    }
  });
  port.start();
  start(); // with the page, so the first box opened has its looks at once
  return end;
}
