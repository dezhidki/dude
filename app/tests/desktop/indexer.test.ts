// Run: node tests/desktop/indexer.test.ts (no network: a fake IMAP server with bodyParts, UIDVALIDITY and throttling)
import assert from 'node:assert';
import type { Acct } from '../../desktop/oauth.ts';
import { fakeModules } from './fake-modules.ts';

const DAY = 864e5,
  NOW = Date.now();
const mk = (uid: number) => ({
  uid,
  flags: new Set(seen.has(uid) ? ['\\Seen'] : []),
  labels: new Set(labelsOf.get(uid) ?? []),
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
const seen = new Set<number>(),
  labelsOf = new Map<number, string[]>(),
  boxes: Record<string, number[]> = { INBOX: [3, 1, 2, 5, 4], Archive: [], '[Gmail]/All Mail': [1, 2, 3] },
  fetchOpts: unknown[] = [];
let modseq = 10n,
  changed: number[] = [],
  validity = 1n,
  fetches = 0,
  throwOnce = false,
  listed = ['INBOX', 'Archive'],
  selectFails = '',
  connects = 0,
  gate: Promise<void> | null = null,
  closeGate = () => {};
const bodies = (uid: number) => Buffer.from(`hello number ${uid}\r\n\r\nOn Mon, Maya wrote:\r\n> quoted words`);

class FakeImap {
  declare box: string;
  declare mailbox: { uidValidity: bigint; exists: number; highestModseq?: bigint };
  usable = true;
  on() {}
  async connect() {
    connects++;
    await gate;
  }
  close() {
    closeGate();
  }
  async logout() {}
  async list() {
    return listed.map((path) => ({ path, flags: new Set(), specialUse: path.includes('All') ? '\\All' : undefined }));
  }
  async mailboxCreate() {}
  async getMailboxLock(box: string) {
    this.box = box;
    if (box === selectFails) {
      throw new Error('select went wrong');
    }
    this.mailbox = {
      uidValidity: validity,
      exists: (boxes[box] || []).length,
      highestModseq: box.includes('All') ? modseq : undefined,
    };
    return { release() {} };
  }
  async search() {
    return [...(boxes[this.box] || [])];
  }
  async *fetch(range: string, q: { bodyParts?: { key: string }[] }, opts?: { changedSince?: bigint }) {
    fetches++;
    if (opts?.changedSince) {
      fetchOpts.push(opts);
      for (const uid of changed) {
        yield mk(uid);
      }
      return;
    }
    if (throwOnce) {
      throwOnce = false;
      throw Object.assign(new Error('Command failed'), { responseStatus: 'NO', responseText: '[THROTTLED] slow down' });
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
const mkRow = () => ({
  uid: 1,
  key: 'k',
  messageId: '<1@x>',
  chain: [],
  subject: 's',
  from: { name: 'a', address: 'a@b.c' },
  to: [],
  date: 1,
  unread: false,
  starred: false,
  list: false,
  snippet: '',
  atts: [],
  size: 1,
  labels: [],
});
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
assert.deepStrictEqual(drops, [[1, 2, 3, 4, 5], undefined, undefined]);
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
assert.ok(!waits.includes(10e3));
assert.strictEqual(db2.stats().mails, 5);
assert.ok(logs.some((l) => l.includes('THROTTLED')));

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

// a poke does not cut a throttle backoff short
const db4 = new SearchDb(':memory:');
throwOnce = true;
connects = 0;
let release = () => {};
const sleep4 = (ms: number) =>
  ms === 60e3
    ? new Promise<void>((r) => {
        release = r;
      })
    : sleep();
ix = startIndexer(acct, db4, log, { ...o, sleep: sleep4 });
await until(() => connects === 1 && fetches > 0 && !throwOnce);
for (let i = 0; i < 20; i++) {
  await sleep();
}
ix.poke();
for (let i = 0; i < 20; i++) {
  await sleep();
}
assert.strictEqual(connects, 1);
assert.strictEqual(db4.stats().mails, 0);
release();
await until(() => ix.progress().done);
assert.strictEqual(connects, 2);
await ix.stop();

// a folder that fails is logged and skipped, the others fill
const db5 = new SearchDb(':memory:');
selectFails = 'Archive';
ix = startIndexer(acct, db5, log, o);
await until(() => db5.stats().mails === 5);
await ix.stop();
assert.ok(logs.some((l) => l.startsWith('index Archive error select went wrong')));
selectFails = '';

// a folder gone from the server loses its rows and state
const db6 = new SearchDb(':memory:');
db6.put([{ ...mkRow(), folder: 'Old', text: 'x' }]);
db6.setState({ folder: 'Old', validity: '1', low: 1, high: 1, modseq: null, done: true, total: 1 });
ix = startIndexer(acct, db6, log, o);
await until(() => ix.progress().done);
await ix.stop();
assert.deepStrictEqual(db6.uids('Old'), []);
assert.ok(!db6.folders().includes('Old'));

// keeping in step (Exchange style, no CONDSTORE): poke runs a pass
const db7 = new SearchDb(':memory:');
const d7: (number[] | undefined)[] = [];
const drop7 = db7.drop.bind(db7);
db7.drop = (f, u) => {
  d7.push(u);
  drop7(f, u);
};
ix = startIndexer(acct, db7, log, o);
await until(() => ix.progress().done);
const unread = (u: number) => db7.query('', { gmail: false, roles: {} }).rows.find((r) => r.uid === u)?.unread;
boxes.INBOX.push(6);
ix.poke();
await until(() => db7.uids('INBOX').includes(6));
assert.strictEqual(db7.state('INBOX')?.high, 6);
boxes.INBOX = boxes.INBOX.filter((u) => u !== 1);
ix.poke('INBOX');
await until(() => !db7.uids('INBOX').includes(1));
assert.ok(d7.every((u) => !u || u.length <= 500));
assert.strictEqual(unread(2), true);
seen.add(2);
ix.poke();
await until(() => unread(2) === false);
await ix.stop();

// a gone folder-sized drop stays chunked
const db8 = new SearchDb(':memory:');
const many = Array.from({ length: 1200 }, (_, i) => i + 1);
db8.put(many.map((uid) => ({ ...mkRow(), uid, key: `k${uid}`, folder: 'INBOX', text: 'x' })));
db8.setState({ folder: 'INBOX', validity: '2', low: 1, high: 1200, modseq: null, done: true, total: 1200 });
const d8: (number[] | undefined)[] = [];
const drop8 = db8.drop.bind(db8);
db8.drop = (f, u) => {
  d8.push(u);
  drop8(f, u);
};
ix = startIndexer(acct, db8, log, o);
await until(() => ix.progress().done);
ix.poke();
await until(() => db8.uids('INBOX').length === 5);
await ix.stop();
assert.deepStrictEqual(
  d8.map((u) => u?.length),
  [500, 500, 195],
);

// a poke that arrives during a running batch is remembered
const db9 = new SearchDb(':memory:');
let first = true,
  poked = () => {};
const fetch9 = (FakeImap.prototype as { fetch: unknown }).fetch as FakeImap['fetch'];
(FakeImap.prototype as { fetch: unknown }).fetch = async function* (
  this: FakeImap,
  ...a: Parameters<FakeImap['fetch']>
) {
  if (first) {
    first = false;
    boxes.INBOX.push(7); // arrives after the fill's list, with a poke while the batch runs
    poked();
  }
  yield* fetch9.apply(this, a);
};
ix = startIndexer(acct, db9, log, { ...o, batch: 5 });
poked = () => ix.poke();
await until(() => db9.uids('INBOX').includes(7));
(FakeImap.prototype as { fetch: unknown }).fetch = fetch9;
await ix.stop();

// a bad folder is retried on the scheduled pass
const db10 = new SearchDb(':memory:');
selectFails = 'Archive';
boxes.Archive = [1];
const real = Date.now;
ix = startIndexer(acct, db10, log, o);
await until(() => logs.some((l) => l.startsWith('index Archive error')) && db10.stats().mails >= 5);
selectFails = '';
Date.now = () => real() + 16 * 60e3;
await until(() => db10.uids('Archive').length === 1);
Date.now = real;
await ix.stop();
boxes.Archive = [];

// Gmail: done = \Inbox label off the All Mail copy. changedSince flags + labels pass
const gacct = { email: 'me@gmail.com', provider: 'google' } as Acct;
listed = ['INBOX', '[Gmail]/All Mail'];
labelsOf.set(1, ['\\Inbox']);
labelsOf.set(2, ['\\Inbox', '\\Important']);
const gdb = new SearchDb(':memory:');
const inbox = () =>
  gdb
    .query('in:inbox', { gmail: true, roles: { all: '[Gmail]/All Mail' } })
    .rows.map((r) => r.uid)
    .sort();
ix = startIndexer(gacct, gdb, log, o);
await until(() => ix.progress().done);
assert.deepStrictEqual(inbox(), [1, 2]);
assert.strictEqual(gdb.state('[Gmail]/All Mail')?.modseq, '10');
labelsOf.set(1, []);
changed = [1];
modseq = 12n;
ix.poke('INBOX'); // Gmail inbox pokes land on All Mail
await until(() => inbox().length === 1);
assert.deepStrictEqual(inbox(), [2]);
assert.strictEqual((fetchOpts.at(-1) as { changedSince: bigint }).changedSince, 10n);
await until(() => gdb.state('[Gmail]/All Mail')?.modseq === '12');
await ix.stop();

// stop() never hangs: during a pending connect, and right after start or poke (real timers)
const quick = (x: { stop(): Promise<void> }) =>
  Promise.race([x.stop(), new Promise((_, no) => setTimeout(() => no(new Error('stop hung')), 1000))]);
gate = new Promise<void>((r) => {
  closeGate = r;
});
connects = 0;
ix = startIndexer(acct, new SearchDb(':memory:'), log);
await until(() => connects === 1);
await quick(ix);
gate = null;
ix = startIndexer(acct, new SearchDb(':memory:'), log);
await quick(ix);
ix = startIndexer(acct, new SearchDb(':memory:'), log);
ix.poke();
await quick(ix);
console.log('ok');
