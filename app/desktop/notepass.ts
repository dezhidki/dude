// One notes sync pass with a WebDAV server (copyparty):
// decide() and pairMoves() are pure; pass() lists both sides, acts on each note and keeps the state file. notesync.ts
// runs the passes.
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path, { posix } from 'node:path';
import type { NotesDiff } from '../web/api.ts';
import type { DavCfg } from './dav.ts';
import * as dav from './dav.ts';
import { writeJson } from './files.ts';
import * as history from './history.ts';
import * as inUse from './notes.ts';

export type Seen = { mtime: number; size: number };
export type Synced = { local: Seen; remote: Seen; hash: string }; // hash: sha256 of the bytes both sides had
// first: this pair's first pass has not ended yet (one cut keeps it, so the pass that ends says so)
export type State = {
  folder: string;
  url: string;
  device: string;
  notes: Record<string, Synced>;
  dirs: string[];
  first?: true;
  failed: string[]; // notes the server or the disk refused last pass: they go last in the next, so good ones sync first
};
// compare: same bytes, record; else a clash.
export type Act = 'none' | 'upload' | 'download' | 'compare' | 'trashRemote' | 'trashLocal' | 'forget';
export type Move = { side: 'local' | 'remote'; from: string; to: string }; // side: where the move happened

const same = (a: Seen | undefined, b: Seen | undefined) => a?.mtime === b?.mtime && a?.size === b?.size;
const nfc = (p: string) => p.normalize('NFC');

/** The spec's table: what was recorded at the last sync, and what each side looks like now. */
export function decide(s: Synced | undefined, local: Seen | undefined, remote: Seen | undefined): Act {
  if (!s) {
    return local && remote ? 'compare' : local ? 'upload' : remote ? 'download' : 'none';
  }
  const l = local && !same(s.local, local);
  const r = remote && !same(s.remote, remote);
  if (!local) {
    return !remote ? 'forget' : r ? 'download' : 'trashRemote';
  }
  if (!remote) {
    return l ? 'upload' : 'trashLocal';
  }
  return l && r ? 'compare' : l ? 'upload' : r ? 'download' : 'none';
}

const isImage = (p: string) => inUse.kindOf(p) === 'image';
type Hashed = { path: string; hash: string };

/** Pairs each gone path with a fresh one of the same hash, a note only with a note (an empty one has an empty picture's
 * hash): same basename first, then path order. Each path pairs once. */
export function pairMoves(side: Move['side'], gone: Hashed[], fresh: Hashed[]): Move[] {
  const left = [...gone].sort(inUse.byPath);
  const free = [...fresh].sort(inUse.byPath);
  const moves: Move[] = [];
  for (const sameName of [true, false]) {
    for (let i = 0; i < left.length; i++) {
      const g = left[i];
      const j = free.findIndex(
        (f) =>
          f.hash === g.hash &&
          isImage(f.path) === isImage(g.path) &&
          (!sameName || posix.basename(f.path) === posix.basename(g.path)),
      );
      if (j < 0) {
        continue;
      }
      moves.push({ side, from: g.path, to: free[j].path });
      left.splice(i--, 1);
      free.splice(j, 1);
    }
  }
  return moves;
}

// BAD_PATH: a name refused here; TWIN: a second name with the same NFC form, or (on a disk that ignores case) with
// only its case changed; TOO_BIG: over its cap (5 MB, a picture 20) on either side, or the server's own (a 413);
// FAILED: the server refused it this pass (a 5xx, an odd answer), or the disk here did (no right, a name too long)
export type Skip = 'BAD_PATH' | 'TWIN' | 'TOO_BIG' | 'FAILED';
export type PassOut = {
  up: number;
  down: number;
  copies: string[]; // the notes that clashed
  skipped: { path: string; why: Skip }[]; // left alone on both sides this pass
  diffs: NotesDiff[]; // the local changes not yet flushed, for the window (the watcher never sees sync's writes)
  historyFails: number; // versions not kept: the sync went on
  first: boolean; // the first pass of this folder and server to end
  odd?: string; // the first local error with a code but from no disk call (ERR_…): a bug, for dude.log
};

