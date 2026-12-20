// Note versions sync replaces, kept by hash in <userData>/notes-history: a blob per distinct text (<sha>), and
// log.jsonl, a line per version kept (time, path, hash, size). A blob is in place before a line names it, and a line
// goes before its blob, so a crash never leaves a line without its text.
import fs from 'node:fs';
import path from 'node:path';
import type { NoteVersion } from '../web/api.ts';
import { writeFile } from './files.ts';
import { sha } from './notes.ts';

type Line = NoteVersion & { path: string };

const DAYS = 90 * 86400e3;
const HASH = /^[0-9a-f]{64}$/;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

let dir = '';
const log = () => path.join(dir, 'log.jsonl');

export function setDir(d: string) {
  dir = d;
}

const raw = () => {
  try {
    return fs.readFileSync(log(), 'utf8');
  } catch {
    return '';
  }
};

// ponytail: the whole log read per call; an index if it ever grows past a few thousand lines
/** the log's lines, oldest first; a line cut short by a crash, or not of this shape, skipped */
function lines(text = raw()): Line[] {
  const out: Line[] = [];
  for (const s of text.split('\n')) {
    try {
      const l = JSON.parse(s);
      if (typeof l.t === 'number' && typeof l.path === 'string' && HASH.test(l.hash) && typeof l.size === 'number') {
        out.push({ t: l.t, path: l.path, hash: l.hash, size: l.size });
      }
    } catch {}
  }
  return out;
}

const save = (ls: Line[]) => writeFile(log(), ls.map((l) => `${JSON.stringify(l)}\n`).join(''));

/** keep data as a version of path, unless the path's newest version is already this text */
export function keep(p: string, data: Buffer, now = Date.now()) {
  const text = raw();
  const hash = sha(data);
  if (lines(text).findLast((l) => l.path === p)?.hash === hash) {
    return;
  }
  const file = path.join(dir, hash);
  if (!fs.existsSync(file)) {
    writeFile(file, data);
  }
  // a line cut short by a crash ends with no \n: the new line starts on its own
  const sep = text && !text.endsWith('\n') ? '\n' : '';
  const line: Line = { t: now, path: p, hash, size: data.length };
  fs.appendFileSync(log(), `${sep}${JSON.stringify(line)}\n`, { mode: 0o600, flush: true });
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

/** drop versions over 90 days old, then the oldest while the blobs total over cap; then blobs no line names */
export function prune(now = Date.now(), cap = 200 * 1048576) {
  const ls = lines()
    .filter((l) => now - l.t <= DAYS)
    .sort((a, b) => a.t - b.t);
  const total = () => [...new Map(ls.map((l) => [l.hash, l.size])).values()].reduce((a, b) => a + b, 0);
  while (ls.length && total() > cap) {
    ls.shift();
  }
  save(ls);
  const named = new Set(ls.map((l) => l.hash));
  for (const f of fs.readdirSync(dir)) {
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

/** the name a restored version is saved as, beside the note: `work/Plan (14 Dec 14.02).md`, in local time */
export function versionName(p: string, t: number) {
  const d = new Date(t);
  const pad = (n: number) => String(n).padStart(2, '0');
  return p.replace(
    /\.md$/i,
    ` (${d.getDate()} ${MONTHS[d.getMonth()]} ${pad(d.getHours())}.${pad(d.getMinutes())}).md`,
  );
}
