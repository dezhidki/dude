// The list refreshing underneath you (a load, or poll's new mail) keeps the conversation you're on selected.
import assert from 'node:assert';
import { fakeModules } from '../desktop/fake-modules.ts';

const S = { view: 'inbox', split: 'important', unreadOnly: false, threads: [] as object[], sel: 0 };
Object.assign(globalThis, { __S: S });
fakeModules({
  './core.ts':
    'export const S = globalThis.__S, M = {}, B = {}, change = (f) => f(), keyOf = (t) => t.id, LS = { get: (k, d) => d, set: () => {} }, now = () => 0, toast = () => {};',
  './render.tsx': 'export const render = () => {};',
  './compose.ts': 'export const meAddr = () => "", whenLabel = () => "";',
  './send.ts': 'export const scheduled = () => [];',
});
const { mergeMsgs, reselect } = await import('../../web/app/data.ts');
const conv = (...uids: number[]) => ({ id: `INBOX:${uids.join(',')}`, folder: 'INBOX', uids });

// You're on 1,2 (the second row). New mail 7 joins it, so its id is now INBOX:1,2,7 and it moves to the top:
// the selection follows it, not the row (poll kept the row, so the highlight jumped to 3).
S.threads = [conv(1, 2, 7), conv(3)];
S.sel = 1;
reselect('INBOX:1,2');
assert.strictEqual(S.sel, 0);

// by id when it's unchanged
S.threads = [conv(4), conv(3), conv(1, 2)];
reselect('INBOX:1,2');
assert.strictEqual(S.sel, 2);

// gone: the same row, or the last one
S.threads = [conv(4), conv(3)];
reselect('INBOX:1,2');
assert.strictEqual(S.sel, 1);
S.sel = 0;
reselect(undefined);
assert.strictEqual(S.sel, 0);

// A search lists conversations from many folders, and a uid is only unique in its folder: you're on Sent:4, and
// INBOX:4 (another conversation) lists first. The highlight stays on Sent:4, so E or # acts on what you were on
const at = (folder: string, ...uids: number[]) => ({ id: `${folder}:${uids.join(',')}`, folder, uids });
S.view = 'search';
S.threads = [at('INBOX', 4), at('Sent', 9), at('Sent', 4, 8)];
reselect('Sent:4');
assert.strictEqual(S.sel, 2);
// a folder whose name holds a colon
S.threads = [at('INBOX', 4), at('Work:2026', 4)];
reselect('Work:2026:4,5');
assert.strictEqual(S.sel, 1);

// AO13: your reply, its Sent copy and the copy that came back (reply-all to a list, done) shows once, not twice; a mail
// with no Message-ID always shows
const m = (folder: string, uid: number, date: number, messageId?: string) =>
  ({ id: `${folder}:${uid}`, folder, uid, date, messageId }) as unknown as Parameters<typeof mergeMsgs>[0][number];
assert.deepStrictEqual(
  mergeMsgs(
    [m('INBOX', 1, 1, '<a@x>')],
    [m('Sent', 40, 2, '<r@x>'), m('Archive', 41, 3, '<r@x>'), m('Sent', 42, 4), m('Sent', 43, 5)],
  ).map((x) => x.id),
  ['INBOX:1', 'Sent:40', 'Sent:42', 'Sent:43'],
);
