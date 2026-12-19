// Run: node tests/web/draft.test.ts
import assert from 'node:assert';

const { draftDelay } = await import('../../web/draft.ts');

assert.strictEqual(draftDelay(0, 0), 2000);
assert.strictEqual(draftDelay(1048576, 0), 2000); // 1 MB is not more than 1 MB
assert.strictEqual(draftDelay(1048577, 1000), 29000); // big: 30 s after the last save
assert.strictEqual(draftDelay(5e6, 40000), 2000); // long ago: the usual wait
assert.strictEqual(draftDelay(5e6, Date.now()), 2000); // never saved
console.log('draft ok');

// Kept for the account's next start: only a mail the server may lack its last words of
const { unsure } = await import('../../web/draft.ts');
assert.strictEqual(unsure({}), true); // never saved to Drafts
assert.strictEqual(unsure({ draftUid: 5 }), false); // Drafts has it
assert.strictEqual(unsure({ draftUid: 5, unsaved: true }), true); // its last save failed
assert.strictEqual(unsure({ draftUid: 5, saving: true }), true); // a save on its way
assert.strictEqual(unsure({ draftUid: 5, bcc: 'a@x.fi, Mom' }), true); // its Bcc holds what Drafts doesn't keep
assert.strictEqual(unsure({ draftUid: 5, bcc: 'a@x.fi' }), false);
console.log('unsure ok');

// The next start: what comes back for C (the last first) and what was sent, whose copies leave Drafts
const { sortKept } = await import('../../web/draft.ts');
type C = {
  draftUid?: number;
  draftKey?: string;
  unsaved?: boolean;
  saving?: boolean;
  noAccount?: boolean;
  pendingId?: string;
};
const quit = { c: { draftUid: 7, draftKey: 'k7' }, why: 'quit' as const }, // stopped in its undo wait; its copy in Drafts
  gone = { c: { draftUid: 8, draftKey: 'k8' }, why: 'quit' as const }, // its copy left Drafts: sent from the phone
  byKey = { c: { draftUid: 6, draftKey: 'k6' }, why: 'out' as const }, // its copy saved again elsewhere: another uid, its key
  plain = { c: {} }, // never saved
  sched = { c: {}, why: 'sched' as const },
  cut = { c: { draftUid: 9 }, id: '<a@x>' }, // on the wire when the app went, and not in Sent
  went = { c: { draftUid: 10, draftKey: 'k10' }, id: '<b@x>' }, // the same, but in Sent
  done = { c: { draftKey: 'k11' }, id: '<c@x>', ok: true as const }; // the server took it; the delete of its copies was cut
const r = sortKept<C>(
  [quit, gone, byKey, plain, sched],
  [cut, went, done],
  new Set([7, 'k7', 99, 'k6']),
  new Set(['<b@x>']),
);
assert.deepStrictEqual(r.back, [plain, sched, byKey, quit, { ...cut, why: 'maybe' }]);
assert.deepStrictEqual(r.went, [went, done]);
// Drafts and Sent not known (offline): nothing is dropped, and a send on the wire may not have gone
const u = sortKept<C>([gone], [cut, done], null, null);
assert.deepStrictEqual(u.back, [gone, { ...cut, why: 'maybe' }]);
assert.deepStrictEqual(u.went, [done]);
// a mail open at the quit (its last save on its way, or failed) had a copy too: with that copy gone it went elsewhere
// (sent from the phone), so it stays gone; with a copy there, or never saved, it comes back
const atQuit = { c: { draftUid: 41, draftKey: 'k41', saving: true } },
  unsaved = { c: { draftUid: 8, unsaved: true }, why: 'quit' as const };
assert.deepStrictEqual(sortKept<C>([atQuit, unsaved], [], new Set(), null).back, []);
assert.deepStrictEqual(sortKept<C>([atQuit, plain], [], new Set(['k41']), null).back, [atQuit, plain]);
// a send that failed after a sign-out: known not sent, and said so
const failed = { ...cut, why: 'fail' as const };
assert.deepStrictEqual(sortKept([], [failed], null, new Set()).back, [failed]);
// an old scheduled mail never said its account: kept again without a why (by a quit after the start that gave it back),
// it still comes back as one, which no start saves to Drafts
const marked = { c: { noAccount: true } };
assert.deepStrictEqual(sortKept<C>([marked, plain], [], null, null).back, [plain, { ...marked, why: 'sched' }]);
console.log('sort kept ok');

