// Run: node tests/desktop/notesync-pass.test.ts (the fake copyparty and temp folders; never a real server or home)
// A sync pass: new notes both ways, edits, clashes kept as other copies, uploads to a temp name then MOVE, downloads
// only over the text the pass saw, deletes into the other side's .trash/, renames as moves, empty folders, the trash
// guard, and a crash at any request converges.
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { list, mkcol } from '../../desktop/dav.ts';
import * as history from '../../desktop/history.ts';
import { pass, setDataDir } from '../../desktop/notepass.ts';
import * as notes from '../../desktop/notes.ts';
import { type FakeDav, fakeDav } from './fake-dav.ts';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dude-notesync-'));
const T = 1797748152123;
const WIN = process.platform === 'win32'; // a folder's mode stops nothing there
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
  const trashed = () => {
    const t = path.join(dir, '.trash');
    return fs.existsSync(t)
      ? Object.fromEntries(fs.readdirSync(t).map((f) => [f, fs.readFileSync(path.join(t, f), 'utf8')]))
      : {};
  };
  const stateText = () => fs.readFileSync(path.join(data, 'notes-sync.json'), 'utf8');
  return {
    fake,
    dir,
    data,
    cfg,
    mine,
    theirs,
    localAll,
    serverAll,
    state,
    stateText,
    trashed,
    since,
    run: (upTo = 0) => pass(cfg, upTo),
  };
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

// over 5 MB on both sides: said once
{
  const w = await world();
  w.mine('x.md', 'l'.repeat(6 << 20));
  w.theirs('x.md', 's'.repeat(6 << 20));
  assert.deepStrictEqual((await w.run()).skipped, [{ path: 'x.md', why: 'TOO_BIG' }]);
}

// a note the server deleted goes to the local trash with its versions
{
  const w = await world();
  w.mine('a.md', 'one');
  await w.run();
  w.mine('a.md', 'two', T + 5000);
  await w.run();
  w.fake.files.delete('a.md');
  await w.run();
  assert.deepStrictEqual(w.trashed(), { 'a.md': 'two' });
  assert.strictEqual(history.versions('a.md').length, 0);
  assert.strictEqual(history.versions('.trash/a.md').length, 2);
}

// the server refuses one note (a 5xx on its MOVE): that note is skipped this pass, the rest sync; next pass it goes
{
  const w = await world();
  for (const x of ['a', 'b', 'c']) {
    w.mine(`${x}.md`, x);
  }
  w.fake.before = (m) => (m === 'MOVE' && w.fake.log.filter((l) => l.method === 'MOVE').length === 1 ? 500 : undefined);
  const out = await w.run();
  assert.deepStrictEqual(out.skipped, [{ path: 'a.md', why: 'FAILED' }]);
  assert.deepStrictEqual(
    Object.keys(w.serverAll())
      .filter((k) => k.endsWith('.md'))
      .sort(),
    ['b.md', 'c.md'],
  );
  w.fake.before = undefined;
  assert.deepStrictEqual((await w.run()).skipped, []);
  assert.ok(w.serverAll()['a.md']);
}

// a server that lists but refuses every write (a full disk): the pass ends after 3 refused in a row, as SERVER_FAILS,
// with no record for any of them; a success between refusals starts the count again
{
  const w = await world();
  for (const x of ['a', 'b', 'c', 'd', 'e']) {
    w.mine(`${x}.md`, x);
  }
  w.fake.before = (m) => (m === 'PUT' ? 507 : undefined);
  await assert.rejects(w.run(), (e: Error & { skipped?: string[] }) => {
    assert.strictEqual(e.message, 'SERVER_FAILS');
    assert.deepStrictEqual(e.skipped, ['a.md', 'b.md', 'c.md']); // named, so Settings can say which
    return true;
  });
  assert.strictEqual(w.fake.log.filter((l) => l.method === 'PUT').length, 3);
  assert.deepStrictEqual(w.state().notes, {});
  // a, b, c failed last pass so they go last: d, e refused, a goes, b, c refused: 4 skipped, never 3 in a row
  let puts = 0;
  w.fake.before = (m) => (m === 'PUT' && ++puts !== 3 ? 507 : undefined);
  const out = await w.run();
  assert.deepStrictEqual(
    out.skipped.map((x) => x.path),
    ['d.md', 'e.md', 'b.md', 'c.md'],
  );
  assert.deepStrictEqual(Object.keys(w.state().notes), ['a.md']);
  w.fake.before = undefined;
  assert.deepStrictEqual((await w.run()).skipped, []);
  assert.deepStrictEqual(Object.keys(w.serverAll()).sort(), ['a.md', 'b.md', 'c.md', 'd.md', 'e.md']);
}

// refused names rotate: 3 always-refused names sorting before b never keep b from the server for long
{
  const w = await world();
  for (const x of ['a1', 'a2', 'a3', 'b']) {
    w.mine(`${x}.md`, x);
  }
  let bOnce = true;
  w.fake.before = (m) => {
    const dst = String(w.fake.log.at(-1)?.headers.destination ?? '');
    if (m === 'MOVE' && /\/a\d\.md$/.test(dst)) {
      return 500;
    }
    if (m === 'MOVE' && /\/b\.md$/.test(dst) && bOnce) {
      bOnce = false;
      return 500;
    }
    return undefined;
  };
  const ends: string[] = [];
  for (let i = 0; i < 4; i++) {
    ends.push(
      await w.run().then(
        () => 'ok',
        (e) => e.message,
      ),
    );
  }
  assert.ok(w.serverAll()['b.md'], ends.join());
  assert.strictEqual(ends[0], 'SERVER_FAILS');
}

// 3 names the server always refuses sort first: the pass after, they go last, so the good notes behind them sync
{
  const w = await world();
  for (const x of ['a1', 'a2', 'a3', 'b', 'c', 'd']) {
    w.mine(`${x}.md`, x);
  }
  w.fake.before = (m) =>
    m === 'MOVE' && /\/a\d\.md$/.test(String(w.fake.log.at(-1)?.headers.destination)) ? 500 : undefined;
  await assert.rejects(w.run(), /^Error: SERVER_FAILS$/);
  await assert.rejects(w.run(), /^Error: SERVER_FAILS$/); // the good ones went first, then the 3 refused end it
  assert.deepStrictEqual(Object.keys(w.state().notes).sort(), ['b.md', 'c.md', 'd.md']);
  w.fake.before = undefined;
  assert.deepStrictEqual((await w.run()).skipped, []);
  assert.deepStrictEqual(w.state().failed, []);
}

