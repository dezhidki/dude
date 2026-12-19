// Run: node tests/desktop/local.test.ts (fake mail files whose connection never opens; rows go straight into the db)
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Acct } from '../../desktop/oauth.ts';
import type { Thread } from '../../web/api.ts';
import { fakeModules } from './fake-modules.ts';

const g = globalThis as { cached?: unknown; offline?: boolean; gate?: Promise<void> };
fakeModules({
  './imap.ts': `
    export const roles = async () => { await globalThis.gate; if (globalThis.offline) throw new Error('offline'); return { inbox: 'INBOX', done: 'Archive', sent: 'Sent', spam: 'Junk', trash: 'Trash' }; };
    export const imapClient = async () => { throw new Error('offline'); };
    export const ownFolders = () => [];
    export const roleMap = () => ({});`,
  './lists.ts': `
    export const cachedRoles = () => globalThis.cached;
    export const itemOf = () => ({});
    export const HEADERS = [];`,
});
const local = await import('../../desktop/local.ts');
const { SearchDb, dbFile } = await import('../../desktop/searchdb.ts');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dude-local-'));
local.setDir(dir);
const acct = { email: 'Me@x.com', provider: 'microsoft' } as Acct;
const file = dbFile(dir, acct.email);
const row = (uid: number, folder: string, subject: string, text: string) => ({
  uid,
  key: `<${folder}${uid}@x>`,
  messageId: `<${folder}${uid}@x>`,
  chain: [],
  subject,
  from: { name: 'Maya', address: 'maya@example.edu' },
  to: [],
  date: 1e12 + uid,
  unread: true,
  starred: false,
  list: false,
  snippet: '',
  atts: [],
  size: 10,
  folder,
  labels: [],
  text,
});
const server = async () => {
  asked++;
  return [] as Thread[];
};
let asked = 0;
const log = () => {};

// off or not started: the server answers, once, and its answer is whole
assert.deepEqual(await local.search(acct, 'pelican', server), { threads: [], partial: false });
assert.equal(asked, 1);
assert.equal(local.status(acct.email).mails, 0);

// rows are there first, then the index starts on the same file
const seed = new SearchDb(file);
seed.put([row(1, 'INBOX', 'Weekly', 'a pelican flew'), row(2, 'Archive', 'Other', 'nothing')]);
seed.close();
local.start(acct, log);
local.start(acct, log); // already running: no second one
assert.equal(local.status(acct.email).mails, 2);
assert.equal(local.status(acct.email).on, true);
const first = await local.search(acct, 'pelican', server),
  found = first.threads;
assert.equal(found.length, 1);
assert.equal(found[0]?.folder, 'INBOX');
assert.equal(asked, 1);

// offline: cached roles answer and the connection is not needed
g.offline = true;
await assert.rejects(local.search(acct, 'pelican', server), /offline/); // nothing cached: roles asked
g.cached = { inbox: 'INBOX', done: 'Archive' };
assert.equal((await local.search(acct, 'pelican', server)).threads.length, 1);
g.offline = false;

// a hit in Drafts says so (it opens to be written, from any list); one elsewhere does not
g.cached = { inbox: 'INBOX', drafts: 'Archive' };
assert.equal((await local.search(acct, 'nothing', server)).threads[0]?.draft, true);
assert.equal((await local.search(acct, 'pelican', server)).threads[0]?.draft, undefined);
g.cached = { inbox: 'INBOX', done: 'Archive' };

// an unknown word goes to the server: its answer is whole
assert.equal((await local.search(acct, 'category:social', server)).partial, false);
assert.equal(asked, 2);

// TQ8: while the index fills, the index's answer says it is partial (the window then asks the server for the rest), in
// the one query: the server isn't asked here, nor the index twice
assert.equal(first.partial, true);
const queries = { n: 0 },
  q0 = SearchDb.prototype.query;