// What the Drafts list tells the start: the uids and draft keys in it, and every copy of each key, with its Message-ID.
// A row is a conversation: every copy in it counts, not only its first and newest
const { inDrafts } = await import('../../web/draft.ts');
const mid = (k: string, n: number) => `<dude.draft.${k}.${n}.r@x.y>`;
const seen = inDrafts([
  {
    uid: 3,
    uids: [3, 7, 5],
    mids: [mid('ka', 1), mid('kb', 2), mid('ka', 3)],
    messageId: mid('ka', 1),
    key: mid('ka', 3),
  },
  { uid: 9, messageId: mid('kc', 4), key: mid('kc', 4) }, // a backend that gives no mids
  { uid: 11 }, // not dude's
]);
assert.deepStrictEqual(
  [...seen.copies],
  [
    [
      'ka',
      [
        { uid: 3, id: mid('ka', 1) },
        { uid: 5, id: mid('ka', 3) },
      ],
    ],
    ['kb', [{ uid: 7, id: mid('kb', 2) }]],
    ['kc', [{ uid: 9, id: mid('kc', 4) }]],
  ],
);
assert.ok(seen.drafts?.has('kb') && seen.drafts.has(5) && seen.drafts.has(11) && !seen.drafts.has(undefined));
// a full list (the desktop gives a folder's newest 200) may lack older copies: it can't tell one went
const full = inDrafts([...Array.from({ length: 199 }, (_, i) => ({ uid: i + 1 })), { uid: 300, uids: [300, 301] }]);
assert.deepStrictEqual([full.drafts, full.copies.size, inDrafts(null).drafts], [null, 0, null]);
console.log('in drafts ok');

// The copy a kept mail's next save replaces. A mail in Drafts never changes: an edit elsewhere is a new uid. So dude's
// own copy is the last one it knows it saved: its uid, or a save on its way at the quit (by that save's Message-ID).
// There: that one. Gone, with another copy of its key there: another app changed it, so both stay. No Date decides
const { ownCopy } = await import('../../web/draft.ts');
const uids = (...n: number[]) => new Set<unknown>(n);
assert.deepStrictEqual(ownCopy({ draftUid: 4 }, uids(4), [{ uid: 4, id: '<s1>' }]), { uid: 4, theirs: false });
assert.deepStrictEqual(ownCopy({ draftUid: 4 }, uids(6), [{ uid: 6, id: '<s1>' }]), { uid: 4, theirs: true }); // kept dude's Message-ID
assert.deepStrictEqual(ownCopy({ draftUid: 8 }, uids(6), [{ uid: 6, id: '<s0>' }]), { uid: 8, theirs: true }); // older, all the same
// its own there: that one, whatever else is (a copy of dude's left behind, say)
assert.deepStrictEqual(ownCopy({ draftUid: 4 }, uids(4, 6), [{ uid: 4 }, { uid: 6, id: '<s1>' }]), {
  uid: 4,
  theirs: false,
});
// a save on its way at the quit landed: its copy is dude's
assert.deepStrictEqual(ownCopy({ draftUid: 4, pendingIds: ['<s2>'] }, uids(6), [{ uid: 6, id: '<s2>' }]), {
  uid: 6,
  theirs: false,
});
assert.deepStrictEqual(ownCopy({ pendingIds: ['<s2>'] }, uids(6), [{ uid: 6, id: '<s2>' }]), { uid: 6, theirs: false });
assert.deepStrictEqual(ownCopy({ draftUid: 4, pendingIds: ['<s2>'] }, uids(7), [{ uid: 7, id: '<s9>' }]), {
  uid: 4,
  theirs: true,
});
// two saves whose uids never came back (one failed, but landed): the later one's copy
const two = [
  { uid: 6, id: '<s2>' },
  { uid: 7, id: '<s3>' },
];
assert.deepStrictEqual(ownCopy({ draftUid: 4, pendingIds: ['<s2>', '<s3>'] }, uids(6, 7), two), {
  uid: 7,
  theirs: false,
});
assert.deepStrictEqual(ownCopy({ draftUid: 4 }, uids(), []), { uid: 4, theirs: false }); // gone: sortKept's call
// Drafts not known (offline, or a full list): c's uid, unless the copy of a save on its way shows
assert.deepStrictEqual(ownCopy({ draftUid: 4 }, null, [{ uid: 6, id: '<s1>' }]), { uid: 4, theirs: false });
assert.deepStrictEqual(ownCopy({ draftUid: 4, pendingIds: ['<s2>'] }, null, [{ uid: 6, id: '<s2>' }]), {
  uid: 6,
  theirs: false,
});
console.log('own copy ok');

