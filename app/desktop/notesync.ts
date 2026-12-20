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
import * as notes from './notes.ts';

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

export type PassOut = {
  up: number;
  down: number;
  copies: string[]; // the notes that clashed
  skipped: string[]; // names refused here, or a second name with the same NFC form, or over 5 MB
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
  return s.folder === folder && s.url === url && s.notes && typeof s.notes === 'object'
    ? { folder, url, device, notes: s.notes, dirs: Array.isArray(s.dirs) ? s.dirs : [] }
    : { folder, url, device, notes: {}, dirs: [] };
}

/** every note on the server, one PROPFIND per folder; any failure throws, so a part listing never looks like deletes */
async function remoteNotes(cfg: DavCfg): Promise<dav.Entry[]> {
  const out: dav.Entry[] = [];
  const todo = [''];
  for (let d = todo.shift(); d !== undefined; d = todo.shift()) {
    for (const e of await dav.list(cfg, d, 1)) {
      if (e.dir) {
        todo.push(e.path);
      } else if (e.path.endsWith('.md')) {
        out.push(e);
      }
    }
  }
  return out;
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

/** one pass both ways. Throws a DavFail word, NO_NOTES or FOLDER_CHANGED, and then saves nothing more */
export async function pass(cfg: DavCfg): Promise<PassOut> {
  const out: PassOut = { up: 0, down: 0, copies: [], skipped: [], diffs: [], historyFails: 0 };
  const folder = notes.folderNow();
  if (!folder) {
    throw new Error('NO_NOTES');
  }
  const state = load(folder, cfg.url);
  const listed = notes.syncList();
  if (!listed) {
    throw new Error('NO_NOTES');
  }
  const remoteList = await remoteNotes(cfg);

  // both sides keyed by NFC, each keeping its own name
  const local = new Map<string, Side>();
  const remote = new Map<string, Side>();
  const add = (m: Map<string, Side>, p: string, seen: Seen) => {
    const k = p.normalize('NFC');
    if (m.has(k) || seen.size > BIG) {
      out.skipped.push(p);
    } else {
      m.set(k, { path: p, seen });
    }
  };
  for (const [p, seen] of listed.notes) {
    add(local, p, seen);
  }
  for (const e of remoteList) {
    if (notes.noteOk(e.path)) {
      add(remote, e.path, { mtime: e.mtime, size: e.size });
    } else {
      out.skipped.push(e.path); // never written elsewhere, never recorded
    }
  }

  const keep = (p: string, data: Buffer) => {
    try {
      history.keep(p, data);
    } catch {
      out.historyFails++; // a version not kept never stops the sync
    }
  };
  const writable = () => {
    if (notes.folderNow() !== folder) {
      throw new Error('FOLDER_CHANGED');
    }
  };

  // a local note touched but not changed (same bytes) is only re-recorded; its bytes are kept for an upload
  const read = new Map<string, Buffer>();
  for (const [k, l] of local) {
    const rec = state.notes[k];
    if (rec && !same(rec.local, l.seen)) {
      const b = notes.bytesOf(l.path);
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
    writable();
    let copy = `${l.path.slice(0, -3)} (other copy).md`;
    const had = notes.bytesOf(copy);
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
      const st = fs.statSync(path.join(folder, copy));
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
    const got = await dav.get(cfg, r.path);
    writable();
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
    const st = fs.statSync(path.join(folder, lp));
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

  let acts = 0;
  for (const k of new Set([...local.keys(), ...remote.keys()])) {
    const l = local.get(k);
    const r = remote.get(k);
    const act = decide(state.notes[k], l?.seen, r?.seen);
    // deletes and moves come with the trash (Task 6): trashRemote, trashLocal and forget wait till then
    if (act === 'upload' && l) {
      out.up += (await upload(k, l, r)) ? 1 : 0;
    } else if (act === 'download' && r) {
      await download(k, l, r);
    } else if (act === 'compare' && l && r) {
      await compare(k, l, r);
    } else {
      continue;
    }
    if (++acts % SAVE_EVERY === 0) {
      writeJson(stateFile(), state);
    }
  }
  writeJson(stateFile(), state);
  return out;
}
