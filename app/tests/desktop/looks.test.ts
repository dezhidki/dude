// Run: node tests/desktop/looks.test.ts (it runs itself again in Electron, whose hidden window it needs)
// The looks process (desktop/looks.ts): a box's looks come back by the port, and a job whose memory has no end ends that
// process at its cap, not the one that asked; the next job starts another. 'stop' drops a running job the same way.
// What runs there (a parser bug's code would) has no Node, reads no file and reaches no server, by http or a WebSocket
// (AP1, AV3). An end goes to the log, once a minute for each kind (AP9, AV5). It waits for each answer and each end, not
// for a fixed time: on a busy machine a window takes seconds to start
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
    timeout: 120_000,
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
    const http = `http://127.0.0.1:${(srv.address() as net.AddressInfo).port}/x`,
      ws = `ws://127.0.0.1:${(srv.address() as net.AddressInfo).port}/w`;
    fs.writeFileSync(
      bundle,
      `globalThis.onmessage = async ({ data: { id, ask } }) => {
        if (ask?.can) {
          const got = (p) => Promise.race([p.then((r) => r.text()), new Promise((ok) => setTimeout(ok, 2000))]).then((t) => t ?? 'no', () => 'no');
          const fsm = typeof process === 'object' && process.getBuiltinModule?.('node:fs');
          const ws = await new Promise((ok) => { try { const w = new WebSocket(ask.can.ws); w.onopen = () => ok('open'); w.onerror = () => ok('no'); setTimeout(() => ok('no'), 2000); } catch { ok('no'); } });
          postMessage({ id, out: { node: typeof process, file: fsm ? fsm.readFileSync(ask.can.secret, 'utf8') : await got(fetch(ask.can.file)), http: await got(fetch(ask.can.http)), ws } });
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
    const logged: string[] = [],
      end = looksProcess(bundle, port1, (l) => logged.push(l), 64);
    let most = 0; // the looks process's memory at its most, in KB
    const sample = setInterval(() => {
      for (const m of app.getAppMetrics()) {
        if (m.type === 'Tab' || m.type === 'Utility') {
          most = Math.max(most, m.memory.workingSetSize);
        }
      }
    }, 50);
    let n = 0;
    // a looks window's renderer ending (out of memory)
    const gone = () => new Promise<void>((ok) => app.once('render-process-gone', () => ok()));
    const ask = (a: unknown, ms = 30_000) =>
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
      assert.strictEqual(await ask('a'), 'a');
      const can = await ask({ can: { secret, file: url.pathToFileURL(secret).href, http, ws } });
      assert.deepStrictEqual(can, { node: 'undefined', file: 'no', http: 'no', ws: 'no' });
      assert.deepStrictEqual(seen, [], 'the server was reached');
      const before = process.memoryUsage().rss;
      let ended = gone();
      port2.postMessage({ id: ++n, ask: 'grow' });
      await ended;
      const grew = process.memoryUsage().rss - before;
      assert.ok(grew < 50e6, `this process grew ${grew / 1e6} MB`);
      assert.ok(most < 400e3, `the looks process took ${most / 1e3} MB`); // its heap's 64 MB and its own; 3.3 GB uncapped
      assert.strictEqual(await ask('b'), 'b'); // it ended: this is another
      ended = gone();
      port2.postMessage({ id: ++n, ask: 'grow' });
      await ended;
      assert.strictEqual(await ask('b'), 'b');
      assert.strictEqual(logged.length, 1, logged.join('\n')); // two ends, said once
      assert.match(logged[0] as string, /^looks ended: (oom|crashed)/);
      port2.postMessage({ id: ++n, ask: 'grow' });
      port2.postMessage('stop');
      assert.strictEqual(await ask('c'), 'c');
      // a 'stop' goes to the log too, once a minute: why, and the size of the job that ran out, not its text (AV5)
      port2.postMessage({ id: ++n, ask: 'grow' });
      port2.postMessage('stop');
      assert.strictEqual(await ask('d'), 'd');
      assert.deepStrictEqual(logged.slice(1), ['looks stopped: over 1 s, size 6'], logged.join('\n'));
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