/** a local change for the window. A picture's diff holds them all, so only the newest keeps them: a first sync of many
 * pictures never sends the whole list once for each */
function tell(out: PassOut, d: NotesDiff) {
  if (d.images) {
    for (const was of out.diffs) {
      delete was.images;
    }
  }
  out.diffs.push(d);
}

const SAVE_EVERY = 50;
const DEPTH = 32; // folder levels synced: a symlink loop on the server ends here
const tooDeep = (p: string) => p.split('/').length > DEPTH;
// a server failure on one note: it is skipped this pass, the others go on. FAILS_IN_ROW of them in a row (a full disk
// that still lists) end the pass as SERVER_FAILS
const ONE_NOTE = ['SERVER', 'BAD_ANSWER', 'EXISTS', 'NOT_FOUND'];
// a local write or read refused for one note (no right, a name too long, a folder or file in its way): that note is
// skipped as FAILED, the others go on, never counted as the server's. A whole disk failing (full, gone) ends the pass
const WHOLE_DISK = ['ENOSPC', 'EDQUOT', 'EIO', 'EROFS', 'EMFILE', 'ENFILE'];
const localFail = (out: PassOut, e: unknown) => {
  const { code, syscall } = e as NodeJS.ErrnoException;
  if (typeof code === 'string' && !syscall) {
    out.odd ??= code; // skipped as the disk's, but logged: not hidden
  }
  // the message, not said(): said() gives an fs error's code, which the code test here already reads
  return (e as Error).message === 'BAD_PATH' || (typeof code === 'string' && !WHOLE_DISK.includes(code));
};
const FAILS_IN_ROW = 3;
// the server refused a name (a rename's MOVE, a folder's MKCOL): that one is skipped this pass, nothing recorded
const REFUSED = ['SERVER', 'BAD_ANSWER'];

let dataDir = '';
export function setDataDir(dir: string) {
  dataDir = dir;
}
const stateFile = () => path.join(dataDir, 'notes-sync.json');

export const saved = (): Partial<State> => {
  try {
    return JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
  } catch {
    return {};
  }
};

/** a temp name on the server: this install's device id, then 16 hex digits */
export const tempName = (device: string, tail: string) => `.dude-${device}${tail}.tmp`;

/** this install's id in temp names, kept in the state file (s) from its first use */
export function deviceId(s = saved()): string {
  if (/^[0-9a-f]{8}$/.test(String(s.device))) {
    return s.device as string;
  }
  const device = randomBytes(4).toString('hex');
  writeJson(stateFile(), { ...s, device });
  return device;
}

/** the state for this folder and server; another pair starts fresh, keeping the device id (temp names stay put) */
function load(folder: string, url: string): State {
  const s = saved();
  const device = deviceId(s);
  if (s.folder !== folder || s.url !== url || !s.notes || typeof s.notes !== 'object') {
    return { folder, url, device, notes: {}, dirs: [], failed: [], first: true };
  }
  // a damaged row (a hand edit) is dropped, as if never recorded
  const seen = (x: Seen | undefined) => typeof x?.mtime === 'number' && typeof x.size === 'number';
  const rows = Object.entries(s.notes).filter(
    ([, r]) => seen(r?.local) && seen(r?.remote) && typeof r.hash === 'string',
  );
  const dirs = Array.isArray(s.dirs) ? s.dirs : [];
  const failed = Array.isArray(s.failed) ? s.failed.filter((k) => typeof k === 'string') : [];
  return {
    folder,
    url,
    device,
    notes: Object.fromEntries(rows),
    dirs,
    failed,
    ...(s.first === true && { first: true }),
  };
}

/** notes.ts bound to folder: each call first checks it is still the folder in use, else FOLDER_CHANGED. A pass reaches
 * the disk only through this, so it never reads or writes another folder's notes after a switch */
