// The notes folder: main keeps its path (notes.json in the app's data folder, set only by main's own
// folder dialog or as ~/Notes), reads it into memory, watches it and does every write. The window sends paths inside it
// only (`work/Plan.md`), checked here: none leaves the folder, goes past a symlink or into a
// dot-folder but the trash. A save swaps the file in whole, never over another app's change (that text is kept beside
// it), and never writes back a file another app removed. Everything here is synchronous: one change at a time.
// Its pictures are listed, synced and added to (addImage), never held in memory nor written over by the window.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Images, NoteFail, NoteFile, NoteLock, NotesDiff, NotesFolder } from '../web/api.ts';
import { writeJson } from './files.ts';

/** a note over this is listed, never opened or saved over */
const NOTE_MAX = 5 * 1048576;
const IMAGE_MAX = 20 * 1048576;
type Kind = 'note' | 'image';
/** what a file in the folder is to dude, by its name alone; null: nothing, never listed or synced */
export const kindOf = (rel: string): Kind | null =>
  rel.endsWith('.md') ? 'note' : /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i.test(rel) ? 'image' : null;
/** a file's size cap, here and in sync */
export const maxOf = (rel: string) => (kindOf(rel) === 'image' ? IMAGE_MAX : NOTE_MAX);
/** text the window would lose (a (kept), held text, a note made) is written as a new file up to this */
const KEEP_MAX = 64 * 1048576;
const TRASH = '.trash';

/** the folder in use (its real path), null: none */
let root: string | null = null;
/** it was a mount point when taken in use (a share, a drive): its own disk, not the one under it */
let mount = false;
const ownDisk = (abs: string) => fs.statSync(abs).dev !== fs.statSync(path.dirname(abs)).dev;
/** each note as last read or written: its text (null: too big), its lock, and its time, size and mode (a chmod moves
 * only that), so a look finds what changed */
const mem = new Map<string, { text: string | null; lock?: NoteLock; mtime: number; size: number; mode: number }>();
let dirsNow: string[] = [];
/** the folder's pictures as last seen or written (never the trash's), replaced whole at each change */
let imagesNow: Images = {};
/** the folder's pictures as last seen: sync's changes take them as they reach the window, never an older list */
export const pictures = (): Images => imagesNow;
const stamp = (st: fs.Stats) => `${st.mtimeMs}-${st.size}`;

/** main's own failure words (the window says each itself, so main logs none of them) */
export const WORDS: Record<NoteFail, true> = {
  BAD_PATH: true,
  GONE: true,
  TAKEN: true,
  TOO_BIG: true,
  NO_FOLDER: true,
  NOT_UTF8: true,
  READ_ONLY: true,
};
const fail = (code: NoteFail): never => {
  throw new Error(code);
};
const lstat = (abs: string) => {
  try {
    return fs.lstatSync(abs);
  } catch {
    return null;
  }
};

