// The local search index of the signed-in account: starts and stops the indexer, answers searches
// from it, and keeps it in step with what dude does. Tested by local.test.ts.
import fs from 'node:fs';
import type { Action, IndexStatus, Person, Thread } from '../web/api.ts';
import { roles } from './imap.ts';
import { type Indexer, startIndexer, today } from './indexer.ts';
import { cachedRoles } from './lists.ts';
import type { Acct } from './oauth.ts';
import { dbFile, SearchDb } from './searchdb.ts';
import { groupAcross } from './threads.ts';

let dir = '';
const open = new Map<string, { db: SearchDb; ix: Indexer }>();

export const setDir = (d: string) => {
  dir = d;
};
const offFlag = (email: string) => dbFile(dir, email).replace(/\.db$/, '.off');
const isOn = (email: string) => !fs.existsSync(offFlag(email));
// what the index downloaded today: rebuild and off/on carry it over the wipe, so Gmail's day budget holds
const spent = (email: string, add = 0) => open.get(email)?.db.spent(today(), add) ?? 0;

export function start(acct: Acct, log: (l: string) => void): void {
  if (!isOn(acct.email) || open.has(acct.email)) {
    return;
  }
  try {
    const db = new SearchDb(dbFile(dir, acct.email));
    open.set(acct.email, { db, ix: startIndexer(acct, db, log) });
  } catch (e) {
    log(`index start: ${(e as Error).message}`);
  }
}

// The indexer is stopped (no write after that) before the connection closes and the files go.
// The off flag stays: off is the user's say, also after a logout.
export async function stop(email: string, wipe = false): Promise<void> {
  const o = open.get(email);
  open.delete(email);
  if (o) {
    await o.ix.stop();
    o.db.close();
  }
  if (wipe) {
    const f = dbFile(dir, email);
    for (const p of [f, `${f}-wal`, `${f}-shm`]) {
      fs.rmSync(p, { force: true });
    }
  }
}

// The index's answer, or null when it is the server's: no index, a word only the server knows, a db error.
async function ask(acct: Acct, q: string, exact?: boolean) {
  const o = open.get(acct.email);
  if (!o) {
    return null;
  }
  const r = cachedRoles(acct) ?? (await roles(acct));
  try {
    const { rows, unknown } = o.db.query(q, { gmail: acct.provider === 'google', roles: r, exact });
    return unknown ? null : { rows, r };
  } catch {
    return null; // a closed, locked or broken file
  }
}

/** the index's hits, or the server's where the index can't answer; partial: the index's, while it still fills (the
 * window asks the server for the rest: searchServer). exact: a `from:<address>` is that one address (the side pane's) */
export async function search(
  acct: Acct,
  q: string,
  server: () => Promise<Thread[]>,
  exact?: boolean,
): Promise<{ threads: Thread[]; partial: boolean }> {
  const a = await ask(acct, q, exact);
  if (!a) {
    return { threads: await server(), partial: false };
  }
  const { rows, r } = a;
  const order = ['inbox', 'x', 'done', 'sent', 'drafts', 'spam', 'trash']; // 'x': own folders, rank 1
  const rank = (f: string) => {
    const i = order.findIndex((k) => k !== 'x' && r[k] === f);
    return i < 0 ? 1 : i;
  };
  const threads = groupAcross(rows, rank)
    .slice(0, 300)
    .map((t) => (t.folder === r.drafts ? { ...t, draft: true } : t));
  return { threads, partial: !open.get(acct.email)?.ix.progress().done };
}

export function poke(email: string, folder: string): void {
  open.get(email)?.ix.poke(folder);
}

// `moved`: what mail.act gave back; a mail the server did not move stays in the index.
export function afterAct(acct: Acct, t: Thread, action: Action, moved: Thread): void {
  const db = open.get(acct.email)?.db;
  if (!db || !t.uids) {
    return;
  }
  const flag = {
    star: { starred: true },
    unstar: { starred: false },
    read: { unread: false },
    unread: { unread: true },
  }[action as 'star'];
  if (flag) {
    db.flags(t.folder, t.uids, flag);
  } else if (['done', 'undone', 'trash', 'spam', 'move'].includes(action) && moved.folder !== t.folder) {
    db.drop(t.folder, t.uids);
  }
  poke(acct.email, t.folder);
  if (moved.folder !== t.folder) {
    poke(acct.email, moved.folder);
  }
}

export function status(email: string): IndexStatus {
  const o = open.get(email),
    on = isOn(email);
  if (!o) {
    return { on, mails: 0, bytes: 0, pct: 0, done: false };
  }
  const p = o.ix.progress();
  return { on, mails: p.mails, bytes: o.db.stats().bytes, pct: Math.round(p.pct * 100), done: p.done };
}

// what the day downloaded; a db that cannot say counts as none, so rebuild and off still work
const spentOr0 = (email: string) => {
  try {
    return spent(email);
  } catch {
    return 0;
  }
};

export async function rebuild(acct: Acct, log: (l: string) => void): Promise<void> {
  if (!isOn(acct.email)) {
    return;
  }
  const n = spentOr0(acct.email);
  await stop(acct.email, true);
  start(acct, log);
  spent(acct.email, n);
}

export async function setOn(acct: Acct, on: boolean, log: (l: string) => void): Promise<void> {
  if (on === isOn(acct.email)) {
    if (on) {
      start(acct, log);
    }
    return;
  }
  if (on) {
    const [day, n] = fs.readFileSync(offFlag(acct.email), 'utf8').split(' ');
    fs.rmSync(offFlag(acct.email));
    start(acct, log);
    spent(acct.email, day === today() ? Number(n) : 0);
  } else {
    const n = spentOr0(acct.email);
    await stop(acct.email, true);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(offFlag(acct.email), `${today()} ${n}`, { mode: 0o600 });
  }
}

export function people(email: string, q: string): Person[] {
  return open.get(email)?.db.people(q) ?? [];
}
