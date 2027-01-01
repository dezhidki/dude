// Run: node tests/desktop/notes.test.ts (a temp notes folder; never the home folder)
// The notes folder as main keeps it: every path inside it, no symlink followed, a save swapped in whole, never over
// another app's change, and a file another app removed never written back quietly.
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mock } from 'node:test';
import { versionName } from '../../desktop/history.ts';
import * as notes from '../../desktop/notes.ts';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dude-notes-'));
const dir = path.join(tmp, 'Notes'),
  away = path.join(tmp, 'away');
const put = (rel: string, text: string | Buffer) => {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), text);
};
const read = (rel: string) => fs.readFileSync(path.join(dir, rel), 'utf8');
const WIN = process.platform === 'win32'; // no FIFOs, and a folder's mode stops nothing
const has = (rel: string) => fs.existsSync(path.join(dir, rel));
const throws = (f: () => unknown, msg: string) => assert.throws(f, (e: Error) => e.message === msg);

put('a.md', 'old');
put('work/b.md', 'b text');
put('.trash/c.md', 'in trash');
put('x.txt', 'not a note');
put('.obsidian/d.md', 'config');
put('.git/e.md', 'git');
put('big.md', Buffer.alloc(6 * 1048576, 'x'));
fs.mkdirSync(away);
fs.writeFileSync(path.join(away, 'secret.md'), 'secret');
fs.symlinkSync(path.join(away, 'secret.md'), path.join(dir, 'link.md'));
fs.symlinkSync(away, path.join(dir, 'out'));

// the folder read: notes and the trash, never a symlink, a dot-folder or another file; a big note without its text
const first = notes.useDir(dir);
assert.deepStrictEqual(
  first.files.map((x) => x.path),
  ['.trash/c.md', 'a.md', 'big.md', 'work/b.md'],
);
assert.deepStrictEqual(first.dirs, ['work']);
assert.strictEqual(first.files.find((x) => x.path === 'big.md')?.text, null);
assert.strictEqual(first.files.find((x) => x.path === 'a.md')?.text, 'old');

// a save swaps the file in whole: no temp file is left
assert.deepStrictEqual(notes.write('a.md', 'new', 'old'), { files: [{ path: 'a.md', text: 'new' }], gone: [] });
assert.strictEqual(read('a.md'), 'new');
assert.deepStrictEqual(
  fs.readdirSync(dir).filter((n) => n.endsWith('.tmp')),
  [],
);

// every path stays inside the folder, past no symlink, a .md outside any dot-folder
for (const bad of [
  '../x.md',
  '/etc/x.md',
  'a.txt',
  '.obsidian/x.md',
  'work\\x.md',
  'out/x.md',
  'link.md',
  'work//x.md',
  './a.md',
  'work/../a.md',
  '',
  'a.md\0.md',
]) {
  throws(() => notes.write(bad, 'x', null), 'BAD_PATH');
}
assert.deepStrictEqual(fs.readdirSync(away), ['secret.md']);
assert.strictEqual(fs.readFileSync(path.join(away, 'secret.md'), 'utf8'), 'secret');

// changed elsewhere too: the other app's text is kept beside it, and dude's goes in the note
fs.writeFileSync(path.join(dir, 'a.md'), 'theirs');
assert.deepStrictEqual(notes.write('a.md', 'mine', 'new'), {
  files: [
    { path: 'a (other copy).md', text: 'theirs' },
    { path: 'a.md', text: 'mine' },
  ],
  gone: [],
});
assert.strictEqual(read('a.md'), 'mine');
assert.strictEqual(read('a (other copy).md'), 'theirs');
fs.writeFileSync(path.join(dir, 'a.md'), 'theirs again');
notes.write('a.md', 'mine again', 'mine');
assert.strictEqual(read('a (other copy) 2.md'), 'theirs again');
// the same text on both sides is no conflict
fs.writeFileSync(path.join(dir, 'a.md'), 'same');
notes.write('a.md', 'same', 'mine again');
assert.ok(!has('a (other copy) 3.md'));

// removed elsewhere: never written back quietly; base null brings it back
fs.rmSync(path.join(dir, 'a.md'));
throws(() => notes.write('a.md', 'mine', 'same'), 'GONE');
assert.ok(!has('a.md'));
notes.write('a.md', 'mine', null);
assert.strictEqual(read('a.md'), 'mine');

// made new: a free name
assert.deepStrictEqual(notes.create('a.md', ''), { files: [{ path: 'a 2.md', text: '' }], gone: [] });
assert.strictEqual(read('a 2.md'), '');
assert.deepStrictEqual(notes.create('work/New.md', 'hi').files, [{ path: 'work/New.md', text: 'hi' }]);
// a version restored twice in one minute (main's restoreVersion): the second beside the first, over no note
{
  const name = versionName('work/New.md', new Date(2026, 11, 14, 14, 2).getTime());
  assert.deepStrictEqual(notes.create(name, 'v1').files, [{ path: 'work/New (14 Dec 14.02).md', text: 'v1' }]);
  assert.deepStrictEqual(notes.create(name, 'v2').files, [{ path: 'work/New (14 Dec 14.02) 2.md', text: 'v2' }]);
  assert.strictEqual(read('work/New (14 Dec 14.02).md'), 'v1');
  assert.strictEqual(read('work/New.md'), 'hi');
  fs.rmSync(path.join(dir, 'work/New (14 Dec 14.02).md'));
  fs.rmSync(path.join(dir, 'work/New (14 Dec 14.02) 2.md'));
}