// an 8.3 alias is its shape whole (GIT~1, Plan~1.md): a ~ and a digit elsewhere (`Trip ~2 days.md`) are a name's own
const WIN_BAD =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: Windows refuses control characters in names
  /[:*?"<>|\x00-\x1f]|[. ]$|^[^. ]{1,6}~\d{1,6}(\.[^. ]{1,3})?$|^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\.|$)/i;

/** the folder in use, while it is still itself: not swapped for a symlink elsewhere (a sync peer can), and not a
 * share's empty mount point once it's unmounted */
function real(): string | null {
  try {
    return root && fs.realpathSync(root) === root && (!mount || ownDisk(root)) ? root : null;
  } catch {
    return null; // not there now
  }
}

/** rel as a path in the folder: a note (`.md`), a picture, a folder, or a file (sync's: either of the first two), which
 * inTrash may be in the trash. Refused: a name of another kind, anything not written as itself (`a//b`, `./a`,
 * `a/../b`), a `\`, a dot part (the trash only first, with inTrash), a part on the way that is a symlink, and on
 * Windows a part it rewrites or aliases (`a:s` a stream, `GIT~1` an 8.3 name for .git, a trailing dot or space, a
 * device such as CON) */
function inside(rel: unknown, kind: Kind | 'file' | 'dir', inTrash = false): string {
  const top = real() ?? fail('NO_FOLDER');
  if (
    typeof rel !== 'string' ||
    !rel ||
    /[\\\0]/.test(rel) ||
    path.posix.isAbsolute(rel) ||
    path.posix.normalize(rel) !== rel ||
    (kind !== 'dir' && (kind === 'file' ? !kindOf(rel) : kindOf(rel) !== kind))
  ) {
    return fail('BAD_PATH');
  }
  const parts = rel.split('/');
  const ok = (s: string, i: number) =>
    s && s !== '..' && (!s.startsWith('.') || (inTrash && i === 0 && s === TRASH && parts.length > 1));
  if (!parts.every(ok) || (process.platform === 'win32' && parts.some((s) => WIN_BAD.test(s)))) {
    return fail('BAD_PATH');
  }
  for (let i = 1; i <= parts.length; i++) {
    const st = lstat(path.join(top, ...parts.slice(0, i)));
    if (!st) {
      break; // the rest isn't there yet
    }
    if (st.isSymbolicLink()) {
      return fail('BAD_PATH');
    }
  }
  return path.join(top, ...parts);
}

/** a note's text as the window holds it: each line end \n, as its box (CodeMirror) has them, so places in it match */
const lf = (text: string) => text.replace(/\r\n?/g, '\n');

/** text from the window (\n line ends) with the line ends of the file it replaces: each line the file had keeps its
 * own, a new line takes the file's most common (\r\n from Windows, \n, an old Mac's \r). Never one that reads back
 * otherwise */
function ends(text: string, cur: string | undefined): string {
  if (!cur?.includes('\r')) {
    return text;
  }
  const p = cur.split(/(\r\n|\r|\n)/),
    had = new Map<string, string>(),
    count = new Map<string, number>();
  for (let i = 1; i < p.length; i += 2) {
    if (!had.has(p[i - 1])) {
      had.set(p[i - 1], p[i]);
    }
    count.set(p[i], (count.get(p[i]) ?? 0) + 1);
  }
  const most = [...count].sort((a, b) => b[1] - a[1])[0][0],
    lines = text.split('\n'),
    out = lines.map((l, i) => (i < lines.length - 1 ? l + (had.get(l) ?? most) : l)).join('');
  // a \r line before a \n one reads back as one line end: then every line takes the most common
  return lf(out) === text ? out : text.replace(/\n/g, most);
}

// a BOM stays in the text, so it is written back as it was
const UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

const READ = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0);

/** a note's or picture's file: its bytes (null: over max) and whether it's marked read only (no owner write, as a user
 * protects one); undefined: none. Opened never through a symlink, and only a plain file read: a FIFO or a device
 * would hold main's one thread for good */
function bytes(abs: string, max = maxOf(abs)): { b: Buffer | null; ro: boolean } | undefined {
  let fd: number;
  try {
    fd = fs.openSync(abs, READ);
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return undefined;
    }
    if (code === 'ELOOP') {
      return fail('BAD_PATH'); // a symlink put there since inside() looked
    }
    throw e;
  }
  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile()) {
      return fail('BAD_PATH');
    }
    return { b: st.size > max ? null : fs.readFileSync(fd), ro: !(st.mode & 0o200) };
  } finally {
    fs.closeSync(fd);
  }
}

/** a note's text on the disk, as written (\r\n kept), for a save over it; undefined: no file. One too big, not UTF-8
 * (its bytes would be lost) or marked read only is refused */
function disk(abs: string): string | undefined {
  const f = bytes(abs);
  if (!f) {
    return undefined;
  }
  if (f.b === null) {
    return fail('TOO_BIG');
  }
  let text: string;
  try {
    text = UTF8.decode(f.b);
  } catch {
    return fail('NOT_UTF8');
  }
  return f.ro ? fail('READ_ONLY') : text;
}

/** a note's bytes as the window gets them: its text (null: too big), and why it's read only, if it is */
function asNote(b: Buffer | null, ro: boolean): Omit<NoteFile, 'path'> {
  if (!b) {
    return { text: null };
  }
  try {
    const text = lf(UTF8.decode(b));
    return ro ? { text, lock: 'READ_ONLY' } : { text };
  } catch {
    return { text: lf(b.toString('utf8')), lock: 'NOT_UTF8' };
  }
}

