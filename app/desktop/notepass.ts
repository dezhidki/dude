// One notes sync pass with a WebDAV server (copyparty), docs/superpowers/specs/2026-12-20-notes-sync-design.md:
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
  failed?: string[]; // notes the server refused last pass: they go last in the next, so good ones sync first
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

type Hashed = { path: string; hash: string };

/** Pairs each gone path with a fresh one of the same hash: same basename first, then path order. Each path pairs once. */
export function pairMoves(side: Move['side'], gone: Hashed[], fresh: Hashed[]): Move[] {
  const left = [...gone].sort(inUse.byPath);
  const free = [...fresh].sort(inUse.byPath);
  const moves: Move[] = [];
  for (const sameName of [true, false]) {
    for (let i = 0; i < left.length; i++) {
      const g = left[i];
      const j = free.findIndex(
        (f) => f.hash === g.hash && (!sameName || posix.basename(f.path) === posix.basename(g.path)),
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
// only its case changed; TOO_BIG: over 5 MB on either side; FAILED: the server refused it this pass (a 5xx, an odd
// answer), or the disk here did (no right, a name too long)
export type Skip = 'BAD_PATH' | 'TWIN' | 'TOO_BIG' | 'FAILED';
export type PassOut = {
  up: number;
  down: number;
  copies: string[]; // the notes that clashed
  skipped: { path: string; why: Skip }[]; // left alone on both sides this pass
  diffs: NotesDiff[]; // the local changes not yet flushed, for the window (the watcher never sees sync's writes)
  historyFails: number; // versions not kept: the sync went on
  first: boolean; // the first pass of this folder and server to end
};

const BIG = 5 << 20;
const SAVE_EVERY = 50;
const DEPTH = 32; // folder levels synced: a symlink loop on the server ends here
const tooDeep = (p: string) => p.split('/').length > DEPTH;
// a server failure on one note: it is skipped this pass, the others go on. FAILS_IN_ROW of them in a row (a full disk
// that still lists) end the pass as SERVER_FAILS
const ONE_NOTE = ['SERVER', 'BAD_ANSWER', 'EXISTS', 'NOT_FOUND'];
// a local write or read refused for one note (no right, a name too long, a folder or file in its way): that note is
// skipped as FAILED, the others go on, never counted as the server's. A whole disk failing (full, gone) ends the pass
const WHOLE_DISK = ['ENOSPC', 'EDQUOT', 'EIO', 'EROFS', 'EMFILE', 'ENFILE'];
const localFail = (e: unknown) => {
  const code = (e as NodeJS.ErrnoException).code;
  return (e as Error).message === 'BAD_PATH' || (typeof code === 'string' && !WHOLE_DISK.includes(code));
};
const FAILS_IN_ROW = 3;
// the server refused a name (a rename's MOVE, a folder's MKCOL): that one is skipped this pass, nothing recorded
const REFUSED = ['SERVER', 'BAD_ANSWER'];
const sec = (ms: number) => Math.floor(ms / 1000) * 1000;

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
    return { folder, url, device, notes: {}, dirs: [], first: true };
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
    create: at(inUse.create),
    put: at(inUse.put),
    move: at(inUse.move),
    trash: at(inUse.trash),
    mkdir: at(inUse.mkdir),
    stat: at((rel: string) => fs.statSync(path.join(folder, rel))),
    keep: at(history.keep),
    moved: at(history.moved),
  };
}

/** every note and folder on the server (dav.list leaves out dot-named ones, as walk() does), one PROPFIND per folder,
 * DEPTH levels down; any failure throws, so a part listing never looks like deletes */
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
      } else if (e.path.endsWith('.md')) {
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
    if ((e as Error).message === 'NOT_FOUND') {
      return undefined;
    }
    throw e;
  }
}

type Side = { path: string; seen: Seen };

const TRASH_MAX = 10;

/** one pass both ways. Throws a DavFail word, NO_NOTES, NOTES_PARTIAL, FOLDER_CHANGED, SERVER_FAILS (3 notes in a row
 * refused), or WOULD_TRASH (with count)
 * when it would trash more than upTo notes and over 10, or 3 or more and over a quarter of a side; then it saves
 * nothing more. What it threw carries diffs: the local changes made before it, for the window */
