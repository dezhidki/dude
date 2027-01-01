// Run: node tests/desktop/notesync-run.test.ts (the fake copyparty, temp folders and mocked timers; never a real server)
// Running the sync: the connect check names the missing right, the server and user kept without the password, the
// timer (3 s, 5 s after an edit, every 60 s, wake), one pass at a time, a refused password never sent again, offline
// quiet, and the pause before a mass trash that only Sync Notes lifts.
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mock } from 'node:test';
import { mkcol } from '../../desktop/dav.ts';
import * as history from '../../desktop/history.ts';
import * as notes from '../../desktop/notes.ts';
import * as sync from '../../desktop/notesync.ts';
import type { NotesDiff, SyncEvent } from '../../web/api.ts';
import { type FakeDav, fakeDav } from './fake-dav.ts';

mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
const tick = (ms: number) => mock.timers.tick(ms);
const realFetch = globalThis.fetch;
let fetches = 0;
globalThis.fetch = (...a: Parameters<typeof fetch>) => {
  fetches++;
  return realFetch(...a);
};

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dude-notesync-run-'));
const fakes: FakeDav[] = [];
const logs: string[] = [];
let n = 0;

/** a while for the passes in flight (real I/O against the fake): until nothing is syncing */
async function settle(m: { status: () => { state: string } } = sync) {
  const end = Date.now() + 5000;
  for (let quiet = 0; quiet < 20 && Date.now() < end; ) {
    await new Promise((ok) => setImmediate(ok));
    quiet = m.status().state === 'syncing' ? 0 : quiet + 1;
  }
}

async function world(o: { rights?: string } = {}) {
  const fake = await fakeDav(o);
  fakes.push(fake);
  const dir = path.join(tmp, `f${n}`);
  const data = path.join(tmp, `d${n++}`);
  fs.mkdirSync(dir);
  fs.mkdirSync(data);
  notes.useDir(dir);
  history.setDir(path.join(data, 'h'));
  const sent: SyncEvent[] = [];
  const saved: string[] = [];
  const diffs: NotesDiff[] = [];
  const hooks = {
    send: (e: SyncEvent) => sent.push(e),
    changed: (d: NotesDiff) => diffs.push(d),
    savePass: (p: string) => saved.push(p) > 0,
    kept: () => null,
    log: (l: string) => logs.push(l),
    open: () => {},
  };
  sync.off(false); // the last world's timers stop
  sync.setDataDir(data);
  sync.setup(hooks);
  sync.configure('');
  sent.length = 0;
  const mine = (rel: string, text: string) => {
    const abs = path.join(dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, text);
  };
  const serverFile = path.join(data, 'notes-server.json');
  const roots = () => fake.log.filter((l) => l.method === 'PROPFIND' && l.path === '' && l.headers.depth === '1');
  const connect = async (pass = 'pw', url = fake.url) => {
    const s = await sync.connect(url, 'me', pass);
    await settle();
    return s;
  };
  return { fake, dir, data, sent, saved, diffs, hooks, mine, serverFile, roots, connect };
}

// a wrong password: said, sent once, never saved
{
  const w = await world();
  const s = await w.connect('bad');
  assert.strictEqual(s.said, 'WRONG_PASSWORD');
  assert.strictEqual(s.state, 'stopped');
  assert.strictEqual(w.fake.authFails, 1);
  assert.deepStrictEqual(w.saved, []);
  assert.ok(!fs.existsSync(w.serverFile));
}

// the check names the missing right
for (const [rights, said] of [
  ['rwm', 'NEED_DELETE'],
  ['rwd', 'NEED_MOVE'],
  ['r', 'NEED_WRITE'],
] as const) {
  const w = await world({ rights });
  assert.strictEqual((await w.connect()).said, said, rights);
  assert.deepStrictEqual(w.saved, []);
  if (rights === 'rwd') {
    assert.deepStrictEqual([...w.fake.files.keys()], []); // d is there: the probe went
  }
  if (rights === 'r') {
    assert.ok(!w.fake.log.some((l) => l.method === 'DELETE')); // no probe written: none deleted
  }
}

// a copyparty share link (its login s_ and 12 more) never has move or delete: said so, not a right to give
{
  const w = await world({ rights: 'rw' });
  w.fake.acct = 's_EOEHgNyaVPUq';
  assert.strictEqual((await w.connect()).said, 'SHARE_LINK');
  assert.deepStrictEqual(w.saved, []);
  w.fake.acct = 's_short';
  assert.strictEqual((await w.connect()).said, 'NEED_DELETE'); // a login that only looks a bit like one
}

// a wrong password on a volume * may read: it lists as anonymous and its PUT is refused, but that is no missing right
{
  const w = await world({ rights: 'rwmd' });
  w.fake.anon = 'r';
  assert.strictEqual((await w.connect('bad')).said, 'WRONG_PASSWORD');
  assert.deepStrictEqual(w.saved, []);
  assert.ok(!w.fake.log.some((l) => l.method === 'DELETE'));
}

