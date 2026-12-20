// Run: node tests/desktop/notesync-pass.test.ts (the fake copyparty and temp folders; never a real server or home)
// A sync pass: new notes both ways, edits, clashes kept as other copies, uploads to a temp name then MOVE, downloads
// only over the text the pass saw, and a crash at any request converges.
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { list } from '../../desktop/dav.ts';
import * as history from '../../desktop/history.ts';
import * as notes from '../../desktop/notes.ts';
import { pass, setDataDir } from '../../desktop/notesync.ts';
import { type FakeDav, fakeDav } from './fake-dav.ts';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dude-notesync-'));
const T = 1797748152123;
const fakes: FakeDav[] = [];
let n = 0;

async function world(o: { rights?: string } = {}) {
  const fake = await fakeDav(o);
  fakes.push(fake);
  const dir = path.join(tmp, `f${n}`);
  const data = path.join(tmp, `d${n++}`);
  fs.mkdirSync(dir);
  fs.mkdirSync(data);
  notes.useDir(dir);
  setDataDir(data);
  history.setDir(path.join(data, 'h'));
  const cfg = { url: fake.url, user: 'me', pass: 'pw' };
  const mine = (rel: string, text: string, mtime = T) => {
    const abs = path.join(dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, text);
    fs.utimesSync(abs, new Date(mtime), new Date(mtime));
  };
  const theirs = (rel: string, text: string, mtime = T) => fake.files.set(rel, { data: Buffer.from(text), mtime });
  const localAll = () => {
    const out: Record<string, string> = {};
    for (const rel of notes.syncList()?.notes.keys() ?? []) {
      out[rel] = fs.readFileSync(path.join(dir, rel), 'utf8');
    }
    return out;
  };
  const serverAll = () => Object.fromEntries([...fake.files].map(([k, v]) => [k, v.data.toString()]));
  const state = () => JSON.parse(fs.readFileSync(path.join(data, 'notes-sync.json'), 'utf8'));
  const since = (from: number) => fake.log.slice(from).map((l) => l.method);
  return { fake, dir, data, cfg, mine, theirs, localAll, serverAll, state, since, run: () => pass(cfg) };
}
const sorted = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).sort());

// first sync deletes nothing; a clash keeps both; edits flow both ways; a clean pass is quiet; history keeps both
{
  const w = await world();
  w.mine('a.md', 'a');
  w.mine('same.md', 'x');
  w.mine('diff.md', 'l');
  w.theirs('b.md', 'b');
  w.theirs('same.md', 'x');
  w.theirs('diff.md', 's');
  const out = await w.run();
  assert.deepStrictEqual(out.copies, ['diff.md']);
  assert.deepStrictEqual(sorted(w.localAll()), {
    'a.md': 'a',
    'b.md': 'b',
    'diff (other copy).md': 's',
    'diff.md': 'l',
    'same.md': 'x',
  });
  assert.ok(out.diffs.some((d) => d.files.some((f) => f.path === 'b.md' && f.text === 'b')));
  assert.ok(out.diffs.some((d) => d.files.some((f) => f.path === 'diff (other copy).md')));
  await w.run();
  assert.deepStrictEqual(sorted(w.serverAll()), sorted(w.localAll()));

  // edit flows
  w.mine('a.md', 'a2', T + 10000);
  const T2 = 1797748160456;
  w.theirs('b.md', 'b2', T2);
  const e = await w.run();
  assert.deepStrictEqual([e.up, e.down], [1, 1]);
  assert.strictEqual(w.serverAll()['a.md'], 'a2');
  assert.strictEqual((await list(w.cfg, 'a.md', 0))[0].mtime, 1797748162000);
  assert.strictEqual(w.localAll()['b.md'], 'b2');
  assert.strictEqual(fs.statSync(path.join(w.dir, 'b.md')).mtimeMs, T2);

  // history: the upload and the download, and the text the download replaced
  assert.deepStrictEqual(
    history
      .versions('a.md')
      .map((v) => history.blob('a.md', v.hash)?.toString())
      .sort(),
    ['a', 'a2'],
  );
  assert.deepStrictEqual(
    history
      .versions('b.md')
      .map((v) => history.blob('b.md', v.hash)?.toString())
      .sort(),
    ['b', 'b2'],
  );

  // a clean pass sends only PROPFINDs; a touched note with the same bytes is only re-recorded
  const at = w.fake.log.length;
  fs.utimesSync(path.join(w.dir, 'same.md'), new Date(T + 99000), new Date(T + 99000));
  await w.run();
  await w.run();
  assert.ok(w.since(at).every((m) => m === 'PROPFIND'));
  assert.strictEqual(w.state().notes['same.md'].local.mtime, T + 99000);
}

