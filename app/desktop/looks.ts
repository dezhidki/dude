// The window's looks worker (web/looks-worker.ts, as the ui build bundles it) runs in a process of its own whose heap is
// capped: a crafted text whose parse wants gigabytes ends that process, and neither the window nor the mail engine
// grows. The window reaches it through here by a MessagePort as it would a Web Worker (web/looks.ts). 'stop' (a job's
// 1 s ran out: Lezer can't be stopped any other way) ends the process and starts another.
import path from 'node:path';
import { type MessagePortMain, type UtilityProcess, utilityProcess } from 'electron';

const HOST = path.join(import.meta.dirname, 'looks-host.ts');

/** the looks of one page (bundle: the looks worker's file), by its port. Returns its end (the page is gone) */
export function looksProcess(bundle: string, port: MessagePortMain, heapMb = 256): () => void {
  let p: UtilityProcess | null = null;
  const start = () => {
    const c = utilityProcess.fork(HOST, [bundle], {
      serviceName: 'dude looks',
      execArgv: [`--js-flags=--max-old-space-size=${heapMb}`],
      stdio: 'ignore',
    });
    c.on('message', (m) => port.postMessage(m));
    c.on('exit', () => {
      if (p === c) {
        p = null; // out of memory: the window's jobs in it get null at their 1 s, and the next job starts another
      }
    });
    p = c;
  };
  const end = () => {
    p?.kill();
    p = null;
  };
  port.on('message', ({ data }) => {
    if (data === 'stop') {
      end();
      start();
    } else {
      if (!p) {
        start();
      }
      p?.postMessage(data);
    }
  });
  port.start();
  start(); // with the page, so the first box opened has its looks at once
  return end;
}