// plain http outside the house: HTTPS_ONLY, no request at all
{
  const w = await world();
  const at = fetches;
  const s = await w.connect('pw', 'http://a.example/notes/');
  assert.deepStrictEqual([s.state, s.said], ['stopped', 'HTTPS_ONLY']);
  assert.strictEqual(fetches, at);
  // also from notes-server.json (a hand edit): no pass, no request
  fs.writeFileSync(w.serverFile, JSON.stringify({ url: 'http://a.example/notes/', user: 'me', on: true }));
  sync.configure('pw');
  tick(600e3);
  await settle();
  assert.deepStrictEqual([sync.status().state, sync.status().said], ['stopped', 'HTTPS_ONLY']);
  assert.strictEqual(fetches, at);
}

// a good connect: the password saved once (never in notes-server.json), a first pass, no probe left; the URL kept
// with its '/'
{
  const w = await world();
  w.mine('a.md', 'a');
  w.fake.files.set('b.md', { data: Buffer.from('b'), mtime: Date.now() });
  await w.connect('pw', w.fake.url.slice(0, -1));
  assert.deepStrictEqual(w.saved, ['pw']);
  const first = w.sent.find((e) => e.first);
  assert.deepStrictEqual(first?.first, { up: 1, down: 1, copies: 0 });
  assert.strictEqual(first?.status.state, 'idle');
  const s = sync.status();
  assert.deepStrictEqual([s.state, s.said, s.on, s.pass, s.url, s.user], ['idle', null, true, true, w.fake.url, 'me']);
  assert.ok(s.last);
  assert.deepStrictEqual([...w.fake.files.keys()].sort(), ['a.md', 'b.md']);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(w.serverFile, 'utf8')), { url: w.fake.url, user: 'me', on: true });
  assert.ok(!fs.readFileSync(w.serverFile, 'utf8').includes('pw'));
  assert.ok(w.diffs.some((d) => d.files.some((f) => f.path === 'b.md'))); // the download reached the window
  // the next pass of the same pair is not a first
  w.sent.length = 0;
  sync.wake();
  await settle();
  assert.ok(!w.sent.some((e) => e.first));
  // connect again with no password typed: the one in use, not saved again
  await w.connect('');
  assert.deepStrictEqual(w.saved, ['pw']);
  assert.strictEqual(sync.status().state, 'idle');
}

// connect with no password typed to another origin or user: the window is not trusted, the password in use goes
// nowhere new. NEED_PASSWORD, no request
{
  const w = await world();
  await w.connect();
  const at = fetches;
  const port = new URL(w.fake.url).port;
  for (const [url, user] of [
    [`https://evil.example/`, 'me'],
    [`http://localhost:${port}/`, 'me'],
    [w.fake.url, 'you'],
  ]) {
    const s = await sync.connect(url, user, '');
    assert.deepStrictEqual([s.state, s.said], ['stopped', 'NEED_PASSWORD'], `${url} ${user}`);
  }
  assert.strictEqual(fetches, at);
  assert.deepStrictEqual(w.saved, ['pw']);
}

// the password save fails: connect throws, sync stopped; the server kept off, never to get the vault's password
{
  const w = await world();
  let file = '';
  w.hooks.savePass = () => {
    file = fs.readFileSync(w.serverFile, 'utf8'); // as a crash here would leave it
    throw new Error('EACCES');
  };
  await assert.rejects(sync.connect(w.fake.url, 'me', 'pw'), /EACCES/);
  const off = { url: w.fake.url, user: 'me', on: false, refused: true };
  assert.deepStrictEqual(JSON.parse(file), off);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(w.serverFile, 'utf8')), off);
  assert.deepStrictEqual([sync.status().state, sync.status().on, sync.status().url], ['stopped', false, w.fake.url]);
  tick(600e3);
  await settle();
  assert.strictEqual(sync.status().state, 'stopped');
}

// the save fails while another server is kept: the old server's password, still in the vault, never goes to the new
// one, after a restart either
{
  const w = await world();
  await w.connect();
  w.hooks.savePass = () => {
    throw new Error('EACCES');
  };
  w.fake.pass = 'other';
  await assert.rejects(sync.connect(w.fake.url, 'you', 'other'), /EACCES/);
  assert.deepStrictEqual([sync.status().url, sync.status().user, sync.status().on], [w.fake.url, 'you', false]);
  sync.configure('pw'); // a restart: the vault still has the old password
  const at = w.fake.log.length;
  assert.strictEqual((await w.connect('')).said, 'NEED_PASSWORD');
  assert.strictEqual(w.fake.log.length, at);
}

// the vault cannot save the password (a locked passphrase vault, a keyring not answering): sync runs on the typed one
// this session, but the vault's old password never goes to the new server, after a restart either
{
  const w = await world();
  await w.connect(); // A, its password 'pw' saved
  const b = await fakeDav({ pass: 'new' });
  fakes.push(b);
  w.hooks.savePass = () => false;
  await w.connect('new', b.url);
  assert.strictEqual(sync.status().state, 'idle');
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(w.serverFile, 'utf8')), {
    url: b.url,
    user: 'me',
    on: true,
    unsaved: true,
  });
  // a restart: a fresh module, the vault unlocked with A's password still in it
  const fresh = '../../desktop/notesync.ts?restart';
  const again: typeof sync = await import(fresh);
  again.setDataDir(w.data);
  again.setup(w.hooks);
  again.configure('pw');
  assert.deepStrictEqual(
    [again.status().state, again.status().said, again.status().pass],
    ['stopped', 'NEED_PASSWORD', false],
  );
  again.wake();
  tick(600e3);
  assert.strictEqual((await again.connect(b.url, 'me', '')).said, 'NEED_PASSWORD'); // the window's Sync Notes
  await settle(again);
  const creds = b.log.map((l) => Buffer.from(String(l.headers.authorization).split(' ')[1], 'base64').toString());
  assert.deepStrictEqual([...new Set(creds)], ['me:new']);
  again.setDataDir(path.join(w.data, 'none')); // its timers stop, the file stays
  again.off(false);
  // the same session's unlock: the vault saves the typed password now, and the server is kept as saved
  const saved: string[] = [];
  w.hooks.savePass = (p: string) => saved.push(p) > 0;
  sync.configure('new');
  assert.deepStrictEqual(saved, ['new']);
  assert.ok(!JSON.parse(fs.readFileSync(w.serverFile, 'utf8')).unsaved);
  assert.strictEqual(sync.status().state, 'idle');
}