SearchDb.prototype.query = function (...a) {
  queries.n++;
  return q0.apply(this, a);
};
assert.equal((await local.search(acct, 'pelican', server)).partial, true);
SearchDb.prototype.query = q0;
assert.equal(queries.n, 1);
assert.equal(asked, 2);

// dude's own actions
const t = found[0] as Thread;
local.afterAct(acct, t, 'read', t);
assert.equal((await local.search(acct, 'pelican', server)).threads[0]?.unread, false);
local.afterAct(acct, t, 'done', t); // server did not move it: stays
assert.equal(local.status(acct.email).mails, 2);
local.afterAct(acct, t, 'move', { ...t, folder: 'Archive' });
assert.deepEqual((await local.search(acct, 'pelican', server)).threads, []);
assert.equal(asked, 2);
assert.equal(local.status(acct.email).mails, 1);

// the file closes while a search waits for the folder roles: the server answers
g.cached = undefined;
let go = () => {};
g.gate = new Promise<void>((r) => {
  go = r;
});
const late = local.search(acct, 'pelican', server);
await local.stop(acct.email);
go();
await late;
assert.equal(asked, 3);
g.gate = undefined;
g.cached = { inbox: 'INBOX', done: 'Archive' };

// sign-in again: the indexer restarts with the new account, rows stay
await local.stop(acct.email);
local.start(acct, log);
assert.equal(local.status(acct.email).mails, 1);

// on while on keeps the index
await local.setOn(acct, true, log);
assert.equal(local.status(acct.email).mails, 1);

// rebuild and off/on keep what the day downloaded (Gmail's day budget)
const day = new Date().toISOString().slice(0, 10);
const spent = async (add = 0) => {
  await local.stop(acct.email);
  const d = new SearchDb(file);
  const n = d.spent(day, add);
  d.close();
  return n;
};
await spent(5e8);
local.start(acct, log);
await local.rebuild(acct, log);
assert.equal(local.status(acct.email).mails, 0);
assert.equal(await spent(), 5e8);
local.start(acct, log);
await local.setOn(acct, false, log);
await local.setOn(acct, true, log);
assert.equal(await spent(), 5e8);
local.start(acct, log);

// a db that cannot tell the day's spend does not block rebuild or off
const spentOf = SearchDb.prototype.spent;
SearchDb.prototype.spent = function (d: string, add?: number) {
  if (add === undefined) {
    throw new Error('broken db'); // reading fails; writing the number back works
  }
  return spentOf.call(this, d, add);
};
local.start(acct, log);
await local.rebuild(acct, log);
assert.equal(local.status(acct.email).mails, 0);
await local.setOn(acct, false, log);
assert.equal(local.status(acct.email).on, false);
SearchDb.prototype.spent = spentOf;
await local.setOn(acct, true, log);
local.start(acct, log);

// sign-out: the file and its siblings go, and nothing is left
await local.stop(acct.email, true);
assert.equal(fs.existsSync(file), false);
assert.equal(fs.existsSync(`${file}-wal`), false);
assert.equal(fs.existsSync(`${file}-shm`), false);
assert.equal(local.status(acct.email).mails, 0);

// off: a flag file, no db, and start does nothing
await local.setOn(acct, false, log);
assert.equal(local.status(acct.email).on, false);
assert.equal(fs.existsSync(file), false);
local.start(acct, log);
assert.equal(fs.existsSync(file), false);
await local.search(acct, 'pelican', server);
assert.equal(asked, 4);

// logout keeps off: the next sign-in does not fill again
await local.stop(acct.email, true);
local.start(acct, log);
assert.equal(local.status(acct.email).on, false);
assert.equal(fs.existsSync(file), false);

// on again
await local.setOn(acct, true, log);
assert.equal(local.status(acct.email).on, true);
assert.equal(fs.existsSync(file), true);
await local.stop(acct.email);
fs.rmSync(dir, { recursive: true });
console.log('local ok');