// moved: never over another note
assert.deepStrictEqual(notes.move('a 2.md', 'work/a 2.md'), {
  files: [{ path: 'work/a 2.md', text: '' }],
  gone: ['a 2.md'],
});
throws(() => notes.move('work/a 2.md', 'a.md'), 'TAKEN');
assert.strictEqual(read('a.md'), 'mine');
assert.ok(has('work/a 2.md'));
throws(() => notes.move('a.md', '.trash/z.md'), 'BAD_PATH');
throws(() => notes.move('nope.md', 'nope2.md'), 'GONE');

// trashed into .trash, a free name there; moved back out
assert.deepStrictEqual(notes.trash('work/b.md'), {
  files: [{ path: '.trash/b.md', text: 'b text' }],
  gone: ['work/b.md'],
});
put('work/b.md', 'b two');
assert.deepStrictEqual(notes.trash('work/b.md').files, [{ path: '.trash/b 2.md', text: 'b two' }]);
assert.deepStrictEqual(notes.move('.trash/b.md', 'b.md').gone, ['.trash/b.md']);
assert.strictEqual(read('b.md'), 'b text');
throws(() => notes.trash('.trash/c.md'), 'BAD_PATH');

// folders: made inside, never through a symlink or into a dot-folder
assert.deepStrictEqual(notes.mkdir('ideas/later').dirs, ['ideas', 'ideas/later', 'work']);
assert.ok(fs.statSync(path.join(dir, 'ideas/later')).isDirectory());
for (const bad of ['out/x', '.git/x', '../x', 'a/./b']) {
  throws(() => notes.mkdir(bad), 'BAD_PATH');
}

// a note in a folder not there yet: the folder is made, inside
assert.deepStrictEqual(notes.create('new/deeper/n.md', 'n').files, [{ path: 'new/deeper/n.md', text: 'n' }]);
assert.strictEqual(read('new/deeper/n.md'), 'n');
// a trash that is a symlink is never written into
fs.renameSync(path.join(dir, '.trash'), path.join(tmp, 'trash-was'));
fs.symlinkSync(away, path.join(dir, '.trash'));
throws(() => notes.trash('a.md'), 'BAD_PATH');
throws(() => notes.move('.trash/secret.md', 'secret.md'), 'BAD_PATH');
assert.ok(has('a.md'));
assert.deepStrictEqual(fs.readdirSync(away), ['secret.md']);

// a note over 5 MB is never written, but moves and renames as any other (no text handed over)
throws(() => notes.write('big.md', 'x', null), 'TOO_BIG');
assert.deepStrictEqual(notes.move('big.md', 'work/Big two.md'), {
  files: [{ path: 'work/Big two.md', text: null }],
  gone: ['big.md'],
});
assert.strictEqual(fs.statSync(path.join(dir, 'work/Big two.md')).size, 6 * 1048576);

// what another app changed, found by a look: a new or changed text, a note gone, a new folder. dude's own saves and a
// file touched with its text as it was are no change
const fresh = path.join(tmp, 'Fresh');
fs.mkdirSync(path.join(fresh, 'work'), { recursive: true });
fs.writeFileSync(path.join(fresh, 'a.md'), 'old');
fs.writeFileSync(path.join(fresh, 'work/b.md'), 'b');
fs.writeFileSync(path.join(fresh, 'same.md'), 'same');
notes.useDir(fresh);
assert.strictEqual(notes.rescan(), null);
fs.writeFileSync(path.join(fresh, 'a.md'), 'x');
fs.writeFileSync(path.join(fresh, 'n.md'), 'n');
fs.rmSync(path.join(fresh, 'work/b.md'));
fs.mkdirSync(path.join(fresh, 'ideas'));
fs.writeFileSync(path.join(fresh, 'same.md'), 'same');
fs.utimesSync(path.join(fresh, 'same.md'), new Date(), new Date(Date.now() + 5000));
assert.deepStrictEqual(notes.rescan(), {
  files: [
    { path: 'a.md', text: 'x' },
    { path: 'n.md', text: 'n' },
  ],
  gone: ['work/b.md'],
  dirs: ['ideas', 'work'],
});
notes.write('a.md', 'mine', 'x');
notes.create('made.md', 'm');
notes.trash('n.md');
assert.strictEqual(notes.rescan(), null);
// the folder unplugged (a drive pulled, a share dropped, renamed away): no note is gone, the saves wait for it
fs.renameSync(fresh, `${fresh}-away`);
assert.strictEqual(notes.rescan(), null);
fs.renameSync(`${fresh}-away`, fresh);
assert.strictEqual(notes.rescan(), null);

// the watch tells of another app's change on its own
const told: unknown[] = [];
notes.watch((d) => told.push(d));
fs.writeFileSync(path.join(fresh, 'a.md'), 'theirs');
for (let i = 0; i < 100 && !told.length; i++) {
  await new Promise((r) => setTimeout(r, 20));
}
assert.deepStrictEqual(told, [{ files: [{ path: 'a.md', text: 'theirs' }], gone: [] }]);

