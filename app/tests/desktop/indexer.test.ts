// Run: node tests/desktop/indexer.test.ts (no network: a fake IMAP server with bodyParts, UIDVALIDITY and throttling)
import assert from 'node:assert';
import type { Acct } from '../../desktop/oauth.ts';
import { fakeModules } from './fake-modules.ts';

const DAY = 864e5,
  NOW = Date.now();
const mk = (uid: number) => ({
  uid,
  flags: new Set<string>(),
  envelope: {
    messageId: `<${uid}@x>`,
    subject: `Mail ${uid}`,
    date: new Date(NOW - (10 - uid) * DAY),
    from: [{ name: 'Maya', address: 'maya@example.edu' }],
    to: [],
  },
  headers: Buffer.from(''),
  bodyStructure: { type: 'text/plain', part: '1' },
  size: 100,
});
let validity = 1n,
  fetches = 0,
  throwOnce = false;
const bodies = (uid: number) => Buffer.from(`hello number ${uid}\r\n\r\nOn Mon, Maya wrote:\r\n> quoted words`);

class FakeImap {
  declare box: string;
  declare mailbox: { uidValidity: bigint; exists: number };
  usable = true;
  on() {}
  async connect() {}
  close() {}
  async logout() {}
  async list() {
    return [{ path: 'INBOX', flags: new Set() }];
  }
  async mailboxCreate() {}
  async getMailboxLock(box: string) {
    this.box = box;
    this.mailbox = { uidValidity: validity, exists: box === 'INBOX' ? 5 : 0 };
    return { release() {} };
  }
  async search() {
    return this.box === 'INBOX' ? [3, 1, 2, 5, 4] : [];
  }
  async *fetch(range: string, q: { bodyParts?: { key: string }[] }) {
    fetches++;
    if (throwOnce) {
      throwOnce = false;
      throw new Error('NO [THROTTLED] slow down');
    }
    for (const uid of range.split(',').map(Number)) {
      yield q.bodyParts ? { uid, bodyParts: new Map([['1', bodies(uid)]]) } : mk(uid);
    }
  }
}
(globalThis as { FakeImap?: typeof FakeImap }).FakeImap = FakeImap;
fakeModules({
  imapflow: 'export const ImapFlow = globalThis.FakeImap;',
  nodemailer: 'export default {};',
  'nodemailer/lib/mail-composer/index.js': 'export default class {}',
  './oauth.ts':
    "export const PROVIDERS = { microsoft: { imap: {}, smtp: {} }, google: { imap: {}, smtp: {} } }; export const freshToken = async () => 't';",
});

const { startIndexer } = await import('../../desktop/indexer.ts');
const { SearchDb } = await import('../../desktop/searchdb.ts');
const acct = { email: 'me@example.edu', provider: 'microsoft' } as Acct;
const logs: string[] = [],
  log = (l: string) => logs.push(l),
  sleep = () => new Promise<void>((r) => setImmediate(r)),
  until = async (f: () => boolean) => {
    for (let i = 0; i < 2000 && !f(); i++) {
      await sleep();
    }
    assert.ok(f(), 'timed out');
  };

const db = new SearchDb(':memory:');
const puts: number[][] = [];
const put = db.put.bind(db);
db.put = (rows) => {
  puts.push(rows.map((r) => r.uid));
  put(rows);
};
const drops: (number[] | undefined)[] = [];
const drop = db.drop.bind(db);
db.drop = (f, u) => {
  drops.push(u);
  drop(f, u);
};
const o = { batch: 2, paceMs: 0, sleep };

// first fill: newest first, text from the part, quote dropped
let ix = startIndexer(acct, db, log, o);
await until(() => ix.progress().done);
assert.deepStrictEqual(puts[0], [4, 5]);
assert.deepStrictEqual(puts.flat(), [4, 5, 2, 3, 1]);
assert.strictEqual(db.stats().mails, 5);
assert.deepStrictEqual(ix.progress(), { mails: 5, pct: 1, done: true });
assert.deepStrictEqual(db.state('INBOX')?.low, 1);
assert.deepStrictEqual(db.state('INBOX')?.high, 5);
assert.ok(logs[0].startsWith('index INBOX +2 '), logs[0]);
assert.ok(db.spent(new Date().toISOString().slice(0, 10)) >= 5 * 1024);
await ix.stop();

// restart: nothing refetched
const n = fetches;
ix = startIndexer(acct, db, log, o);
await until(() => ix.progress().done);
await ix.stop();
assert.strictEqual(fetches, n);

// UIDVALIDITY change: dropped in chunks, filled again
validity = 2n;
puts.length = 0;
drops.length = 0;
ix = startIndexer(acct, db, log, o);
await until(() => ix.progress().done && puts.length === 3);
await ix.stop();
assert.deepStrictEqual(puts.flat(), [4, 5, 2, 3, 1]);
assert.deepStrictEqual(drops[0], [1, 2, 3, 4, 5]);
assert.strictEqual(drops[5], undefined);
assert.strictEqual(db.state('INBOX')?.validity, '2');

// a throttled fetch is retried
const db2 = new SearchDb(':memory:');
throwOnce = true;
const waits: number[] = [];
ix = startIndexer(acct, db2, log, {
  ...o,
  sleep: (ms) => {
    waits.push(ms);
    return sleep();
  },
});
await until(() => ix.progress().done);
assert.ok(waits.includes(60e3));
assert.strictEqual(db2.stats().mails, 5);

// stop() resolves and nothing is written after it
await ix.stop();
const db3 = new SearchDb(':memory:');
let count = 0;
const put3 = db3.put.bind(db3);
db3.put = (r) => {
  count++;
  put3(r);
};
ix = startIndexer(acct, db3, log, { batch: 1, paceMs: 0, sleep });
await until(() => count > 0);
await ix.stop();
const after = count;
await sleep();
await sleep();
assert.strictEqual(count, after);
console.log('ok');