function boundTo(folder: string) {
  const at =
    <A extends unknown[], R>(f: (...a: A) => R) =>
    (...a: A): R => {
      if (inUse.folderNow() !== folder) {
        throw new Error('FOLDER_CHANGED');
      }
      return f(...a);
    };
  return {
    sha: inUse.sha,
    syncList: at(inUse.syncList),
    noteOk: at(inUse.noteOk),
    bytesOf: at(inUse.bytesOf),
    add: at((rel: string, data: Buffer) => inUse.add(rel, data, 'file')),
    put: at(inUse.put),
    move: at((from: string, to: string) => inUse.move(from, to, 'file')),
    trash: at((rel: string) => inUse.trash(rel, 'file')),
    mkdir: at(inUse.mkdir),
    stat: at((rel: string) => fs.statSync(path.join(folder, rel))),
    keep: at(history.keep),
    moved: at(history.moved),
  };
}

/** every note, picture and folder on the server (dav.list leaves out dot-named ones, as walk() does), one PROPFIND per
 * folder, DEPTH levels down; any failure throws, so a part listing never looks like deletes */
async function remoteNotes(cfg: DavCfg): Promise<{ notes: dav.Entry[]; dirs: string[] }> {
  const out: dav.Entry[] = [];
  const todo = [''];
  const dirs: string[] = [];
  for (let d = todo.shift(); d !== undefined; d = todo.shift()) {
    for (const e of await dav.list(cfg, d, 1)) {
      if (e.dir) {
        if (!tooDeep(`${e.path}/x`)) {
          todo.push(e.path);
        }
        dirs.push(e.path);
      } else if (inUse.kindOf(e.path)) {
        out.push(e);
      }
    }
  }
  return { notes: out, dirs };
}

/** a depth-0 listing of one file; undefined: not there */
async function seenAt(cfg: DavCfg, p: string): Promise<Seen | undefined> {
  try {
    const e = (await dav.list(cfg, p, 0)).find((x) => !x.dir);
    return e && { mtime: e.mtime, size: e.size };
  } catch (e) {
    inUse.unless(e, 'NOT_FOUND');
    return undefined;
  }
}

type Side = { path: string; seen: Seen };
type Got = { data: Buffer; mtime: number };
/** what a pass's steps share: both sides keyed by NFC, each keeping its own name, and what the pass has found */
type Ctx = {
  cfg: DavCfg;
  notes: ReturnType<typeof boundTo>;
  state: State;
  out: PassOut;
  local: Map<string, Side>;
  remote: Map<string, Side>;
  left: Set<string>; // keys over their cap on either side, too deep, or refused a name: left out on both
  read: Map<string, Buffer>; // local notes already read, for an upload. No picture: many would fill the memory
  fetched: Map<string, Got>; // server notes got while pairing moves, no picture either
};

/** a note not synced this pass (too big, too deep, a name refused) is left out on both sides, so it never looks gone
 * on one, and its record stays */
function leaveOut(c: Ctx, k: string) {
  c.left.add(k);
  c.local.delete(k);
  c.remote.delete(k);
}

/** f, a step on the versions kept: one that fails never stops the sync */
function hist(c: Ctx, f: () => void) {
  try {
    f();
  } catch (e) {
    if ((e as Error).message === 'FOLDER_CHANGED') {
      throw e;
    }
    c.out.historyFails++;
  }
}
/** a note's version kept. Never a picture's: a few would push the notes' out of the history's 200 MB */
const keep = (c: Ctx, p: string, data: Buffer) => {
  if (!isImage(p)) {
    hist(c, () => c.notes.keep(p, data));
  }
};

/** to a temp name, checked, then MOVEd onto the note; false: left for the next pass */
async function upload(c: Ctx, k: string, l: Side, r: Side | undefined): Promise<boolean> {
  const data = c.read.get(k) ?? c.notes.bytesOf(l.path);
  if (!data) {
    return false;
  }
  const to = r?.path ?? l.path;
  const dir = to.slice(0, to.lastIndexOf('/') + 1);
  const tmp = dir + tempName(c.state.device, c.notes.sha(Buffer.from(k)).slice(0, 16));
  const remoteSeen = { mtime: dav.sec(l.seen.mtime), size: data.length };
  await dav.putTemp(c.cfg, tmp, data, l.seen.mtime);
  // the temp as listed, not the PUT's reply: a renamed copy or a cut upload shows here on any server
  const ok =
    same(await seenAt(c.cfg, tmp), remoteSeen) &&
    // ponytail: the gap between this look and the MOVE; closes when the server honours If-Match on MOVE
    same(await seenAt(c.cfg, to), r?.seen);
  if (ok) {
    try {
      await dav.move(c.cfg, tmp, to, !!r);
      c.state.notes[k] = { local: l.seen, remote: remoteSeen, hash: c.notes.sha(data) };
      keep(c, l.path, data);
      return true;
    } catch (e) {
      inUse.unless(e, 'EXISTS');
    }
  }
  try {
    await dav.dropTemp(c.cfg, tmp);
  } catch (e) {
    inUse.unless(e, 'NOT_FOUND');
  }
  return false;
}

