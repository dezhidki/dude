// Run: node tests/desktop/updates.test.ts
// A new release: which one is offered, the file got and checked, and the AppImage swapped for it. GitHub is a local
// server here, and what would start the new dude is noted down, but for the last test, which runs it
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { envBefore, past, placeOf, releasesIn, startInstaller, updater } from '../../desktop/updates.ts';

const FILES = 'https://github.com/dezhidki/dude/releases/download';
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const nameOf = (v: string) => `dude-${v}-linux-x86_64.AppImage`;
const NEW = Buffer.alloc(300_000, 'new dude ');
const release = (v: string, o: object = {}, asset: object = {}, files = FILES) => ({
  tag_name: `v${v}`,
  draft: false,
  prerelease: false,
  body: `notes of ${v}`,
  assets: [
    {
      name: nameOf(v),
      size: NEW.length,
      digest: `sha256:${sha(NEW)}`,
      browser_download_url: `${files}/v${v}/${nameOf(v)}`,
      ...asset,
    },
  ],
  ...o,
});

// what the server gives: the list, and how it answers a file
let list: unknown = [];
let file = (_q: http.IncomingMessage, r: http.ServerResponse) => void r.end(NEW);
const asked: http.IncomingMessage[] = [];
const srv = http.createServer((q, r) => {
  asked.push(q);
  return q.url === '/list' ? void r.end(JSON.stringify(list)) : file(q, r);
});
await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok));
const at = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
const from = { api: `${at}/list`, files: `${at}/files` };
const dirs: string[] = [];
after(() => {
  srv.closeAllConnections();
  srv.close();
  for (const d of dirs) {
    fs.chmodSync(d, 0o700);
    fs.rmSync(d, { recursive: true, force: true });
  }
});

/** a dude of version 1.2.0 run from an AppImage in a folder of its own */
function dude(version = '1.2.0') {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dude-upd-'))), // macOS keeps temp behind a link
    image = path.join(dir, 'My dude.AppImage'),
    did: unknown[] = [],
    heard: number[] = [];
  dirs.push(dir);
  fs.writeFileSync(image, 'old dude');
  fs.chmodSync(image, 0o751);
  const env = { APPIMAGE: image, APPDIR: '/tmp/.mount_x' },
    place = () =>
      placeOf({ packaged: true, platform: 'linux', arch: 'x64', env, exe: '/tmp/.mount_x/dude', temp: dir }),
    u = updater({
      version,
      place,
      progress: (p) => heard.push(p.got),
      args: ['--no-sandbox'],
      quit: () => did.push('quit'),
      from,
      start: (f, a) => did.push(['start', f, a]),
    });
  return { u, dir, image, did, heard, old: () => fs.readFileSync(image, 'utf8') === 'old dude', place };
}
const offer = (v = '1.3.0', o = {}, asset = {}) => release(v, o, asset, from.files);

test('versions go by their numbers', () => {
  assert.ok(past('1.10.0', '1.9.9') > 0);
  assert.ok(past('2.0.0', '1.99.99') > 0);
  assert.ok(past('1.2.3', '1.2.10') < 0);
  assert.equal(past('1.2.0', '1.2.0'), 0);
});

test('only whole public releases count, newest first', () => {
  const vs = releasesIn([
    release('1.9.0'),
    release('1.10.0'),
    release('9.0.0', { draft: true }),
    release('9.0.1', { prerelease: true }),
    release('0', { tag_name: 'nightly' }),
    release('0', { tag_name: 'v2.0.0-rc.1' }),
    release('0', { tag_name: 'v2.0' }),
    release('0', { tag_name: '2.0.0' }),
    release('0', { tag_name: 'v2.0.0\n' }),
    null,
  ]).map((r) => r.version);
  assert.deepEqual(vs, ['1.10.0', '1.9.0']);
  assert.throws(() => releasesIn({ message: 'no' }), /odd answer/);
});

