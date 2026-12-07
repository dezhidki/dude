// Run: node tests/desktop/local.test.ts (a fake mail.ts whose connection never opens; rows go straight into the db)
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Acct } from '../../desktop/oauth.ts';
import type { Thread } from '../../web/api.ts';
import { fakeModules } from './fake-modules.ts';

const g = globalThis as { cached?: unknown; offline?: boolean };
fakeModules({
  './mail.ts': `
    export const cachedRoles = () => globalThis.cached;
    export const roles = async () => { if (globalThis.offline) throw new Error('offline'); return { inbox: 'INBOX', done: 'Archive', sent: 'Sent', spam: 'Junk', trash: 'Trash' }; };
    export const imapClient = async () => { throw new Error('offline'); };
    export const mailFolders = async () => ['INBOX', 'Archive'];
    export const itemOf = () => ({});`,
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

// off or not started: the server answers
assert.deepEqual(await local.search(acct, 'pelican', server), []);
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
const found = await local.search(acct, 'pelican', server);
assert.equal(found.length, 1);
assert.equal(found[0]?.folder, 'INBOX');
assert.equal(asked, 1);

// offline: cached roles answer and the connection is not needed
g.offline = true;
await assert.rejects(local.search(acct, 'pelican', server), /offline/); // nothing cached: roles asked
g.cached = { inbox: 'INBOX', done: 'Archive' };
assert.equal((await local.search(acct, 'pelican', server)).length, 1);
g.offline = false;

// an unknown word goes to the server
await local.search(acct, 'category:social', server);
assert.equal(asked, 2);

// dude's own actions
const t = found[0] as Thread;
local.afterAct(acct, t, 'read', t);
assert.equal((await local.search(acct, 'pelican', server))[0]?.unread, false);
local.afterAct(acct, t, 'done', t); // server did not move it: stays
assert.equal(local.status(acct.email).mails, 2);
local.afterAct(acct, t, 'move', { ...t, folder: 'Archive' });
assert.deepEqual(await local.search(acct, 'pelican', server), []);
assert.equal(asked, 2);
assert.equal(local.status(acct.email).mails, 1);

// sign-in again: the indexer restarts with the new account, rows stay
await new Promise((r) => setTimeout(r, 20));
await local.stop(acct.email);
local.start(acct, log);
assert.equal(local.status(acct.email).mails, 1);

// on while on keeps the index
await local.setOn(acct, true, log);
assert.equal(local.status(acct.email).mails, 1);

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
assert.equal(asked, 3);

// on again
await local.setOn(acct, true, log);
assert.equal(local.status(acct.email).on, true);
assert.equal(fs.existsSync(file), true);
await new Promise((r) => setTimeout(r, 20)); // indexer.ts: a stop before its first nap is not woken
await local.stop(acct.email);
fs.rmSync(dir, { recursive: true });
console.log('local ok');