/** the server's text kept beside the local note, then both uploaded: the local text over the server's name, the copy
 * as a new note. One left (a check failed) waits for the next pass: the -1 record makes it an upload */
async function clash(c: Ctx, k: string, l: Side, r: Side, data: Buffer) {
  let copy = inUse.tailed(l.path, ' (other copy)');
  let had: Buffer | undefined;
  try {
    had = c.notes.bytesOf(copy);
  } catch (e) {
    inUse.unless(e, 'TOO_BIG'); // a big file there is not this copy: create picks a free numbered name
  }
  // a pass cut after the copy was made finds it there: not made twice
  if (!had?.equals(data)) {
    const made = c.notes.add(copy, data);
    tell(c.out, made.diff);
    copy = made.path;
    keep(c, copy, data);
  }
  c.state.notes[k] = { local: { mtime: -1, size: -1 }, remote: r.seen, hash: c.notes.sha(data) };
  c.out.copies.push(l.path);
  c.out.up += (await upload(c, k, l, r)) ? 1 : 0;
  const ck = nfc(copy);
  if (!c.local.has(ck) && !c.remote.has(ck)) {
    const st = c.notes.stat(copy);
    c.out.up += (await upload(c, ck, { path: copy, seen: { mtime: st.mtimeMs, size: st.size } }, undefined)) ? 1 : 0;
  }
}

/** the server's text over the local note, only while the local one is what the pass saw */
async function download(c: Ctx, k: string, l: Side | undefined, r: Side) {
  const rec = c.state.notes[k];
  const old = l && c.notes.bytesOf(l.path);
  if (l && (!old || !rec || c.notes.sha(old) !== rec.hash)) {
    return; // changed since the listing: the next pass decides
  }
  const got = c.fetched.get(k) ?? (await dav.get(c.cfg, r.path));
  const lp = l?.path ?? r.path;
  if (old) {
    keep(c, lp, old); // before it is written over
  }
  let d: NotesDiff | null;
  try {
    d = c.notes.put(lp, got.data, l ? (rec as Synced).hash : null, got.mtime);
  } catch (e) {
    inUse.unless(e, 'READ_ONLY');
    if (!l) {
      return; // a read-only note made since the listing: the next pass compares
    }
    await clash(c, k, l, r, got.data);
    return;
  }
  if (!d) {
    // a disk that ignores case has the twin's file under this name: never written, said every pass
    if (!l && [...c.remote.keys()].some((o) => o !== k && o.toLowerCase() === k.toLowerCase())) {
      c.out.skipped.push({ path: r.path, why: 'TWIN' });
    }
    return;
  }
  keep(c, lp, got.data);
  tell(c.out, d);
  const st = c.notes.stat(lp);
  c.state.notes[k] = { local: { mtime: st.mtimeMs, size: st.size }, remote: r.seen, hash: c.notes.sha(got.data) };
  c.out.down++;
}

/** both sides there and changed: same bytes are recorded, else a clash */
async function compare(c: Ctx, k: string, l: Side, r: Side) {
  const mine = c.read.get(k) ?? c.notes.bytesOf(l.path);
  if (!mine) {
    return;
  }
  const got = await dav.get(c.cfg, r.path);
  if (c.notes.sha(mine) === c.notes.sha(got.data)) {
    c.state.notes[k] = { local: l.seen, remote: r.seen, hash: c.notes.sha(mine) };
    return;
  }
  await clash(c, k, l, r, got.data);
}

/** a move on one side, made by sync on the other: the record and that side's listing follow it, and so do the
 * note's versions, kept under the old name (was) and the new (to: the local name, the same on both sides) */
