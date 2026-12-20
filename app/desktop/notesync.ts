// Notes sync with a WebDAV server (copyparty), docs/superpowers/specs/2026-12-20-notes-sync-design.md: decide() and
// pairMoves() are pure; pass() lists both sides, acts on each note and keeps the state file.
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
export type State = { folder: string; url: string; device: string; notes: Record<string, Synced>; dirs: string[] };
// compare: same bytes, record; else a clash.
export type Act = 'none' | 'upload' | 'download' | 'compare' | 'trashRemote' | 'trashLocal' | 'forget';
export type Move = { side: 'local' | 'remote'; from: string; to: string }; // side: where the move happened

const changed = (was: Seen, now: Seen) => was.mtime !== now.mtime || was.size !== now.size;

/** The spec's table: what was recorded at the last sync, and what each side looks like now. */
export function decide(s: Synced | undefined, local: Seen | undefined, remote: Seen | undefined): Act {
  if (!s) {
    return local && remote ? 'compare' : local ? 'upload' : remote ? 'download' : 'none';
  }
  const l = local && changed(s.local, local);
  const r = remote && changed(s.remote, remote);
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
  const byPath = (a: Hashed, b: Hashed) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  const left = [...gone].sort(byPath);
  const free = [...fresh].sort(byPath);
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

// ---------- a pass ----------

// BAD_PATH: a name refused here; TWIN: a second name with the same NFC form; TOO_BIG: over 5 MB on either side
export type Skip = 'BAD_PATH' | 'TWIN' | 'TOO_BIG';
export type PassOut = {
  up: number;
  down: number;
  copies: string[]; // the notes that clashed
  skipped: { path: string; why: Skip }[]; // left alone on both sides this pass
  diffs: NotesDiff[]; // the local changes, for the window (the watcher never sees sync's writes)
  historyFails: number; // versions not kept: the sync went on
};

const BIG = 5 << 20;
const SAVE_EVERY = 50;
const sec = (ms: number) => Math.floor(ms / 1000) * 1000;
const same = (a: Seen | undefined, b: Seen | undefined) => a?.mtime === b?.mtime && a?.size === b?.size;

let dataDir = '';
export function setDataDir(dir: string) {
  dataDir = dir;
}
const stateFile = () => path.join(dataDir, 'notes-sync.json');

/** the state for this folder and server; another pair starts fresh, keeping the device id (temp names stay put) */
function load(folder: string, url: string): State {
  let s: Partial<State> = {};
  try {
    s = JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
  } catch {}
  const device = /^[0-9a-f]{8}$/.test(String(s.device)) ? (s.device as string) : randomBytes(4).toString('hex');
  if (s.folder !== folder || s.url !== url || !s.notes || typeof s.notes !== 'object') {
    return { folder, url, device, notes: {}, dirs: [] };
  }
  // a damaged row (a hand edit) is dropped, as if never recorded
  const seen = (x: Seen | undefined) => typeof x?.mtime === 'number' && typeof x.size === 'number';
  const rows = Object.entries(s.notes).filter(
    ([, r]) => seen(r?.local) && seen(r?.remote) && typeof r.hash === 'string',
  );
  return { folder, url, device, notes: Object.fromEntries(rows), dirs: Array.isArray(s.dirs) ? s.dirs : [] };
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

/** every note and folder on the server (dav.list leaves out dot-named ones, as walk() does), one PROPFIND per folder;
 * any failure throws, so a part listing never looks like deletes */
async function remoteNotes(cfg: DavCfg): Promise<{ notes: dav.Entry[]; dirs: string[] }> {
  const out: dav.Entry[] = [];
  const todo = [''];
  const dirs: string[] = [];
  for (let d = todo.shift(); d !== undefined; d = todo.shift()) {
    for (const e of await dav.list(cfg, d, 1)) {
      if (e.dir) {
        todo.push(e.path);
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

/** one pass both ways. Throws a DavFail word, NO_NOTES, NOTES_PARTIAL, FOLDER_CHANGED, or WOULD_TRASH (with count)
 * when trashOk is false and it would trash over 10 notes, or 3 or more and over a quarter of a side; then it saves
 * nothing more. What it threw carries diffs: the local changes made before it, for the window */
export async function pass(cfg: DavCfg, trashOk = false): Promise<PassOut> {
  const out: PassOut = { up: 0, down: 0, copies: [], skipped: [], diffs: [], historyFails: 0 };
  try {
    return await passInto(out, cfg, trashOk);
  } catch (e) {
    throw Object.assign(e as Error, { diffs: out.diffs });
  }
}

async function passInto(out: PassOut, cfg: DavCfg, trashOk: boolean): Promise<PassOut> {
  const folder = inUse.folderNow();
  if (!folder) {
    throw new Error('NO_NOTES');
  }
  const notes = boundTo(folder);
  const state = load(folder, cfg.url);
  const listed = notes.syncList();
  if (!listed) {
    throw new Error('NO_NOTES');
  }
  const remoteList = await remoteNotes(cfg);
  const nfc = (p: string) => p.normalize('NFC');

  // both sides keyed by NFC, each keeping its own name
  const local = new Map<string, Side>();
  const remote = new Map<string, Side>();
  const big = new Set<string>(); // keys over 5 MB on either side: left out on both
  const add = (m: Map<string, Side>, p: string, seen: Seen) => {
    const k = nfc(p);
    if (m.has(k)) {
      out.skipped.push({ path: p, why: 'TWIN' });
    } else if (seen.size > BIG) {
      out.skipped.push({ path: p, why: 'TOO_BIG' });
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
    const ck = copy.normalize('NFC');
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
    const [made, now] = m.side === 'local' ? [remote, seen.remote] : [local, seen.local];
    state.notes[k] = { ...seen, hash: state.notes[m.from].hash };
    delete state.notes[m.from];
    made.delete(m.from);
    made.set(k, { path: to, seen: now });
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
      if ((e as Error).message !== 'EXISTS') {
        throw e;
      }
      continue;
    }
    recordMove(m, r.path, l.path, { local: l.seen, remote: r.seen }); // the old local name is gone: the server's
  }

  // moved on the server: notes.move here. A fetched note not paired is downloaded as new from these bytes
  const fetched = new Map<string, { data: Buffer; mtime: number }>();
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
      if (!['GONE', 'TAKEN'].includes((e as Error).message)) {
        throw e;
      }
      continue; // changed here since the listing: the next pass decides
    }
    fetched.delete(m.to);
    // a link or rename keeps the file's time: one edited since the listing shows as changed next pass
    recordMove(m, l.path, r.path, { local: l.seen, remote: r.seen });
  }

  // the trash guard: a pass that would trash many notes (a server emptied, a folder unmounted) trashes none
  const plan = [...new Set([...local.keys(), ...remote.keys(), ...Object.keys(state.notes)])]
    .filter((k) => !big.has(k))
    .map((k) => [k, decide(state.notes[k], local.get(k)?.seen, remote.get(k)?.seen)] as const);
  const L = plan.filter(([, a]) => a === 'trashLocal').length;
  const R = plan.filter(([, a]) => a === 'trashRemote').length;
  const over = (n: number, of: number) => n > TRASH_MAX || (n >= 3 && n > of / 4);
  if (!trashOk && (over(L, local.size) || over(R, remote.size))) {
    throw Object.assign(new Error('WOULD_TRASH'), { count: L + R });
  }

  // folders: one on a side only is made on the other, once; one known (state.dirs) and gone from a side is not made
  // again. Sync never deletes a folder
  const dirsHere = new Map(listed.dirs.filter((d) => !d.startsWith('.trash/')).map((d) => [nfc(d), d]));
  const dirsThere = new Map(remoteList.dirs.map((d) => [nfc(d), d]));
  const known = new Set(state.dirs);
  for (const d of [...new Set([...dirsHere.keys(), ...dirsThere.keys()])].sort()) {
    const here = dirsHere.get(d);
    const there = dirsThere.get(d);
    if (here && there) {
      known.add(d);
    } else if (!known.has(d) && here) {
      try {
        await dav.mkcol(cfg, here);
      } catch (e) {
        if ((e as Error).message !== 'EXISTS') {
          throw e;
        }
      }
      known.add(d); // a file of that name there: not tried again
    } else if (!known.has(d) && there) {
      try {
        out.diffs.push(notes.mkdir(there));
        known.add(d);
      } catch (e) {
        if (!['BAD_PATH', 'EEXIST', 'ENOTDIR'].includes(inUse.said(e))) {
          throw e;
        }
      } // a name refused here, or a file of that name: left out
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
  for (const [k, act] of plan) {
    const l = local.get(k);
    const r = remote.get(k);
    try {
      if (act === 'trashRemote' && r) {
        if (await trashRemote(r)) {
          delete state.notes[k];
        }
      } else if (act === 'trashLocal' && l) {
        const now = notes.bytesOf(l.path);
        if (!now || notes.sha(now) !== state.notes[k].hash) {
          continue; // gone or edited since the listing: the next pass forgets or uploads it
        }
        try {
          out.diffs.push(notes.trash(l.path));
          delete state.notes[k];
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
        continue;
      }
    } catch (e) {
      tooBig(e); // grown past 5 MB since the listing, on either side: this pass leaves it
      out.skipped.push({ path: (l ?? r)?.path ?? k, why: 'TOO_BIG' });
    }
    if (++acts % SAVE_EVERY === 0) {
      writeJson(stateFile(), state);
    }
  }
  writeJson(stateFile(), state);
  return out;
}