test('an asset counts only with a digest and its own address', () => {
  const n = (asset: object) => releasesIn([release('1.3.0', {}, asset)])[0].assets.length;
  assert.equal(n({}), 1);
  assert.equal(n({ digest: null }), 0);
  assert.equal(n({ digest: 'sha1:00' }), 0);
  assert.equal(n({ size: 0 }), 0);
  assert.equal(n({ size: 2 ** 40 }), 0);
  for (const url of [
    `https://evil.example/v1.3.0/${nameOf('1.3.0')}`,
    `${FILES}/v1.2.0/${nameOf('1.3.0')}`,
    `${FILES}/v1.3.0/../../../../evil/x`,
  ]) {
    assert.equal(n({ browser_download_url: url }), 0, url);
  }
});

test('each newer release is told of, or the running one; never an older', async () => {
  const { u } = dude();
  assert.deepEqual([u.state().checked, u.state().newest], [false, null]);
  list = [offer('1.3.0'), offer('1.2.0'), offer('1.4.0'), offer('1.0.0')];
  const a = await u.check();
  assert.deepEqual([a.newest, a.install, a.ready], ['1.4.0', true, false]);
  assert.deepEqual(
    a.notes.map((n) => [n.version, n.notes]),
    [
      ['1.4.0', 'notes of 1.4.0'],
      ['1.3.0', 'notes of 1.3.0'],
    ],
  );
  assert.equal(a.url, 'https://github.com/dezhidki/dude/releases/tag/v1.4.0');
  const b = await dude('1.4.0').u.check();
  assert.deepEqual([b.newest, b.install, b.notes.map((n) => n.version)], [null, false, ['1.4.0']]);
  const c = await dude('1.5.0').u.check();
  assert.deepEqual([c.newest, c.notes], [null, []]);
  await assert.rejects(dude('1.5.0').u.get(), /nothing to get/);
  // nothing of the user or the install goes along
  const h = asked[0].headers;
  assert.equal(h['user-agent'], 'dude');
  assert.deepEqual(
    Object.keys(h).filter(
      (k) => !/^(host|connection|user-agent|accept|accept-language|accept-encoding|sec-fetch-mode)$/.test(k),
    ),
    [],
  );
});

test('with no asset for this system, or none that can be checked, only the page is offered', async () => {
  const { u } = dude();
  for (const asset of [{ digest: null }, { name: 'dude-1.3.0-mac-arm64.dmg' }]) {
    list = [offer('1.3.0', {}, asset)];
    const i = await u.check();
    assert.deepEqual([i.newest, i.install], ['1.3.0', false]);
    await assert.rejects(u.get(), /nothing to get/);
  }
});

test('a check that gets no list says so', async () => {
  const { u } = dude();
  list = { message: 'API rate limit exceeded' };
  await assert.rejects(u.check(), /github: odd answer/);
  await assert.rejects(
    updater({
      version: '1.2.0',
      place: () => null,
      progress: () => {},
      args: [],
      quit: () => {},
      from: { api: 'http://127.0.0.1:1/', files: '' },
    }).check(),
    /no answer/,
  );
});

test('got, checked, then swapped in under the same name with the same mode, and started after the quit', async () => {
  const d = dude();
  list = [offer()];
  await d.u.check();
  assert.equal((await d.u.get()).ready, true);
  assert.equal(d.heard.at(-1), NEW.length);
  assert.ok(d.old(), 'old one stays till the restart');
  const ino = fs.statSync(d.image).ino;
  await d.u.restart();
  assert.deepEqual(fs.readFileSync(d.image), NEW);
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(d.image).mode & 0o7777, 0o751); // Windows keeps no such mode
  }
  assert.notEqual(fs.statSync(d.image).ino, ino, 'renamed over, not written into: the old one still runs from its own');
  assert.deepEqual(fs.readdirSync(d.dir), ['My dude.AppImage']);
  assert.deepEqual(d.did, ['quit']);
  d.u.quit();
  assert.deepEqual(d.did, ['quit', ['start', d.image, ['--no-sandbox']]]);
  await assert.rejects(d.u.restart(), /get it again/);
});