function recordMove(c: Ctx, m: Move, was: string, to: string, seen: { local: Seen; remote: Seen }) {
  const k = nfc(to);
  const [made, there] = m.side === 'local' ? [c.remote, seen.remote] : [c.local, seen.local];
  c.state.notes[k] = { ...seen, hash: c.state.notes[m.from].hash };
  delete c.state.notes[m.from];
  made.delete(m.from);
  made.set(k, { path: to, seen: there });
  hist(c, () => c.notes.moved(was, to));
}

/** each side's moves since the last pass, followed on the other, so they never look like a delete plus a new note */
async function followMoves(c: Ctx) {
  const { cfg, notes, state, out, local, remote } = c;
  /** recorded notes missing from m whose copy in other is still the recorded one (was: its Seen in the record) */
  const gone = (m: Map<string, Side>, other: Map<string, Side>, was: (rec: Synced) => Seen) =>
    Object.entries(state.notes).filter(([k, rec]) => !c.left.has(k) && !m.has(k) && same(was(rec), other.get(k)?.seen));
  const fresh = (m: Map<string, Side>, other: Map<string, Side>) =>
    [...m].filter(([k]) => !state.notes[k] && !other.has(k));

  // moved locally: a MOVE on the server (its mtime kept), so the server sees a rename. EXISTS: a delete plus a new note
  const goneHere = gone(local, remote, (rec) => rec.remote);
  const newHere: Hashed[] = [];
  // only one of a gone one's size is read: a note renamed never reads every new picture
  const sizesHere = new Set(goneHere.map(([, rec]) => rec.remote.size));
  for (const [k, l] of fresh(local, remote)) {
    if (sizesHere.has(l.seen.size)) {
      let b: Buffer | undefined;
      try {
        b = notes.bytesOf(l.path);
      } catch (e) {
        inUse.unless(e, 'TOO_BIG'); // the act loop says so
      }
      if (b) {
        if (!isImage(k)) {
          c.read.set(k, b);
        }
        newHere.push({ path: k, hash: notes.sha(b) });
      }
    }
  }
  for (const m of pairMoves(
    'local',
    goneHere.map(([k, rec]) => ({ path: k, hash: rec.hash })),
    newHere,
  )) {
    const r = remote.get(m.from) as Side;
    const l = local.get(m.to) as Side;
    try {
      await dav.move(cfg, r.path, l.path, false);
    } catch (e) {
      if (REFUSED.includes(inUse.unless(e, 'EXISTS', ...REFUSED))) {
        // the new name refused: both names left as they are, the record too, tried again next pass
        out.skipped.push({ path: l.path, why: 'FAILED' });
        leaveOut(c, m.from);
        leaveOut(c, m.to);
      }
      continue;
    }
    recordMove(c, m, r.path, l.path, { local: l.seen, remote: r.seen }); // the old local name is gone: the server's
  }

  // moved on the server: notes.move here. A fetched note not paired is downloaded as new from these bytes
  const goneThere = gone(remote, local, (rec) => rec.local);
  const sizes = new Set(goneThere.map(([, rec]) => rec.remote.size));
  const newThere: Hashed[] = [];
  for (const [k, r] of fresh(remote, local)) {
    if (sizes.has(r.seen.size)) {
      let got: Got;
      try {
        got = await dav.get(cfg, r.path);
      } catch (e) {
        inUse.unless(e, 'TOO_BIG'); // the act loop says so
        continue;
      }
      if (!isImage(k)) {
        c.fetched.set(k, got);
      }
      newThere.push({ path: k, hash: notes.sha(got.data) });
    }
  }
  for (const m of pairMoves(
    'remote',
    goneThere.map(([k, rec]) => ({ path: k, hash: rec.hash })),
    newThere,
  )) {
    const l = local.get(m.from) as Side;
    const r = remote.get(m.to) as Side;
    try {
      tell(out, notes.move(l.path, r.path));
    } catch (e) {
      if (localFail(out, e)) {
        // the new name not writable here: both names left as they are, the record too, tried again next pass
        out.skipped.push({ path: l.path, why: 'FAILED' });
        leaveOut(c, m.from);
        leaveOut(c, m.to);
      } else {
        inUse.unless(e, 'GONE', 'TAKEN');
      }
      continue; // GONE, TAKEN: changed here since the listing, the next pass decides
    }
    c.fetched.delete(m.to);
    // a link or rename keeps the file's time: one edited since the listing shows as changed next pass
    recordMove(c, m, l.path, r.path, { local: l.seen, remote: r.seen });
  }
}