// main keeps the folder: ~/Notes (made), or one its own dialog gave; open() reads it again at the next start
const data = path.join(tmp, 'data'),
  home = path.join(tmp, 'home');
fs.mkdirSync(data);
fs.mkdirSync(home);
notes.setHome(data, home);
assert.strictEqual(notes.kept(), null);
assert.deepStrictEqual(notes.open(), { dir: null, files: [], dirs: [], images: {} });
assert.deepStrictEqual(notes.useHome(), { dir: path.join('~', 'Notes'), files: [], dirs: [], images: {} });
assert.ok(fs.statSync(path.join(home, 'Notes')).isDirectory());
assert.strictEqual(notes.kept(), path.join(home, 'Notes'));
assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(data, 'notes.json'), 'utf8')), {
  dir: path.join(home, 'Notes'),
});
// the save at quit: synchronous, its failure said as its word
assert.strictEqual(notes.saveNow('q.md', 'typed at quit', null), 'ok');
assert.strictEqual(fs.readFileSync(path.join(home, 'Notes/q.md'), 'utf8'), 'typed at quit');
assert.strictEqual(notes.saveNow('../q.md', 'x', null), 'BAD_PATH');
assert.strictEqual(notes.saveNow('gone.md', 'x', 'was'), 'GONE');
assert.deepStrictEqual(notes.choose(fresh).dir, fresh);
assert.strictEqual(notes.kept(), fresh);
// ~/Notes is offered only while no folder is open: a call for it then (a window gone bad) keeps the folder picked
assert.strictEqual(notes.useHome().dir, fresh);
assert.strictEqual(notes.kept(), fresh);
assert.deepStrictEqual(
  notes.open().files.map((x) => x.path),
  ['.trash/n.md', 'a.md', 'made.md', 'same.md'],
);
// open() of the folder already in use (main opened it for sync, then the window asks): only a note changed since is
// read again, and the window gets the same as a whole read
{
  fs.writeFileSync(path.join(fresh, 'ro.md'), 'locked');
  fs.chmodSync(path.join(fresh, 'ro.md'), 0o444);
  notes.useDir(fresh);
  const whole = notes.open();
  assert.strictEqual(whole.files.find((x) => x.path === 'ro.md')?.lock, 'READ_ONLY');
  const reads = mock.method(fs, 'openSync');
  assert.deepStrictEqual(notes.open(), whole);
  assert.strictEqual(reads.mock.callCount(), 0);
  fs.writeFileSync(path.join(fresh, 'a.md'), 'changed since');
  const again = notes.open();
  assert.strictEqual(reads.mock.callCount(), 1);
  reads.mock.restore();
  assert.strictEqual(again.files.find((x) => x.path === 'a.md')?.text, 'changed since');
  assert.deepStrictEqual(again, { ...notes.useDir(fresh), dir: again.dir });
  fs.rmSync(path.join(fresh, 'ro.md'));
  notes.open();
}
// a folder picked through a symlink (~/Notes linked into a synced folder): opened, its real folder in use
fs.symlinkSync(fresh, path.join(tmp, 'linked'));
assert.deepStrictEqual(
  notes.choose(path.join(tmp, 'linked')).files.map((x) => x.path),
  ['.trash/n.md', 'a.md', 'made.md', 'same.md'],
);
const home2 = path.join(tmp, 'home2');
fs.mkdirSync(home2);
fs.symlinkSync(fresh, path.join(home2, 'Notes'));
notes.setHome(data, home2);
notes.useDir(null);
fs.rmSync(path.join(data, 'notes.json')); // no pick kept: else use ~/Notes opens that one
const viaLink = notes.useHome();
assert.strictEqual(viaLink.dir, path.join('~', 'Notes'));
assert.strictEqual(viaLink.files.length, 4);
notes.write('a.md', 'through the link', viaLink.files.find((x) => x.path === 'a.md')?.text ?? null);
assert.strictEqual(fs.readFileSync(path.join(fresh, 'a.md'), 'utf8'), 'through the link');
notes.setHome(data, home);
// a kept folder gone (a drive not there): none, so the window asks again
fs.writeFileSync(path.join(data, 'notes.json'), JSON.stringify({ dir: path.join(tmp, 'nowhere') }));
assert.strictEqual(notes.open().dir, null);
// use ~/Notes then never drops that pick: none, and the folder kept stays
assert.strictEqual(notes.useHome().dir, null);
assert.strictEqual(notes.kept(), path.join(tmp, 'nowhere'));

