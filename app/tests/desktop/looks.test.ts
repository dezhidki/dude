// Run: node tests/desktop/looks.test.ts (it runs itself again in Electron, whose utility process it needs)
// The looks process (desktop/looks.ts): a box's looks come back by the port, and a job whose memory has no end ends that
// process at its cap, not the one that asked; the next job starts another. 'stop' drops a running job the same way.
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

if (!process.versions.electron) {
  const electron = createRequire(new URL('../../desktop/package.json', import.meta.url))('electron') as string;
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const r = spawnSync(electron, ['--no-sandbox', '--ozone-platform=headless', import.meta.filename], {
    encoding: 'utf8',
    env,
    timeout: 60_000,
  });
  assert.match(r.stdout, /looks process ok/, `${r.stdout}\n${r.stderr}`);
  console.log('looks process ok');
} else {
  const { app, MessageChannelMain } = await import('electron');
  const { looksProcess } = await import('../../desktop/looks.ts');
  app.whenReady().then(async () => {
    // a stand-in for the looks worker: it answers with what it was asked, and 'grow' wants memory with no end
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'looks-')),
      bundle = path.join(dir, 'looks-worker-test.js');
    fs.writeFileSync(
      bundle,
      `globalThis.onmessage = ({ data: { id, ask } }) => {
        const keep = [];
        while (ask === 'grow') keep.push(new Array(1e5).fill(keep.length));
        postMessage({ id, out: ask });
      };`,
    );
    const { port1, port2 } = new MessageChannelMain();
    const answers = new Map<number, (out: unknown) => void>();
    port2.on('message', ({ data }) => answers.get(data.id)?.(data.out));
    port2.start();
    const end = looksProcess(bundle, port1, 64);
    let most = 0; // the looks process's memory at its most, in KB
    const sample = setInterval(() => {
      for (const m of app.getAppMetrics()) {
        if (m.type === 'Utility') {
          most = Math.max(most, m.memory.workingSetSize);
        }
      }
    }, 50);
    let n = 0;
    const ask = (a: unknown, ms: number) =>
      new Promise<unknown>((done) => {
        const id = ++n,
          t = setTimeout(() => done('no answer'), ms);
        answers.set(id, (out) => {
          clearTimeout(t);
          done(out);
        });
        port2.postMessage({ id, ask: a });
      });
    try {
      assert.strictEqual(await ask('a', 5000), 'a');
      const before = process.memoryUsage().rss;
      assert.strictEqual(await ask('grow', 4000), 'no answer');
      const grew = process.memoryUsage().rss - before;
      assert.ok(grew < 50e6, `this process grew ${grew / 1e6} MB`);
      assert.ok(most < 400e3, `the looks process took ${most / 1e3} MB`); // its heap's 64 MB and its own; 3.3 GB uncapped
      assert.strictEqual(await ask('b', 5000), 'b'); // it ended: this is another
      port2.postMessage({ id: ++n, ask: 'grow' });
      port2.postMessage('stop');
      assert.strictEqual(await ask('c', 5000), 'c');
      console.log('looks process ok');
    } catch (e) {
      console.log(e);
    } finally {
      clearInterval(sample);
      end();
      fs.rmSync(dir, { recursive: true });
      app.exit(0);
    }
  });
}