// What the start says of them: the most pressing reason, how many, and files left out
const { keptSaid } = await import('../../web/draft.ts');
assert.strictEqual(keptSaid([plain]), 'draft kept. ');
assert.strictEqual(keptSaid([plain, plain]), '2 kept. ');
assert.strictEqual(keptSaid([quit]), 'not sent: you quit before it went. ');
assert.strictEqual(keptSaid([plain, byKey]), 'not sent: you signed out before it went. 2 kept. ');
assert.strictEqual(keptSaid([sched]), 'old scheduled mail not sent. kept as draft. ');
assert.strictEqual(keptSaid([sched, sched]), '2 old scheduled mails not sent. kept as drafts. ');
assert.strictEqual(keptSaid([{ c: {}, both: true }]), 'changed elsewhere too. both copies kept. ');
assert.strictEqual(
  keptSaid([quit, { ...plain, both: true }, plain]),
  'not sent: you quit before it went. 3 kept. one changed elsewhere too. both copies kept. ',
);
assert.strictEqual(
  keptSaid([{ ...quit, both: true }]),
  'not sent: you quit before it went. changed elsewhere too. both copies kept. ',
);
assert.strictEqual(
  keptSaid([{ ...quit, both: true }, { ...plain, both: true }, plain]),
  'not sent: you quit before it went. 3 kept. 2 changed elsewhere too. all copies kept. ',
);
assert.strictEqual(keptSaid([plain, sched]), 'old scheduled mail not sent. kept as draft. 2 kept. ');
assert.strictEqual(keptSaid([{ ...cut, why: 'fail' }]), 'not sent: failed after you signed out. ');
assert.strictEqual(keptSaid([{ ...cut, why: 'maybe' }, quit]), 'maybe not sent. check Sent. 2 kept. ');
assert.strictEqual(
  keptSaid([{ c: {}, lost: ['plan.pdf', 'map.png'] }]),
  'draft kept. files not kept: plan.pdf, map.png. add again. ',
);
// its copy in Drafts has those the last save that came back carried (the start didn't replace it); not those added
// after it
assert.strictEqual(
  keptSaid([{ c: {}, lost: [], saved: ['plan.pdf'] }]),
  'draft kept. files not kept: plan.pdf. copy in Drafts has them. ',
);
assert.strictEqual(
  keptSaid([{ c: {}, lost: ['big.txt'], saved: ['plan.pdf'] }]),
  'draft kept. files not kept: big.txt. add again. files not kept: plan.pdf. copy in Drafts has them. ',
);
// a mail kept only for its Bcc that comes back while Drafts wasn't read: said plainly, as it may have gone elsewhere
assert.strictEqual(
  keptSaid([{ c: {}, here: true }]),
  'draft kept here only, not saved to Drafts: maybe sent or deleted elsewhere. ',
);
assert.strictEqual(
  keptSaid([quit, { ...plain, here: true }]),
  'not sent: you quit before it went. 2 kept. one kept here only, not saved to Drafts: maybe sent or deleted elsewhere. ',
);
assert.strictEqual(
  keptSaid([
    { ...plain, here: true },
    { ...plain, here: true },
  ]),
  '2 kept. all kept here only, not saved to Drafts: maybe sent or deleted elsewhere. ',
);
console.log('kept said ok');

// The start keeps a kept mail's copy in Drafts beside it, not under a save without its files left out here, only if
// that copy is still there and may have some of them
const { keepBeside } = await import('../../web/draft.ts');
const withSaved = { c: { draftUid: 4 }, lost: [], saved: ['plan.pdf'] },
  onlyLost = { c: { draftUid: 4 }, lost: ['big.txt'] };
assert.strictEqual(keepBeside(withSaved, { uid: 4, theirs: false }, new Set([4])), true);
assert.strictEqual(keepBeside(withSaved, { uid: 4, theirs: false }, null), true); // Drafts not read: it may be there
assert.strictEqual(keepBeside(withSaved, { uid: 4, theirs: false }, new Set([9])), false); // gone meanwhile (the phone)
assert.strictEqual(keepBeside(withSaved, { uid: 4, theirs: true }, new Set([4, 6])), false); // another app's: kept anyway
assert.strictEqual(keepBeside(onlyLost, { uid: 4, theirs: false }, new Set([4])), false); // dude's last copy lacks them
assert.strictEqual(keepBeside(onlyLost, { uid: 6, theirs: false }, new Set([4, 6])), true); // a save on its way made 6
assert.strictEqual(keepBeside({ c: {}, lost: ['big.txt'] }, { theirs: false }, new Set()), false); // never saved
console.log('keep beside ok');

