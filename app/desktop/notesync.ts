// Notes sync with a WebDAV server (copyparty). This part is pure: what to do with a note, and which paths moved.
import { posix } from 'node:path';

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