// line ends: the window gets \n only, as its box holds them, so a save from that text is no conflict; a note written
// with \r\n keeps them
const crlf = path.join(tmp, 'Crlf');
fs.mkdirSync(crlf);
fs.writeFileSync(path.join(crlf, 'w.md'), 'a\r\nb\r\n');
assert.strictEqual(notes.useDir(crlf).files[0].text, 'a\nb\n');
assert.deepStrictEqual(notes.write('w.md', 'a\nb\nc\n', 'a\nb\n'), {
  files: [{ path: 'w.md', text: 'a\nb\nc\n' }],
  gone: [],
});
assert.strictEqual(fs.readFileSync(path.join(crlf, 'w.md'), 'utf8'), 'a\r\nb\r\nc\r\n');
assert.strictEqual(notes.rescan(), null);
fs.writeFileSync(path.join(crlf, 'w.md'), 'x\r\ny');
assert.deepStrictEqual(notes.rescan()?.files, [{ path: 'w.md', text: 'x\ny' }]);
assert.deepStrictEqual(notes.move('w.md', 'v.md').files, [{ path: 'v.md', text: 'x\ny' }]);
assert.deepStrictEqual(notes.trash('v.md').files, [{ path: '.trash/v.md', text: 'x\ny' }]);
fs.writeFileSync(path.join(crlf, 'u.md'), 'theirs\r\n');
notes.rescan();
fs.writeFileSync(path.join(crlf, 'u.md'), 'theirs again\r\n');
assert.deepStrictEqual(notes.write('u.md', 'mine\n', 'theirs\n').files, [
  { path: 'u (other copy).md', text: 'theirs again\n' },
  { path: 'u.md', text: 'mine\n' },
]);
assert.strictEqual(fs.readFileSync(path.join(crlf, 'u (other copy).md'), 'utf8'), 'theirs again\r\n');
// mixed line ends (two apps' edits): each line the file had keeps its own, a new one takes the most common; an old
// Mac's \r stays
fs.writeFileSync(path.join(crlf, 'mix.md'), 'one\r\ntwo\nthree\r\n');
fs.writeFileSync(path.join(crlf, 'mac.md'), 'a\rb\r');
notes.rescan();
notes.write('mix.md', 'one\ntwo\nthree\nfour\n', 'one\ntwo\nthree\n');
assert.strictEqual(fs.readFileSync(path.join(crlf, 'mix.md'), 'utf8'), 'one\r\ntwo\nthree\r\nfour\r\n');
notes.write('mac.md', 'a\nb\nc', 'a\nb\n');
assert.strictEqual(fs.readFileSync(path.join(crlf, 'mac.md'), 'utf8'), 'a\rb\rc');
// an old Mac's \r line before a \n one never merges two line ends: the text saved reads back as the window has it
fs.writeFileSync(path.join(crlf, 'cr-lf.md'), 'x\ry\n\nz');
notes.rescan();
notes.write('cr-lf.md', 'x\n\nz', 'x\ny\n\nz');
assert.strictEqual(fs.readFileSync(path.join(crlf, 'cr-lf.md'), 'utf8').replace(/\r\n?/g, '\n'), 'x\n\nz');
fs.writeFileSync(path.join(crlf, 'huge.md'), Buffer.alloc(6 * 1048576, 'x'));
notes.rescan();
assert.deepStrictEqual(notes.trash('huge.md'), { files: [{ path: '.trash/huge.md', text: null }], gone: ['huge.md'] });

// a note that isn't UTF-8 (Latin-1 from an old editor): read, marked read only, and its bytes never written over;
// moved and trashed as they are
const latin = path.join(tmp, 'Latin'),
  cafe = Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]);
fs.mkdirSync(latin);
fs.writeFileSync(path.join(latin, 'l.md'), cafe);
fs.writeFileSync(path.join(latin, 'bom.md'), '\uFEFFok\n');
assert.deepStrictEqual(notes.useDir(latin).files, [
  { path: 'bom.md', text: '\uFEFFok\n' },
  { path: 'l.md', text: 'caf\uFFFD\n', lock: 'NOT_UTF8' },
]);
throws(() => notes.write('l.md', 'caf\uFFFD\n!', 'caf\uFFFD\n'), 'NOT_UTF8');
assert.strictEqual(notes.saveNow('l.md', 'x', 'caf\uFFFD\n'), 'NOT_UTF8');
assert.deepStrictEqual(fs.readFileSync(path.join(latin, 'l.md')), cafe);
assert.deepStrictEqual(notes.move('l.md', 'm.md').files, [{ path: 'm.md', text: 'caf\uFFFD\n', lock: 'NOT_UTF8' }]);
assert.deepStrictEqual(fs.readFileSync(path.join(latin, 'm.md')), cafe);
notes.write('bom.md', '\uFEFFok!\n', '\uFEFFok\n');
assert.strictEqual(fs.readFileSync(path.join(latin, 'bom.md'), 'utf8'), '\uFEFFok!\n');
fs.writeFileSync(path.join(latin, 'later.md'), cafe);
assert.deepStrictEqual(notes.rescan()?.files, [{ path: 'later.md', text: 'caf\uFFFD\n', lock: 'NOT_UTF8' }]);

