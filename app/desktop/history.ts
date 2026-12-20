// Note versions sync replaces, kept by hash in <userData>/notes-history: a blob per distinct text (<sha>), and
// log.jsonl, a line per version kept (time, path, hash, size). A blob is in place before a line names it, and prune
// drops a line before its blob, so a crash never leaves a line without its text.
import fs from 'node:fs';
import path from 'node:path';
import type { NoteVersion } from '../web/api.ts';
import { writeFile } from './files.ts';
import { sha } from './notes.ts';

type Line = NoteVersion & { path: string };

const DAYS = 90 * 86400e3;
const HASH = /^[0-9a-f]{64}$/;
// web/app/core.ts's MONTHS cut to three letters, as Note History's labels show them: change both together
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

let dir = '';
const log = () => path.join(dir, 'log.jsonl');

export function setDir(d: string) {
  dir = d;
}

const raw = () => {
  try {
    return fs.readFileSync(log(), 'utf8');
  } catch (e) {
    // only a log not made yet is empty; any other error must not read as no history, or prune would wipe it
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') {
      return '';
    }
    throw e;
  }
};

// ponytail: the whole log read per call; an index if it ever grows past a few thousand lines
/**
 * the log's lines, oldest first; a line cut short by a crash, or not of this shape, skipped. With strict, a bad or
 * blank line before the last throws: a crash only damages the last line, so one earlier is real damage, and a caller
 * that deletes by what the lines name (prune) must not read its blob as unused.
 */
function lines(text = raw(), strict = false): Line[] {
  const out: Line[] = [];
  const all = text.split('\n');
  all.forEach((s, i) => {
    if (!s && !strict) {
      return;
    }
    try {
      const l = JSON.parse(s);
      if (typeof l.t === 'number' && typeof l.path === 'string' && HASH.test(l.hash) && typeof l.size === 'number') {
        out.push({ t: l.t, path: l.path, hash: l.hash, size: l.size });
        return;
      }
    } catch {}
    if (strict && all.slice(i + 1).some(Boolean)) {
      throw new Error(`notes history log damaged at line ${i + 1}`);
    }
  });
  return out;
}

const save = (ls: Line[]) => writeFile(log(), ls.map((l) => `${JSON.stringify(l)}\n`).join(''));

/** keep data as a version of path, unless the path's newest version is already this text */
export function keep(p: string, data: Buffer, now = Date.now()) {
  const text = raw();
  const hash = sha(data);
  const newest = lines(text)
    .filter((l) => l.path === p)
    .reduce<Line | undefined>((a, l) => (a && a.t > l.t ? a : l), undefined);
  if (newest?.hash === hash) {
    return;
  }
  const file = path.join(dir, hash);
  if (!fs.existsSync(file)) {
    writeFile(file, data);
  }
  if (text && !text.endsWith('\n')) {
    save(lines(text)); // a line cut short by a crash goes: left before the new one, prune would read it as damage
  }
  const line: Line = { t: now, path: p, hash, size: data.length };
  fs.appendFileSync(log(), `${JSON.stringify(line)}\n`, { mode: 0o600, flush: true });
}

/** path's versions, newest first */
export const versions = (p: string): NoteVersion[] =>
  lines()
    .filter((l) => l.path === p)
    .sort((a, b) => b.t - a.t)
    .map(({ t, hash, size }) => ({ t, hash, size }));

/** a version's text, only for a (path, hash) pair the log has */
export function blob(p: string, hash: string): Buffer | undefined {
  if (!lines().some((l) => l.path === p && l.hash === hash)) {
    return undefined;
  }
  try {
    return fs.readFileSync(path.join(dir, hash));
  } catch {
    return undefined;
  }
}

/** drop versions over 90 days old, then the oldest while the blobs total over cap; then blobs no line names. The log
 * is written only when a line went */
export function prune(now = Date.now(), cap = 200 * 1048576) {
  const all = lines(raw(), true);
  const ls = all.filter((l) => now - l.t <= DAYS).sort((a, b) => a.t - b.t);
  // the blobs' total, kept as lines drop: a blob counts once while any line names it
  const refs = new Map<string, number>();
  let total = 0;
  for (const l of ls) {
    if (!refs.get(l.hash)) {
      total += l.size;
    }
    refs.set(l.hash, (refs.get(l.hash) ?? 0) + 1);
  }
  let cut = 0;
  for (; cut < ls.length && total > cap; cut++) {
    const l = ls[cut];
    refs.set(l.hash, (refs.get(l.hash) ?? 1) - 1);
    if (!refs.get(l.hash)) {
      total -= l.size;
    }
  }
  ls.splice(0, cut);
  if (ls.length < all.length) {
    save(ls);
  }
  const named = new Set(ls.map((l) => l.hash));
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    // a blob no line names, or a temp file a crash left
    if ((HASH.test(f) && !named.has(f)) || f.endsWith('.tmp')) {
      fs.rmSync(path.join(dir, f), { force: true });
    }
  }
}

/** a note renamed or moved: its versions follow it to the new path */
export function moved(from: string, to: string) {
  const ls = lines();
  if (!ls.some((l) => l.path === from)) {
    return;
  }
  save(ls.map((l) => (l.path === from ? { ...l, path: to } : l)));
}

/**
 * the name a restored version is saved as, beside the note: `work/Plan (14 Dec 14.02).md`, in local time. A path not
 * ending in .md gets the stamp at its end, so the name is never p itself. A long title loses its end, so the name stays
 * within a note's 240 bytes (notelinks.titleError) with room for a free name's ` 2`. Two restores of one minute share
 * a name: the caller must create the file exclusively (`wx`), or pick a free name, never overwrite.
 */
export function versionName(p: string, t: number) {
  const d = new Date(t);
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = ` (${d.getDate()} ${MONTHS[d.getMonth()]} ${pad(d.getHours())}.${pad(d.getMinutes())})`;
  const ext = /\.md$/i.test(p) ? p.slice(-3) : '',
    at = p.lastIndexOf('/') + 1,
    // whole graphemes: a cut never leaves an accent or half an emoji
    stem = [...new Intl.Segmenter().segment(p.slice(at, p.length - ext.length))].map((g) => g.segment);
  while (stem.length && Buffer.byteLength(stem.join('').trimEnd() + stamp + ext) > 240) {
    stem.pop();
  }
  return p.slice(0, at) + stem.join('').trimEnd() + stamp + ext;
}
