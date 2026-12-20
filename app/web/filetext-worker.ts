// The file reader's worker: an ai: command's read of a file (filetext.ts) runs here, off the window's thread. The window
// (app/aicontext.ts) kills it 3 s into a read, so no crafted file freezes the window. It says ready once loaded: its
// start does not count in those 3 s.
import { fileText } from './filetext.ts';

globalThis.onmessage = ({ data: f }: MessageEvent<{ name: string; type: string; data: string }>) =>
  fileText(f.name, f.type, f.data).then(
    (text) => postMessage(text),
    () => postMessage(null),
  );

postMessage('ready');