// the phone writes during the upload: its text stays, the next pass keeps both
{
  const w = await world();
  w.mine('a.md', 'one');
  await w.run();
  w.mine('a.md', 'mine', T + 5000);
  w.fake.before = (m) => {
    if (m === 'PUT') {
      w.theirs('a.md', 'phone', T + 7000);
      w.fake.before = undefined;
    }
  };
  const out = await w.run();
  assert.strictEqual(out.up, 0);
  assert.strictEqual(w.serverAll()['a.md'], 'phone');
  const c = await w.run();
  assert.deepStrictEqual(c.copies, ['a.md']);
  assert.deepStrictEqual(sorted(w.localAll()), { 'a (other copy).md': 'phone', 'a.md': 'mine' });
  assert.deepStrictEqual(sorted(w.serverAll()), sorted(w.localAll()));
}

const tempName = (w: { state: () => { device: string } }, key: string) =>
  `.dude-${w.state().device}${notes.sha(Buffer.from(key)).slice(0, 16)}.tmp`;

// copyparty saves a PUT over the leftover temp as a renamed copy (no d right): dropped, nothing recorded
{
  const w = await world({ rights: 'rwm' });
  w.mine('a.md', 'one');
  await w.run();
  const rec = w.state().notes['a.md'];
  w.theirs(tempName(w, 'a.md'), 'leftover from a crash', T - 9000);
  w.mine('a.md', 'two', T + 5000);
  await assert.rejects(w.run(), { message: 'FORBIDDEN' }); // the temp may not be dropped: the missing d right shows
  assert.strictEqual(w.serverAll()['a.md'], 'one');
  assert.deepStrictEqual(w.state().notes['a.md'], rec);
}

// a cut PUT onto the leftover temp leaves the note alone; the next pass uploads it
{
  const w = await world();
  w.mine('a.md', 'one');
  await w.run();
  w.theirs(tempName(w, 'a.md'), 'leftover', T - 9000);
  w.mine('a.md', 'two two', T + 5000);
  w.fake.cutPut = 2;
  await assert.rejects(w.run(), { message: 'OFFLINE' });
  assert.strictEqual(w.serverAll()['a.md'], 'one');
  await w.run();
  assert.deepStrictEqual(w.serverAll(), { 'a.md': 'two two' });
}

// the window saves while the download is on its way: its text stays, the next pass keeps both
{
  const w = await world();
  w.mine('a.md', 'one');
  await w.run();
  w.theirs('a.md', 'server', T + 9000);
  w.fake.before = (m, p) => {
    if (m === 'GET' && p === 'a.md') {
      notes.write('a.md', 'mine', 'one');
      w.fake.before = undefined;
    }
  };
  const rec = w.state().notes['a.md'];
  const out = await w.run();
  assert.strictEqual(out.down, 0);
  assert.strictEqual(w.localAll()['a.md'], 'mine');
  assert.deepStrictEqual(w.state().notes['a.md'], rec);
  await w.run();
  assert.deepStrictEqual(sorted(w.localAll()), { 'a (other copy).md': 'server', 'a.md': 'mine' });
  assert.deepStrictEqual(sorted(w.serverAll()), sorted(w.localAll()));
}

// a read-only local note: the server's text kept beside it
{
  const w = await world();
  w.mine('a.md', 'one');
  await w.run();
  fs.chmodSync(path.join(w.dir, 'a.md'), 0o444);
  w.theirs('a.md', 'server', T + 9000);
  const out = await w.run();
  assert.deepStrictEqual(out.copies, ['a.md']);
  assert.deepStrictEqual(sorted(w.localAll()), { 'a (other copy).md': 'server', 'a.md': 'one' });
  assert.deepStrictEqual(sorted(w.serverAll()), sorted(w.localAll()));
}