// a connect to a new server that fails leaves the old one off: the next start syncs neither
{
  const w = await world();
  await w.connect();
  const b = await fakeDav({ rights: 'rwm' });
  fakes.push(b);
  assert.strictEqual((await w.connect('pw', b.url)).said, 'NEED_DELETE');
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(w.serverFile, 'utf8')), { url: w.fake.url, user: 'me', on: false });
  assert.strictEqual(sync.status().on, false);
  // the same server failing a check again stays on: the next start tries it
  await w.connect();
  w.fake.rights = 'rwm';
  assert.strictEqual((await w.connect('')).said, 'NEED_DELETE');
  assert.strictEqual(JSON.parse(fs.readFileSync(w.serverFile, 'utf8')).on, true);
  // another folder on the same server, no password typed: the one in use is refused there, and stays refused
  w.fake.rights = 'rwmd';
  w.fake.pass = 'changed';
  assert.strictEqual((await w.connect('', `${w.fake.url}other/`)).said, 'WRONG_PASSWORD');
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(w.serverFile, 'utf8')), {
    url: w.fake.url,
    user: 'me',
    on: false,
    refused: true,
  });
}

// the notes folder switched while sync is on: sync goes off and says so, never merging the new folder unasked; on
// again, the new folder's first sync runs. The same folder picked again changes nothing
{
  const w = await world();
  w.mine('a.md', 'a');
  await w.connect();
  sync.folderSwitched(); // the same folder
  await settle();
  assert.deepStrictEqual([sync.status().state, sync.status().on], ['idle', true]);
  notes.useDir(null); // the kept folder not mounted: use ~/Notes opens none, and that is no switch
  sync.folderSwitched();
  await settle();
  assert.deepStrictEqual([sync.status().on, sync.status().said === 'NEW_FOLDER'], [true, false]);
  assert.strictEqual(JSON.parse(fs.readFileSync(w.serverFile, 'utf8')).on, true);
  notes.useDir(w.dir);
  const other = path.join(tmp, `other${n++}`);
  fs.mkdirSync(other);
  fs.writeFileSync(path.join(other, 'b.md'), 'b');
  notes.useDir(other);
  w.sent.length = 0;
  sync.folderSwitched();
  const at = w.fake.log.length;
  tick(600e3);
  await settle();
  assert.deepStrictEqual([sync.status().state, sync.status().said, sync.status().on], ['stopped', 'NEW_FOLDER', false]);
  assert.strictEqual(w.sent.filter((e) => e.status.said === 'NEW_FOLDER').length, 1);
  assert.strictEqual(w.fake.log.length, at);
  assert.strictEqual(JSON.parse(fs.readFileSync(w.serverFile, 'utf8')).on, false);
  assert.ok(!w.fake.files.has('b.md') && !fs.existsSync(path.join(other, 'a.md')));
  await w.connect('');
  assert.strictEqual(sync.status().state, 'idle');
  assert.ok(w.fake.files.has('b.md') && fs.existsSync(path.join(other, 'a.md')));
}

// no folder in use when a pass runs (main never opened it, the window did not either): opened then, once
{
  const w = await world();
  w.mine('a.md', 'a');
  let opened = 0;
  w.hooks.open = () => {
    opened++;
    notes.useDir(w.dir);
  };
  notes.useDir(null);
  await w.connect();
  assert.strictEqual(opened, 1);
  assert.ok(w.fake.files.has('a.md'));
  sync.wake();
  await settle();
  assert.strictEqual(opened, 1);
}

// a refused password is never sent again: stopped, said once
{
  const w = await world();
  await w.connect();
  w.fake.pass = 'new';
  w.sent.length = 0;
  sync.wake();
  await settle();
  tick(600e3);
  sync.soon();
  tick(10e3);
  sync.wake();
  await settle();
  assert.strictEqual(w.fake.authFails, 1);
  assert.deepStrictEqual([sync.status().state, sync.status().said], ['stopped', 'WRONG_PASSWORD']);
  assert.strictEqual(w.sent.filter((e) => e.status.state === 'stopped').length, 1);
  assert.strictEqual(logs.at(-1), 'notes sync PROPFIND AUTH');
}

