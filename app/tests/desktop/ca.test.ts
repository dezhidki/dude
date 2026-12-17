// Run: node tests/desktop/ca.test.ts (it runs itself again in Electron, whose TLS it checks)
// AN1: dude's own connections (the sign-in's token fetch, IMAP and SMTP, EWS, Google Calendar) trust a CA the OS
// trusts, such as a company's behind TLS inspection, with no NODE_EXTRA_CA_CERTS: the fuse that keeps NODE_OPTIONS out
// unsets that too. On Linux the OS store follows SSL_CERT_FILE, so a throwaway CA given there stands in for one
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import https from 'node:https';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

if (!process.versions.electron) {
  const ssl = (...a: string[]) => spawnSync('openssl', a, { cwd: dir, encoding: 'utf8' });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-'));
  if (process.platform !== 'linux' || ssl('version').status !== 0) {
    console.log('ca skipped: Linux with openssl only');
    process.exit(0);
  }
  ssl(
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-keyout',
    'ca.key',
    '-out',
    'ca.pem',
    '-days',
    '1',
    '-subj',
    '/CN=dude test ca',
  );
  ssl('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'srv.key', '-out', 'srv.csr', '-subj', '/CN=localhost');
  fs.writeFileSync(path.join(dir, 'ext'), 'subjectAltName=IP:127.0.0.1,DNS:localhost');
  const made = ssl(
    'x509',
    '-req',
    '-in',
    'srv.csr',
    '-CA',
    'ca.pem',
    '-CAkey',
    'ca.key',
    '-CAcreateserial',
    '-out',
    'srv.pem',
    '-days',
    '1',
    '-extfile',
    'ext',
  );
  assert.equal(made.status, 0, made.stderr);
  const electron = createRequire(new URL('../../desktop/package.json', import.meta.url))('electron') as string;
  const env: NodeJS.ProcessEnv = { ...process.env, SSL_CERT_FILE: path.join(dir, 'ca.pem'), CA_DIR: dir };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.NODE_EXTRA_CA_CERTS;
  const r = spawnSync(electron, ['--no-sandbox', '--ozone-platform=headless', import.meta.filename], {
    encoding: 'utf8',
    env,
    timeout: 60_000,
  });
  fs.rmSync(dir, { recursive: true, force: true });
  assert.match(r.stdout, /CA \{"fetch":"ok 200","https":"ok 200"\}/, `${r.stdout}\n${r.stderr}`);
  console.log('ca ok');
} else {
  const { app } = await import('electron');
  await import('../../desktop/ca.ts');
  app.whenReady().then(async () => {
    const dir = process.env.CA_DIR as string,
      at = (f: string) => fs.readFileSync(path.join(dir, f)),
      srv = https.createServer({ key: at('srv.key'), cert: at('srv.pem') }, (_q, r) => r.end('hi'));
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const url = `https://127.0.0.1:${(srv.address() as { port: number }).port}/`,
      fetched = await fetch(url).then(
        (x) => `ok ${x.status}`,
        (e) => String(e.cause?.code || e.message),
      ),
      got = await new Promise((r) =>
        https
          .get(url, (x) => {
            x.resume();
            r(`ok ${x.statusCode}`);
          })
          .on('error', (e: NodeJS.ErrnoException) => r(e.code)),
      );
    console.log(`CA ${JSON.stringify({ fetch: fetched, https: got })}`);
    app.exit(0);
  });
}
