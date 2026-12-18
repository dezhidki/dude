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
  fetchOpts: unknown[] = [],
  locks: string[] = [],
  searches: { all?: boolean; uid?: string }[] = [];
let lastFetchEnd = process.threadCpuUsage(); // this thread's CPU time at the end of the last flags fetch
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
    locks.push(box);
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
  async search(q: { all?: boolean; uid?: string }) {
    searches.push(q);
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
    if ((q as { flags?: boolean; envelope?: boolean }).flags && !(q as { envelope?: boolean }).envelope) {
      for (const uid of range.split(',').map(Number)) {
        yield { uid, flags: new Set(seen.has(uid) ? ['\\Seen'] : []), labels: new Set<string>() };
      }
      lastFetchEnd = process.threadCpuUsage();
      return;
    }
    for (const uid of range.split(',').map(Number)) {
      yield q.bodyParts ? { uid, bodyParts: new Map([['1', bodies(uid)]]) } : mk(uid);
    }
  }
}
(globalThis as { FakeImap?: typeof FakeImap }).FakeImap = FakeImap;
fakeModules({
  imapflow: 'export const ImapFlow = globalThis.FakeImap;',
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

// UIDVALIDITY change: the old numbering's rows, one the new numbering lacks too, are gone before the folder fills again
validity = 2n;
db.put([{ ...mkRow(), uid: 99, key: 'k99', folder: 'INBOX', text: 'x' }]);
puts.length = 0;
let atRefill: number[] | undefined;
const putV = db.put;
db.put = (rows) => {
  atRefill ??= db.uids('INBOX');
  putV(rows);
};
ix = startIndexer(acct, db, log, o);
await until(() => ix.progress().done && puts.length === 3).catch(() => {}); // a refill that never comes fails on the rows below
await ix.stop();
db.put = putV;
assert.deepStrictEqual(db.uids('INBOX'), [1, 2, 3, 4, 5]);
assert.deepStrictEqual(atRefill, []);
assert.deepStrictEqual(puts.flat(), [4, 5, 2, 3, 1]);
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
ix.poke('INBOX');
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
ix.poke('INBOX');
await until(() => db7.uids('INBOX').includes(6));
assert.strictEqual(db7.state('INBOX')?.high, 6);
boxes.INBOX = boxes.INBOX.filter((u) => u !== 1);
boxes.Archive = [1]; // done on the phone
ix.poke('INBOX');
await until(() => !db7.uids('INBOX').includes(1));
// AO8: so Done has it, and search finds it there now, not at Done's own pass up to 15 minutes on
await until(() => db7.uids('Archive').includes(1));
boxes.Archive = [];
assert.ok(d7.every((u) => !u || u.length <= 500));
assert.strictEqual(unread(2), true);
seen.add(2);
ix.poke('INBOX');
await until(() => unread(2) === false);
await ix.stop();

// a gone folder-sized drop stays chunked
const db8 = new SearchDb(':memory:');
const many = Array.from({ length: 1200 }, (_, i) => i + 1);
db8.put(many.map((uid) => ({ ...mkRow(), uid, key: `k${uid}`, folder: 'INBOX', text: 'x' })));
db8.setState({ folder: 'INBOX', validity: '2', low: 1, high: 1200, modseq: null, done: true, total: 1200 });
const d8: number[][] = [];
const drop8 = db8.drop.bind(db8);
db8.drop = (f, u) => {
  d8.push(u ?? db8.uids(f)); // a whole-folder drop takes every row still there
  drop8(f, u);
};
ix = startIndexer(acct, db8, log, o);
await until(() => ix.progress().done);
ix.poke('INBOX');
await until(() => db8.uids('INBOX').length === 5);
await ix.stop();
// the server's 5 stay and the 1,195 gone are dropped, none in a drop above 500 rows: one big drop would block main
assert.deepStrictEqual(
  db8.uids('INBOX'),
  [...boxes.INBOX].sort((a, b) => a - b),
);
assert.ok(
  d8.every((u) => u.length <= 500),
  String(d8.map((u) => u.length)),
);

// a UIDVALIDITY wipe of a big folder goes in drops of at most 500 rows too
const dbV = new SearchDb(':memory:');
dbV.put(many.map((uid) => ({ ...mkRow(), uid, key: `k${uid}`, folder: 'INBOX', text: 'x' })));
dbV.setState({ folder: 'INBOX', validity: '1', low: 1, high: 1200, modseq: null, done: true, total: 1200 });
const dV: number[] = [];
const dropV = dbV.drop.bind(dbV);
dbV.drop = (f, u) => {
  dV.push((u ?? dbV.uids(f)).length); // a whole-folder drop takes every row still there
  dropV(f, u);
};
ix = startIndexer(acct, dbV, log, o);
await until(() => ix.progress().done && dbV.uids('INBOX').length === 5);
await ix.stop();
assert.deepStrictEqual(
  dbV.uids('INBOX'),
  [...boxes.INBOX].sort((a, b) => a - b),
);
assert.ok(dV.length > 0 && dV.every((k) => k <= 500), String(dV));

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
poked = () => ix.poke('INBOX');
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

// one big batch is written in slices of at most 50, with an FTS5 merge step for each (automerge is off), and a wait
// between any two writes, so the main process never blocks on a long run of them
const dbS = new SearchDb(':memory:');
const putS = dbS.put.bind(dbS),
  mergeS = dbS.merge.bind(dbS),
  steps: string[] = [];
dbS.put = (rows) => {
  steps.push('p');
  puts.push(rows.map((r) => r.uid));
  putS(rows);
};
dbS.merge = (pages) => {
  steps.push('m');
  mergeS(pages);
};
const keepS = boxes.INBOX;
boxes.INBOX = Array.from({ length: 120 }, (_, i) => i + 1);
puts.length = 0;
ix = startIndexer(acct, dbS, log, {
  ...o,
  batch: 120,
  sleep: () => {
    steps.push('s');
    return sleep();
  },
});
await until(() => ix.progress().done);
await ix.stop();
assert.deepStrictEqual(dbS.uids('INBOX'), boxes.INBOX);
assert.ok(puts.length > 1 && puts.every((p) => p.length <= 50), String(puts.map((p) => p.length)));
const writes = (x: string) => steps.filter((s) => s === x).length;
assert.ok(writes('m') >= writes('p'), steps.join(''));
assert.ok(!/[mp]{2}/.test(steps.join('')), steps.join(''));
boxes.INBOX = keepS;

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

// a bad folder is retried on the scheduled pass even when pokes keep coming
listed = ['INBOX', 'Archive'];
const dbP = new SearchDb(':memory:'),
  errs = logs.filter((l) => l.startsWith('index Archive error')).length;
selectFails = 'Archive';
boxes.Archive = [1];
ix = startIndexer(acct, dbP, log, o);
await until(() => logs.filter((l) => l.startsWith('index Archive error')).length > errs && dbP.stats().mails >= 5);
selectFails = '';
Date.now = () => real() + 16 * 60e3;
await until(() => {
  ix.poke('INBOX');
  return dbP.uids('Archive').length === 1;
});
Date.now = real;
await ix.stop();
boxes.Archive = [];

// poke(folder) passes that folder only; on Gmail any folder but Spam and Trash means All Mail
const onlyIn = (f: string) => locks.every((l: string) => l === f);
const dbQ = new SearchDb(':memory:');
ix = startIndexer(acct, dbQ, log, o);
await until(() => ix.progress().done);
locks.length = 0;
ix.poke('Archive');
await until(() => locks.includes('Archive'));
for (let i = 0; i < 20; i++) {
  await sleep();
}
assert.ok(onlyIn('Archive'), locks.join());
await ix.stop();
listed = ['INBOX', '[Gmail]/All Mail', '[Gmail]/Spam'];
const dbG = new SearchDb(':memory:');
ix = startIndexer(gacct, dbG, log, o);
await until(() => ix.progress().done);
locks.length = 0;
ix.poke('[Gmail]/Spam');
for (let i = 0; i < 20; i++) {
  await sleep();
}
assert.ok(onlyIn('[Gmail]/Spam'), locks.join()); // not All Mail
ix.poke('Work');
await until(() => locks.includes('[Gmail]/All Mail'));
await ix.stop();
listed = ['INBOX', 'Archive'];

// hourly all-flags pass on 50k read mails: grouping stays linear (the stretch between the last fetch and the first
// write). Timed as this thread's CPU, which leaves out waiting for a core on a busy machine: about 13 ms linear, 12 s
// for the quadratic grouping it replaced (950b554)
const dbF = new SearchDb(':memory:');
const big = Array.from({ length: 50000 }, (_, i) => i + 1);
for (const c of Array.from({ length: 100 }, (_, i) => big.slice(i * 500, i * 500 + 500))) {
  dbF.put(c.map((uid) => ({ ...mkRow(), uid, key: `k${uid}`, folder: 'Archive', text: '' })));
}
dbF.setState({
  folder: 'Archive',
  validity: String(validity),
  low: 1,
  high: 50000,
  modseq: null,
  done: true,
  total: 50000,
});
boxes.Archive = big;
let firstWrite = false,
  gap = 0;
const flagsF = dbF.flags.bind(dbF);
dbF.flags = (f, u, x) => {
  if (!firstWrite && f === 'Archive') {
    firstWrite = true;
    const c = process.threadCpuUsage(lastFetchEnd);
    gap = (c.user + c.system) / 1000;
  }
  flagsF(f, u, x);
};
ix = startIndexer(acct, dbF, log, o);
await until(() => ix.progress().done);
Date.now = () => real() + 2 * 3600e3;
ix.poke('Archive');
await until(() => firstWrite);
Date.now = real;
await ix.stop();
assert.ok(gap < 1000, `grouping took ${gap} ms of CPU`);
boxes.Archive = [];

// gone compare: with the last pass's server list in hand, a pass never reads a 100k-mail folder's uids back from the
// store (a cost the store sees, not an order: any batching keeps it)
const dbH = new SearchDb(':memory:');
const huge = Array.from({ length: 100000 }, (_, i) => i + 1);
for (let i = 0; i < 100; i++) {
  dbH.put(
    huge
      .slice(i * 1000, i * 1000 + 1000)
      .map((uid) => ({ ...mkRow(), uid, key: `k${uid}`, folder: 'INBOX', text: '' })),
  );
}
dbH.setState({
  folder: 'INBOX',
  validity: String(validity),
  low: 1,
  high: 100000,
  modseq: null,
  done: true,
  total: 100000,
});
const keep = boxes.INBOX;
boxes.INBOX = huge.slice();
let uidsCalls = 0;
const uidsH = dbH.uids.bind(dbH);
dbH.uids = (f) => {
  uidsCalls++;
  return uidsH(f);
};
ix = startIndexer(acct, dbH, log, o);
await until(() => ix.progress().done);
boxes.INBOX = huge.slice(0, -1);
ix.poke('INBOX');
await until(() => dbH.stats().mails === 99999);
const first1 = uidsCalls;
boxes.INBOX = huge.slice(0, -2);
ix.poke('INBOX');
await until(() => dbH.stats().mails === 99998);
await ix.stop();
assert.strictEqual(uidsCalls, first1, 'second pass read db.uids');
boxes.INBOX = keep;

// the hourly clock survives a reconnect; throttle waits double per streak and start over after a calm spell
const dbR = new SearchDb(':memory:');
boxes.Archive = [1, 2, 3];
const waitsR: number[] = [];
ix = startIndexer(acct, dbR, log, {
  ...o,
  sleep: (ms) => {
    waitsR.push(ms);
    return sleep();
  },
});
await until(() => ix.progress().done);
connects = 0;
const settle = async () => {
  for (let i = 0; i < 30; i++) {
    await sleep();
  }
};
let shift = 30 * 60e3;
Date.now = () => real() + shift;
const holds = () => waitsR.filter((w) => w >= 60e3);
// a throttle, then a good pass
const throttle = async () => {
  const was = holds().length;
  throwOnce = true;
  ix.poke('INBOX');
  await until(() => holds().length > was);
  await settle();
  ix.poke('INBOX');
  await settle();
};
for (let i = 0; i < 6; i++) {
  await throttle();
}
assert.deepStrictEqual(holds(), [60e3, 120e3, 240e3, 480e3, 900e3, 900e3], 'waits double per streak');
shift += 40 * 60e3; // calm for over 15 min after the last wait: start over
await throttle();
assert.strictEqual(holds().at(-1), 60e3, 'waits start over after a calm spell');
boxes.Archive = [1, 2];
shift = 3 * 3600e3;
await until(() => dbR.uids('Archive').length === 2);
Date.now = real;
await ix.stop();
boxes.Archive = [];

// Gmail: the whole All Mail UID list only when mail can be gone (first pass, a count that is off), not every poke
listed = ['INBOX', '[Gmail]/All Mail'];
const dbA = new SearchDb(':memory:');
ix = startIndexer(gacct, dbA, log, o);
await until(() => ix.progress().done);
const passesA = () => locks.filter((l) => l === '[Gmail]/All Mail').length,
  fulls = () => searches.filter((q) => q.all).length;
for (let i = 0; i < 4; i++) {
  const was = passesA();
  ix.poke('INBOX');
  await until(() => passesA() > was);
  await settle();
  if (!i) {
    searches.length = 0; // the first pass of the session compares
  }
}
assert.strictEqual(fulls(), 0, 'pokes with nothing gone listed All Mail');
assert.ok(searches.length >= 3);
boxes['[Gmail]/All Mail'] = [1, 3]; // trashed in dude: gone from All Mail at once
ix.poke('INBOX');
await until(() => !dbA.uids('[Gmail]/All Mail').includes(2));
assert.strictEqual(fulls(), 1);
await ix.stop();
listed = ['INBOX', 'Archive'];

// gone mail in a folder that is not the main one goes at its first scheduled pass, not an hour in
const dbI = new SearchDb(':memory:');
boxes.Archive = [1, 2, 3];
ix = startIndexer(acct, dbI, log, o);
await until(() => ix.progress().done);
boxes.Archive = [1, 2];
Date.now = () => real() + 16 * 60e3;
await until(() => dbI.uids('Archive').length === 2);
Date.now = real;
await ix.stop();

// a mass move: paced batches, a poke served in between, at most 10 batches a pass
const dbM = new SearchDb(':memory:'),
  waitsM: number[] = [];
let armed = false;
boxes.Archive = [1];
ix = startIndexer(acct, dbM, log, {
  batch: 2,
  paceMs: 7,
  sleep: (ms) => {
    waitsM.push(ms);
    if (ms === 7 && armed) {
      armed = false;
      ix.poke('INBOX');
    }
    return sleep();
  },
});
await until(() => ix.progress().done);
boxes.Archive = Array.from({ length: 30 }, (_, i) => i + 1); // 29 new: 15 batches
locks.length = 0;
waitsM.length = 0;
armed = true;
ix.poke('Archive');
await until(() => dbM.uids('Archive').length === 30);
await ix.stop();
assert.ok(waitsM.filter((w) => w === 7).length >= 13, 'batches not paced');
assert.deepStrictEqual(
  locks.filter((l) => l === 'Archive' || l === 'INBOX'),
  ['Archive', 'INBOX', 'Archive', 'Archive'],
);
boxes.Archive = [];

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
ix.poke('INBOX');
await quick(ix);
console.log('ok');