/** folders: one on a side only is made on the other, once; one known (state.dirs) and gone from a side is not made
 * again. Sync never deletes a folder */
async function syncDirs(c: Ctx, localDirs: string[], remoteDirs: string[]) {
  const { cfg, notes, state, out } = c;
  const dirsHere = new Map(localDirs.filter((d) => !d.startsWith('.trash/') && !tooDeep(d)).map((d) => [nfc(d), d]));
  const dirsThere = new Map(remoteDirs.map((d) => [nfc(d), d]));
  const known = new Set(state.dirs);
  const refused: string[] = []; // folders the server refused to make: what is in them is left out this pass
  for (const d of [...new Set([...dirsHere.keys(), ...dirsThere.keys()])].sort()) {
    const here = dirsHere.get(d);
    const there = dirsThere.get(d);
    if (refused.some((f) => d.startsWith(`${f}/`))) {
      continue;
    }
    if (here && there) {
      known.add(d);
    } else if (!known.has(d) && here) {
      try {
        await dav.mkcol(cfg, here);
      } catch (e) {
        if (REFUSED.includes(inUse.unless(e, 'EXISTS', ...REFUSED))) {
          out.skipped.push({ path: here, why: 'FAILED' }); // not known: tried again next pass
          refused.push(d);
          for (const k of [...c.local.keys(), ...c.remote.keys()].filter((x) => x.startsWith(`${d}/`))) {
            leaveOut(c, k);
          }
          continue;
        }
      }
      known.add(d); // a file of that name there: not tried again
    } else if (!known.has(d) && there) {
      try {
        tell(out, notes.mkdir(there));
        known.add(d);
      } catch (e) {
        if (!localFail(out, e)) {
          throw e;
        }
      } // a name refused here, a file of that name, no right: left out, its notes skipped as each fails
    }
  }
  state.dirs = [...known].filter((d) => dirsHere.has(d) || dirsThere.has(d)).sort();
}

/** into the server's .trash/ (flat, emptied by hand), under a free name there: `a.md`, `a 2.md`, `a 3.md`, then
 * `a <random>.md`, so a trash full of one name never sticks the sync. Only while the server's note is the one the
 * pass saw: an edit since wins, and the next pass downloads it. false: left */
async function trashRemote(cfg: DavCfg, r: Side): Promise<boolean> {
  if (!same(await seenAt(cfg, r.path), r.seen)) {
    return false;
  }
  for (const n of ['', ' 2', ' 3', ` ${randomBytes(4).toString('hex')}`]) {
    try {
      await dav.move(cfg, r.path, `.trash/${inUse.tailed(posix.basename(r.path), n)}`, false);
      return true;
    } catch (e) {
      inUse.unless(e, 'EXISTS');
    }
  }
  return false; // a random name taken: the next pass draws another
}

const TRASH_MAX = 10;

/** one pass both ways. Throws a DavFail word, NO_NOTES, NOTES_PARTIAL, FOLDER_CHANGED, SERVER_FAILS (3 notes in a row
 * refused), or WOULD_TRASH (with count) when it would trash more than upTo notes and pictures and over 10, or 3 or more
 * and over a quarter of a side, or of its notes alone; then it saves nothing more. What it threw carries diffs: the
 * local changes made before it, for the window. flush: given the local changes so far every SAVE_EVERY acts, so the
 * window is not stale through a long pass */
export async function pass(cfg: DavCfg, upTo = 0, flush?: (d: NotesDiff[]) => void): Promise<PassOut> {
  const out: PassOut = { up: 0, down: 0, copies: [], skipped: [], diffs: [], historyFails: 0, first: false };
  try {
    return await passInto(out, cfg, upTo, flush);
  } catch (e) {
    throw Object.assign(e as Error, { diffs: out.diffs });
  }
}