// Windows: a name it rewrites or aliases is refused (a stream after :, an 8.3 short name such as GIT~1 for .git, a
// trailing dot or space, a device); elsewhere such a name is a note like any other
const platform = Object.getOwnPropertyDescriptor(process, 'platform') as PropertyDescriptor;
Object.defineProperty(process, 'platform', { value: 'win32' });
for (const bad of [
  'pic.md:s.md',
  'C:x.md',
  'GIT~1/x.md',
  'OBSIDI~1/x.md',
  'TRASH~1/x.md',
  'Plan~1.md',
  'work/NOTES~12.MD',
  'work./x.md',
  'work /x.md',
  'CON.md',
  'nul.md',
  'com1.md',
  'LPT¹.md',
  'a*b.md',
  'a?.md',
  'a"b.md',
  'a<b.md',
  'a|b.md',
]) {
  throws(() => notes.write(bad, 'x', null), 'BAD_PATH');
}
assert.strictEqual(notes.write('Plan~ok.md', 'x', null).files[0].path, 'Plan~ok.md');
// a ~ and a digit in a name that is no 8.3 alias (a space, a long part) is a note like any other
for (const ok of ['Trip ~2 days.md', 'Budget ~1M.md', 'v1~2 notes.md', 'Planning~1.md']) {
  assert.strictEqual(notes.write(ok, 'x', null).files[0].path, ok);
}
Object.defineProperty(process, 'platform', platform);
if (!WIN) {
  assert.strictEqual(notes.write('a:b.md', 'x', null).files[0].path, 'a:b.md');
  assert.strictEqual(notes.write('Plan~1.md', 'x', null).files[0].path, 'Plan~1.md');
}

// a note path that is no file (a FIFO from a sync tool) is refused at once, never read: main would hang
const fifo = path.join(tmp, 'Fifo');
fs.mkdirSync(fifo);
notes.useDir(fifo);
if (!WIN) {
  execFileSync('mkfifo', [path.join(fifo, 'pipe.md')]);
  throws(() => notes.write('pipe.md', 'x', null), 'BAD_PATH');
  throws(() => notes.trash('pipe.md'), 'BAD_PATH');
}
// the folder swapped for a symlink elsewhere (a sync peer): nothing read or written there
notes.write('mine.md', 'mine', null);
fs.renameSync(fifo, path.join(tmp, 'Fifo-was'));
fs.mkdirSync(path.join(tmp, 'elsewhere'));
fs.writeFileSync(path.join(tmp, 'elsewhere', 'outside.md'), 'not for dude');
fs.symlinkSync(path.join(tmp, 'elsewhere'), fifo);
throws(() => notes.create('planted.md', 'x'), 'NO_FOLDER');
assert.strictEqual(notes.rescan(), null);
assert.deepStrictEqual(fs.readdirSync(path.join(tmp, 'elsewhere')), ['outside.md']);

// a note with a long name (another app's, 248 bytes; the disk allows 255) saves: the temp file's name is short
const long = path.join(tmp, 'Long'),
  longName = `${'t'.repeat(245)}.md`;
fs.mkdirSync(long);
fs.writeFileSync(path.join(long, longName), 'one');
notes.useDir(long);
assert.deepStrictEqual(notes.write(longName, 'two', 'one').files, [{ path: longName, text: 'two' }]);
assert.strictEqual(notes.saveNow(longName, 'three', 'two'), 'ok');
assert.strictEqual(fs.readFileSync(path.join(long, longName), 'utf8'), 'three');
// at 240 bytes (the longest dude names a note) the other copy fits too
const t240 = `${'u'.repeat(237)}.md`;
notes.write(t240, 'mine', null);
fs.writeFileSync(path.join(long, t240), 'theirs');
assert.strictEqual(notes.write(t240, 'mine again', 'mine').files.length, 2);

// the 5 MB cap counts bytes, as reads do: dude never saves over a note with text it then won't open
const euros = '€'.repeat(2 * 1048576); // 6 MB as UTF-8
fs.writeFileSync(path.join(long, 'euro.md'), 'small');
notes.rescan();
throws(() => notes.write('euro.md', euros, 'small'), 'TOO_BIG');
throws(() => notes.write('euro.md', euros, null), 'TOO_BIG');
assert.strictEqual(fs.readFileSync(path.join(long, 'euro.md'), 'utf8'), 'small');
// text over it that would be lost is written as a new file up to 64 MB ((kept), held text, the quit's keep): listed
// too big, never opened
assert.deepStrictEqual(notes.create('euro (kept).md', euros), {
  files: [{ path: 'euro (kept).md', text: null }],
  gone: [],
});
assert.strictEqual(notes.saveNow('euro 2 (kept).md', euros, null), 'ok');
assert.strictEqual(fs.readFileSync(path.join(long, 'euro 2 (kept).md'), 'utf8'), euros);
assert.strictEqual(notes.rescan(), null);
throws(() => notes.create('huge.md', 'x'.repeat(64 * 1048576 + 1)), 'TOO_BIG');
assert.strictEqual(notes.saveNow('huge.md', 'x'.repeat(64 * 1048576 + 1), null), 'TOO_BIG');
assert.ok(!fs.existsSync(path.join(long, 'huge.md')));
for (const f of ['euro.md', 'euro (kept).md', 'euro 2 (kept).md']) {
  fs.rmSync(path.join(long, f));
}
notes.rescan();

// a note marked read only (mode 444, as a user protects one): read only here too, never written over
fs.writeFileSync(path.join(long, 'locked.md'), 'keep me');
fs.chmodSync(path.join(long, 'locked.md'), 0o444);
assert.deepStrictEqual(notes.rescan()?.files, [{ path: 'locked.md', text: 'keep me', lock: 'READ_ONLY' }]);
throws(() => notes.write('locked.md', 'overwritten', 'keep me'), 'READ_ONLY');
assert.strictEqual(fs.readFileSync(path.join(long, 'locked.md'), 'utf8'), 'keep me');
// a mode change alone is seen (a chmod moves neither the time nor the size): the lock lifted, and put back
fs.chmodSync(path.join(long, 'locked.md'), 0o644);
assert.deepStrictEqual(notes.rescan()?.files, [{ path: 'locked.md', text: 'keep me' }]);
fs.chmodSync(path.join(long, 'locked.md'), 0o444);
assert.deepStrictEqual(notes.rescan()?.files, [{ path: 'locked.md', text: 'keep me', lock: 'READ_ONLY' }]);