test('a file that is not the one listed is thrown away, and can be got again', async () => {
  const d = dude();
  const bad = async (why: RegExp, asset = {}) => {
    list = [offer('1.3.0', {}, asset)];
    await d.u.check();
    await assert.rejects(d.u.get(), why);
    assert.deepEqual(fs.readdirSync(d.dir), ['My dude.AppImage']);
    assert.ok(d.old());
    await assert.rejects(d.u.restart(), /get it again/);
  };
  await bad(/^Error: bad file/, { digest: `sha256:${'0'.repeat(64)}` });
  await bad(/^Error: bad file/, { size: NEW.length - 1 }); // more than it says: cut there
  await bad(/^Error: bad file/, { size: NEW.length + 1 });
  const was = file;
  file = (_q, r) => void r.writeHead(404).end();
  await bad(/github: http 404/);
  file = (_q, r) => {
    r.writeHead(200, { 'content-length': NEW.length });
    r.write(NEW.subarray(0, 1000), () => r.destroy());
  };
  await bad(/github: line drop/);
  file = was;
  assert.equal((await d.u.get()).ready, true);
});

test('a cancel leaves nothing, and a second ask waits for the same file', async () => {
  const d = dude(),
    was = file;
  list = [offer()];
  await d.u.check();
  file = (_q, r) => void r.write(NEW.subarray(0, 1000));
  const a = d.u.get(),
    b = d.u.get();
  while (!d.heard.length) {
    await new Promise((ok) => setTimeout(ok, 5));
  }
  d.u.cancel();
  await assert.rejects(a, /^Error: STOPPED$/);
  await assert.rejects(b, /^Error: STOPPED$/);
  assert.deepEqual(fs.readdirSync(d.dir), ['My dude.AppImage']);
  file = was;
  await d.u.get();
  d.u.quit(); // got, and never put in
  assert.deepEqual(fs.readdirSync(d.dir), ['My dude.AppImage']);
  assert.ok(d.old());
});

test('a file changed while it waited is not put in', async () => {
  const d = dude();
  list = [offer()];
  await d.u.check();
  await d.u.get();
  const temp = fs.readdirSync(d.dir).find((f) => f.startsWith('.dude-update-')) as string;
  fs.appendFileSync(path.join(d.dir, temp), 'x');
  await assert.rejects(d.u.restart(), /^Error: bad file/);
  assert.ok(d.old());
  assert.deepEqual([d.did, d.u.state().ready], [[], false]);
});

test('Windows: the installer starts at the quit, and one that does not start brings this dude back', async () => {
  const { dir } = dude(),
    did: unknown[] = [];
  let starts = true;
  fs.writeFileSync(path.join(dir, 'Uninstall dude.exe'), '');
  const name = 'dude-1.3.0-win-x64.exe',
    u = updater({
      version: '1.2.0',
      place: () =>
        placeOf({
          packaged: true,
          platform: 'win32',
          arch: 'x64',
          env: {},
          exe: path.join(dir, 'dude.exe'),
          temp: dir,
        }),
      progress: () => {},
      args: [],
      quit: () => did.push('quit'),
      from,
      install: (f) => {
        did.push(['install', path.basename(f), fs.readFileSync(f).equals(NEW)]);
        return starts;
      },
      back: () => did.push('back'),
    });
  list = [offer('1.3.0', {}, { name, browser_download_url: `${from.files}/v1.3.0/${name}` })];
  await u.check();
  for (starts of [true, false]) {
    did.length = 0;
    await u.get();
    await u.restart();
    assert.deepEqual(did, ['quit'], 'nothing starts before the quit');
    u.quit();
    const ran = ['install', `.dude-update-${process.pid}.exe`, true];
    assert.deepEqual(did, starts ? ['quit', ran] : ['quit', ran, 'back']);
  }
  assert.equal(startInstaller(path.join(dir, 'gone.exe')), false);
  assert.equal(startInstaller(path.join(dir, 'Uninstall dude.exe', 'x')), false);
});

test('a download a crash left goes at the next start, one of a dude still running stays', () => {
  const d = dude(),
    dead = path.join(d.dir, '.dude-update-999999999'),
    live = path.join(d.dir, `.dude-update-${process.ppid}`);
  fs.writeFileSync(dead, '');
  fs.writeFileSync(live, '');
  updater({ version: '1.2.0', place: d.place, progress: () => {}, args: [], quit: () => {} });
  assert.deepEqual([fs.existsSync(dead), fs.existsSync(live)], [false, true]);
});

