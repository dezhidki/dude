// Run: node tests/desktop/history.test.ts (a temp folder; never the home folder)
// A note's versions kept by hash: a repeat not kept, a rename carries them over, 90 days or the cap prunes them.
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mock } from 'node:test';
import * as history from '../../desktop/history.ts';
import * as notes from '../../desktop/notes.ts';

const { sha } = notes;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dude-history-'));
const blobs = (dir: string) => fs.readdirSync(dir).filter((f) => /^[0-9a-f]{64}$/.test(f)).length;
const b1 = Buffer.from('one'),
  b2 = Buffer.from('two'),
  b3 = Buffer.from('three');
const DAY = 86400e3;

// a repeat of the newest is not kept; a blob per distinct text
const d1 = path.join(tmp, 'h1');
history.setDir(d1);
history.keep('a.md', b1, 1000);
history.keep('a.md', b1, 2000);
history.keep('a.md', b2, 3000);
const bare = (p: string) => history.versions(p).map(({ label: _, ...v }) => v);
assert.deepStrictEqual(bare('a.md'), [
  { t: 3000, hash: sha(b2), size: 3 },
  { t: 1000, hash: sha(b1), size: 3 },
]);
assert.equal(blobs(d1), 2);
assert.deepStrictEqual(history.blob('a.md', sha(b1)), b1);
assert.equal(history.blob('b.md', sha(b1)), undefined);
assert.equal(history.blob('a.md', 'x'.repeat(64)), undefined);

// 90 days: the line at 1000 and its blob go, the one at 3000 is younger and stays
history.prune(2000 + 90 * DAY); // 90 days and 1 s after 1000, 1 s short of 90 days after 3000
assert.deepStrictEqual(bare('a.md'), [{ t: 3000, hash: sha(b2), size: 3 }]);
assert.equal(blobs(d1), 1);
assert.equal(history.blob('a.md', sha(b1)), undefined);

// a rename keeps the history
history.setDir(path.join(tmp, 'h2'));
history.keep('work/Plan.md', b1, 1000);
history.keep('work/Plan.md', b2, 2000);
history.moved('work/Plan.md', 'ideas/Plan 2.md');
assert.deepStrictEqual(
  history.versions('ideas/Plan 2.md').map((v) => v.t),
  [2000, 1000],
);
assert.deepStrictEqual(history.versions('work/Plan.md'), []);
assert.deepStrictEqual(history.blob('ideas/Plan 2.md', sha(b1)), b1);
history.keep('ideas/Plan 2.md', b3, 3000);
assert.deepStrictEqual(
  history.versions('ideas/Plan 2.md').map((v) => v.t),
  [3000, 2000, 1000],
);
history.moved('none.md', 'other.md'); // no lines: nothing happens
assert.deepStrictEqual(history.versions('other.md'), []);

// the same text under two paths is one blob, and pruning one path's line keeps the blob the other names
const d3 = path.join(tmp, 'h3');
history.setDir(d3);
history.keep('x.md', b1, 1000);
history.keep('y.md', b1, 50 * DAY);
assert.equal(blobs(d3), 1);
history.prune(91 * DAY);
assert.deepStrictEqual(history.versions('x.md'), []);
assert.deepStrictEqual(history.blob('y.md', sha(b1)), b1);

// the size cap: three 6-byte blobs over 10 bytes keep only the newest
history.setDir(path.join(tmp, 'h4'));
history.keep('a.md', Buffer.from('aaaaaa'), 1000);
history.keep('a.md', Buffer.from('bbbbbb'), 2000);
history.keep('a.md', Buffer.from('cccccc'), 3000);
history.prune(4000, 10);
assert.deepStrictEqual(
  history.versions('a.md').map((v) => v.t),
  [3000],
);

// a line cut short by a crash mid-append is skipped, and the next append starts on a line of its own
const d5 = path.join(tmp, 'h5');
history.setDir(d5);
history.keep('a.md', b1, 1000);
fs.appendFileSync(path.join(d5, 'log.jsonl'), '{"t":2000,"path":"a.md","ha');
assert.deepStrictEqual(
  history.versions('a.md').map((v) => v.t),
  [1000],
);
history.keep('a.md', b2, 3000);
assert.deepStrictEqual(
  history.versions('a.md').map((v) => v.t),
  [3000, 1000],
);
// the cut line went with that keep: prune reads no damage and keeps both
assert.ok(!fs.readFileSync(path.join(d5, 'log.jsonl'), 'utf8').includes('"ha\n'));
history.prune(4000);
assert.equal(history.versions('a.md').length, 2);