// a failure the disk gives is said by its code alone: a note's title (in its path) never goes into a toast or the log
if (!WIN) {
  fs.chmodSync(long, 0o555);
  assert.strictEqual(notes.saveNow('new one.md', 'x', null), 'EACCES');
  assert.throws(
    () => notes.create('new one.md', 'x'),
    (e: Error) => notes.said(e) === 'EACCES',
  );
  fs.chmodSync(long, 0o755);
}
// a temp file a crash left (a day old) is swept when the folder opens; a fresh one (a save on its way) stays
const old = Date.now() / 1000 - 2 * 86400;
for (const t of ['.0123456789ab.tmp', '.Plan.md.0123abcd.tmp', 'work/.ba9876543210.tmp']) {
  fs.mkdirSync(path.dirname(path.join(long, t)), { recursive: true });
  fs.writeFileSync(path.join(long, t), 'left');
  fs.utimesSync(path.join(long, t), old, old);
}
fs.writeFileSync(path.join(long, '.fedcba987654.tmp'), 'saving');
fs.writeFileSync(path.join(long, '.notes-of-mine.tmp'), "not dude's");
fs.utimesSync(path.join(long, '.notes-of-mine.tmp'), old, old);
notes.useDir(long);
assert.deepStrictEqual(
  fs
    .readdirSync(long, { recursive: true })
    .filter((n) => String(n).endsWith('.tmp'))
    .sort(),
  ['.fedcba987654.tmp', '.notes-of-mine.tmp'],
);

// the folder there but its list not readable (no access, a flaky share): no note is gone, as when it's unplugged
const shut = path.join(tmp, 'Shut');
fs.mkdirSync(shut);
fs.writeFileSync(path.join(shut, 'a.md'), 'a');
notes.useDir(shut);
fs.chmodSync(shut, 0o000);
assert.strictEqual(notes.rescan(), null);
fs.chmodSync(shut, 0o755);
assert.strictEqual(notes.rescan(), null);
// a share taken in use, then unmounted (its empty mount point left, on the disk under it): not there, so nothing is
// gone and nothing is written into the mount point
const mnt = fs.realpathSync(shut),
  realStat = fs.statSync;
const mounted = mock.method(fs, 'statSync', (p: fs.PathLike, o?: fs.StatSyncOptions) => {
  const st = realStat(p, o) as fs.Stats;
  return p === mnt ? { ...st, dev: st.dev + 1 } : st;
});
notes.useDir(shut);
mounted.mock.restore();
assert.strictEqual(notes.rescan(), null);
throws(() => notes.create('b.md', 'b'), 'NO_FOLDER');
assert.ok(!fs.existsSync(path.join(shut, 'b.md')));