/** a note as the window gets it (a picture: no text, its bytes not read); undefined: no file */
function readNote(abs: string): Omit<NoteFile, 'path'> | undefined {
  const f = bytes(abs, kindOf(abs) === 'image' ? 0 : NOTE_MAX);
  return f && asNote(f.b, f.ro);
}

/** a note's text as the folder holds it now, with the stats it had then */
const keep = (rel: string, text: string | null, st: fs.Stats, lock?: NoteLock) =>
  mem.set(rel, { text: st.size > NOTE_MAX ? null : text, mtime: st.mtimeMs, size: st.size, mode: st.mode, lock });
/** what the folder holds now, after a write */
const remember = (rel: string, abs: string, text: string | null, lock?: NoteLock) =>
  keep(rel, text, fs.statSync(abs), lock);
/** a note found by a look (its stats then), read and remembered; undefined: gone since */
function readIn(rel: string, st: fs.Stats): Omit<NoteFile, 'path'> | undefined {
  let f: Omit<NoteFile, 'path'> | undefined;
  try {
    f = readNote(path.join(root as string, rel));
  } catch {} // gone since: the next look says so
  if (f) {
    keep(rel, f.text, st, f.lock);
  }
  return f;
}
/** a file now at rel (moved there from `from`), remembered, and as the window hears of it: a note with its text, a
 * picture as the folder's pictures whole */
function landed(rel: string, abs: string, f: Omit<NoteFile, 'path'>, from?: string): NotesDiff {
  if (kindOf(rel) === 'image') {
    const now = { ...imagesNow };
    if (from) {
      delete now[from];
    }
    if (!rel.startsWith(`${TRASH}/`)) {
      now[rel] = stamp(fs.statSync(abs));
    }
    imagesNow = now;
    return { files: [], gone: [], images: now };
  }
  if (from) {
    mem.delete(from);
  }
  remember(rel, abs, f.text, f.lock);
  return { files: [{ path: rel, ...f }], gone: from ? [from] : [] };
}
/** a note's text as the window gets it after a write: none past the cap, as a read */
const handed = (text: string) => (Buffer.byteLength(text) > NOTE_MAX ? null : lf(text));

/** a temp file beside abs holding text (or bytes), flushed to the disk: renamed or linked into place, so no app sees half a note */
function temp(abs: string, text: string | Buffer): string {
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  // its own short name (a note's may be near the disk's 255 bytes), dot-named so apps pass it over, in the same folder
  // so the rename is whole
  const tmp = path.join(path.dirname(abs), `.${crypto.randomBytes(6).toString('hex')}.tmp`);
  const was = lstat(abs);
  fs.writeFileSync(tmp, text, { flag: 'wx', flush: true, mode: was ? was.mode & 0o777 : undefined });
  // its folder looked at again after the last mkdir: a folder on the way swapped for a symlink since inside() is refused.
  // ponytail: Node has no openat/renameat; a folder swapped between this look and the rename still wins
  if (fs.realpathSync(path.dirname(tmp)) !== path.dirname(abs)) {
    fs.rmSync(tmp, { force: true });
    return fail('BAD_PATH');
  }
  return tmp;
}

/** from put at to, never over a file there (TAKEN): a hard link where the disk has them, else a rename after a look */
function place(from: string, to: string) {
  try {
    fs.linkSync(from, to);
  } catch {
    const was = lstat(to),
      src = lstat(from);
    if (was && !(src && was.ino === src.ino && was.dev === src.dev)) {
      return fail('TAKEN'); // not the same file under another case of its name
    }
    // ponytail: look then rename where the disk has no hard links (FAT, some shares): a file made in between is lost
    fs.renameSync(from, to);
    return;
  }
  fs.unlinkSync(from);
}

/** rel with tail put before its extension: `Plan.md` and ` 2` is `Plan 2.md` */
export const tailed = (rel: string, tail: string) => {
  const ext = path.posix.extname(rel);
  return rel.slice(0, rel.length - ext.length) + tail + ext;
};
/** rel as the nth of its name: itself, then with ` 2`, ` 3`… before its extension */
const numbered = (rel: string, n: number) => (n < 2 ? rel : tailed(rel, ` ${n}`));

/** text (or a server's bytes, as they are) as a new note at rel, or the first free numbered name */
export const create = (rel: string, text: string | Buffer): NotesDiff => add(rel, text, 'note').diff;