// a note refused, then put back as the server has it: nothing left to act on, so it leaves the failed order
{
  const w = await world();
  w.mine('a.md', 'one');
  await w.run();
  w.mine('a.md', 'two', T + 5000);
  w.fake.before = (m) => (m === 'PUT' ? 507 : undefined);
  assert.deepStrictEqual(
    (await w.run()).skipped.map((x) => x.path),
    ['a.md'],
  );
  assert.deepStrictEqual(w.state().failed, ['a.md']);
  w.fake.before = undefined;
  w.mine('a.md', 'one');
  assert.deepStrictEqual((await w.run()).skipped, []);
  assert.deepStrictEqual(w.state().failed, []);
}

// a local rename the server refuses (its MOVE a 500, a name it won't take): that note is skipped, both names left as
// they are, the record too; nothing trashed. Next pass the rename goes
{
  const w = await world();
  w.mine('a.md', 'a');
  w.mine('z.md', 'z');
  await w.run();
  const was = w.state().notes['a.md'];
  fs.renameSync(path.join(w.dir, 'a.md'), path.join(w.dir, 'b.md'));
  w.mine('y.md', 'y');
  w.fake.before = (m, p) => (m === 'MOVE' && p === 'a.md' ? 500 : undefined);
  const out = await w.run();
  assert.deepStrictEqual(out.skipped, [{ path: 'b.md', why: 'FAILED' }]);
  assert.deepStrictEqual(sorted(w.serverAll()), { 'a.md': 'a', 'y.md': 'y', 'z.md': 'z' });
  assert.deepStrictEqual(w.state().notes['a.md'], was);
  assert.ok(!w.state().notes['b.md']);
  assert.deepStrictEqual(w.trashed(), {});
  w.fake.before = undefined;
  assert.deepStrictEqual((await w.run()).skipped, []);
  assert.deepStrictEqual(sorted(w.serverAll()), { 'b.md': 'a', 'y.md': 'y', 'z.md': 'z' });
  assert.deepStrictEqual(sorted(w.localAll()), { 'b.md': 'a', 'y.md': 'y', 'z.md': 'z' });
}

// a local folder the server refuses to make (MKCOL a 500): the folder is skipped, the notes in it and below left out,
// never 3 refused in a row; the rest syncs. Not recorded: next pass it is made
{
  const w = await world();
  w.mine('bad/x.md', 'x');
  w.mine('bad/y.md', 'y');
  w.mine('bad/z.md', 'z');
  w.mine('bad/sub/w.md', 'w');
  w.mine('top.md', 't');
  w.fake.before = (m, p) => (m === 'MKCOL' && p === 'bad' ? 500 : undefined);
  const out = await w.run();
  assert.deepStrictEqual(out.skipped, [{ path: 'bad', why: 'FAILED' }]);
  assert.deepStrictEqual(w.serverAll(), { 'top.md': 't' });
  assert.ok(!w.fake.log.some((l) => l.method === 'MKCOL' && l.path === 'bad/sub'));
  assert.deepStrictEqual(Object.keys(w.state().notes), ['top.md']);
  assert.deepStrictEqual(w.state().dirs, []);
  w.fake.before = undefined;
  assert.deepStrictEqual((await w.run()).skipped, []);
  assert.deepStrictEqual(sorted(w.serverAll()), sorted(w.localAll()));
  assert.deepStrictEqual(w.state().dirs, ['bad', 'bad/sub']);
}

// a long pass gives the window its local changes every 50 acts, not only at its end
{
  const w = await world();
  for (let i = 0; i < 120; i++) {
    w.theirs(`n${String(i).padStart(3, '0')}.md`, `${i}`);
  }
  const flushed: number[] = [];
  const out = await pass(w.cfg, 0, (d) => flushed.push(d.length));
  assert.deepStrictEqual(flushed, [50, 50]);
  assert.strictEqual(out.diffs.length, 20);
}

// the folder switched after the pass's last write there: no flush and no diffs for the old folder; the pass ends as
// FOLDER_CHANGED. Here the 50th act is a server trash (no local write), and the switch comes during its MOVE
{
  const w = await world();
  w.mine('z.md', 'z');
  await w.run();
  fs.rmSync(path.join(w.dir, 'z.md'));
  for (let i = 0; i < 49; i++) {
    w.theirs(`n${String(i).padStart(2, '0')}.md`, `${i}`);
  }
  const z = w.fake.files.get('z.md');
  w.fake.files.delete('z.md');
  w.fake.files.set('z.md', z as NonNullable<typeof z>); // listed last: the 50th act
  const other = path.join(w.dir, '..', `${path.basename(w.dir)}-other`);
  fs.mkdirSync(other);
  w.fake.before = (m, p) => {
    if (m === 'MOVE' && p === 'z.md') {
      notes.useDir(other);
    }
    return undefined;
  };
  const flushed: number[] = [];
  await assert.rejects(
    pass(w.cfg, 0, (d) => flushed.push(d.length)),
    (e: Error & { diffs?: unknown[] }) => e.message === 'FOLDER_CHANGED' && e.diffs?.length === 49,
  );
  assert.deepStrictEqual(flushed, []);
  assert.ok(w.serverAll()['.trash/z.md']);
}

// a symlink loop on the server (each folder holding itself): listed 32 levels down, then left
{
  const w = await world();
  const deep = Array(40).fill('loop').join('/');
  w.theirs(`${deep}/x.md`, 'x');
  w.theirs('top.md', 't');
  await w.run();
  const folders = w.fake.log.filter((l) => l.method === 'PROPFIND' && l.headers.depth === '1');
  assert.strictEqual(folders.length, 32);
  assert.deepStrictEqual(Object.keys(w.localAll()), ['top.md']);
}

