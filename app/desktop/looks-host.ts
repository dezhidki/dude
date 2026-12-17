// The looks process (looks.ts): runs the looks worker's bundle, its file the one argument, as a Web Worker would, with
// its jobs from main and its answers to main.
import fs from 'node:fs';
import vm from 'node:vm';

const parent = process.parentPort;
Object.assign(globalThis, { postMessage: (m: unknown) => parent.postMessage(m) });
parent.on('message', (e) =>
  (globalThis as { onmessage?: (e: { data: unknown }) => void }).onmessage?.({ data: e.data }),
);
vm.runInThisContext(fs.readFileSync(process.argv[2] as string, 'utf8'));
