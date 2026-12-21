// Note versions sync replaces, kept by hash in <userData>/notes-history: a blob per distinct text (<sha>), and
// log.jsonl, a line per version kept (time, notes folder, path, hash, size). A blob is in place before a line names it,
// and prune drops a line before its blob, so a crash never leaves a line without its text. Each notes folder sees only
// its own versions; a line with no folder (dev builds before 1.0 only) is the folder in use's.
import fs from 'node:fs';
import path from 'node:path';
import type { NoteVersion } from '../web/api.ts';
import { writeFile } from './files.ts';
import { folderNow, sha } from './notes.ts';

type Line = Omit<NoteVersion, 'label'> & { path: string; folder?: string }; // folder: none in a line from before it was kept

const DAYS = 90 * 86400e3;
const HASH = /^[0-9a-f]{64}$/;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number) => String(n).padStart(2, '0');
/** a version's time as Note History shows it and a restored note's name has it, in local time: 14 Dec 14.02 */
const label = (t: number) => {
  const d = new Date(t);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${pad(d.getHours())}.${pad(d.getMinutes())}`;
};

let dir = '';
const log = () => path.join(dir, 'log.jsonl');

/** keep's index: the newest line of each folder and path, and the log's size it was read at (any other write reads
 * the log again). null: not read yet */
let newest: { lines: Map<string, Line>; size: number } | null = null;

export function setDir(d: string) {
  dir = d;
  newest = null;
}

/** the notes folder in use ('' none) */
const here = () => folderNow() ?? '';
const key = (folder: string, p: string) => `${folder}\0${p}`;
/** a line of p in folder f; one from before folders were kept is the folder in use's */
const ofNote = (l: Line, p: string, f: string) => l.path === p && (l.folder ?? f) === f;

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

// ponytail: versions, blob and moved read the whole log per call (on demand, one note); keep has its index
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
        out.push({
          t: l.t,
          path: l.path,
          hash: l.hash,
          size: l.size,
          ...(typeof l.folder === 'string' && { folder: l.folder }),
        });
        return;
      }
    } catch {}
    if (strict && all.slice(i + 1).some(Boolean)) {
      throw new Error(`notes history log damaged at line ${i + 1}`);
    }
  });
  return out;
}

const save = (ls: Line[]) => {
  newest = null;
  writeFile(log(), ls.map((l) => `${JSON.stringify(l)}\n`).join(''));
};
const logSize = () => fs.statSync(log(), { throwIfNoEntry: false })?.size ?? 0;

/** the log's lines, those from before folders were kept written as the folder in use's (once: a log with damage before
 * its last line is left as it is, for prune to say) */
function read(): Line[] {
  const text = raw();
  const ls = lines(text);
  const f = here();
  if (f && ls.some((l) => l.folder === undefined)) {
    try {
      lines(text, true);
    } catch {
      return ls;
    }
    const mine = ls.map((l) => (l.folder === undefined ? { ...l, folder: f } : l));
    try {
      save(mine);
    } catch {} // the disk refused: the stamp is tried again at the next read, Note History lists on
    return mine;
  }
  return ls;
}

/** keep's index, read once and kept as keep appends; read again after any other write to the log */
function index(): Map<string, Line> {
  if (newest && newest.size === logSize()) {
    return newest.lines;
  }
  const text = raw();
  if (text && !text.endsWith('\n')) {
    save(lines(text)); // a line cut short by a crash goes: left before the new one, prune would read it as damage
  }
  const m = new Map<string, Line>();
  const f = here();
  for (const l of read()) {
    const k = key(l.folder ?? f, l.path);
    if (!m.has(k) || (m.get(k) as Line).t <= l.t) {
      m.set(k, l);
    }
  }
  newest = { lines: m, size: logSize() };
  return m;
}

/** keep data as a version of path, unless the path's newest version is already this text */
export function keep(p: string, data: Buffer, now = Date.now()) {
  const hash = sha(data);
  const folder = here();
  const m = index();
  const k = key(folder, p);
  const last = m.get(k);
  if (last?.hash === hash) {
    return;
  }
  const file = path.join(dir, hash);
  if (!fs.existsSync(file)) {
    writeFile(file, data);
  }
  const line: Line = { t: now, folder, path: p, hash, size: data.length };
  const text = `${JSON.stringify(line)}\n`;
  try {
    fs.appendFileSync(log(), text, { mode: 0o600, flush: true });
  } catch (e) {
    newest = null; // a part written, maybe: read again
    throw e;
  }
  if (!last || last.t <= now) {
    m.set(k, line);
  }
  if (newest) {
    newest.size += Buffer.byteLength(text);
  }
}

/** path's versions in the folder in use, newest first */
export const versions = (p: string): NoteVersion[] => {
  const f = here();
  return read()
    .filter((l) => ofNote(l, p, f))
    .sort((a, b) => b.t - a.t)
    .map(({ t, hash, size }) => ({ t, hash, size, label: label(t) }));
};

/** a version's text, only for a (path, hash) pair the log has in the folder in use */
export function blob(p: string, hash: string): Buffer | undefined {
  const f = here();
  if (!read().some((l) => ofNote(l, p, f) && l.hash === hash)) {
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

/** a note renamed or moved in the folder in use: its versions follow it to the new path */
export function moved(from: string, to: string) {
  const f = here();
  const ls = read();
  if (!ls.some((l) => ofNote(l, from, f))) {
    return;
  }
  save(ls.map((l) => (ofNote(l, from, f) ? { ...l, path: to } : l)));
}

/**
 * the name a restored version is saved as, beside the note: `work/Plan (14 Dec 14.02).md`, in local time. A path not
 * ending in .md gets the stamp at its end, so the name is never p itself. A long title loses its end, so the name stays
 * within a note's 240 bytes (notelinks.titleError) with room for a free name's ` 2`. Two restores of one minute share
 * a name: the caller must create the file exclusively (`wx`), or pick a free name, never overwrite.
 */
export function versionName(p: string, t: number) {
  const stamp = ` (${label(t)})`;
  const ext = /\.md$/i.test(p) ? p.slice(-3) : '',
    at = p.lastIndexOf('/') + 1,
    // whole graphemes: a cut never leaves an accent or half an emoji
    stem = [...new Intl.Segmenter().segment(p.slice(at, p.length - ext.length))].map((g) => g.segment);
  while (stem.length && Buffer.byteLength(stem.join('').trimEnd() + stamp + ext) > 240) {
    stem.pop();
  }
  return p.slice(0, at) + stem.join('').trimEnd() + stamp + ext;
}