// prune with nothing to cut leaves the log as it is: not written again
{
  const log = path.join(d5, 'log.jsonl');
  const was = fs.statSync(log);
  history.prune(4000);
  const now = fs.statSync(log);
  assert.deepStrictEqual([now.ino, now.mtimeMs], [was.ino, was.mtimeMs]);
}

// a version's label in Note History, and a restored version's name, in local time
history.keep('lbl.md', b1, new Date(2026, 11, 14, 14, 2, 37).getTime());
assert.strictEqual(history.versions('lbl.md')[0].label, '14 Dec 14.02');
assert.equal(
  history.versionName('work/Plan.md', new Date(2026, 11, 14, 14, 2).getTime()),
  'work/Plan (14 Dec 14.02).md',
);
assert.equal(history.versionName('Plan.md', new Date(2026, 0, 5, 9, 30).getTime()), 'Plan (5 Jan 09.30).md');

assert.equal(history.versionName('Plan', new Date(2026, 0, 5, 9, 30).getTime()), 'Plan (5 Jan 09.30)');
// a long title loses its end: the name fits a note's 240 bytes, the folder and the stamp kept
{
  const long = history.versionName(`work/${'ä'.repeat(118)}.md`, new Date(2026, 0, 5, 9, 30).getTime());
  assert.equal(long, `work/${'ä'.repeat(111)} (5 Jan 09.30).md`);
  assert.ok(Buffer.byteLength(long.slice(5)) <= 240);
}
// the cut keeps whole graphemes: no accent left without its letter
{
  const e = 'e\u0301'; // e and a combining acute: 3 bytes
  const long = history.versionName(`${e.repeat(80)}.md`, new Date(2026, 0, 5, 9, 30).getTime());
  const stem = long.slice(0, long.indexOf(' ('));
  assert.ok(stem.length < 160 && stem === e.repeat(stem.length / 2), long);
  assert.ok(Buffer.byteLength(long) <= 240);
}

// prune on a fresh dir does nothing and does not throw
history.setDir(path.join(tmp, 'e4'));
history.prune();
assert.deepStrictEqual(history.versions('a.md'), []);

// prune removes a *.tmp a crash left, and keeps the blobs a line names
const e5 = path.join(tmp, 'e5');
history.setDir(e5);
history.keep('a.md', b1, 1000);
fs.writeFileSync(path.join(e5, `${sha(b2)}.tmp`), 'half');
history.prune(2000);
assert.deepStrictEqual(fs.readdirSync(e5).sort(), [sha(b1), 'log.jsonl'].sort());

// moved onto a path that has lines: both histories are there
history.setDir(path.join(tmp, 'e6'));
history.keep('a.md', b1, 1000);
history.keep('b.md', b2, 2000);
history.moved('a.md', 'b.md');
assert.deepStrictEqual(
  history.versions('b.md').map((v) => v.t),
  [2000, 1000],
);
assert.deepStrictEqual(history.versions('a.md'), []);

// the dedupe compares with the newest by t, not the last line: the clock stepped back
history.setDir(path.join(tmp, 'e7'));
history.keep('a.md', b2, 5000);
history.keep('a.md', b1, 1000);
history.keep('a.md', b2, 2000); // b2 is not the last line, but it is the newest by t
assert.equal(history.versions('a.md').length, 2);

// the cap counts a blob once while lines name it, and drops the oldest lines first
history.setDir(path.join(tmp, 'e8'));
history.keep('a.md', b1, 1000); // 3 bytes
history.keep('b.md', b1, 2000); // same blob
history.keep('a.md', b3, 3000); // 5 bytes
history.prune(4000, 5); // 8 bytes over 5: drop 1000 (blob still named), then 2000 (blob goes)
assert.deepStrictEqual(bare('a.md'), [{ t: 3000, hash: sha(b3), size: 5 }]);
assert.deepStrictEqual(history.versions('b.md'), []);

// a log that cannot be read is an error, not no history: prune throws and the blobs stay
const e9 = path.join(tmp, 'e9');
history.setDir(e9);
history.keep('a.md', b1, 1000);
fs.rmSync(path.join(e9, 'log.jsonl'));
fs.mkdirSync(path.join(e9, 'log.jsonl')); // reading a directory is EISDIR
assert.throws(() => history.prune(2000), { code: 'EISDIR' });
assert.equal(blobs(e9), 1);