/** create, and for sync and addImage a picture too: the path it took */
export function add(rel: string, text: string | Buffer, kind: Kind | 'file'): { path: string; diff: NotesDiff } {
  const abs = inside(rel, kind);
  if (Buffer.byteLength(text) > KEEP_MAX) {
    return fail('TOO_BIG');
  }
  const tmp = temp(abs, text);
  try {
    for (let n = 1; ; n++) {
      const r = numbered(rel, n),
        to = inside(r, kind);
      if (lstat(to)) {
        continue;
      }
      try {
        place(tmp, to);
      } catch (e) {
        unless(e, 'TAKEN');
        continue; // made by another app just now
      }
      const f =
        kindOf(r) === 'image'
          ? { text: null }
          : typeof text === 'string'
            ? { text: handed(text) }
            : asNote(text.length > NOTE_MAX ? null : text, false);
      return { path: r, diff: landed(r, to, f) };
    }
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

/** text saved as the note at rel. base is the text it was written from: null for a note being made (or made again).
 * A file another app removed is never written back (GONE). Another app's text that is neither base nor this one is
 * kept beside it as `Title (other copy).md` first */
export function write(rel: string, text: string, base: string | null): NotesDiff {
  const abs = inside(rel, 'note'),
    cur = disk(abs);
  if (Buffer.byteLength(text) > (base === null && cur === undefined ? KEEP_MAX : NOTE_MAX)) {
    return fail('TOO_BIG');
  }
  if (cur === undefined && base !== null) {
    return fail('GONE');
  }
  const files: NoteFile[] = [];
  if (cur !== undefined && lf(cur) !== base && lf(cur) !== text) {
    files.push(...create(tailed(rel, ' (other copy)'), cur).files);
  }
  const tmp = temp(abs, ends(text, cur));
  try {
    fs.renameSync(tmp, abs);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
  remember(rel, abs, text);
  files.push({ path: rel, text: handed(text) });
  return { files, gone: [] };
}

/** a note (sync's 'file': or a picture) moved or renamed (from may be in the trash), never over another */
export function move(from: string, to: string, kind: 'note' | 'file' = 'note'): NotesDiff {
  const a = inside(from, kind, true),
    b = inside(to, kind),
    f = readNote(a) ?? fail('GONE');
  fs.mkdirSync(path.dirname(b), { recursive: true });
  place(a, b);
  return landed(to, b, f, from);
}

/** a note (sync's 'file': or a picture) into .trash/, under a free name there */
export function trash(rel: string, kind: 'note' | 'file' = 'note'): NotesDiff {
  const a = inside(rel, kind),
    f = readNote(a) ?? fail('GONE');
  const top = path.join(root as string, TRASH);
  if (lstat(top)?.isSymbolicLink()) {
    return fail('BAD_PATH');
  }
  fs.mkdirSync(top, { recursive: true });
  for (let n = 1; ; n++) {
    const r = numbered(`${TRASH}/${path.posix.basename(rel)}`, n),
      b = inside(r, kind, true);
    try {
      place(a, b);
    } catch (e) {
      unless(e, 'TAKEN');
      continue;
    }
    return landed(r, b, f, rel);
  }
}

/** a picture's bytes, for the window */
export function image(rel: string): Uint8Array<ArrayBuffer> {
  const f = bytes(inside(rel, 'image')) ?? fail('GONE');
  return new Uint8Array(f.b ?? fail('TOO_BIG'));
}

/** how each kind's file starts, read as latin1. No svg: it is text, so nothing tells it from another file, and no
 * screenshot is one */
const STARTS: Record<string, RegExp> = {
  png: /^\x89PNG\r\n/,
  jpg: /^\xff\xd8\xff/,
  jpeg: /^\xff\xd8\xff/,
  gif: /^GIF8[79]a/,
  webp: /^RIFF[\s\S]{4}WEBP/,
  avif: /^[\s\S]{4}ftyp(?:[\s\S]{4})*?avi[fs]/, // its brand first, or among those it says it also is
  bmp: /^BM/,
};

/** bytes from the window as a new picture at rel, or the first free numbered name */
export function addImage(rel: string, data: Uint8Array): { path: string; diff: NotesDiff } {
  if (data.length > IMAGE_MAX) {
    return fail('TOO_BIG');
  }
  const head = Buffer.from(data.subarray(0, 64)).toString('latin1');
  if (kindOf(rel) !== 'image' || !STARTS[path.posix.extname(rel).slice(1).toLowerCase()]?.test(head)) {
    return fail('BAD_PATH');
  }
  const { path: p, diff } = add(rel, Buffer.from(data), 'image');
  const dirs = walk()?.dirs ?? dirsNow,
    made = dirs.join('/') !== dirsNow.join('/'); // the folder it is in
  dirsNow = dirs;
  return { path: p, diff: { ...diff, ...(made && { dirs }) } };
}

/** a folder made, with those it is in */
export function mkdir(rel: string): NotesDiff {
  fs.mkdirSync(inside(rel, 'dir'), { recursive: true });
  dirsNow = walk()?.dirs ?? dirsNow;
  return { files: [], gone: [], dirs: dirsNow };
}

// ---------- sync's own ----------

export const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');

export { real as folderNow };

/** the notes and pictures (time in ms, size) and folders as sync sees them: the list's, without the trash. null: the
 * folder not there or not readable. NOTES_PARTIAL (its folder: the one not readable, '' the notes folder itself): a
 * folder in it not readable, so its notes would look deleted */
export function syncList(): { notes: Map<string, { mtime: number; size: number }>; dirs: string[] } | null {
  const w = walk();
  if (!w) {
    return null;
  }
  if (w.partial !== undefined) {
    throw Object.assign(new Error('NOTES_PARTIAL'), { folder: w.partial });
  }
  const out = new Map<string, { mtime: number; size: number }>();
  for (const [rel, st] of [...w.notes, ...w.images]) {
    if (!rel.startsWith(`${TRASH}/`)) {
      out.set(rel, { mtime: st.mtimeMs, size: st.size });
    }
  }
  return { notes: out, dirs: w.dirs };
}

/** a server's name a note or picture may have here (inside()'s rules); false: refused, sync skips it */
export function noteOk(rel: string): boolean {
  try {
    inside(rel, 'file');
    return true;
  } catch (e) {
    unless(e, 'BAD_PATH');
    return false;
  }
}

/** a note's or picture's bytes for an upload; undefined: no file. One over its cap is TOO_BIG */
export function bytesOf(rel: string): Buffer | undefined {
  const f = bytes(inside(rel, 'file'));
  return f && (f.b ?? fail('TOO_BIG'));
}

/** a download: data as the note or picture at rel, with the server's time (ms), only while the disk still holds the
 * bytes the pass saw (was, their sha; null: no file, and then never over one made since). null: the disk moved on,
 * nothing written.
 * ponytail: look then rename, an app's write in between is lost; the window's own saves are in this thread, so never */
export function put(rel: string, data: Buffer, was: string | null, mtime: number): NotesDiff | null {
  const abs = inside(rel, 'file');
  if (data.length > maxOf(rel)) {
    return fail('TOO_BIG');
  }
  const f = bytes(abs);
  if (f?.ro) {
    return fail('READ_ONLY'); // sync never overwrites a read only note, as the window never does
  }
  const stale = () => {
    const g = bytes(abs);
    return was === null ? !!g : !g?.b || sha(g.b) !== was;
  };
  if (stale()) {
    return null;
  }
  const tmp = temp(abs, data);
  try {
    fs.utimesSync(tmp, new Date(mtime), new Date(mtime));
    if (stale()) {
      return null;
    }
    if (was === null) {
      try {
        place(tmp, abs);
      } catch (e) {
        unless(e, 'TAKEN');
        return null; // made by another app just now
      }
    } else {
      fs.renameSync(tmp, abs);
    }
  } finally {
    fs.rmSync(tmp, { force: true });
  }
  return landed(rel, abs, asNote(kindOf(rel) === 'image' ? null : data, false));
}

// a save's temp file (temp()). ponytail: delete after 0.5.17 has started once: the second shape,
// `.Title.md.<8 hex>.tmp`, which dev builds of the notes left
const TMP = /^\.(?:[0-9a-f]{12}|.+\.md\.[0-9a-f]{8})\.tmp$/;

/** the folder's notes and pictures (their stats) and folders, as they are: no dot-folder but the trash (its notes
 * only), no symlink. null: the folder not there, or its own list not readable (no access, a flaky share). partial: the
 * first folder in it not read whole ('' the folder itself), its notes left out. sweep: dude's temp files a crash left
 * (a day old) go */
function walk(sweep = false) {
  const notes = new Map<string, fs.Stats>(),
    images = new Map<string, fs.Stats>(),
    dirs: string[] = [],
    dayAgo = Date.now() - 86400e3;
  let unread = false,
    partial: string | undefined;
  // a part not read: sync stops on it. Never one in the trash, which is never synced
  const part = (rel: string) => {
    if (rel !== TRASH && !rel.startsWith(`${TRASH}/`)) {
      partial ??= rel;
    }
  };
  const go = (abs: string, rel: string) => {
    let list: fs.Dirent[] = [];
    try {
      list = fs.readdirSync(abs, { withFileTypes: true });
    } catch {
      unread ||= !rel;
      part(rel); // a folder in it it may not read: left out of the list
    }
    for (const d of list) {
      const r = rel ? `${rel}/${d.name}` : d.name;
      if (sweep && d.isFile() && TMP.test(d.name) && (lstat(path.join(abs, d.name))?.mtimeMs ?? dayAgo) < dayAgo) {
        fs.rmSync(path.join(abs, d.name), { force: true }); // ponytail: a note's text may linger in one till then
      }
      if ((d.name.startsWith('.') && r !== TRASH) || d.name.includes('\\') || d.isSymbolicLink()) {
        continue;
      }
      const p = path.join(abs, d.name);
      if (d.isDirectory()) {
        if (r !== TRASH) {
          dirs.push(r);
        }
        go(p, r);
        continue;
      }
      const kind = d.isFile() ? kindOf(d.name) : null;
      if (kind === 'note' || (kind === 'image' && !r.startsWith(`${TRASH}/`))) {
        try {
          (kind === 'note' ? notes : images).set(r, fs.lstatSync(p));
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
            part(rel); // listed but no stat (read but no search right): not gone. ENOENT: gone since the list
          }
        }
      }
    }
  };
  const top = real();
  if (top) {
    go(top, '');
  }
  return top && !unread ? { notes, images, dirs: dirs.sort(), partial } : null;
}

const stamps = (m: Map<string, fs.Stats>): Images => Object.fromEntries([...m].map(([rel, st]) => [rel, stamp(st)]));

/** by path, for a sort (sync's move pairing too) */
export const byPath = (a: { path: string }, b: { path: string }) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

/** what another app changed since the last look: a note whose time or size moved is read again, and is a change only
 * when its text did. Any picture come, gone or changed: the pictures whole. null: nothing */
export function rescan(): NotesDiff | null {
  const w = walk();
  if (!w) {
    return null; // the folder not there now (unplugged), or not readable: no note is gone, the saves wait for it
  }
  const { notes, dirs } = w,
    files: NoteFile[] = [],
    gone = [...mem.keys()].filter((rel) => !notes.has(rel));
  for (const rel of gone) {
    mem.delete(rel);
  }
  for (const [rel, st] of notes) {
    const was = mem.get(rel);
    if (was && was.mtime === st.mtimeMs && was.size === st.size && was.mode === st.mode) {
      continue;
    }
    const f = readIn(rel, st);
    if (f && (!was || was.text !== f.text || was.mode !== st.mode)) {
      files.push({ path: rel, ...f });
    }
  }
  const moved = dirs.join('/') !== dirsNow.join('/');
  dirsNow = dirs;
  const images = stamps(w.images),
    drawn =
      Object.keys(imagesNow).length !== w.images.size ||
      Object.entries(images).some(([rel, s]) => imagesNow[rel] !== s);
  imagesNow = images;
  return files.length || gone.length || moved || drawn
    ? { files: files.sort(byPath), gone: gone.sort(), ...(moved && { dirs }), ...(drawn && { images }) }
    : null;
}

let watcher: fs.FSWatcher | null = null,
  soon: ReturnType<typeof setTimeout> | undefined,
  every: ReturnType<typeof setInterval> | undefined;

/** the folder watched: another app's changes go to send, 150 ms after the last event, and a look every 10 s catches
 * what a watch misses (a network folder, a folder made under a watched one) */
export function watch(send: (d: NotesDiff) => void) {
  unwatch();
  if (!root) {
    return;
  }
  const look = () => {
    const d = rescan();
    if (d) {
      send(d);
    }
  };
  try {
    watcher = fs.watch(root, { recursive: true }, () => {
      clearTimeout(soon);
      soon = setTimeout(look, 150);
    });
    watcher.on('error', () => {}); // the look every 10 s goes on
  } catch {}
  every = setInterval(look, 10e3);
  every.unref();
}

function unwatch() {
  watcher?.close();
  watcher = null;
  clearTimeout(soon);
  clearInterval(every);
}

/** the folder at abs taken into use and read whole (null: none) */
export function useDir(abs: string | null): NotesFolder {
  unwatch();
  mem.clear();
  root = abs && fs.realpathSync(abs);
  mount = !!root && ownDisk(root);
  const none = new Map<string, fs.Stats>();
  const { notes, images, dirs } = walk(true) ?? { notes: none, images: none, dirs: [] };
  dirsNow = dirs;
  imagesNow = stamps(images);
  const files: NoteFile[] = [];
  for (const [rel, st] of notes) {
    const f = readIn(rel, st);
    if (f) {
      files.push({ path: rel, ...f });
    }
  }
  return { dir: abs, files: files.sort(byPath), dirs, images: imagesNow };
}

// ---------- the folder in use: main's own ----------
let keptIn = '',
  home = '';

/** where main keeps the folder's path (the app's data folder), and the home folder ~/Notes goes in */
export function setHome(data: string, homeDir: string) {
  keptIn = path.join(data, 'notes.json');
  home = homeDir;
}

/** the folder kept, null: none picked yet */
export function kept(): string | null {
  try {
    const d = JSON.parse(fs.readFileSync(keptIn, 'utf8')).dir;
    return typeof d === 'string' ? d : null;
  } catch {
    return null;
  }
}

/** the folder as the window shows it: ~ for the home folder */
const shown = (abs: string) => (abs === home || abs.startsWith(home + path.sep) ? `~${abs.slice(home.length)}` : abs);

/** the folder kept, read whole and in use; none when it isn't there (a drive not plugged in): the window asks again.
 * It may be a symlink (~/Notes linked into a synced folder): its real folder is used, and inside() refuses any below.
 * Already in use (main opened it for sync): only what changed since is read again */
export function open(): NotesFolder {
  const d = kept();
  if (!d || !fs.statSync(d, { throwIfNoEntry: false })?.isDirectory()) {
    useDir(null);
    return { dir: null, files: [], dirs: [], images: {} };
  }
  if (real() && root === fs.realpathSync(d)) {
    rescan(); // another app's changes since, into mem; the watcher has nothing to send for them then
    const files = [...mem].map(([p, m]): NoteFile => ({ path: p, text: m.text, ...(m.lock && { lock: m.lock }) }));
    return { dir: shown(d), files: files.sort(byPath), dirs: dirsNow, images: imagesNow };
  }
  return { ...useDir(d), dir: shown(d) };
}

/** abs, from main's own folder dialog, kept and opened */
export function choose(abs: string): NotesFolder {
  writeJson(keptIn, { dir: abs });
  return open();
}

/** ~/Notes, made if missing, kept and opened. Offered only while no folder is open (the first 4): the user's pick is
 * never dropped for it, so one open or kept opens again, and one kept but not there now (a drive not mounted) gives none */
export function useHome(): NotesFolder {
  if (root || kept()) {
    return open();
  }
  const d = path.join(home, 'Notes');
  fs.mkdirSync(d, { recursive: true });
  return choose(d);
}

/** the save at quit: synchronous (the page is going), 'ok' or what failed */
export function saveNow(rel: string, text: string, base: string | null): string {
  try {
    write(rel, text, base);
    return 'ok';
  } catch (e) {
    return said(e);
  }
}

/** a failure's word: main's own (BAD_PATH…), or the disk's code alone (ENOSPC): its message holds the note's path, so
 * its title, which goes into no toast and no log */
export const said = (e: unknown) => (e as NodeJS.ErrnoException).code ?? (e as Error).message;

/** e rethrown unless its word is one of ws; else that word */
export const unless = (e: unknown, ...ws: string[]) => {
  const w = said(e);
  if (!ws.includes(w)) {
    throw e;
  }
  return w;
};