test('where dude can install', () => {
  const d = dude(),
    linux = {
      packaged: true,
      platform: 'linux',
      arch: 'x64',
      env: { APPIMAGE: d.image, APPDIR: '/m' },
      exe: '/m/dude',
      temp: d.dir,
    };
  assert.equal(placeOf(linux)?.image, fs.realpathSync(d.image));
  const no = (o: object) => assert.equal(placeOf({ ...linux, ...o }), null, JSON.stringify(o));
  no({ packaged: false });
  no({ arch: 'arm64' });
  no({ platform: 'darwin' });
  no({ env: {} });
  no({ env: { APPIMAGE: 'dude.AppImage', APPDIR: '/m' } });
  no({ env: { APPIMAGE: path.join(d.dir, 'gone'), APPDIR: '/m' } });
  no({ env: { APPIMAGE: d.dir, APPDIR: '/m' } });
  no({ exe: '/opt/dude/dude' }); // started from another AppImage's terminal: APPIMAGE is that one's
  const link = path.join(d.dir, 'link');
  fs.symlinkSync(d.image, link);
  assert.equal(placeOf({ ...linux, env: { APPIMAGE: link, APPDIR: '/m' } })?.image, fs.realpathSync(d.image));
  if (process.getuid?.()) {
    fs.chmodSync(d.dir, 0o500);
    no({});
    fs.chmodSync(d.dir, 0o700);
  }
  const win = { ...linux, platform: 'win32', exe: path.join(d.dir, 'dude.exe') };
  assert.equal(placeOf(win), null); // unpacked, not installed
  fs.writeFileSync(path.join(d.dir, 'Uninstall dude.exe'), '');
  assert.equal(placeOf(win)?.asset('1.3.0'), 'dude-1.3.0-win-x64.exe');
});

test('the environment handed on names nothing of the mount', () => {
  assert.deepEqual(
    envBefore({
      HOME: '/h',
      APPDIR: '/m',
      APPIMAGE: '/a',
      ARGV0: 'a',
      OWD: '/h',
      PATH: '/m:/m/usr/sbin:/usr/bin:/bin:/usr/bin',
      LD_LIBRARY_PATH: '/m/usr/lib',
      XDG_DATA_DIRS: '/m/usr/share/::/usr/share',
    }),
    { HOME: '/h', PATH: '/usr/bin:/bin', XDG_DATA_DIRS: '/usr/share' },
  );
  // started with --appimage-extract-and-run: the new one has to be too
  assert.deepEqual(envBefore({ APPDIR: '/tmp/appimage_extracted_0a' }), { APPIMAGE_EXTRACT_AND_RUN: '1' });
});

test('what starts after waits for this process to end, and gets its arguments as they were', {
  skip: process.platform !== 'linux',
}, async () => {
  const { dir } = dude(),
    out = path.join(dir, 'out'),
    sh = path.join(dir, 'next one');
  fs.writeFileSync(sh, `#!/bin/sh\nls -l /proc/$$/fd > '${out}.fds'\nprintf '%s|' "$@" > '${out}'\n`, { mode: 0o755 });
  const mod = new URL('../../desktop/updates.ts', import.meta.url).href,
    // 20: as a file the AppImage's runtime left open. Node keeps those up to 15 from its children by itself
    p = spawn(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import { startAfter } from ${JSON.stringify(mod)}; startAfter(${JSON.stringify(sh)}, ['--no-sandbox', 'a "b" $c'], process.env); process.stdin.once('data', () => process.exit(0)); console.log('on');`,
      ],
      { stdio: [...Array(3).fill('pipe'), ...Array(17).fill('ignore'), 'pipe'] },
    );
  await new Promise((ok) => p.stdout?.once('data', ok));
  await new Promise((ok) => setTimeout(ok, 300));
  assert.ok(!fs.existsSync(out), 'started while the old one ran');
  p.stdin?.write('go');
  for (let i = 0; i < 200 && !(fs.existsSync(out) && fs.readFileSync(out, 'utf8')); i++) {
    await new Promise((ok) => setTimeout(ok, 20));
  }
  assert.equal(fs.readFileSync(out, 'utf8'), '--no-sandbox|a "b" $c|');
  assert.doesNotMatch(fs.readFileSync(`${out}.fds`, 'utf8'), /pipe:|socket:/, 'a file of the old one is still held');
});