// offline is quiet: waiting, then the 60 s tick finds the server back
{
  const w = await world();
  w.mine('a.md', 'a');
  await w.connect();
  const port = Number(new URL(w.fake.url).port);
  const files = w.fake.files;
  const logged = logs.length;
  await w.fake.close();
  sync.wake();
  await settle();
  assert.deepStrictEqual([sync.status().state, sync.status().said], ['waiting', 'OFFLINE']);
  assert.strictEqual(logs.length, logged);
  const back = await fakeDav({ port });
  fakes.push(back);
  back.files = files;
  tick(60e3);
  await settle();
  assert.deepStrictEqual([sync.status().state, sync.status().said], ['idle', null]);
}

// the start: 3 s after configure; soon() three times within 5 s runs one pass; every 60 s
{
  const w = await world();
  await w.connect();
  sync.configure('pw'); // a restart with the password in the vault
  const at = w.roots().length;
  tick(2900);
  await settle();
  assert.strictEqual(w.roots().length, at);
  tick(100);
  await settle();
  assert.strictEqual(w.roots().length, at + 1);
  for (let i = 0; i < 3; i++) {
    sync.soon();
    tick(2000);
    await settle();
  }
  assert.strictEqual(w.roots().length, at + 1);
  tick(3000);
  await settle();
  assert.strictEqual(w.roots().length, at + 2);
  tick(60e3);
  await settle();
  assert.strictEqual(w.roots().length, at + 3);
}

// a trigger during a pass runs one more after it, never two at once
{
  const w = await world();
  await w.connect();
  for (const x of ['a', 'b', 'c']) {
    w.mine(`${x}.md`, x);
  }
  const at = w.fake.log.length;
  sync.wake();
  sync.wake();
  sync.wake();
  await settle();
  const seen = w.fake.log.slice(at);
  const root = (l: (typeof seen)[number]) => l.method === 'PROPFIND' && l.path === '' && l.headers.depth === '1';
  assert.ok(root(seen[0]) && root(seen[seen.length - 1]), 'the second pass starts after the first ends');
  assert.strictEqual(seen.filter(root).length, 2);
  assert.ok(seen.filter((l) => l.method === 'MOVE').length === 3);
}

// off(false) keeps the server (on: false) and runs nothing; off(true) forgets it and the password, files untouched
{
  const w = await world();
  w.mine('a.md', 'a');
  await w.connect();
  let s = sync.off(false);
  assert.deepStrictEqual([s.state, s.on, s.url], ['off', false, w.fake.url]);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(w.serverFile, 'utf8')), { url: w.fake.url, user: 'me', on: false });
  const at = w.fake.log.length;
  sync.soon();
  sync.wake();
  tick(600e3);
  await settle();
  assert.strictEqual(w.fake.log.length, at);
  s = sync.off(true);
  assert.deepStrictEqual([s.state, s.on, s.url, s.pass], ['off', false, '', false]);
  assert.ok(!fs.existsSync(w.serverFile));
  assert.deepStrictEqual(w.saved, ['pw', '']);
  assert.strictEqual(fs.readFileSync(path.join(w.dir, 'a.md'), 'utf8'), 'a');
  assert.deepStrictEqual([...w.fake.files.keys()], ['a.md']);
  assert.strictEqual(w.fake.log.length, at);
}

// a restart with the password kept only until dude closes: stopped, asking only for the password, nothing sent; connect syncs again
{
  const w = await world();
  await w.connect();
  sync.off(false); // the old process gone
  fs.writeFileSync(w.serverFile, JSON.stringify({ url: w.fake.url, user: 'me', on: true }));
  w.mine('later.md', 'l');
  const again = `../../desktop/notesync.ts?restart`; // a second module: a new process
  const fresh = (await import(again)) as typeof sync;
  fresh.setDataDir(w.data);
  fresh.setup(w.hooks);
  const at = w.fake.log.length;
  fresh.configure('');
  const { on, url, user, pass, state, said } = fresh.status();
  assert.deepStrictEqual(
    { on, url, user, pass, state, said },
    { on: true, url: w.fake.url, user: 'me', pass: false, state: 'stopped', said: 'NEED_PASSWORD' },
  );
  tick(600e3);
  fresh.wake();
  fresh.soon();
  tick(10e3);
  assert.strictEqual(w.fake.log.length, at);
  await fresh.connect(w.fake.url, 'me', 'pw');
  await settle(fresh);
  assert.strictEqual(fresh.status().state, 'idle');
  assert.ok(w.fake.files.has('later.md'));
  fresh.off(false);
}

// paused by the trash guard: nothing runs but Sync Notes, which trashes that once; the guard holds again after
{
  const w = await world();
  for (const x of ['a', 'b', 'c']) {
    w.mine(`${x}.md`, x);
  }
  await w.connect();
  w.fake.files.clear();
  w.sent.length = 0;
  sync.wake();
  await settle();
  const s = sync.status();
  assert.deepStrictEqual([s.state, s.said, s.trash], ['paused', 'WOULD_TRASH', 3]);
  assert.deepStrictEqual([w.sent.at(-1)?.status.state, w.sent.at(-1)?.status.trash], ['paused', 3]);
  const at = w.roots().length;
  tick(600e3);
  sync.soon();
  sync.wake();
  tick(10e3);
  await settle();
  assert.strictEqual(w.roots().length, at);
  const done = await sync.now();
  assert.deepStrictEqual([done.state, done.said, done.trash], ['idle', null, 0]);
  assert.deepStrictEqual(fs.readdirSync(path.join(w.dir, '.trash')).sort(), ['a.md', 'b.md', 'c.md']);
  for (const x of ['d', 'e', 'f']) {
    w.mine(`${x}.md`, x);
  }
  sync.wake();
  await settle();
  assert.strictEqual(w.fake.files.size, 3);
  w.fake.files.clear();
  sync.wake();
  await settle();
  assert.deepStrictEqual([sync.status().state, sync.status().trash], ['paused', 3]);
  // connect lifts the pause (and its pass pauses again: the server is still empty)
  await w.connect('');
  assert.strictEqual(sync.status().state, 'paused');
  assert.ok(fs.existsSync(path.join(w.dir, 'd.md')));
}

