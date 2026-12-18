// Run: node tests/desktop/looks.test.ts (it runs itself again in Electron, whose hidden window it needs)
// The looks process (desktop/looks.ts): a box's looks come back by the port, and a job whose memory has no end ends that
// process at its cap, not the one that asked; the next job starts another. 'stop' drops a running job the same way.
// What runs there (a parser bug's code would) has no Node, reads no file and reaches no server (AP1).
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import url from 'node:url';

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
  app.on('window-all-closed', () => {}); // the app's window stays while the looks window ends and comes back
  app.whenReady().then(async () => {
    // a stand-in for the looks worker: it answers with what it was asked, 'grow' wants memory with no end, and 'can'
    // tries what a parser bug's code would
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'looks-')),
      bundle = path.join(dir, 'looks-worker-test.js'),
      secret = path.join(dir, 'secret.txt');
    fs.writeFileSync(secret, 'SECRET');
    const seen: string[] = [],
      srv = net.createServer((c) => c.on('data', (d) => seen.push(String(d).split('\r\n')[0] as string)));
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const http = `http://127.0.0.1:${(srv.address() as net.AddressInfo).port}/x`;
    fs.writeFileSync(
      bundle,
      `globalThis.onmessage = async ({ data: { id, ask } }) => {
        if (ask?.can) {
          const got = (p) => Promise.race([p.then((r) => r.text()), new Promise((ok) => setTimeout(ok, 2000))]).then((t) => t ?? 'no', () => 'no');
          const fsm = typeof process === 'object' && process.getBuiltinModule?.('node:fs');
          postMessage({ id, out: { node: typeof process, file: fsm ? fsm.readFileSync(ask.can.secret, 'utf8') : await got(fetch(ask.can.file)), http: await got(fetch(ask.can.http)) } });
          return;
        }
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
        if (m.type === 'Tab' || m.type === 'Utility') {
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
      const can = await ask({ can: { secret, file: url.pathToFileURL(secret).href, http } }, 8000);
      assert.deepStrictEqual(can, { node: 'undefined', file: 'no', http: 'no' });
      assert.deepStrictEqual(seen, [], 'the server was reached');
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
      srv.close();
      app.exit(0);
    }
  });
}