// the folder switched mid-pass: FOLDER_CHANGED, nothing written to the new one, the state still names the first
{
  const w = await world();
  w.mine('a.md', 'one');
  await w.run();
  w.theirs('b.md', 'b');
  const other = path.join(tmp, 'other');
  fs.mkdirSync(other);
  w.fake.before = (m) => {
    if (m === 'GET') {
      notes.useDir(other);
      w.fake.before = undefined;
    }
  };
  await assert.rejects(w.run(), { message: 'FOLDER_CHANGED' });
  assert.deepStrictEqual(fs.readdirSync(other), []);
  assert.strictEqual(w.state().folder, fs.realpathSync(w.dir));
}

// the folder switched during the listing, the other folder holding a note of the same name: its text never reaches
// the server, nothing is recorded, and back in the first folder its edit uploads
{
  const w = await world();
  w.mine('x.md', 'A1');
  await w.run();
  w.mine('x.md', 'A2', T + 5000);
  const other = path.join(tmp, 'other2');
  fs.mkdirSync(other);
  fs.writeFileSync(path.join(other, 'x.md'), 'B private');
  const rec = w.state().notes['x.md'];
  w.fake.before = (m) => {
    if (m === 'PROPFIND') {
      notes.useDir(other);
      w.fake.before = undefined;
    }
  };
  await assert.rejects(w.run(), { message: 'FOLDER_CHANGED' });
  assert.deepStrictEqual(w.serverAll(), { 'x.md': 'A1' });
  assert.deepStrictEqual(w.state().notes['x.md'], rec);
  notes.useDir(w.dir);
  assert.strictEqual((await w.run()).up, 1);
  assert.deepStrictEqual(w.serverAll(), { 'x.md': 'A2' });
}

// a note over 5 MB on either side is left alone on both, said in skipped: never uploaded, downloaded or trashed
{
  const huge = (c: string) => c.repeat(6 << 20);
  for (const side of ['server', 'local'] as const) {
    const w = await world();
    w.mine('x.md', 'small');
    await w.run();
    if (side === 'server') {
      w.theirs('x.md', huge('s'), T + 9000);
      w.mine('x.md', 'small edit', T + 5000);
    } else {
      w.mine('x.md', huge('l'), T + 5000);
      w.theirs('x.md', 'small edit', T + 9000);
    }
    const at = w.fake.log.length;
    for (let i = 0; i < 2; i++) {
      const out = await w.run();
      assert.deepStrictEqual(out.skipped, [{ path: 'x.md', why: 'TOO_BIG' }], side);
    }
    assert.ok(
      w.since(at).every((m) => m === 'PROPFIND'),
      `${side}: ${w.since(at)}`,
    );
    assert.strictEqual(w.serverAll()['x.md'].length, side === 'server' ? 6 << 20 : 10);
    assert.strictEqual(w.localAll()['x.md'].length, side === 'local' ? 6 << 20 : 10);
  }
}

// a note that grows past 5 MB after the listing, on either side, is skipped for this pass; the others still sync
{
  const w = await world();
  w.mine('a.md', 'a');
  w.mine('b.md', 'b');
  await w.run();
  w.mine('a.md', 'a2', T + 5000);
  w.theirs('b.md', 'b2', T + 5000);
  w.mine('c.md', 'c');
  w.fake.before = (m, p) => {
    if (m === 'PROPFIND' && p === '') {
      w.mine('a.md', 'l'.repeat(6 << 20), T + 5000); // after the local listing, before the read
    }
    if (m === 'GET' && p === 'b.md') {
      w.theirs('b.md', 's'.repeat(6 << 20), T + 5000);
      w.fake.before = undefined;
    }
  };
  const out = await w.run();
  assert.deepStrictEqual(out.skipped.map((s) => `${s.path} ${s.why}`).sort(), ['a.md TOO_BIG', 'b.md TOO_BIG']);
  assert.strictEqual(w.serverAll()['c.md'], 'c');
  assert.strictEqual(w.localAll()['b.md'], 'b');
  assert.strictEqual(w.serverAll()['a.md'], 'a');
}

// a damaged row in the state file is dropped, as if never recorded: the next pass compares
{
  const w = await world();
  w.mine('a.md', 'a');
  w.mine('b.md', 'b');
  await w.run();
  const s = w.state();
  delete s.notes['a.md'].local;
  s.notes['b.md'] = 'junk';
  fs.writeFileSync(path.join(w.data, 'notes-sync.json'), JSON.stringify(s));
  const out = await w.run();
  assert.deepStrictEqual(out.copies, []);
  assert.deepStrictEqual(Object.keys(w.state().notes).sort(), ['a.md', 'b.md']);
}