// a leftover temp and no delete right any more: stopped, need delete right
{
  const w = await world();
  w.mine('a.md', 'a');
  await w.connect();
  const { device } = JSON.parse(fs.readFileSync(path.join(w.data, 'notes-sync.json'), 'utf8'));
  w.fake.files.set(`.dude-${device}${notes.sha(Buffer.from('a.md')).slice(0, 16)}.tmp`, {
    data: Buffer.from('a crash left this'),
    mtime: Date.now(),
  });
  w.fake.rights = 'rwm';
  w.mine('a.md', 'a, edited');
  sync.wake();
  await settle();
  assert.deepStrictEqual([sync.status().state, sync.status().said], ['stopped', 'NEED_DELETE']);
  assert.strictEqual(logs.at(-1), 'notes sync DELETE FORBIDDEN');
}

// a local folder not readable: waiting, naming it. A folder with read but no search right (444) too: its notes are not
// gone, nothing is trashed (a folder's mode stops nothing on Windows)
for (const mode of process.platform === 'win32' ? [] : [0o000, 0o444]) {
  const w = await world();
  w.mine('work/x.md', 'x');
  w.mine('work/y.md', 'y');
  w.mine('work/z.md', 'z');
  w.mine('top.md', 't');
  await w.connect();
  const was = [...w.fake.files.keys()].sort();
  fs.chmodSync(path.join(w.dir, 'work'), mode);
  sync.wake();
  await settle();
  fs.chmodSync(path.join(w.dir, 'work'), 0o755);
  const s = sync.status();
  assert.deepStrictEqual([s.state, s.said, s.unread], ['waiting', 'NOTES_PARTIAL', 'work'], mode.toString(8));
  assert.deepStrictEqual([...w.fake.files.keys()].sort(), was);
  sync.wake();
  await settle();
  assert.deepStrictEqual([sync.status().state, sync.status().unread], ['idle', null]);
}

// the notes folder switched mid-pass: the old folder's changes never reach the window, a fresh pass syncs the new one
{
  const w = await world();
  await w.connect();
  const t = Date.now();
  w.fake.files.set('a1.md', { data: Buffer.from('one'), mtime: t });
  w.fake.files.set('b.md', { data: Buffer.from('two'), mtime: t });
  const other = path.join(tmp, 'other');
  fs.mkdirSync(other);
  w.fake.before = (method, p) => {
    if (method === 'GET' && p === 'b.md') {
      w.fake.before = undefined;
      notes.useDir(other);
    }
    return undefined;
  };
  w.diffs.length = 0;
  sync.wake();
  await settle();
  assert.strictEqual(sync.status().state, 'idle');
  assert.deepStrictEqual(fs.readdirSync(w.dir), ['a1.md']); // the cut pass got one in
  assert.deepStrictEqual(fs.readdirSync(other).sort(), ['a1.md', 'b.md']);
  const named = w.diffs.flatMap((d) => d.files.map((f) => f.path));
  assert.deepStrictEqual(named.sort(), ['a1.md', 'b.md']); // the new folder's, once each
}

// a server folder made since: the empty one comes down too (mkcol from outside)
{
  const w = await world();
  await w.connect();
  await mkcol({ url: w.fake.url, user: 'me', pass: 'pw' }, 'empty');
  sync.wake();
  await settle();
  assert.ok(fs.statSync(path.join(w.dir, 'empty')).isDirectory());
}

// a right taken away after connect: copyparty refuses the MOVE (a trash, a rename, an upload over a note) or the MKCOL
// with a 401, but the pass names the missing right and the password is not marked refused
type W = Awaited<ReturnType<typeof world>>;
for (const [rights, act, said] of [
  ['rwd', (w: W) => fs.rmSync(path.join(w.dir, 'a.md')), 'NEED_MOVE'],
  ['rmd', (w: W) => fs.mkdirSync(path.join(w.dir, 'new')), 'NEED_WRITE'],
  ['rmd', (w: W) => fs.renameSync(path.join(w.dir, 'a.md'), path.join(w.dir, 'b.md')), 'NEED_WRITE'],
  ['rwm', (w: W) => w.mine('a.md', 'a, edited'), 'NEED_DELETE'],
] as const) {
  const w = await world();
  w.mine('a.md', 'a');
  await w.connect();
  assert.ok(w.fake.files.has('a.md'));
  w.fake.rights = rights;
  act(w);
  sync.wake();
  await settle();
  assert.deepStrictEqual([sync.status().state, sync.status().said], ['stopped', said], rights);
  assert.strictEqual(JSON.parse(fs.readFileSync(w.serverFile, 'utf8')).refused, undefined, rights);
  assert.strictEqual(w.fake.authFails, 0, rights);
}