// case-only twins on the server, on a disk that ignores case: the second is said as a twin, never written
{
  const w = await world();
  w.theirs('a.md', 'lower');
  w.theirs('A.md', 'upper');
  w.fake.before = (m, p) => {
    if (m === 'GET' && p === 'A.md') {
      fs.copyFileSync(path.join(w.dir, 'a.md'), path.join(w.dir, 'A.md')); // the same file, as such a disk shows it
    }
    return undefined;
  };
  const out = await w.run();
  assert.deepStrictEqual(out.skipped, [{ path: 'A.md', why: 'TWIN' }]);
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

// a folder of synced notes, each with its own text
const synced = async (names: string[]) => {
  const w = await world();
  for (const k of names) {
    w.mine(k, `text of ${k}`);
  }
  await w.run();
  return w;
};
const EIGHT = ['a.md', 'b.md', 'c.md', 'd.md', 'e.md', 'f.md', 'work/g.md', 'work/h.md'];
const many = (count: number) => Array.from({ length: count }, (_, i) => `n${i}.md`);

// a clash whose (other copy) name holds a file over 5 MB: the copy takes the next free name, the big file stays
{
  const w = await world();
  w.mine('a.md', 'one');
  await w.run();
  w.mine('a (other copy).md', 'x'.repeat(6 << 20));
  w.mine('a.md', 'mine', T + 5000);
  w.theirs('a.md', 'server', T + 9000);
  const out = await w.run();
  assert.deepStrictEqual(out.copies, ['a.md']);
  const local = w.localAll();
  assert.strictEqual(local['a (other copy) 2.md'], 'server');
  assert.strictEqual(local['a (other copy).md'].length, 6 << 20);
  assert.strictEqual(w.serverAll()['a (other copy) 2.md'], 'server');
  assert.strictEqual(w.serverAll()['a.md'], 'mine');
}

// a note trashed here goes to the server's .trash/ by MOVE, never DELETE; a name taken there gets ' 2'
{
  const w = await synced(EIGHT);
  w.theirs('.trash/a.md', 'trashed before');
  notes.trash('a.md');
  await w.run();
  const s = w.serverAll();
  assert.strictEqual(s['a.md'], undefined);
  assert.strictEqual(s['.trash/a 2.md'], 'text of a.md');
  assert.strictEqual(s['.trash/a.md'], 'trashed before');
  assert.ok(!w.fake.log.some((l) => l.method === 'DELETE'));
  assert.deepStrictEqual(w.trashed(), { 'a.md': 'text of a.md' }); // still in the local trash
  assert.strictEqual(w.state().notes['a.md'], undefined);
}
{
  const w = await synced(EIGHT);
  notes.trash('a.md');
  await w.run();
  assert.strictEqual(w.serverAll()['.trash/a.md'], 'text of a.md');
}

// a note deleted on the server goes to the local .trash/ with its text, and the window hears it
{
  const w = await synced(EIGHT);
  w.fake.files.delete('b.md');
  const out = await w.run();
  assert.strictEqual(w.localAll()['b.md'], undefined);
  assert.deepStrictEqual(w.trashed(), { 'b.md': 'text of b.md' });
  assert.ok(out.diffs.some((d) => d.gone.includes('b.md') && d.files.some((f) => f.path === '.trash/b.md')));
}

// an edit beats a delete, both ways
{
  const w = await synced(EIGHT);
  w.mine('a.md', 'a edited', T + 5000);
  w.fake.files.delete('a.md');
  w.theirs('b.md', 'b edited', T + 5000);
  fs.rmSync(path.join(w.dir, 'b.md'));
  await w.run();
  assert.strictEqual(w.serverAll()['a.md'], 'a edited');
  assert.strictEqual(w.localAll()['b.md'], 'b edited');
  assert.deepStrictEqual(w.trashed(), {});
  assert.ok(!Object.keys(w.serverAll()).some((p) => p.startsWith('.trash/')));
}

// a rename here is one MOVE on the server, no upload
{
  const w = await synced(EIGHT);
  assert.strictEqual(history.versions('a.md').length, 1); // the first upload's
  notes.move('a.md', 'work/a.md');
  const at = w.fake.log.length;
  await w.run();
  assert.strictEqual(history.versions('work/a.md').length, 1);
  assert.deepStrictEqual(history.versions('a.md'), []);
  const moves = w.fake.log.slice(at).filter((l) => l.method === 'MOVE');
  assert.deepStrictEqual(
    moves.map((l) => `${l.path} -> ${new URL(String(l.headers.destination)).pathname}`),
    ['a.md -> /notes/work/a.md'],
  );
  assert.ok(!w.since(at).includes('PUT'));
  assert.deepStrictEqual(sorted(w.serverAll()), sorted(w.localAll()));
  const after = w.fake.log.length;
  await w.run();
  assert.ok(w.since(after).every((m) => m === 'PROPFIND'));
}

// a rename on the server is a notes.move here, and the note's versions follow it
{
  const w = await synced(EIGHT);
  w.theirs('b.md', 'b two', T + 5000);
  await w.run(); // the upload's version and the download's
  assert.strictEqual(history.versions('b.md').length, 2);
  w.fake.files.set('old/b.md', w.fake.files.get('b.md') as { data: Buffer; mtime: number });
  w.fake.files.delete('b.md');
  const at = w.fake.log.length;
  const out = await w.run();
  assert.ok(!w.since(at).includes('MOVE'));
  assert.strictEqual(w.localAll()['old/b.md'], 'b two');
  assert.strictEqual(w.localAll()['b.md'], undefined);
  assert.deepStrictEqual(w.trashed(), {});
  assert.ok(out.diffs.some((d) => d.gone.includes('b.md') && d.files.some((f) => f.path === 'old/b.md')));
  assert.strictEqual(history.versions('old/b.md').length, 2);
  assert.deepStrictEqual(history.versions('b.md'), []);
  const after = w.fake.log.length;
  await w.run();
  assert.ok(w.since(after).every((m) => m === 'PROPFIND'));
}

// empty folders are made on the other side; one removed after a sync is never made again
{
  const w = await synced(EIGHT);
  fs.mkdirSync(path.join(w.dir, 'ideas'));
  await mkcol(w.cfg, 'later');
  const at = w.fake.log.length;
  const out = await w.run();
  assert.ok(w.fake.log.slice(at).some((l) => l.method === 'MKCOL' && l.path === 'ideas'));
  assert.ok(fs.statSync(path.join(w.dir, 'later')).isDirectory());
  assert.ok(out.diffs.some((d) => d.dirs?.includes('later')));
  fs.rmdirSync(path.join(w.dir, 'ideas'));
  await w.run();
  await w.run();
  assert.ok(!fs.existsSync(path.join(w.dir, 'ideas')));
  assert.ok((await list(w.cfg, 'ideas', 0)).some((e) => e.dir)); // sync never deletes a folder
}

// a listing that fails partway, a root that is not there, or no local folder: nothing trashed, the state unchanged
{
  const w = await synced(EIGHT);
  w.fake.files.delete('b.md');
  notes.trash('a.md');
  const was = { local: w.localAll(), server: w.serverAll(), state: w.stateText(), trash: w.trashed() };
  const same = () => {
    assert.deepStrictEqual(w.localAll(), was.local);
    assert.deepStrictEqual(w.serverAll(), was.server);
    assert.deepStrictEqual(w.trashed(), was.trash);
    assert.strictEqual(w.stateText(), was.state);
  };
  w.fake.before = (m, p) => (m === 'PROPFIND' && p === 'work' ? 500 : undefined);
  await assert.rejects(w.run(Infinity), { message: 'SERVER' });
  same();
  w.fake.before = (m, p) => (m === 'PROPFIND' && p === '' ? 404 : undefined);
  await assert.rejects(w.run(Infinity), { message: 'NOT_FOUND' });
  same();
  w.fake.before = undefined;
  const away = `${w.dir}-away`;
  fs.renameSync(w.dir, away);
  const at = w.fake.log.length;
  await assert.rejects(w.run(Infinity), { message: 'NO_NOTES' });
  assert.deepStrictEqual(w.since(at), []);
  assert.deepStrictEqual(w.serverAll(), was.server);
  assert.strictEqual(w.stateText(), was.state);
  fs.renameSync(away, w.dir);
}

// the trash guard: a server emptied trashes nothing here until trashOk, then each note goes to the trash whole
{
  const w = await synced(['a.md', 'b.md', 'c.md']);
  w.fake.files.clear();
  const st = w.stateText();
  await assert.rejects(w.run(), { message: 'WOULD_TRASH', count: 3 });
  assert.deepStrictEqual(Object.keys(w.localAll()).sort(), ['a.md', 'b.md', 'c.md']);
  assert.strictEqual(w.stateText(), st);
  await w.run(Infinity);
  assert.deepStrictEqual(w.localAll(), {});
  assert.deepStrictEqual(w.trashed(), { 'a.md': 'text of a.md', 'b.md': 'text of b.md', 'c.md': 'text of c.md' });
}

// the trash guard: a local folder emptied sends no MOVE until trashOk, then each goes to the server's .trash/
{
  const w = await synced(['a.md', 'b.md', 'c.md']);
  for (const k of ['a.md', 'b.md', 'c.md']) {
    fs.rmSync(path.join(w.dir, k));
  }
  const at = w.fake.log.length;
  await assert.rejects(w.run(), { message: 'WOULD_TRASH', count: 3 });
  assert.ok(!w.since(at).includes('MOVE'));
  await w.run(Infinity);
  assert.deepStrictEqual(sorted(w.serverAll()), {
    '.trash/a.md': 'text of a.md',
    '.trash/b.md': 'text of b.md',
    '.trash/c.md': 'text of c.md',
  });
}

// the trash guard's limits: over 10, or over a quarter of the side's notes
{
  const serverDeletes = async (count: number) => {
    const w = await synced(many(40));
    for (const k of many(count)) {
      w.fake.files.delete(k);
    }
    return w.run();
  };
  await serverDeletes(10);
  await assert.rejects(serverDeletes(11), { message: 'WOULD_TRASH', count: 11 });
  const localTrashes = async (names: string[], count: number) => {
    const w = await synced(names);
    for (const k of names.slice(0, count)) {
      notes.trash(k);
    }
    return w.run();
  };
  await localTrashes(EIGHT, 2);
  await assert.rejects(localTrashes(EIGHT, 3), { message: 'WOULD_TRASH', count: 3 });
  await localTrashes(['a.md', 'b.md'], 1); // under 3: never over a quarter
  await localTrashes(['a.md', 'b.md'], 2);
  await assert.rejects(localTrashes(['a.md', 'b.md', 'c.md'], 3), { message: 'WOULD_TRASH', count: 3 });
}

// a rename here whose target the server got meanwhile: the old goes to the server's .trash/, the new waits, the next
// pass keeps both texts
{
  const w = await synced(EIGHT);
  notes.move('a.md', 'work/a.md');
  w.fake.before = (m) => {
    if (m === 'MOVE') {
      w.theirs('work/a.md', 'theirs', T + 5000);
      w.fake.before = undefined;
    }
  };
  await w.run();
  await w.run();
  const s = w.serverAll();
  assert.strictEqual(s['.trash/a.md'], 'text of a.md');
  assert.strictEqual(s['a.md'], undefined);
  delete s['.trash/a.md'];
  assert.deepStrictEqual(sorted(s), sorted(w.localAll()));
  assert.deepStrictEqual(
    [w.localAll()['work/a.md'], w.localAll()['work/a (other copy).md']],
    ['text of a.md', 'theirs'],
  );
}

// a rename on the server whose target was made here meanwhile (TAKEN): nothing written over, both texts kept
{
  const w = await synced(EIGHT);
  w.fake.files.set('old/b.md', w.fake.files.get('b.md') as { data: Buffer; mtime: number });
  w.fake.files.delete('b.md');
  w.fake.before = (m, p) => {
    if (m === 'GET' && p === 'old/b.md') {
      w.mine('old/b.md', 'mine', T + 5000);
      w.fake.before = undefined;
    }
  };
  await w.run();
  await w.run();
  const local = w.localAll();
  assert.deepStrictEqual([local['old/b.md'], local['old/b (other copy).md']], ['mine', 'text of b.md']);
  assert.deepStrictEqual(sorted(w.serverAll()), sorted(local));
}

// a note edited here after the listing is not trashed: the edit wins and uploads next pass
{
  const w = await synced(EIGHT);
  w.fake.files.delete('b.md');
  w.fake.before = (m, p) => {
    if (m === 'PROPFIND' && p === 'work') {
      notes.write('b.md', 'b edited', 'text of b.md');
      w.fake.before = undefined;
    }
  };
  await w.run();
  assert.deepStrictEqual(w.trashed(), {});
  await w.run();
  assert.strictEqual(w.serverAll()['b.md'], 'b edited');
}

// a note edited on the server after the listing is not trashed there: the edit wins and downloads next pass
{
  const w = await synced(EIGHT);
  notes.trash('a.md');
  w.fake.before = (m, p) => {
    if (m === 'PROPFIND' && p === 'work') {
      w.theirs('a.md', 'phone', T + 5000);
      w.fake.before = undefined;
    }
  };
  await w.run();
  assert.ok(!Object.keys(w.serverAll()).some((p) => p.startsWith('.trash/')));
  await w.run();
  assert.strictEqual(w.localAll()['a.md'], 'phone');
}

// a server .trash/ full of one name: a random free name, never stuck
{
  const w = await synced(EIGHT);
  for (const taken of ['', ' 2', ' 3']) {
    w.theirs(`.trash/a${taken}.md`, 'old');
  }
  notes.trash('a.md');
  await w.run();
  const t = Object.entries(w.serverAll()).filter(([p]) => /^\.trash\/a [0-9a-f]{8}\.md$/.test(p));
  assert.deepStrictEqual(
    t.map(([, v]) => v),
    ['text of a.md'],
  );
  assert.strictEqual(w.state().notes['a.md'], undefined);
}

// with the . right, the server's dot folders (.trash/, .hist/) are never walked, made here or said
{
  const w = await synced(EIGHT);
  w.fake.dots = true;
  w.theirs('.trash/sub/x.md', 'x');
  w.theirs('.hist/t/y.md', 'y');
  const at = w.fake.log.length;
  const out = await w.run();
  assert.ok(!w.fake.log.slice(at).some((l) => l.path.startsWith('.')));
  assert.deepStrictEqual(out.skipped, []);
  assert.ok(!fs.existsSync(path.join(w.dir, '.hist')) && !fs.existsSync(path.join(w.dir, '.trash')));
}

// a local folder that cannot be read: NOTES_PARTIAL, nothing trashed, nothing sent
if (!WIN) {
  const w = await synced(EIGHT);
  const work = path.join(w.dir, 'work');
  fs.chmodSync(work, 0o000);
  const was = { server: w.serverAll(), state: w.stateText() };
  const at = w.fake.log.length;
  await assert.rejects(w.run(Infinity), { message: 'NOTES_PARTIAL' });
  fs.chmodSync(work, 0o755);
  assert.deepStrictEqual(w.since(at), []);
  assert.deepStrictEqual(w.serverAll(), was.server);
  assert.strictEqual(w.stateText(), was.state);
}

// a folder that cannot be made here (no right) is left out, not known, so tried again; the pass goes on
if (!WIN) {
  const w = await synced(EIGHT);
  await mkcol(w.cfg, 'later');
  fs.chmodSync(w.dir, 0o555);
  await w.run();
  assert.ok(!w.state().dirs.includes('later'));
  fs.chmodSync(w.dir, 0o755);
  await w.run();
  assert.ok(w.state().dirs.includes('later') && fs.existsSync(path.join(w.dir, 'later')));
}

// a pass that throws still hands the window what it changed here: a server rename before a WOULD_TRASH
{
  const w = await synced(EIGHT);
  w.fake.files.set('old/b.md', w.fake.files.get('b.md') as { data: Buffer; mtime: number });
  for (const k of ['b.md', 'c.md', 'd.md', 'e.md']) {
    w.fake.files.delete(k);
  }
  const e = await w.run().catch((x) => x);
  assert.strictEqual(e.message, 'WOULD_TRASH');
  assert.ok(e.diffs.some((d: { gone: string[] }) => d.gone.includes('b.md')));
}

// moves are not trashes: 12 renames here trip no guard and arrive as 12 MOVEs
{
  const w = await synced(many(16));
  for (const k of many(12)) {
    notes.move(k, `moved/${k}`);
  }
  const at = w.fake.log.length;
  await w.run();
  assert.strictEqual(w.since(at).filter((m) => m === 'MOVE').length, 12);
  assert.ok(!w.since(at).includes('PUT'));
  assert.deepStrictEqual(sorted(w.serverAll()), sorted(w.localAll()));
}

// a crash at every request of a pass converges in the next one
for (const ext of ['md', 'png']) {
  const TEXTS = ['nl', 'nr', 'bs2', 'bdL', 'bdS', 'le2', 'se2', 'lrv', 'srv'];
  const scene = async () => {
    const w = await world();
    for (const k of ['bs', 'bd', 'le', 'se']) {
      w.mine(`${k}.${ext}`, 'v1');
    }
    for (const k of ['lt', 'sd', 'lr', 'sr']) {
      w.mine(`${k}.${ext}`, `${k}v`);
    }
    await w.run();
    notes.trash(`lt.${ext}`, 'file');
    w.fake.files.delete(`sd.${ext}`);
    notes.move(`lr.${ext}`, `sub/lr.${ext}`, 'file');
    w.fake.files.set(`old/sr.${ext}`, w.fake.files.get(`sr.${ext}`) as { data: Buffer; mtime: number });
    w.fake.files.delete(`sr.${ext}`);
    w.mine(`nl.${ext}`, 'nl', T + 3000);
    w.theirs(`nr.${ext}`, 'nr', T + 3000);
    w.mine(`bs.${ext}`, 'bs2', T + 3000);
    w.theirs(`bs.${ext}`, 'bs2', T + 4000);
    w.mine(`bd.${ext}`, 'bdL', T + 3000);
    w.theirs(`bd.${ext}`, 'bdS', T + 4000);
    w.mine(`le.${ext}`, 'le2', T + 3000);
    w.theirs(`se.${ext}`, 'se2', T + 4000);
    return w;
  };
  const clean = await scene();
  const from = clean.fake.log.length;
  await clean.run(Infinity);
  const N = clean.fake.log.length - from;
  assert.ok(N > 10);
  for (let k = 1; k <= N; k++) {
    const w = await scene();
    w.fake.cutAfter = k;
    await w.run(Infinity).catch(() => {});
    w.fake.cutAfter = null;
    await w.run(Infinity);
    const at = w.fake.log.length;
    await w.run(Infinity);
    assert.ok(
      w.since(at).every((m) => m === 'PROPFIND'),
      `cut at ${k}: ${w.since(at)}`,
    );
    const local = sorted(w.localAll());
    const server = w.serverAll();
    const serverTrash = Object.keys(server).filter((p) => p.startsWith('.trash/'));
    const binned = [...Object.values(w.trashed()), ...serverTrash.map((p) => server[p])];
    for (const p of serverTrash) {
      delete server[p];
    }
    assert.deepStrictEqual(sorted(server), local, `cut at ${k}`);
    assert.ok(binned.includes('ltv') && binned.includes('sdv'), `cut at ${k}: trashed ${binned}`); // never lost
    const texts = Object.values(local);
    assert.ok(
      TEXTS.every((t) => texts.includes(t)),
      `cut at ${k}`,
    );
    const base = ['bs', 'bd', 'le', 'se', 'nl', 'nr', 'sub/lr', 'old/sr'].map((s) => `${s}.${ext}`);
    assert.ok(
      Object.keys(local).every((p) => base.includes(p) || p === `bd (other copy).${ext}`), // one copy, never two
      `cut at ${k}: ${Object.keys(local)}`,
    );
  }
}

// pictures sync as notes do, each kind with its own: no name, number or move ever crosses from Plan.md to Plan.png
{
  const w = await world();
  w.mine('Plan.md', 'note');
  w.mine('Plan.png', 'pic');
  w.mine('same.jpg', 'x');
  w.mine('diff.png', 'local pic');
  w.theirs('work/new.webp', 'down');
  w.theirs('same.jpg', 'x', T + 5000);
  w.theirs('diff.png', 'server pic');
  w.theirs('doc.pdf', 'left alone');
  notes.rescan();
  const out = await w.run();
  assert.deepStrictEqual(out.copies, ['diff.png']);
  await w.run();
  const both = {
    'Plan.md': 'note',
    'Plan.png': 'pic',
    'diff (other copy).png': 'server pic',
    'diff.png': 'local pic',
    'same.jpg': 'x',
    'work/new.webp': 'down',
  };
  assert.deepStrictEqual(sorted(w.localAll()), both);
  assert.deepStrictEqual(sorted(w.serverAll()), sorted({ ...both, 'doc.pdf': 'left alone' }));
  // the window gets them whole, as images, only once, never as notes; no version is kept of one
  const told = out.diffs.filter((d) => d.images);
  assert.strictEqual(told.length, 1);
  assert.deepStrictEqual(Object.keys(told[0].images ?? {}).sort(), Object.keys(both).slice(1).sort());
  assert.ok(out.diffs.every((d) => d.files.every((f) => f.path.endsWith('.md'))));
  assert.strictEqual(out.historyFails, 0);
  assert.deepStrictEqual(history.versions('Plan.png'), []);
  assert.strictEqual(history.versions('Plan.md').length, 1);
  assert.strictEqual(notes.rescan()?.images, undefined); // sync's own writes are no news

  // an edit each way, then a trash each way into a free name with its own extension
  w.mine('Plan.png', 'pic 2', T + 9000);
  w.theirs('work/new.webp', 'down 2', T + 9000);
  await w.run();
  assert.strictEqual(w.serverAll()['Plan.png'], 'pic 2');
  assert.strictEqual(w.localAll()['work/new.webp'], 'down 2');
  w.theirs('.trash/Plan.png', 'before');
  w.mine('.trash/new.webp', 'before');
  fs.rmSync(path.join(w.dir, 'Plan.png'));
  w.fake.files.delete('work/new.webp');
  const t = await w.run();
  assert.strictEqual(w.serverAll()['.trash/Plan 2.png'], 'pic 2');
  assert.deepStrictEqual(w.trashed(), { 'new 2.webp': 'down 2', 'new.webp': 'before' });
  assert.deepStrictEqual([t.historyFails, t.skipped], [0, []]);
  assert.ok(t.diffs.some((d) => d.images && !d.images['work/new.webp'] && !d.files.length));
  assert.strictEqual(w.serverAll()['Plan.md'], 'note');
  assert.strictEqual(w.localAll()['Plan.md'], 'note');
}

// a picture renamed on either side is a move there, never an upload or a trash. A note and a picture with the same
// bytes, one gone as the other comes, are no move
{
  const w = await world();
  for (const k of ['a', 'b', 'c', 'd', 'e']) {
    w.mine(`${k}.png`, `pic ${k}`);
  }
  w.mine('empty.md', '');
  await w.run();
  fs.renameSync(path.join(w.dir, 'a.png'), path.join(w.dir, 'a2.png'));
  w.fake.files.set('in/b.png', w.fake.files.get('b.png') as { data: Buffer; mtime: number });
  w.fake.files.delete('b.png');
  fs.renameSync(path.join(w.dir, 'empty.md'), path.join(w.dir, 'empty.png'));
  const at = w.fake.log.length;
  await w.run();
  const moves = w.fake.log.slice(at).filter((l) => l.method === 'MOVE' && !l.path.includes('.dude-'));
  assert.deepStrictEqual(moves.map((l) => l.path).sort(), ['a.png', 'empty.md']);
  const s = w.serverAll();
  assert.deepStrictEqual(
    [s['a2.png'], s['in/b.png'], s['.trash/empty.md'], s['empty.png']],
    ['pic a', 'pic b', '', ''],
  );
  assert.deepStrictEqual(w.trashed(), {});
  delete s['.trash/empty.md'];
  assert.deepStrictEqual(sorted(s), sorted(w.localAll()));
}

// the state 1.0 left knows notes only: pictures already on both sides are compared by bytes, those on one are copied,
// and nothing is trashed, though most of them are new to it
{
  const w = await synced(EIGHT);
  for (let i = 0; i < 12; i++) {
    w.mine(`here ${i}.png`, `here ${i}`);
    w.theirs(`there ${i}.png`, `there ${i}`);
    w.mine(`both ${i}.png`, `both ${i}`);
    w.theirs(`both ${i}.png`, i ? `both ${i}` : 'another', T + 60000);
  }
  notes.move('a.md', 'moved.md'); // a note's rename meanwhile stays a rename
  const out = await w.run();
  assert.deepStrictEqual([out.copies, out.first, out.skipped], [['both 0.png'], false, []]);
  const local = w.localAll();
  assert.strictEqual(Object.keys(local).length, 8 + 36 + 1);
  assert.deepStrictEqual([local['both 0.png'], local['both 0 (other copy).png']], ['both 0', 'another']);
  assert.deepStrictEqual(sorted(w.serverAll()), sorted(local));
  assert.deepStrictEqual(w.trashed(), {});
  const at = w.fake.log.length;
  await w.run();
  assert.ok(w.since(at).every((m) => m === 'PROPFIND'));
}

// the trash guard counts pictures, and notes alone too: many pictures beside them never let most notes go
{
  const pics = Array.from({ length: 40 }, (_, i) => `p${i}.png`);
  const gone = async (ks: string[]) => {
    const w = await synced([...EIGHT, ...pics]);
    for (const k of ks) {
      w.fake.files.delete(k);
    }
    const was = w.stateText();
    return {
      w,
      was,
      end: await w.run().then(
        () => 'ok',
        (e: Error) => e.message,
      ),
    };
  };
  assert.strictEqual((await gone(pics.slice(0, 10))).end, 'ok');
  assert.strictEqual((await gone(EIGHT.slice(0, 2))).end, 'ok');
  for (const ks of [pics.slice(0, 11), EIGHT.slice(0, 3), pics]) {
    const { w, was, end } = await gone(ks);
    assert.strictEqual(end, 'WOULD_TRASH');
    assert.strictEqual(Object.keys(w.localAll()).length, 48);
    assert.strictEqual(w.stateText(), was);
  }
}

// over 5 MB and up to 20 a picture syncs both ways, past that it is left alone and said; a server that takes no file so
// big (a 413) leaves it too, never as 3 refused in a row
{
  const w = await world();
  const six = 'x'.repeat(6 << 20);
  w.mine('up.png', six);
  w.theirs('down.png', `${six}y`);
  w.mine('huge.png', 'h'.repeat((20 << 20) + 1));
  const out = await w.run();
  assert.deepStrictEqual(out.skipped, [{ path: 'huge.png', why: 'TOO_BIG' }]);
  assert.strictEqual(w.serverAll()['up.png'].length, six.length);
  assert.strictEqual(w.localAll()['down.png'].length, six.length + 1);
  for (const k of ['1', '2', '3', '4']) {
    w.mine(`big ${k}.png`, k);
  }
  w.mine('z.md', 'after them');
  const at = w.fake.log.length;
  w.fake.before = (m) => (m === 'PUT' && w.since(at).filter((x) => x === 'PUT').length > 1 ? 413 : undefined);
  const no = await w.run();
  assert.strictEqual(w.serverAll()['z.md'], 'after them'); // notes go first
  assert.strictEqual(no.skipped.filter((x) => x.why === 'TOO_BIG').length, 5);
  assert.strictEqual(w.localAll()['big 4.png'], '4');
}

// a picture changed here while its download is on its way: nothing written over it, both kept next pass
{
  const w = await world();
  w.mine('a.png', 'one');
  await w.run();
  w.theirs('a.png', 'server', T + 9000);
  w.fake.before = (m) => {
    if (m === 'GET') {
      w.mine('a.png', 'drawn on', T + 7000);
      w.fake.before = undefined;
    }
  };
  await w.run();
  assert.strictEqual(w.localAll()['a.png'], 'drawn on');
  await w.run();
  assert.deepStrictEqual(sorted(w.localAll()), { 'a (other copy).png': 'server', 'a.png': 'drawn on' });
  assert.deepStrictEqual(sorted(w.serverAll()), sorted(w.localAll()));
}

// a note made 999.6 ms into a second (a clash copy has the clock's time) uploads: its time goes up in whole ms, so a
// server that rounds never lists it as the next second
{
  const w = await world();
  w.mine('a.md', 'a');
  const at = Math.floor(T / 1000) + 0.9996;
  fs.utimesSync(path.join(w.dir, 'a.md'), at, at);
  assert.strictEqual((await w.run()).up, 1);
  assert.deepStrictEqual(w.serverAll(), { 'a.md': 'a' });
}

// a local write refused for one note (a name too long for its other copy, a folder without write right, a folder
// where the server has a note): that note is skipped as FAILED and goes last next pass, the notes after it still sync,
// the state is saved, and neither side's text is changed
if (!WIN) {
  const w = await world();
  const long = `${'L'.repeat(248)}.md`; // 251 bytes: legal, but its other copy's name is 264
  w.mine(long, 'local');
  w.theirs(long, 'server, different');
  w.mine('ro/a.md', 'local ro');
  w.theirs('ro/a.md', 'server ro');
  fs.chmodSync(path.join(w.dir, 'ro'), 0o555);
  w.theirs('x.md', 'a note');
  fs.mkdirSync(path.join(w.dir, 'x.md')); // a folder where the server has a note
  w.theirs('zz.md', 'arrives');
  w.theirs('zz/z.md', 'arrives too');
  for (let i = 0; i < 2; i++) {
    const out = await w.run();
    assert.deepStrictEqual(
      out.skipped.map((x) => `${x.path} ${x.why}`).sort(),
      [`${long} FAILED`, 'ro/a.md FAILED', 'x.md FAILED'],
      `pass ${i}`,
    );
    assert.deepStrictEqual(w.state().failed.sort(), [long, 'ro/a.md', 'x.md'].sort());
    assert.strictEqual(w.localAll()['zz.md'], 'arrives');
    assert.strictEqual(w.localAll()['zz/z.md'], 'arrives too');
    assert.strictEqual(w.localAll()[long], 'local');
    assert.strictEqual(w.localAll()['ro/a.md'], 'local ro');
    assert.deepStrictEqual(
      [w.serverAll()[long], w.serverAll()['ro/a.md'], w.serverAll()['x.md']],
      ['server, different', 'server ro', 'a note'],
    );
  }
  assert.ok(w.state().notes['zz.md']); // saved
  fs.chmodSync(path.join(w.dir, 'ro'), 0o755);
}

// a move on the server into a folder that may not be written here: both names left as they are, the record too
if (!WIN) {
  const w = await world();
  w.mine('a.md', 'moved');
  await w.run();
  w.fake.files.set('ro/b.md', w.fake.files.get('a.md') as { data: Buffer; mtime: number });
  w.fake.files.delete('a.md');
  fs.mkdirSync(path.join(w.dir, 'ro'));
  fs.chmodSync(path.join(w.dir, 'ro'), 0o555);
  w.theirs('zz.md', 'arrives');
  const out = await w.run();
  assert.ok(out.skipped.some((x) => x.path === 'a.md' && x.why === 'FAILED'));
  assert.strictEqual(w.localAll()['a.md'], 'moved'); // not trashed: its new name could not be written
  assert.strictEqual(w.localAll()['zz.md'], 'arrives');
  assert.ok(w.state().notes['a.md']);
  fs.chmodSync(path.join(w.dir, 'ro'), 0o755);
}

// a pass cut by the network keeps what it did: typed on after its upload, a note gets no copy, and one deleted here stays
// so; a picture that cuts every pass never holds up what comes after it
{
  const w = await world();
  w.mine('n.md', 'v1');
  await w.run();
  w.mine('n.md', 'v2', T + 1e4);
  w.mine('new.md', 'newer');
  w.mine('a-big.png', 'big');
  w.mine('b.png', 'small');
  const big = 'big'.length;
  // the link drops at each upload of the big picture
  w.fake.before = (method) => {
    if (method === 'PUT' && Number(w.fake.log.at(-1)?.headers['content-length']) === big) {
      w.fake.cutAfter = 1;
    }
    return undefined;
  };
  await assert.rejects(w.run(), /OFFLINE/);
  assert.strictEqual(w.serverAll()['n.md'], 'v2');
  w.mine('n.md', 'v3 typed', T + 2e4);
  fs.rmSync(path.join(w.dir, 'new.md'));
  await assert.rejects(w.run(), /OFFLINE/);
  assert.deepStrictEqual(Object.keys(w.localAll()).sort(), ['a-big.png', 'b.png', 'n.md']);
  assert.strictEqual(w.serverAll()['n.md'], 'v3 typed');
  assert.ok(!('new.md' in w.serverAll()));
  assert.strictEqual(w.serverAll()['b.png'], 'small');
  w.fake.before = undefined;
  await w.run();
  assert.strictEqual(w.serverAll()['a-big.png'], 'big');
}

// what is done is on disk before each picture goes, which can take minutes: dude quit in it forgets nothing
{
  const w = await world();
  w.mine('n.md', 'note');
  w.mine('pic.png', 'picture');
  let saved = '';
  w.fake.before = (method) => {
    if (method === 'PUT' && Number(w.fake.log.at(-1)?.headers['content-length']) === 'picture'.length) {
      saved = w.stateText();
    }
    return undefined;
  };
  await w.run();
  assert.deepStrictEqual(Object.keys(JSON.parse(saved).notes), ['n.md']);
}

// cut while it makes a folder, a pass keeps the renames before it: typed on, a renamed note gets no copy, and one
// deleted stays so
{
  const w = await world();
  w.mine('a.md', 'aaa');
  w.mine('b.md', 'bbb');
  await w.run();
  fs.renameSync(path.join(w.dir, 'a.md'), path.join(w.dir, 'a2.md'));
  fs.renameSync(path.join(w.dir, 'b.md'), path.join(w.dir, 'b2.md'));
  fs.mkdirSync(path.join(w.dir, 'new'));
  w.fake.before = (method) => {
    if (method === 'MKCOL' && w.fake.log.at(-1)?.path === 'new') {
      w.fake.cutAfter = 1;
    }
    return undefined;
  };
  await assert.rejects(w.run(), /OFFLINE/);
  w.fake.before = undefined;
  w.mine('a2.md', 'aaa typed', T + 1e4);
  fs.rmSync(path.join(w.dir, 'b2.md'));
  await w.run();
  assert.deepStrictEqual(w.localAll(), { 'a2.md': 'aaa typed' });
  assert.strictEqual(w.serverAll()['a2.md'], 'aaa typed');
  assert.ok(!('b2.md' in w.serverAll()));
}

// across every test: a PUT only ever onto a temp name, with X-OC-Mtime in whole ms (the fake floors it, so only this
// catches a sub-ms fraction coming back); never If-Match or If-None-Match; a DELETE only ever of a temp (a note goes to
// .trash/ by MOVE)
for (const f of fakes) {
  for (const l of f.log) {
    if (l.method === 'DELETE') {
      assert.match(l.path, /(^|\/)\.dude-[0-9a-f]{24}\.tmp$/);
    }
    if (l.method === 'PUT') {
      assert.match(l.path, /(^|\/)\.dude-[0-9a-f]{24}\.tmp$/);
      assert.match(String(l.headers['x-oc-mtime']), /^\d+(\.\d{1,3})?$/);
    }
    assert.ok(!l.headers['if-match'] && !l.headers['if-none-match']);
  }
  await f.close();
}
notes.useDir(null);
fs.rmSync(tmp, { recursive: true, force: true });
console.log('notesync pass: ok');