// names the disk refuses, and a second name with the same NFC form, are skipped and never recorded
{
  const w = await world();
  w.theirs('a\\b.md', 'bad');
  w.theirs('é.md', 'nfc');
  w.theirs('é.md', 'nfd');
  w.theirs('notes.txt', 'not a note');
  const out = await w.run();
  assert.deepStrictEqual(out.skipped.map((s) => `${s.path} ${s.why}`).sort(), ['a\\b.md BAD_PATH', 'é.md TWIN'].sort());
  assert.deepStrictEqual(w.localAll(), { 'é.md': 'nfc' });
  assert.ok(![...fs.readdirSync(tmp), ...fs.readdirSync(w.dir)].some((f) => f.includes('\\'))); // nowhere, inside or out
  assert.strictEqual(w.state().notes['a\\b.md'], undefined);
  const at = w.fake.log.length;
  await w.run();
  assert.ok(w.since(at).every((m) => m === 'PROPFIND'));
}

// a version history that cannot be written never stops the sync
{
  const w = await world();
  const bad = path.join(w.data, 'not a folder');
  fs.writeFileSync(bad, '');
  history.setDir(bad);
  w.mine('a.md', 'one');
  w.theirs('b.md', 'b');
  const out = await w.run();
  assert.deepStrictEqual([out.up, out.down], [1, 1]);
  assert.ok(out.historyFails >= 2);
  assert.deepStrictEqual(sorted(w.serverAll()), sorted(w.localAll()));
}

// a crash at every request of a pass converges in the next one
{
  const TEXTS = ['nl', 'nr', 'bs2', 'bdL', 'bdS', 'le2', 'se2'];
  const scene = async () => {
    const w = await world();
    for (const k of ['bs', 'bd', 'le', 'se']) {
      w.mine(`${k}.md`, 'v1');
    }
    await w.run();
    w.mine('nl.md', 'nl', T + 3000);
    w.theirs('nr.md', 'nr', T + 3000);
    w.mine('bs.md', 'bs2', T + 3000);
    w.theirs('bs.md', 'bs2', T + 4000);
    w.mine('bd.md', 'bdL', T + 3000);
    w.theirs('bd.md', 'bdS', T + 4000);
    w.mine('le.md', 'le2', T + 3000);
    w.theirs('se.md', 'se2', T + 4000);
    return w;
  };
  const clean = await scene();
  const from = clean.fake.log.length;
  await clean.run();
  const N = clean.fake.log.length - from;
  assert.ok(N > 10);
  for (let k = 1; k <= N; k++) {
    const w = await scene();
    w.fake.cutAfter = k;
    await w.run().catch(() => {});
    w.fake.cutAfter = null;
    await w.run();
    const at = w.fake.log.length;
    await w.run();
    assert.ok(
      w.since(at).every((m) => m === 'PROPFIND'),
      `cut at ${k}: ${w.since(at)}`,
    );
    const local = sorted(w.localAll());
    assert.deepStrictEqual(sorted(w.serverAll()), local, `cut at ${k}`);
    const texts = Object.values(local);
    assert.ok(
      TEXTS.every((t) => texts.includes(t)),
      `cut at ${k}`,
    );
    const base = ['bs', 'bd', 'le', 'se', 'nl', 'nr'].map((s) => `${s}.md`);
    assert.ok(
      Object.keys(local).every((p) => base.includes(p) || p === 'bd (other copy).md'), // one copy, never two
      `cut at ${k}: ${Object.keys(local)}`,
    );
  }
}

// across every test: a PUT only ever onto a temp name, with X-OC-Mtime; never If-Match or If-None-Match; a DELETE
// only ever of a temp (deletes come with the trash, Task 6)
for (const f of fakes) {
  for (const l of f.log) {
    if (l.method === 'DELETE') {
      assert.match(l.path, /(^|\/)\.dude-[0-9a-f]{24}\.tmp$/);
    }
    if (l.method === 'PUT') {
      assert.match(l.path, /(^|\/)\.dude-[0-9a-f]{24}\.tmp$/);
      assert.ok(l.headers['x-oc-mtime']);
    }
    assert.ok(!l.headers['if-match'] && !l.headers['if-none-match']);
  }
  await f.close();
}
notes.useDir(null);
fs.rmSync(tmp, { recursive: true, force: true });
console.log('notesync pass: ok');