// At the start, Drafts not read (offline, or 200 mails or more there): a mail kept only for its Bcc, whose copy in Drafts
// has the rest, comes back for C but no save puts it in Drafts again on its own: it may have been sent or deleted
// elsewhere. One the server may lack the words of is saved, as before
const { keptHere } = await import('../../web/draft.ts');
const mom = { draftUid: 5, bcc: 'a@x.fi, Mom' };
assert.strictEqual(keptHere(mom, null, false), true);
assert.strictEqual(keptHere(mom, new Set([5]), false), false); // Drafts read: its copy is there (gone, it wasn't back)
assert.strictEqual(keptHere({ ...mom, unsaved: true }, null, false), false); // its last save failed
assert.strictEqual(keptHere({ ...mom, saving: true }, null, false), false); // a save on its way at the quit
assert.strictEqual(keptHere({ bcc: 'Mom' }, null, false), false); // never saved
assert.strictEqual(keptHere({ draftUid: 5 }, null, false), false); // open at the quit: its words since the last save
assert.strictEqual(keptHere(mom, null, true), false); // its files didn't fit: it goes on beside its copy (keepBeside)
console.log('kept here ok');

// Too big for localStorage: only the mail with the most file data goes without its files, their names kept
const { fit } = await import('../../web/draft.ts');
const wrote: unknown[] = [],
  write = (l: unknown[]) => {
    if (JSON.stringify(l).length > 300) {
      throw new Error('QuotaExceededError');
    }
    wrote.push(l);
  };
const big = { c: { text: 'a', files: [{ name: 'big.pdf', data: 'x'.repeat(200) }] } },
  small = { c: { text: 'b', files: [{ name: 'note.txt', data: 'y'.repeat(20) }] } };
assert.deepStrictEqual(fit([small, big], write), []);
assert.deepStrictEqual(wrote, [[small, { c: { text: 'a' }, lost: ['big.pdf'] }]]);
// no files left to leave out and still too big: the biggest mail goes whole, the rest is kept, and it says which
const long = { c: { text: 'z'.repeat(400), files: [] } };
assert.deepStrictEqual(fit([small, long], write), [long]);
assert.deepStrictEqual(wrote.at(-1), [small]);
assert.deepStrictEqual(fit([long], write), [long]);
assert.deepStrictEqual(wrote.at(-1), []);
// not dropping whole mails (the outbox: an older send may be on the wire): nothing is written, and all are given
const before = wrote.length;
assert.deepStrictEqual(fit([small, long], write, undefined, false), [small, long]);
assert.strictEqual(wrote.length, before);
// a file the last save that came back carried is in Drafts: its name is kept apart from those that are only here
const mixed = {
  c: {
    text: 'c',
    files: [
      { name: 'plan.pdf', data: 'p'.repeat(150), saved: true as const },
      { name: 'big.txt', data: 'x'.repeat(100) },
    ],
  },
};
assert.deepStrictEqual(fit([mixed], write), []);
assert.deepStrictEqual(wrote.at(-1), [{ c: { text: 'c' }, lost: ['big.txt'], saved: ['plan.pdf'] }]);
// with room to leave (a send's journal leaves it for what a quit keeps): files go until the room is there too
wrote.length = 0;
const room = () => {
  if (JSON.stringify(wrote.at(-1)).length > 100) {
    throw new Error('QuotaExceededError');
  }
};
assert.deepStrictEqual(fit([small, big], write, room), []);
assert.deepStrictEqual(wrote.at(-1), [
  { c: { text: 'b' }, lost: ['note.txt'] },
  { c: { text: 'a' }, lost: ['big.pdf'] },
]);
// its text alone leaves too little room: written all the same, and no mail is left out for room alone
const mid1 = { c: { text: 'm'.repeat(120), files: [] } };
assert.deepStrictEqual(fit([mid1], write, room), []);
assert.deepStrictEqual(wrote.at(-1), [mid1]);
console.log('fit ok');