/** list both sides, follow moves, plan with the trash guard, make folders, then act on each note */
async function passInto(
  out: PassOut,
  cfg: DavCfg,
  upTo: number,
  flush: ((d: NotesDiff[]) => void) | undefined,
): Promise<PassOut> {
  const folder = inUse.folderNow();
  if (!folder) {
    throw new Error('NO_NOTES');
  }
  const notes = boundTo(folder);
  const state = load(folder, cfg.url);
  out.first = !!state.first;
  const listed = notes.syncList();
  if (!listed) {
    throw new Error('NO_NOTES');
  }
  const remoteList = await remoteNotes(cfg);
  const c: Ctx = {
    cfg,
    notes,
    state,
    out,
    local: new Map(),
    remote: new Map(),
    left: new Set(),
    read: new Map(),
    fetched: new Map(),
  };
  const { local, remote, left } = c;

  const add = (m: Map<string, Side>, p: string, seen: Seen) => {
    const k = nfc(p);
    if (m.has(k)) {
      out.skipped.push({ path: p, why: 'TWIN' });
    } else if (tooDeep(p)) {
      left.add(k); // the server's are never listed: its record stays
    } else if (seen.size > inUse.maxOf(p)) {
      if (!left.has(k)) {
        out.skipped.push({ path: p, why: 'TOO_BIG' }); // once, though big on both sides
      }
      left.add(k);
    } else {
      m.set(k, { path: p, seen });
    }
  };
  for (const [p, seen] of listed.notes) {
    add(local, p, seen);
  }
  for (const e of remoteList.notes) {
    if (notes.noteOk(e.path)) {
      add(remote, e.path, { mtime: e.mtime, size: e.size });
    } else {
      out.skipped.push({ path: e.path, why: 'BAD_PATH' }); // never written elsewhere, never recorded
    }
  }
  for (const k of left) {
    leaveOut(c, k);
  }

  // a local note touched but not changed (same bytes) is only re-recorded; its bytes are kept for an upload
  for (const [k, l] of local) {
    const rec = state.notes[k];
    if (rec && !same(rec.local, l.seen)) {
      let b: Buffer | undefined;
      try {
        b = notes.bytesOf(l.path);
      } catch (e) {
        inUse.unless(e, 'TOO_BIG'); // grown past its cap since the listing
        out.skipped.push({ path: l.path, why: 'TOO_BIG' });
        leaveOut(c, k);
        continue;
      }
      if (b && notes.sha(b) === rec.hash) {
        rec.local = l.seen;
      } else if (b && !isImage(k)) {
        c.read.set(k, b);
      }
    }
  }

  // the pass cut (the network gone, a disk full): what it did is recorded first, or the next pass takes its own uploads
  // for someone else's changes: copies that are no clash, deleted notes back
  const cut = (e: unknown, write: () => void) => {
    if (inUse.folderNow() === folder) {
      try {
        write();
      } catch {} // the disk refused: the pass's own failure is the one said
    }
    return e;
  };
  try {
    await followMoves(c);
  } catch (e) {
    throw cut(e, () => writeJson(stateFile(), state));
  }

  // refused last time goes last, the longest ago first; the rest notes first, so none waits for pictures
  const bad = new Set(state.failed);
  const rank = new Map(state.failed.map((k, i) => [k, i])); // not indexOf per compare: thousands failed stay fast
  const plan = [...new Set([...local.keys(), ...remote.keys(), ...Object.keys(state.notes)])]
    .filter((k) => !left.has(k))
    .map((k) => [k, decide(state.notes[k], local.get(k)?.seen, remote.get(k)?.seen)] as const)
    .sort(([a], [b]) => (rank.get(a) ?? -1) - (rank.get(b) ?? -1) || Number(isImage(a)) - Number(isImage(b)));
  const inPlan = new Set(plan.map(([k]) => k));
  const save = () => {
    state.failed = [...bad].filter((k) => inPlan.has(k)); // in the order they failed: each refusal goes to the back
    writeJson(stateFile(), state);
  };
  // the trash guard: a pass that would trash many notes (a server emptied, a folder unmounted) trashes none
  // the notes are counted alone too: many pictures beside them never make most of them a small part
  const gone = (act: Act) => plan.filter(([, a]) => a === act).map(([k]) => k);
  const L = gone('trashLocal');
  const R = gone('trashRemote');
  const many = (n: number, of: number) => n > TRASH_MAX || (n >= 3 && n > of / 4);
  const noteCount = (ks: Iterable<string>) => [...ks].filter((k) => !isImage(k)).length;
  const over = (ks: string[], side: Map<string, Side>) =>
    many(ks.length, side.size) || many(noteCount(ks), noteCount(side.keys()));
  const count = L.length + R.length;
  if (count > upTo && (over(L, local) || over(R, remote))) {
    throw Object.assign(new Error('WOULD_TRASH'), { count });
  }

  try {
    await syncDirs(c, listed.dirs, remoteList.dirs);
  } catch (e) {
    throw cut(e, save); // the moves before it stay recorded
  }

  let acts = 0;
  let failsInRow = 0;
  for (const [k, act] of plan) {
    const l = local.get(k);
    const r = remote.get(k);
    if (isImage(k) && !['none', 'forget', 'trashLocal'].includes(act)) {
      save(); // a picture on its way can take minutes: a quit in it keeps what was done
    }
    try {
      if (act === 'trashRemote' && r) {
        if (await trashRemote(cfg, r)) {
          delete state.notes[k];
        }
      } else if (act === 'trashLocal' && l) {
        const cur = notes.bytesOf(l.path);
        if (!cur || notes.sha(cur) !== state.notes[k].hash) {
          continue; // gone or edited since the listing: the next pass forgets or uploads it
        }
        try {
          const d = notes.trash(l.path);
          tell(out, d);
          delete state.notes[k];
          const [f] = d.files; // none for a picture, which has no versions
          if (f) {
            hist(c, () => notes.moved(l.path, f.path)); // its versions go with it, as with dude's own trash
          }
        } catch (e) {
          inUse.unless(e, 'GONE');
        } // gone since the look: the next pass forgets it
      } else if (act === 'forget') {
        delete state.notes[k];
      } else if (act === 'upload' && l) {
        out.up += (await upload(c, k, l, r)) ? 1 : 0;
      } else if (act === 'download' && r) {
        await download(c, k, l, r);
      } else if (act === 'compare' && l && r) {
        await compare(c, k, l, r);
      } else {
        bad.delete(k); // nothing to act on any more: it need not wait for a retry
        continue;
      }
      failsInRow = 0;
      bad.delete(k);
    } catch (e) {
      // grown past its cap since the listing, on either side, or refused by the server or the disk here: this pass
      // leaves it
      const w = (e as Error).message; // not said(): an fs error's code is localFail's, a word here is main's or dav's
      const here = localFail(out, e);
      if (w !== 'TOO_BIG' && !here && !ONE_NOTE.includes(w)) {
        // it goes last in the next pass: a big picture that cuts each pass never holds up the rest
        bad.delete(k);
        bad.add(k);
        throw cut(e, save);
      }
      const p = (l ?? r)?.path ?? k;
      const why = w === 'TOO_BIG' ? 'TOO_BIG' : 'FAILED';
      if (!out.skipped.some((x) => x.path === p)) {
        out.skipped.push({ path: p, why });
      }
      if (why === 'FAILED') {
        bad.delete(k);
        bad.add(k); // to the back: the latest refusal goes last
        if (!here && ++failsInRow >= FAILS_IN_ROW) {
          save(); // only what went through: a failed note's record never moves
          throw Object.assign(new Error('SERVER_FAILS'), {
            method: (e as { method?: string }).method,
            skipped: out.skipped.map((x) => x.path),
          });
        }
      }
    }
    if (++acts % SAVE_EVERY === 0) {
      save();
      if (flush && inUse.folderNow() === folder) {
        flush(out.diffs.splice(0));
      }
    }
  }
  delete state.first;
  save();
  if (inUse.folderNow() !== folder) {
    throw new Error('FOLDER_CHANGED'); // switched after the last write here: its changes are not the window's folder's
  }
  return out;
}