// a bad line before the last is damage: prune throws and deletes nothing, versions() still lists what reads;
// a bad last line (a crash mid-append) is skipped and prune goes on
const e10 = path.join(tmp, 'e10');
history.setDir(e10);
history.keep('a.md', b1, 1000);
history.keep('a.md', b2, 2000);
const good = fs.readFileSync(path.join(e10, 'log.jsonl'), 'utf8').split('\n');
fs.writeFileSync(path.join(e10, 'log.jsonl'), `${good[0]}\n{"t":15\n${good[1]}\n`);
assert.deepStrictEqual(
  history.versions('a.md').map((v) => v.t),
  [2000, 1000],
);
assert.throws(() => history.prune(3000), /damaged at line 2/);
assert.equal(blobs(e10), 2);
fs.writeFileSync(path.join(e10, 'log.jsonl'), `${good[0]}\n${good[1]}\n{"t":30`);
history.prune(3000);
assert.equal(blobs(e10), 2);
assert.equal(history.versions('a.md').length, 2);
// a blank line before the last is damage too
fs.writeFileSync(path.join(e10, 'log.jsonl'), `${good[0]}\n\n${good[1]}\n`);
assert.throws(() => history.prune(3000), /damaged at line 2/);
assert.equal(blobs(e10), 2);

// keep reads the log once, not once per version: a first sync of many notes is not quadratic
const e11 = path.join(tmp, 'e11');
history.setDir(e11);
for (let i = 0; i < 100; i++) {
  history.keep(`n${i}.md`, Buffer.from(`old ${i}`), 1000 + i);
}
history.setDir(e11); // a start: the log read again from the disk
const parse = mock.method(JSON, 'parse');
for (let i = 0; i < 100; i++) {
  history.keep(`n${i}.md`, Buffer.from(`new ${i}`), 2000 + i);
  history.keep(`n${i}.md`, Buffer.from(`new ${i}`), 3000 + i); // a repeat: not kept
}
assert.ok(parse.mock.callCount() <= 100, `${parse.mock.callCount()} parses`);
parse.mock.restore();
assert.deepStrictEqual(
  history.versions('n7.md').map((v) => v.t),
  [2007, 1007],
);

// each notes folder sees only its own versions; lines from before folders were kept are the folder in use's
const fa = path.join(tmp, 'fa'),
  fb = path.join(tmp, 'fb'),
  e12 = path.join(tmp, 'e12');
fs.mkdirSync(fa);
fs.mkdirSync(fb);
fs.mkdirSync(e12);
const old = { t: 500, path: 'Plan.md', hash: sha(b3), size: 5 }; // 0.5.19's line: no folder
fs.writeFileSync(path.join(e12, sha(b3)), b3);
fs.writeFileSync(path.join(e12, 'log.jsonl'), `${JSON.stringify(old)}\n`);
history.setDir(e12);
notes.useDir(fa);
history.keep('Plan.md', b1, 1000);
notes.useDir(fb);
assert.deepStrictEqual(history.versions('Plan.md'), []);
assert.equal(history.blob('Plan.md', sha(b1)), undefined);
history.keep('Plan.md', b1, 2000); // the same text: kept, as it is new to this folder
history.keep('Plan.md', b2, 3000);
history.moved('Plan.md', 'Moved.md');
assert.deepStrictEqual(
  history.versions('Moved.md').map((v) => v.t),
  [3000, 2000],
);
notes.useDir(fa);
assert.deepStrictEqual(
  history.versions('Plan.md').map((v) => v.t),
  [1000, 500],
);
assert.deepStrictEqual(history.blob('Plan.md', sha(b3)), b3);
assert.deepStrictEqual(history.versions('Moved.md'), []);
// the stamp refused by the disk: the versions list on, the log left as it was (a folder's mode, so not on Windows)
if (process.platform !== 'win32') {
  const e13 = path.join(tmp, 'e13');
  fs.mkdirSync(e13);
  fs.writeFileSync(path.join(e13, sha(b3)), b3);
  fs.writeFileSync(path.join(e13, 'log.jsonl'), `${JSON.stringify(old)}\n`);
  fs.chmodSync(e13, 0o500);
  history.setDir(e13);
  assert.deepStrictEqual(
    history.versions('Plan.md').map((v) => v.t),
    [500],
  );
  assert.deepStrictEqual(history.blob('Plan.md', sha(b3)), b3);
  assert.strictEqual(fs.readFileSync(path.join(e13, 'log.jsonl'), 'utf8'), `${JSON.stringify(old)}\n`);
  fs.chmodSync(e13, 0o700);
}
notes.useDir(null);

fs.rmSync(tmp, { recursive: true, force: true });
console.log('history ok');