// the password changed on a volume * may read: the pass lists as anonymous and is refused its upload. That is the
// wrong password, so it is marked refused, not a missing right
{
  const w = await world();
  w.mine('a.md', 'a');
  await w.connect();
  w.fake.pass = 'new';
  w.fake.anon = 'r';
  w.mine('a.md', 'a, edited');
  sync.wake();
  await settle();
  assert.deepStrictEqual([sync.status().state, sync.status().said], ['stopped', 'WRONG_PASSWORD']);
  assert.strictEqual(JSON.parse(fs.readFileSync(w.serverFile, 'utf8')).refused, true);
}

// a refused password stays refused after a restart or an unlock: kept in notes-server.json (never the password),
// never sent again; only connect with a password clears it
{
  const w = await world();
  await w.connect();
  w.fake.pass = 'new';
  sync.wake();
  await settle();
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(w.serverFile, 'utf8')), {
    url: w.fake.url,
    user: 'me',
    on: true,
    refused: true,
  });
  sync.configure('pw');
  tick(600e3);
  sync.wake();
  await settle();
  const again = `../../desktop/notesync.ts?refused`; // a new process
  const fresh = (await import(again)) as typeof sync;
  fresh.setDataDir(w.data);
  fresh.setup(w.hooks);
  fresh.configure('pw');
  tick(600e3);
  fresh.wake();
  await settle(fresh);
  assert.strictEqual(w.fake.authFails, 1);
  for (const m of [sync, fresh]) {
    assert.deepStrictEqual([m.status().state, m.status().said], ['stopped', 'WRONG_PASSWORD']);
  }
  fresh.off(false);
  assert.ok(JSON.parse(fs.readFileSync(w.serverFile, 'utf8')).refused); // off keeps it
  sync.configure('pw');
  // connect with no password typed would send the refused one: asks for a password instead
  assert.strictEqual((await w.connect('')).said, 'NEED_PASSWORD');
  assert.strictEqual(w.fake.authFails, 1);
  await w.connect('new');
  assert.strictEqual(sync.status().state, 'idle');
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(w.serverFile, 'utf8')), { url: w.fake.url, user: 'me', on: true });
  assert.deepStrictEqual(w.saved, ['pw', 'new']);
}

// forget pressed while connect checks the server: connect writes nothing, saves no password, starts nothing
{
  const w = await world();
  w.mine('a.md', 'a');
  w.fake.before = (method) => {
    if (method === 'DELETE') {
      w.fake.before = undefined;
      sync.off(true); // the check's last request
    }
    return undefined;
  };
  await w.connect();
  assert.ok(!fs.existsSync(w.serverFile));
  assert.deepStrictEqual(w.saved, ['']);
  assert.deepStrictEqual([sync.status().state, sync.status().url], ['off', '']);
  const at = w.fake.log.length;
  tick(600e3);
  sync.wake();
  await settle();
  assert.strictEqual(w.fake.log.length, at);
  assert.deepStrictEqual([...w.fake.files.keys()], []);
}

// off stops a pass in flight: no request after the one it was in
{
  const w = await world();
  await w.connect();
  for (const x of ['a', 'b', 'c']) {
    w.mine(`${x}.md`, x);
  }
  let at = -1;
  w.fake.before = (method) => {
    if (method === 'PUT') {
      w.fake.before = undefined;
      at = w.fake.log.length;
      sync.off(true);
    }
    return undefined;
  };
  sync.wake();
  await settle();
  for (let i = 0; i < 50; i++) {
    await new Promise((ok) => setImmediate(ok));
  }
  assert.ok(at > 0);
  assert.strictEqual(w.fake.log.length, at);
  assert.strictEqual(sync.status().state, 'off');
}

// off lifts a pause
{
  const w = await world();
  for (const x of ['a', 'b', 'c']) {
    w.mine(`${x}.md`, x);
  }
  await w.connect();
  w.fake.files.clear();
  sync.wake();
  await settle();
  assert.strictEqual(sync.status().state, 'paused');
  const s = sync.off(false);
  assert.deepStrictEqual([s.state, s.said, s.trash], ['off', null, 0]);
}

// Sync Notes while paused trashes only as many as it showed: more gone since pauses again, showing the new count
{
  const w = await world();
  for (const x of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) {
    w.mine(`${x}.md`, x);
  }
  await w.connect();
  for (const x of ['a', 'b', 'c']) {
    w.fake.files.delete(`${x}.md`);
  }
  sync.wake();
  await settle();
  assert.deepStrictEqual([sync.status().state, sync.status().trash], ['paused', 3]);
  w.fake.files.delete('d.md');
  let s = await sync.now();
  assert.deepStrictEqual([s.state, s.trash], ['paused', 4]);
  assert.ok(!fs.existsSync(path.join(w.dir, '.trash')));
  s = await sync.now();
  assert.deepStrictEqual([s.state, s.trash], ['idle', 0]);
  assert.deepStrictEqual(fs.readdirSync(path.join(w.dir, '.trash')).sort(), ['a.md', 'b.md', 'c.md', 'd.md']);
}