/** flush: given the local changes so far every SAVE_EVERY acts, so the window is not stale through a long pass */
export async function pass(cfg: DavCfg, upTo = 0, flush?: (d: NotesDiff[]) => void): Promise<PassOut> {
  const out: PassOut = { up: 0, down: 0, copies: [], skipped: [], diffs: [], historyFails: 0, first: false };
  try {
    return await passInto(out, cfg, upTo, flush);
  } catch (e) {
    throw Object.assign(e as Error, { diffs: out.diffs });
  }
}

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

  // both sides keyed by NFC, each keeping its own name
  const local = new Map<string, Side>();
  const remote = new Map<string, Side>();
  const big = new Set<string>(); // keys over 5 MB on either side, too deep, or refused a name: left out on both
  const add = (m: Map<string, Side>, p: string, seen: Seen) => {
    const k = nfc(p);
    if (m.has(k)) {
      out.skipped.push({ path: p, why: 'TWIN' });
    } else if (tooDeep(p)) {
      big.add(k); // the server's are never listed: its record stays
    } else if (seen.size > BIG) {
      if (!big.has(k)) {
        out.skipped.push({ path: p, why: 'TOO_BIG' }); // once, though big on both sides
      }
      big.add(k);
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
  /** a note too big to sync is left out on both sides, so it never looks gone on one, and its record stays */
  const leaveOut = (k: string) => {
    big.add(k);
    local.delete(k);
    remote.delete(k);
  };
  for (const k of big) {
    leaveOut(k);
  }

  const hist = (f: () => void) => {
    try {
      f();
    } catch (e) {
      if ((e as Error).message === 'FOLDER_CHANGED') {
        throw e;
      }
      out.historyFails++; // a version not kept never stops the sync
    }
  };
  const keep = (p: string, data: Buffer) => hist(() => notes.keep(p, data));
  const tooBig = (e: unknown) => {
    if ((e as Error).message !== 'TOO_BIG') {
      throw e;
    }
  };

  const fetched = new Map<string, { data: Buffer; mtime: number }>(); // server notes got while pairing moves
  // a local note touched but not changed (same bytes) is only re-recorded; its bytes are kept for an upload
  const read = new Map<string, Buffer>();
  for (const [k, l] of local) {
    const rec = state.notes[k];
    if (rec && !same(rec.local, l.seen)) {
      let b: Buffer | undefined;
      try {
        b = notes.bytesOf(l.path);
      } catch (e) {
        tooBig(e); // grown past 5 MB since the listing
        out.skipped.push({ path: l.path, why: 'TOO_BIG' });
        leaveOut(k);
        continue;
      }
      if (b && notes.sha(b) === rec.hash) {
        rec.local = l.seen;
      } else if (b) {
        read.set(k, b);
      }
    }
  }

  const tempOf = (k: string) => `.dude-${state.device}${notes.sha(Buffer.from(k)).slice(0, 16)}.tmp`;

  /** to a temp name, checked, then MOVEd onto the note; false: left for the next pass */
  const upload = async (k: string, l: Side, r: Side | undefined): Promise<boolean> => {
    const data = read.get(k) ?? notes.bytesOf(l.path);
    if (!data) {
      return false;
    }
    const to = r?.path ?? l.path;
    const dir = posix.dirname(to) === '.' ? '' : posix.dirname(to);
    const name = tempOf(k);
    const tmp = dir ? `${dir}/${name}` : name;
    const remoteSeen = { mtime: sec(l.seen.mtime), size: data.length };
    await dav.putTemp(cfg, dir, name, data, l.seen.mtime);
    // the temp as listed, not the PUT's reply: a renamed copy or a cut upload shows here on any server
    const ok =
      same(await seenAt(cfg, tmp), remoteSeen) &&
      // ponytail: the gap between this look and the MOVE; closes when the server honours If-Match on MOVE
      same(await seenAt(cfg, to), r?.seen);
    if (ok) {
      try {
        await dav.move(cfg, tmp, to, !!r);
        state.notes[k] = { local: l.seen, remote: remoteSeen, hash: notes.sha(data) };
        keep(l.path, data);
        return true;
      } catch (e) {
        if ((e as Error).message !== 'EXISTS') {
          throw e;
        }
      }
    }
    try {
      await dav.dropTemp(cfg, tmp);
    } catch (e) {
      if ((e as Error).message !== 'NOT_FOUND') {
        throw e;
      }
    }
    return false;
  };

  /** the server's text kept beside the local note, then both uploaded: the local text over the server's name, the copy
   * as a new note. One left (a check failed) waits for the next pass: the -1 record makes it an upload */
  const clash = async (k: string, l: Side, r: Side, data: Buffer) => {
    let copy = `${l.path.slice(0, -3)} (other copy).md`;
    let had: Buffer | undefined;
    try {
      had = notes.bytesOf(copy);
    } catch (e) {
      tooBig(e); // a big file there is not this copy: create picks a free numbered name
    }
    // a pass cut after the copy was made finds it there: not made twice
    if (!had?.equals(data)) {
      const d = notes.create(copy, data);
      out.diffs.push(d);
      copy = d.files[0].path;
      keep(copy, data);
    }
    state.notes[k] = { local: { mtime: -1, size: -1 }, remote: r.seen, hash: notes.sha(data) };
    out.copies.push(l.path);
    out.up += (await upload(k, l, r)) ? 1 : 0;
    const ck = nfc(copy);
    if (!local.has(ck) && !remote.has(ck)) {
      const st = notes.stat(copy);
      out.up += (await upload(ck, { path: copy, seen: { mtime: st.mtimeMs, size: st.size } }, undefined)) ? 1 : 0;
    }
  };

  /** the server's text over the local note, only while the local one is what the pass saw */
  const download = async (k: string, l: Side | undefined, r: Side) => {
    const rec = state.notes[k];
    const old = l && notes.bytesOf(l.path);
    if (l && (!old || !rec || notes.sha(old) !== rec.hash)) {
      return; // changed since the listing: the next pass decides
    }
    const got = fetched.get(k) ?? (await dav.get(cfg, r.path));
    const lp = l?.path ?? r.path;
    if (old) {
      keep(lp, old); // before it is written over
    }
    let d: NotesDiff | null;
    try {
      d = notes.put(lp, got.data, l ? (rec as Synced).hash : null, got.mtime);
    } catch (e) {
      if ((e as Error).message !== 'READ_ONLY') {
        throw e;
      }
      if (!l) {
        return; // a read-only note made since the listing: the next pass compares
      }
      await clash(k, l, r, got.data);
      return;
    }
    if (!d) {
      // a disk that ignores case has the twin's file under this name: never written, said every pass
      if (!l && [...remote.keys()].some((o) => o !== k && o.toLowerCase() === k.toLowerCase())) {
        out.skipped.push({ path: r.path, why: 'TWIN' });
      }
      return;
    }
    keep(lp, got.data);
    out.diffs.push(d);
    const st = notes.stat(lp);
    state.notes[k] = { local: { mtime: st.mtimeMs, size: st.size }, remote: r.seen, hash: notes.sha(got.data) };
    out.down++;
  };

  /** both sides there and changed: same bytes are recorded, else a clash */
  const compare = async (k: string, l: Side, r: Side) => {
    const mine = read.get(k) ?? notes.bytesOf(l.path);
    if (!mine) {
      return;
    }
    const got = await dav.get(cfg, r.path);
    if (notes.sha(mine) === notes.sha(got.data)) {
      state.notes[k] = { local: l.seen, remote: r.seen, hash: notes.sha(mine) };
      return;
    }
    await clash(k, l, r, got.data);
  };

  /** a move on one side, made by sync on the other: the record and that side's listing follow it, and so do the
   * note's versions, kept under the old name (was) and the new (to: the local name, the same on both sides) */
  const recordMove = (m: Move, was: string, to: string, seen: { local: Seen; remote: Seen }) => {
    const k = nfc(to);
    const [made, there] = m.side === 'local' ? [remote, seen.remote] : [local, seen.local];
    state.notes[k] = { ...seen, hash: state.notes[m.from].hash };
    delete state.notes[m.from];
    made.delete(m.from);
    made.set(k, { path: to, seen: there });
    hist(() => notes.moved(was, to));
  };
  /** recorded notes missing from m whose copy in other is still the recorded one (was: its Seen in the record) */
  const gone = (m: Map<string, Side>, other: Map<string, Side>, was: (rec: Synced) => Seen) =>
    Object.entries(state.notes).filter(([k, rec]) => !big.has(k) && !m.has(k) && same(was(rec), other.get(k)?.seen));
  const fresh = (m: Map<string, Side>, other: Map<string, Side>) =>
    [...m].filter(([k]) => !state.notes[k] && !other.has(k));

  // moved locally: a MOVE on the server (its mtime kept), so the server sees a rename. EXISTS: a delete plus a new note
  const goneHere = gone(local, remote, (rec) => rec.remote);
  const newHere: Hashed[] = [];
  if (goneHere.length) {
    for (const [k, l] of fresh(local, remote)) {
      let b: Buffer | undefined;
      try {
        b = notes.bytesOf(l.path);
      } catch (e) {
        tooBig(e); // the act loop says so
      }
      if (b) {
        read.set(k, b);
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
      const w = (e as Error).message;
      if (REFUSED.includes(w)) {
        // the new name refused: both names left as they are, the record too, tried again next pass
        out.skipped.push({ path: l.path, why: 'FAILED' });
        leaveOut(m.from);
        leaveOut(m.to);
      } else if (w !== 'EXISTS') {
        throw e;
      }
      continue;
    }
    recordMove(m, r.path, l.path, { local: l.seen, remote: r.seen }); // the old local name is gone: the server's
  }

  // moved on the server: notes.move here. A fetched note not paired is downloaded as new from these bytes
  const goneThere = gone(remote, local, (rec) => rec.local);
  const sizes = new Set(goneThere.map(([, rec]) => rec.remote.size));
  const newThere: Hashed[] = [];
  for (const [k, r] of fresh(remote, local)) {
    if (sizes.has(r.seen.size)) {
      let got: { data: Buffer; mtime: number };
      try {
        got = await dav.get(cfg, r.path);
      } catch (e) {
        tooBig(e); // the act loop says so
        continue;
      }
      fetched.set(k, got);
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
      out.diffs.push(notes.move(l.path, r.path));
    } catch (e) {
      if (localFail(e)) {
        // the new name not writable here: both names left as they are, the record too, tried again next pass
        out.skipped.push({ path: l.path, why: 'FAILED' });
        leaveOut(m.from);
        leaveOut(m.to);
      } else if (!['GONE', 'TAKEN'].includes((e as Error).message)) {
        throw e;
      }
      continue; // GONE, TAKEN: changed here since the listing, the next pass decides
    }
    fetched.delete(m.to);
    // a link or rename keeps the file's time: one edited since the listing shows as changed next pass
    recordMove(m, l.path, r.path, { local: l.seen, remote: r.seen });
  }

  // the trash guard: a pass that would trash many notes (a server emptied, a folder unmounted) trashes none
  const bad = new Set(state.failed);
  const order = new Map((state.failed ?? []).map((k, i) => [k, i])); // refused last time goes last, the longest ago first
  const plan = [...new Set([...local.keys(), ...remote.keys(), ...Object.keys(state.notes)])]
    .filter((k) => !big.has(k))
    .map((k) => [k, decide(state.notes[k], local.get(k)?.seen, remote.get(k)?.seen)] as const)
    .sort(([a], [b]) => (order.get(a) ?? -1) - (order.get(b) ?? -1));
  const inPlan = new Set(plan.map(([k]) => k));
  const save = () => {
    state.failed = [...bad].filter((k) => inPlan.has(k)); // in the order they failed: each refusal goes to the back
    writeJson(stateFile(), state);
  };
  const L = plan.filter(([, a]) => a === 'trashLocal').length;
  const R = plan.filter(([, a]) => a === 'trashRemote').length;
  const over = (n: number, of: number) => n > TRASH_MAX || (n >= 3 && n > of / 4);
  if (L + R > upTo && (over(L, local.size) || over(R, remote.size))) {
    throw Object.assign(new Error('WOULD_TRASH'), { count: L + R });
  }

  // folders: one on a side only is made on the other, once; one known (state.dirs) and gone from a side is not made
  // again. Sync never deletes a folder
  const dirsHere = new Map(listed.dirs.filter((d) => !d.startsWith('.trash/') && !tooDeep(d)).map((d) => [nfc(d), d]));
  const dirsThere = new Map(remoteList.dirs.map((d) => [nfc(d), d]));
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
        const w = (e as Error).message;
        if (REFUSED.includes(w)) {
          out.skipped.push({ path: here, why: 'FAILED' }); // not known: tried again next pass
          refused.push(d);
          for (const k of [...local.keys(), ...remote.keys()].filter((x) => x.startsWith(`${d}/`))) {
            leaveOut(k);
          }
          continue;
        }
        if (w !== 'EXISTS') {
          throw e;
        }
      }
      known.add(d); // a file of that name there: not tried again
    } else if (!known.has(d) && there) {
      try {
        out.diffs.push(notes.mkdir(there));
        known.add(d);
      } catch (e) {
        if (!localFail(e)) {
          throw e;
        }
      } // a name refused here, a file of that name, no right: left out, its notes skipped as each fails
    }
  }
  state.dirs = [...known].filter((d) => dirsHere.has(d) || dirsThere.has(d)).sort();

  /** into the server's .trash/ (flat, emptied by hand), under a free name there: `a.md`, `a 2.md`, `a 3.md`, then
   * `a <random>.md`, so a trash full of one name never sticks the sync. Only while the server's note is the one the
   * pass saw: an edit since wins, and the next pass downloads it. false: left */
  const trashRemote = async (r: Side): Promise<boolean> => {
    if (!same(await seenAt(cfg, r.path), r.seen)) {
      return false;
    }
    const stem = posix.basename(r.path).slice(0, -3);
    for (const n of ['', ' 2', ' 3', ` ${randomBytes(4).toString('hex')}`]) {
      try {
        await dav.move(cfg, r.path, `.trash/${stem}${n}.md`, false);
        return true;
      } catch (e) {
        if ((e as Error).message !== 'EXISTS') {
          throw e;
        }
      }
    }
    return false; // a random name taken: the next pass draws another
  };

  let acts = 0;
  let failsInRow = 0;
  for (const [k, act] of plan) {
    const l = local.get(k);
    const r = remote.get(k);
    try {
      if (act === 'trashRemote' && r) {
        if (await trashRemote(r)) {
          delete state.notes[k];
        }
      } else if (act === 'trashLocal' && l) {
        const cur = notes.bytesOf(l.path);
        if (!cur || notes.sha(cur) !== state.notes[k].hash) {
          continue; // gone or edited since the listing: the next pass forgets or uploads it
        }
        try {
          const d = notes.trash(l.path);
          out.diffs.push(d);
          delete state.notes[k];
          hist(() => notes.moved(l.path, d.files[0].path)); // its versions go with it, as with dude's own trash
        } catch (e) {
          if ((e as Error).message !== 'GONE') {
            throw e;
          }
        } // gone since the look: the next pass forgets it
      } else if (act === 'forget') {
        delete state.notes[k];
      } else if (act === 'upload' && l) {
        out.up += (await upload(k, l, r)) ? 1 : 0;
      } else if (act === 'download' && r) {
        await download(k, l, r);
      } else if (act === 'compare' && l && r) {
        await compare(k, l, r);
      } else {
        bad.delete(k); // nothing to act on any more: it need not wait for a retry
        continue;
      }
      failsInRow = 0;
      bad.delete(k);
    } catch (e) {
      // grown past 5 MB since the listing, on either side, or refused by the server or the disk here: this pass
      // leaves it
      const w = (e as Error).message;
      const here = localFail(e);
      if (w !== 'TOO_BIG' && !ONE_NOTE.includes(w) && !here) {
        throw e;
      }
      const p = (l ?? r)?.path ?? k;
      if (!out.skipped.some((x) => x.path === p)) {
        out.skipped.push({ path: p, why: w === 'TOO_BIG' ? 'TOO_BIG' : 'FAILED' });
      }
      if (w !== 'TOO_BIG') {
        bad.delete(k);
        bad.add(k);
      }
      if (w !== 'TOO_BIG' && !here && ++failsInRow >= FAILS_IN_ROW) {
        save(); // only what went through: a failed note's record never moves
        throw Object.assign(new Error('SERVER_FAILS'), {
          method: (e as { method?: string }).method,
          skipped: out.skipped.map((x) => x.path),
        });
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