// pictures: listed by path and stamp, any case, never the trash's, a symlink, a dot-folder's or another kind of file
{
  const PNG = Buffer.from('\x89PNG\r\n\x1a\n 1', 'latin1');
  const d = path.join(tmp, 'Pics');
  const pic = (rel: string, body: Buffer = PNG) => {
    fs.mkdirSync(path.dirname(path.join(d, rel)), { recursive: true });
    fs.writeFileSync(path.join(d, rel), body);
  };
  const got = (rel: string) => fs.readFileSync(path.join(d, rel));
  pic('Plan.png');
  pic('work/A.JPG');
  pic('.trash/t.png');
  pic('.obsidian/o.png');
  pic('doc.pdf');
  fs.writeFileSync(path.join(d, 'Plan.md'), 'the note');
  fs.symlinkSync(path.join(away, 'secret.md'), path.join(d, 'link.png'));
  const f = notes.useDir(d);
  assert.deepStrictEqual(Object.keys(f.images).sort(), ['Plan.png', 'work/A.JPG']);
  assert.deepStrictEqual(
    f.files.map((x) => x.path),
    ['Plan.md'],
  );
  assert.strictEqual(notes.rescan(), null);
  assert.deepStrictEqual(notes.choose(d).images, f.images);

  // another app's change to one: the pictures whole, and no note
  pic('Plan.png', Buffer.concat([PNG, PNG]));
  pic('new.webp');
  const seen = notes.rescan();
  assert.deepStrictEqual([seen?.files, seen?.gone], [[], []]);
  assert.deepStrictEqual(Object.keys(seen?.images ?? {}).sort(), ['Plan.png', 'new.webp', 'work/A.JPG']);
  assert.notStrictEqual(seen?.images?.['Plan.png'], f.images['Plan.png']);
  assert.strictEqual(seen?.images?.['work/A.JPG'], f.images['work/A.JPG']);
  fs.rmSync(path.join(d, 'new.webp'));
  assert.deepStrictEqual(Object.keys(notes.rescan()?.images ?? {}).sort(), ['Plan.png', 'work/A.JPG']);

  // its bytes for the window: a picture's only, inside the folder, past no symlink
  assert.deepStrictEqual(Buffer.from(notes.image('work/A.JPG')), PNG);
  throws(() => notes.image('none.png'), 'GONE');
  for (const bad of ['Plan.md', 'doc.pdf', 'link.png', '../x.png', '.trash/t.png', '.obsidian/o.png', '/x.png', '']) {
    throws(() => notes.image(bad), 'BAD_PATH');
  }
  pic('huge.png', Buffer.alloc(20 * 1048576 + 1));
  throws(() => notes.image('huge.png'), 'TOO_BIG');
  fs.rmSync(path.join(d, 'huge.png'));
  notes.rescan();

  // added: a free name beside one there, its folder made, the window told of both
  const a = notes.addImage('Plan.png', PNG);
  assert.strictEqual(a.path, 'Plan 2.png');
  assert.deepStrictEqual(Object.keys(a.diff.images ?? {}).sort(), ['Plan 2.png', 'Plan.png', 'work/A.JPG']);
  assert.strictEqual(a.diff.dirs, undefined);
  assert.strictEqual(got('Plan.png').length, 2 * PNG.length); // never written over
  const b = notes.addImage('images/Plan.png', PNG);
  assert.deepStrictEqual([b.path, b.diff.dirs], ['images/Plan.png', ['images', 'work']]);
  assert.deepStrictEqual(got('images/Plan.png'), PNG);
  assert.strictEqual(notes.rescan(), null); // dude's own: no news

  // only bytes of the kind the name says, and no svg
  const AVIF = '\0\0\0\x20ftypmif1\0\0\0\0mif1avif';
  for (const [name, head] of [
    ['k.jpg', '\xff\xd8\xff\xe0'],
    ['k.JPEG', '\xff\xd8\xff\xe0'],
    ['k.gif', 'GIF89a'],
    ['k.webp', 'RIFF\x0a\0\0\0WEBPVP8 '],
    ['k.avif', AVIF],
    ['k.bmp', 'BM'],
  ]) {
    assert.strictEqual(notes.addImage(name, Buffer.from(head, 'latin1')).path, name);
  }
  for (const [name, head] of [
    ['x.png', '<script>'],
    ['x.png', ''],
    ['x.jpg', '\x89PNG\r\n\x1a\n'],
    ['x.avif', '\0\0\0\x20ftypheic\0\0\0\0mif1heic'],
    ['x.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>'],
    ['x.md', '\x89PNG\r\n\x1a\n'],
    ['x', '\x89PNG\r\n\x1a\n'],
  ]) {
    throws(() => notes.addImage(name, Buffer.from(head, 'latin1')), 'BAD_PATH');
  }
  throws(() => notes.addImage('../x.png', PNG), 'BAD_PATH');
  throws(() => notes.addImage('.trash/x.png', PNG), 'BAD_PATH');
  throws(() => notes.addImage('x.png', Buffer.concat([PNG, Buffer.alloc(20 * 1048576)])), 'TOO_BIG');
  assert.ok(!fs.existsSync(path.join(d, 'x.png')));

  // a note's calls refuse a picture, and a picture never becomes a note
  throws(() => notes.write('Plan.png', 'text', null), 'BAD_PATH');
  throws(() => notes.create('y.png', 'text'), 'BAD_PATH');
  throws(() => notes.move('Plan.png', 'z.png'), 'BAD_PATH');
  throws(() => notes.move('Plan.md', 'z.png'), 'BAD_PATH');
  throws(() => notes.move('Plan.png', 'z.md'), 'BAD_PATH');
  throws(() => notes.trash('Plan.png'), 'BAD_PATH');
  assert.strictEqual(got('Plan.md').toString(), 'the note');
  assert.deepStrictEqual(
    fs.readdirSync(d).filter((x) => x.endsWith('.tmp')),
    [],
  );
}

// no folder in use: every call says so
notes.useDir(null);
throws(() => notes.write('a.md', 'x', null), 'NO_FOLDER');