// a failure with no word logs once, not every minute; again only after a change
{
  const w = await world();
  await w.connect();
  const bad = (method: string, p: string) => (method === 'PROPFIND' && p === '' ? 409 : undefined);
  w.fake.before = bad;
  const at = logs.length;
  sync.wake();
  await settle();
  for (let i = 0; i < 3; i++) {
    tick(60e3);
    await settle();
  }
  assert.deepStrictEqual(logs.slice(at), ['notes sync PROPFIND BAD_ANSWER']);
  w.fake.before = undefined;
  tick(60e3);
  await settle();
  assert.strictEqual(sync.status().state, 'idle');
  w.fake.before = bad;
  tick(60e3);
  await settle();
  assert.strictEqual(logs.length, at + 2);
}

// failed checks reuse one device id: one probe name, never a new one per try
{
  const w = await world({ rights: 'rwm' });
  await w.connect();
  await w.connect();
  const { device } = JSON.parse(fs.readFileSync(path.join(w.data, 'notes-sync.json'), 'utf8'));
  assert.ok([...w.fake.files.keys()].every((k) => k.startsWith(`.dude-${device}0`)));
}

// a wrong password on a volume * may read, with nothing to upload: the first pass asks who the login is, finds *,
// and the password is refused and never sent again
{
  const w = await world();
  w.mine('a.md', 'a');
  await w.connect();
  w.fake.pass = 'new';
  w.fake.anon = 'r';
  sync.configure('pw'); // a restart
  tick(3e3);
  await settle();
  assert.deepStrictEqual([sync.status().state, sync.status().said], ['stopped', 'WRONG_PASSWORD']);
  assert.strictEqual(JSON.parse(fs.readFileSync(w.serverFile, 'utf8')).refused, true);
  assert.strictEqual(w.fake.authFails, 1); // the ?ls alone
  tick(600e3);
  sync.wake();
  await settle();
  assert.strictEqual(w.fake.authFails, 1);
}

// who is asked exactly once for a good login: one ?ls on the first pass, none after
{
  const w = await world();
  await w.connect();
  for (let i = 0; i < 3; i++) {
    tick(60e3);
    await settle();
  }
  const ls = w.fake.log.filter((l) => l.method === 'GET' && l.path === '');
  assert.strictEqual(ls.length, 1);
  assert.ok(w.roots().length >= 4);
}

// who fails (a 5xx): the missing right is said as it is, not taken for a wrong password; the pass asks again next time
{
  const w = await world({ rights: 'rwd' });
  w.fake.before = (method, p) => (method === 'GET' && p === '' ? 500 : undefined);
  assert.strictEqual((await w.connect()).said, 'NEED_MOVE');
  assert.strictEqual(w.fake.log.filter((l) => l.method === 'GET' && l.path === '').length, 1);
  w.fake.rights = 'rwmd';
  w.mine('a.md', 'a');
  await w.connect();
  assert.strictEqual(sync.status().state, 'idle'); // a who that fails never stops a pass
  w.fake.before = undefined;
  tick(60e3);
  await settle();
  tick(60e3);
  await settle();
  assert.strictEqual(w.fake.log.filter((l) => l.method === 'GET' && l.path === '').length, 3);
}

// Sync Notes on a stopped sync (connect with the kept password) refused: marked refused, never sent again
{
  const w = await world();
  await w.connect();
  w.fake.pass = 'new';
  assert.strictEqual((await w.connect('')).said, 'WRONG_PASSWORD');
  assert.strictEqual(JSON.parse(fs.readFileSync(w.serverFile, 'utf8')).refused, true);
  const fails = w.fake.authFails;
  assert.strictEqual((await w.connect('')).said, 'NEED_PASSWORD');
  sync.configure('pw');
  tick(600e3);
  await settle();
  assert.strictEqual(w.fake.authFails, fails);
}

// a URL with a login, a ?query or a #part: refused, no request
{
  const w = await world();
  const at = fetches;
  const base = w.fake.url.slice(0, -1);
  for (const url of [base.replace('//', '//me:pw@'), `${base}?x=1`, `${base}#a`]) {
    const s = await sync.connect(url, 'me', 'pw');
    assert.deepStrictEqual([s.state, s.said], ['stopped', 'BAD_URL'], url);
  }
  assert.strictEqual(fetches, at);
}

// versions not kept (the history folder not writable): logged once, not every pass
{
  const w = await world();
  await w.connect();
  fs.writeFileSync(path.join(w.data, 'h'), 'a file, not a folder');
  const at = logs.length;
  for (const x of ['a', 'b', 'c']) {
    w.mine(`${x}.md`, x);
    sync.wake();
    await settle();
  }
  assert.strictEqual(sync.status().state, 'idle');
  assert.deepStrictEqual(logs.slice(at), ['notes sync history FAILS']);
}

// a first sync cut after a part was saved still says it was the first, on the pass that ends
{
  const w = await world();
  for (let i = 0; i < 60; i++) {
    w.mine(`n${i}.md`, `${i}`);
  }
  let puts = 0;
  w.fake.before = (method) => {
    if (method === 'PUT' && ++puts === 55) {
      w.fake.cutAfter = 1; // the line drops: offline, the pass ends past its save at 50
    }
    return undefined;
  };
  await w.connect();
  assert.ok(!w.sent.some((e) => e.first));
  w.fake.before = undefined;
  sync.wake();
  await settle();
  assert.strictEqual(sync.status().state, 'idle');
  assert.ok(w.sent.some((e) => e.first));
}

// a full disk: the pass ends after 3 refused writes, waiting with no word (the line: sync fail), logged once
{
  const w = await world();
  w.mine('a.md', 'a');
  await w.connect();
  for (const x of ['f', 'g', 'h', 'i']) {
    w.mine(`${x}.md`, x);
  }
  w.fake.before = (m) => (m === 'PUT' ? 507 : undefined);
  const from = logs.length;
  sync.wake();
  await settle();
  assert.deepStrictEqual([sync.status().state, sync.status().said], ['waiting', null]);
  assert.deepStrictEqual(logs.slice(from), ['notes sync PUT SERVER_FAILS']);
  assert.strictEqual(sync.status().skipped.length, 3); // Settings names the refused notes
  // the next pass fails on the network: the old list may be wrong now, so Settings shows none
  w.fake.before = undefined;
  await w.fake.close();
  sync.wake();
  await settle();
  assert.deepStrictEqual([sync.status().said, sync.status().skipped], ['OFFLINE', []]);
}

// a crash between connect's steps leaves the new server off and refused: a restart says nothing is wrong, and `on`
// asks for the password, never says it was wrong
{
  const w = await world();
  fs.writeFileSync(w.serverFile, JSON.stringify({ url: w.fake.url, user: 'me', on: false, refused: true }));
  sync.configure('old');
  assert.deepStrictEqual([sync.status().state, sync.status().said], ['off', null]);
  const s = await w.connect('');
  assert.deepStrictEqual([s.state, s.said], ['stopped', 'NEED_PASSWORD']);
  assert.strictEqual(w.fake.log.length, 0);
}

// history prune: at most once a day. A version 91 days old stays through a pass within the day, and goes a day later
{
  const realNow = Date.now;
  let skew = 0;
  Date.now = () => realNow() + skew;
  const w = await world();
  w.mine('a.md', 'a');
  await w.connect(); // prunes now, or did within the day
  history.keep('a.md', Buffer.from('old'), realNow() - 91 * 86400e3);
  const old = () => history.versions('a.md').some((v) => history.blob('a.md', v.hash)?.toString() === 'old');
  assert.ok(old());
  tick(60e3);
  await settle();
  assert.ok(w.roots().length >= 2); // a second pass ran
  assert.ok(old());
  skew = 86400e3 + 1;
  tick(60e3);
  await settle();
  assert.ok(!old());
  Date.now = realNow;
}

// a local error from no disk call (a bug, ERR_…): that note skipped, the others synced, its code logged once a pass
{
  const w = await world();
  const bug = (to: unknown) => {
    if (String(to).endsWith('odd.md')) {
      throw Object.assign(new Error(`bad ${String(to)}`), { code: 'ERR_INVALID_ARG_TYPE' });
    }
  };
  const [linkSync, renameSync] = [fs.linkSync, fs.renameSync];
  const link = mock.method(fs, 'linkSync', (a: string, b: string) => {
    bug(b);
    linkSync(a, b);
  });
  const rename = mock.method(fs, 'renameSync', (a: string, b: string) => {
    bug(b);
    renameSync(a, b);
  });
  w.fake.files.set('odd.md', { data: Buffer.from('o'), mtime: Date.now() });
  w.fake.files.set('fine.md', { data: Buffer.from('f'), mtime: Date.now() });
  const before = logs.length;
  await w.connect();
  assert.deepStrictEqual(sync.status().skipped, ['odd.md']);
  assert.ok(fs.existsSync(path.join(w.dir, 'fine.md')));
  assert.deepStrictEqual(logs.slice(before), ['notes sync local ERR_INVALID_ARG_TYPE']);
  link.mock.restore();
  rename.mock.restore();
}

// a picture added here while a pass runs stays in the window's list: the pass's own changes come with the list as it is
// when they reach the window, not as it was when they were made
{
  const w = await world();
  w.mine('a.png', 'a');
  await w.connect();
  w.fake.files.delete('a.png'); // the pass trashes it here, then uploads z.png
  w.mine('z.png', 'z');
  notes.rescan(); // the watcher's look
  const png = Buffer.from('\x89PNG\r\n\x1a\nxx', 'latin1');
  w.fake.before = (method) => {
    if (method === 'PUT') {
      w.fake.before = undefined;
      w.diffs.push(notes.addImage('images/shot.png', png).diff);
    }
    return undefined;
  };
  await sync.now();
  const last = w.diffs.filter((d) => d.images).at(-1);
  assert.deepStrictEqual(Object.keys(last?.images ?? {}).sort(), ['images/shot.png', 'z.png']);
}

// dude.log: only the method and the word, never a note's name or the server's path
assert.ok(logs.length > 0);
for (const l of logs) {
  assert.match(l, /^notes sync ([A-Z_-]+|connect|history|local) [A-Z_]+$/);
}

sync.off(false);
for (const f of fakes) {
  await f.close().catch(() => {});
}
mock.timers.reset();
globalThis.fetch = realFetch;
notes.useDir(null);
fs.rmSync(tmp, { recursive: true, force: true });
console.log('notesync run: ok');