// sync's view: the notes (time in ms, size) and folders, never the trash; null once the folder is gone
const syncDir = path.join(tmp, 'Sync');
const sput = (rel: string, text: string | Buffer) => {
  fs.mkdirSync(path.dirname(path.join(syncDir, rel)), { recursive: true });
  fs.writeFileSync(path.join(syncDir, rel), text);
};
const sread = (rel: string) => fs.readFileSync(path.join(syncDir, rel), 'utf8');
sput('a.md', 'mine');
sput('work/b.md', 'b');
sput('.trash/c.md', 'c');
notes.useDir(syncDir);
assert.strictEqual(notes.folderNow(), fs.realpathSync(syncDir));
const listed = notes.syncList();
assert.deepStrictEqual([...(listed?.notes.keys() ?? [])].sort(), ['a.md', 'work/b.md']);
assert.deepStrictEqual(listed?.dirs, ['work']);
// a note listed, then gone before its stat, is just gone; one listed but not stat-able (no search right) stops sync
for (const [code, partial] of [
  ['ENOENT', false],
  ['EACCES', true],
] as const) {
  const real = fs.lstatSync;
  const m = mock.method(fs, 'lstatSync', (p: string, ...a: []) => {
    if (p.endsWith('b.md')) {
      throw Object.assign(new Error(code), { code });
    }
    return real(p, ...a);
  });
  if (partial) {
    assert.throws(() => notes.syncList(), { message: 'NOTES_PARTIAL', folder: 'work' });
  } else {
    assert.deepStrictEqual([...(notes.syncList()?.notes.keys() ?? [])], ['a.md']);
  }
  m.mock.restore();
}
// a folder in the trash not readable: the trash is never synced, so sync goes on
{
  const oldTrash = path.join(syncDir, '.trash', 'old');
  fs.mkdirSync(oldTrash, { recursive: true });
  fs.chmodSync(oldTrash, 0o000);
  try {
    assert.deepStrictEqual([...(notes.syncList()?.notes.keys() ?? [])].sort(), ['a.md', 'work/b.md']);
  } finally {
    fs.chmodSync(oldTrash, 0o755);
    fs.rmSync(path.join(syncDir, '.trash'), { recursive: true });
  }
}
assert.deepStrictEqual(listed?.notes.get('a.md'), {
  mtime: fs.statSync(path.join(syncDir, 'a.md')).mtimeMs,
  size: 4,
});
assert.deepStrictEqual(notes.bytesOf('a.md'), Buffer.from('mine'));
assert.strictEqual(notes.bytesOf('none.md'), undefined);
throws(() => notes.bytesOf('../x.md'), 'BAD_PATH');
sput('big.md', Buffer.alloc(6 * 1048576, 'x'));
throws(() => notes.bytesOf('big.md'), 'TOO_BIG');
fs.rmSync(path.join(syncDir, 'big.md'));
assert.strictEqual(notes.sha(Buffer.from('')), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');

// a download goes in whole, with the server's time, only over the bytes the pass saw
const t = 1797748152000;
assert.deepStrictEqual(notes.put('a.md', Buffer.from('srv'), notes.sha(Buffer.from('mine')), t), {
  files: [{ path: 'a.md', text: 'srv' }],
  gone: [],
});
assert.strictEqual(sread('a.md'), 'srv');
assert.strictEqual(fs.statSync(path.join(syncDir, 'a.md')).mtimeMs, t);
assert.deepStrictEqual(
  fs.readdirSync(syncDir).filter((n) => n.endsWith('.tmp')),
  [],
);
// the disk moved on since the pass looked: nothing written
assert.strictEqual(notes.put('a.md', Buffer.from('late'), notes.sha(Buffer.from('stale')), t), null);
assert.strictEqual(sread('a.md'), 'srv');
// a new note: made only where no file is
assert.deepStrictEqual(notes.put('new.md', Buffer.from('one'), null, t)?.files, [{ path: 'new.md', text: 'one' }]);
assert.strictEqual(notes.put('new.md', Buffer.from('two'), null, t), null);
assert.strictEqual(sread('new.md'), 'one');
assert.strictEqual(fs.statSync(path.join(syncDir, 'new.md')).mtimeMs, t);
// over 5 MB is TOO_BIG, and a read only note is not overwritten
throws(() => notes.put('huge.md', Buffer.alloc(5 * 1048576 + 1, 'x'), null, t), 'TOO_BIG');
fs.chmodSync(path.join(syncDir, 'new.md'), 0o444);
throws(() => notes.put('new.md', Buffer.from('srv'), notes.sha(Buffer.from('one')), t), 'READ_ONLY');
assert.strictEqual(sread('new.md'), 'one');
fs.chmodSync(path.join(syncDir, 'new.md'), 0o644);
assert.strictEqual(notes.put('a.md', Buffer.from('two'), null, t), null);
throws(() => notes.put('../x.md', Buffer.from('x'), null, t), 'BAD_PATH');
throws(() => notes.put('.obsidian/x.md', Buffer.from('x'), null, t), 'BAD_PATH');
// bytes not UTF-8 come in as they are, and the window holds them read only
assert.deepStrictEqual(notes.put('raw.md', Buffer.from([0xff, 0x41]), null, t)?.files[0].lock, 'NOT_UTF8');
assert.deepStrictEqual(fs.readFileSync(path.join(syncDir, 'raw.md')), Buffer.from([0xff, 0x41]));
// the window's save from the text it had before the download keeps the download beside it
notes.write('a.md', 'edited', 'mine');
assert.strictEqual(sread('a.md'), 'edited');
assert.strictEqual(sread('a (other copy).md'), 'srv');
// a note made from bytes keeps them exactly
// and, not UTF-8, is read only for the window, then and at the next open
assert.deepStrictEqual(notes.create('x.md', Buffer.from([0xff, 0x41])).files, [
  { path: 'x.md', text: '\uFFFDA', lock: 'NOT_UTF8' },
]);
assert.deepStrictEqual(fs.readFileSync(path.join(syncDir, 'x.md')), Buffer.from([0xff, 0x41]));
assert.strictEqual(notes.choose(syncDir).files.find((f) => f.path === 'x.md')?.lock, 'NOT_UTF8');
fs.rmSync(syncDir, { recursive: true });
assert.strictEqual(notes.syncList(), null);
assert.strictEqual(notes.folderNow(), null);

fs.rmSync(tmp, { recursive: true, force: true });
