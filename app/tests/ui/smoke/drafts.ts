// The smoke's drafts chapter (smoke.ts CHAPTERS)
import {
  AWAY_0,
  attachFile,
  backToDraft,
  DEMO_IN,
  DRAFTS,
  EV_CALLS,
  FILE,
  IN_DRAFTS,
  LISTED,
  OPEN_DRAFT,
  OTHER,
  PICK,
  RELATED,
  ROOM,
  replyWithFile,
  SEND_1S,
  SEND_NOW,
  START,
  type Step,
} from './lib.ts';

export const drafts: Step[] = [
  // ---------- chapter: drafts
  START('drafts', true),
  // what the event form asks of the backend, exactly: a new event, then its time, its guests, its room changed
  [
    'ev calls week',
    `document.activeElement?.blur(); if (__S.screen === 'thread') __key('Escape'); __key('2'); window.__evCalls = []; window.__evAnswered = 0; for (const k of ['calCreate', 'calUpdate', 'calUpdateSeries', 'calRoomsFree']) { const f = __B[k]; __B[k] = (...a) => { __evCalls.push([k, ...a]); const r = f.apply(__B, a); if (k !== 'calRoomsFree') Promise.resolve(r).then(() => __evAnswered++, () => __evAnswered++); return r; }; }`,
    '.wk',
    400,
  ],
  ['ev calls new', `__key('b')`, '[data-e="title"]', 300],
  [
    'ev calls new save',
    `__type('[data-e="title"]', 'Probe ev'); __type('[data-e="when"]', 'tomorrow 10-11'); __type('[data-e="guests"]', 'pat@x.com'); __type('[data-e="notes"]', 'n1'); __key('Enter', { ctrlKey: true }); return __until(() => __evSaved(1)).then(() => __until(__evOpen))`,
  ],
  [
    'ev calls time',
    `__type('[data-e="when"]', 'tomorrow 12-13'); __key('Enter', { ctrlKey: true }); return __until(() => __evSaved(2)).then(() => __until(__evOpen))`,
  ],
  [
    'ev calls guests',
    `__type('[data-e="guests"]', 'pat@x.com, sam@x.com'); __key('Enter', { ctrlKey: true }); return __until(() => __evSaved(3)).then(() => __until(__evOpen))`,
  ],
  ['ev calls room', `__type('[data-e="where"]', 'u357')`, '.evform .sugg .sg span:not(:empty)', 700],
  [
    'ev calls room save',
    `__key('ArrowDown'); __key('Enter'); __key('Enter', { ctrlKey: true }); return __until(() => __evSaved(4))`,
  ],
  [
    'ev calls same',
    `const day = new Date(__day(1) + 'T00:00').toDateString(), at = (d) => (d.toDateString() === day ? '' : d.toDateString() + ' ') + d.toTimeString().slice(0, 5), id = __evId('Probe ev'); const got = JSON.stringify(__evCalls, (_, v) => (typeof v === 'number' && v > 1e12 ? at(new Date(v)) : v === id ? 'ID' : typeof v === 'string' && /^ev\\d+$/.test(v) ? 'EV' : v)); if (got !== ${JSON.stringify(EV_CALLS)}) throw new Error(got)`,
  ],
  // a file on a reply you sent opens from the server's copy (uid 901 on), which the backend here keeps once
  // __via says how it comes: in the conversation as Gmail gives it, or from Sent by reply chain as other servers do
  [
    'sent file setup',
    `document.activeElement?.blur(); __key('Escape'); __key('g'); __key('i'); window.__sent = []; window.__file = null; window.__was = { send: __B.send, thread: __B.thread }; const copies = () => __sent.map((m, i) => ({ id: String(901 + i), uid: 901 + i, folder: 'sent', messageId: m.messageId, subject: m.subject, date: Date.now(), from: { name: 'You', address: 'you@example.edu' }, to: [], text: m.text, attachments: m.files.map((f) => ({ filename: f.name, type: f.type, size: f.size })) })); __B.send = (m) => (window.__sendFails ? Promise.reject(new Error('server said no')) : __was.send(m).then((r) => (__sent.push(m), r))); __B.thread = (t, o) => __was.thread(t, o).then((got) => (window.__via === 'thread' ? [...got, ...copies()] : got)); __B.related = async () => (window.__via === 'related' ? copies() : []); __B.attachment = async (folder, uid, name, index, mode) => ((window.__file = { folder, uid, name, mode }), { name })`,
    '.row',
    400,
  ],
  ['sent file open', ROOM, '.msg', 500],
  ...replyWithFile('sent file', 'plan-a.txt'),
  // no server copy here yet: the chip says so and where it opens, and asks nothing of the backend
  [
    'sent file not yet',
    `${FILE('plan-a')}; if (__toast() !== 'cannot open this copy. once sent, open it from Sent.' || __file) throw new Error('toast: ' + __toast())`,
    undefined,
    0,
  ],
  // the server has it now: open again, the copy kept from before gives way to the server's
  ['sent file leave', `window.__via = 'thread'; __key('Escape')`, '.row', 300],
  ['sent file back', ROOM, '.msg', 500],
  [
    'sent file opens',
    `${FILE('plan-a')}; if (__file?.uid !== 901 || __file.folder !== 'sent') throw new Error('file: ' + JSON.stringify(__file) + ', toast: ' + __toast()); window.__via = 'related'`,
    undefined,
    0,
  ],
  // the server has it as the send ends: its copy comes in without leaving the conversation
  ...replyWithFile('sent file again', 'plan-b.txt'),
  [
    'sent file opens at once',
    `${FILE('plan-b')}; if (__file?.uid !== 902 || __file.folder !== 'sent') throw new Error('file: ' + JSON.stringify(__file) + ', toast: ' + __toast()); window.__via = 'thread'`,
    undefined,
    0,
  ],
  // Gmail: the copy comes in the conversation as the send ends. Before, in the undo wait, the chip's words hold too
  attachFile('sent file gmail', 'plan-c.txt'),
  [
    'sent file pending',
    SEND_1S(
      `window.__file = null; ${FILE('plan-c')}; if (__toast() !== 'cannot open this copy. once sent, open it from Sent.' || __file) throw new Error('toast: ' + __toast())`,
    ),
    undefined,
    1400,
  ],
  [
    'sent file gmail opens',
    `${FILE('plan-c')}; if (__file?.uid !== 903 || __file.folder !== 'sent') throw new Error('file: ' + JSON.stringify(__file) + ', toast: ' + __toast())`,
    undefined,
    0,
  ],
  // Done, then opened from Done while the server leaves the replies out (a failed look in Sent): no copy kept
  // from before the server had them comes back, its file would not open
  ['sent file done', `window.__via = ''; document.activeElement?.blur(); __key('e')`, '.row', 500],
  ['sent file done list', `__key('g'); __key('e')`, '.row', 500],
  ['sent file done open', ROOM, '.msg', 500],
  [
    'sent file not kept',
    `if ([...document.querySelectorAll('.att')].some((a) => a.textContent.includes('plan-'))) throw new Error('a copy from before came back')`,
    undefined,
    0,
  ],
  // a send that fails after you left: the reply is kept as that conversation's draft, through opening another mail
  attachFile('sent file fails', 'plan-d.txt'),
  [
    'sent file fails send',
    SEND_1S(
      `window.__sendFails = true; document.activeElement?.blur(); __key('Escape'); return __until(() => __toast().startsWith('not sent'), 3000)`,
    ),
    '.row',
    1500,
  ],
  [
    'sent file fails other',
    `window.__sendFails = false; const t = __toast(); ${OTHER}; if (t !== 'not sent: server said no. reply kept as draft.') throw new Error('toast: ' + t)`,
    '.msg',
    500,
  ],
  ...backToDraft('sent file fails', 'plan-d'),
  // Z after you left: the same
  attachFile('sent file undo', 'plan-e.txt'),
  [
    'sent file undo send',
    SEND_1S(
      `document.activeElement?.blur(); __key('Escape'); __key('z'); if (__toast() !== 'send stopped. reply kept as draft.') throw new Error('toast: ' + __toast())`,
    ),
    '.row',
    300,
  ],
  ['sent file undo other', OTHER, '.msg', 500],
  ...backToDraft('sent file undo', 'plan-e'),
  // a new mail whose send fails: C brings it back, file and all, after opening another mail
  [
    'sent file new',
    `document.activeElement?.blur(); __key('Escape'); __run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Plan', text: 'Plan attached.' }); ${PICK('plan-f.txt')}`,
    '.cfile',
    300,
  ],
  [
    'sent file new send',
    SEND_1S(`window.__sendFails = true; return __until(() => __toast().startsWith('not sent'), 3000)`),
    '.row',
    1500,
  ],
  [
    'sent file new other',
    `window.__sendFails = false; const t = __toast(); ${OTHER}; if (!t.startsWith('not sent: server said no. draft kept.')) throw new Error('toast: ' + t)`,
    '.msg',
    500,
  ],
  ['sent file new back', `document.activeElement?.blur(); __key('c')`, '[data-c="text"]', 300],
  [
    'sent file new kept',
    `if (!__val('[data-c="text"]').startsWith('Plan attached.') || __val('[data-c="subject"]') !== 'Plan' || !document.querySelector('.cfile')?.textContent.includes('plan-f')) throw new Error('mail: ' + __val('[data-c="text"]')); __key('D', { ctrlKey: true, shiftKey: true })`,
    undefined,
    300,
  ],
  // a search row in INBOX whose file is on your reply in Sent: the file opens from Sent, uid and all
  [
    'sent file search',
    `document.activeElement?.blur(); __key('Escape'); __was.search = __B.search; __B.search = (q) => __was.search(q).then((r) => ({ ...r, threads: r.threads.map((t) => (t.subject.includes('Room booking') ? { ...t, folder: 'inbox', atts: [{ name: 'plan-a.txt', type: 'text/plain', size: 4, uid: 57, folder: 'sent' }] } : t)) })); __key('/')`,
    '.sq',
    300,
  ],
  ['sent file search run', `__type('.sq', 'room booking'); __key('Enter')`, '.row .rchip', 500],
  [
    'sent file search opens',
    `[...document.querySelectorAll('.rchip')].find((c) => c.textContent.includes('plan-a')).click(); if (__file?.uid !== 57 || __file.folder !== 'sent') throw new Error('file: ' + JSON.stringify(__file)); __key('Escape'); Object.assign(__B, __was); delete __B.related; delete __B.attachment`,
    undefined,
    400,
  ],
  // two replies in one conversation, the first failing while the second is open: C brings back the first, the
  // conversation keeps the second, and neither Drafts copy goes as an older copy of the other. A Drafts folder is
  // kept here (uid 951 on); Room booking's copies come in as other servers give them, by related
  [
    'two replies setup',
    `document.activeElement?.blur(); __key('Escape'); __key('g'); __key('e'); window.__was = { send: __B.send }; window.__sendFails = ''; window.__drafts = new Map(); let uid = 950; __B.saveDraft = async (m) => { __drafts.set(++uid, m); if (m.replaceUid) __drafts.delete(m.replaceUid); return { uid }; }; __B.deleteDraft = async (u) => { __drafts.delete(u); }; __B.related = async (t) => (t.subject.includes('Room booking') ? [...__drafts].filter(([, m]) => m.subject.startsWith('Re: ')).map(([u, m]) => ({ id: 'dr' + u, uid: u, folder: 'drafts', draft: true, subject: m.subject, date: Date.now(), from: { name: 'You', address: 'you@example.edu' }, to: [{ name: '', address: m.to }], text: m.text, attachments: [] })) : []); __B.send = (m) => (__sendFails ? Promise.reject(new Error(__sendFails)) : __was.send(m))`,
    '.row',
    400,
  ],
  ['two replies open', ROOM, '.msg', 500],
  ['two replies first', `__run('reply', { text: 'Plan A.', target: __S.msgs[0].id })`, '[data-c="text"]', 300],
  [
    'two replies second',
    SEND_1S(
      `window.__sendFails = 'server said no'; __run('reply', { text: 'Plan B.', target: __S.msgs[0].id }); return __until(() => __toast().startsWith('not sent'), 3000)`,
    ),
    '[data-c="text"]',
    0,
  ],
  [
    'two replies failed',
    `const t = __toast(), v = __val('[data-c="text"]'); window.__sendFails = ''; document.activeElement?.blur(); __key('Escape'); if (t !== 'not sent: server said no. draft kept. C resume. Shift C new.' || !v.startsWith('Plan B.')) throw new Error('toast: ' + t + ', box: ' + v)`,
    '.row',
    300,
  ],
  ['two replies back', ROOM, '.draftrow', 500],
  [
    'two replies row',
    `const d = [...document.querySelectorAll('.draftrow')].map((r) => r.textContent); if (d.length !== 1 || !d[0].includes('Plan B.')) throw new Error('draft rows: ' + d); document.activeElement?.blur(); __key('r')`,
    '[data-c="text"]',
    300,
  ],
  // the second, saved again: its save takes no other reply's copy with it
  [
    'two replies resumed',
    `if (!__val('[data-c="text"]').startsWith('Plan B.')) throw new Error('reply: ' + __val('[data-c="text"]')); document.activeElement?.blur(); __key('Escape')`,
    '.row',
    300,
  ],
  [
    'two replies both in Drafts',
    `const t = [...__drafts.values()].map((m) => m.text.split('\\n')[0]).sort().join(', '); document.activeElement?.blur(); __key('c'); if (t !== 'Plan A., Plan B.') throw new Error('Drafts: ' + t)`,
    '[data-c="text"]',
    300,
  ],
  [
    'two replies first back',
    `const v = __val('[data-c="text"]'); __key('D', { ctrlKey: true, shiftKey: true }); if (!v.startsWith('Plan A.')) throw new Error('C gave: ' + v)`,
    '.row',
    300,
  ],
  ['two replies last', ROOM, '.draftrow', 500],
  ['two replies last open', `document.activeElement?.blur(); __key('r')`, '[data-c="text"]', 300],
  [
    'two replies clean',
    `const v = __val('[data-c="text"]'); __key('D', { ctrlKey: true, shiftKey: true }); if (!v.startsWith('Plan B.')) throw new Error('reply: ' + v)`,
    undefined,
    300,
  ],
  // the other order: the second reply left behind before the first fails. The same: C brings back the first
  ['two replies again', `__run('reply', { text: 'Plan A.', target: __S.msgs[0].id })`, '[data-c="text"]', 300],
  [
    'two replies again send',
    SEND_1S(
      `window.__sendFails = 'server said no'; __run('reply', { text: 'Plan B.', target: __S.msgs[0].id }); document.activeElement?.blur(); __key('Escape'); return __until(() => __toast().startsWith('not sent'), 3000)`,
    ),
    '.row',
    1500,
  ],
  [
    'two replies again back',
    `const t = __toast(); window.__sendFails = ''; ${ROOM}; if (t !== 'not sent: server said no. draft kept. C resume. Shift C new.') throw new Error('toast: ' + t)`,
    '.draftrow',
    500,
  ],
  [
    'two replies again row',
    `const d = [...document.querySelectorAll('.draftrow')].map((r) => r.textContent); document.activeElement?.blur(); __key('c'); if (d.length !== 1 || !d[0].includes('Plan B.')) throw new Error('draft rows: ' + d)`,
    '[data-c="text"]',
    300,
  ],
  [
    'two replies again first',
    `const v = __val('[data-c="text"]'); __key('D', { ctrlKey: true, shiftKey: true }); if (!v.startsWith('Plan A.')) throw new Error('C gave: ' + v)`,
    '.draftrow',
    300,
  ],
  ['two replies again last', `document.activeElement?.blur(); __key('r')`, '[data-c="text"]', 300],
  [
    'two replies again clean',
    `const v = __val('[data-c="text"]'); __key('D', { ctrlKey: true, shiftKey: true }); if (!v.startsWith('Plan B.')) throw new Error('reply: ' + v)`,
    undefined,
    300,
  ],
  // a forward that fails after you left: the toast says forward, and an error's own full stop is not doubled
  [
    'forward fails',
    `__run('forward', { to: ['a@b.c'], text: 'See this.', target: __S.msgs[0].id })`,
    '[data-c="text"]',
    300,
  ],
  [
    'forward fails send',
    SEND_1S(
      `window.__sendFails = 'Token has been expired or revoked.'; document.activeElement?.blur(); __key('Escape'); return __until(() => __toast().startsWith('not sent'), 3000)`,
    ),
    '.row',
    1500,
  ],
  [
    'forward fails said',
    `const t = __toast(); window.__sendFails = ''; ${ROOM}; if (t !== 'not sent: Token has been expired or revoked. forward kept as draft.') throw new Error('toast: ' + t)`,
    '.draftrow',
    500,
  ],
  ['forward fails back', `document.activeElement?.blur(); __key('r')`, '[data-c="text"]', 300],
  [
    'forward fails kept',
    `const v = __val('[data-c="text"]'), m = __S.composer.mode; __key('D', { ctrlKey: true, shiftKey: true }); if (!v.startsWith('See this.') || m !== 'forward') throw new Error(m + ': ' + v)`,
    undefined,
    300,
  ],
  // a new mail that fails while another new mail is kept: C brings back the one that failed, then the other
  [
    'two mails',
    `document.activeElement?.blur(); __key('Escape'); __run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail X', text: 'Mail X.' })`,
    '[data-c="text"]',
    300,
  ],
  [
    'two mails send',
    SEND_1S(
      `window.__sendFails = 'server said no'; __run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail Y', text: 'Mail Y.' }); document.activeElement?.blur(); __key('Escape'); return __until(() => __toast().startsWith('not sent'), 3000)`,
    ),
    '.row',
    1500,
  ],
  [
    'two mails failed',
    `const t = __toast(); window.__sendFails = ''; document.activeElement?.blur(); __key('c'); if (t !== 'not sent: server said no. draft kept. C resume. Shift C new.') throw new Error('toast: ' + t)`,
    '[data-c="text"]',
    300,
  ],
  [
    'two mails first',
    `const v = __val('[data-c="text"]'); ${AWAY_0}; if (!v.startsWith('Mail X.')) throw new Error('C gave: ' + v)`,
    '.row',
    300,
  ],
  ['two mails second', `document.activeElement?.blur(); __key('c')`, '[data-c="text"]', 300],
  [
    'two mails both',
    `const v = __val('[data-c="text"]'); ${AWAY_0}; if (!v.startsWith('Mail Y.')) throw new Error('C gave: ' + v)`,
    '.row',
    300,
  ],
  // the throw-aways above (Ctrl+Shift+D) hold their copies' deletes till the undo wait (3 s) is over: Drafts empties then
  [
    'two mails clean',
    `return __until(() => !__drafts.size, 4000).catch(() => { throw new Error('left in Drafts: ' + [...__drafts.values()].map((m) => m.subject)); }).finally(() => { __B.send = __was.send; delete __B.saveDraft; delete __B.deleteDraft; delete __B.related; })`,
    undefined,
    0,
  ],
  // a forward on a conversation that keeps a reply, then left: the reply stays its draft and C brings back the
  // forward. Drafts can't be reached (offline), so a draft dude lets go of is gone
  ['forward over reply', `__B.saveDraft = () => Promise.reject(new Error('offline')); ${ROOM}`, '.msg', 500],
  ['forward over reply write', `__run('reply', { text: 'Plan B.', target: __S.msgs[0].id })`, '[data-c="text"]', 300],
  ['forward over reply leave', `document.activeElement?.blur(); __key('Escape')`, '.row', 300],
  ['forward over reply back', ROOM, '.draftrow', 500],
  [
    'forward over reply forward',
    `__run('forward', { to: ['a@b.c'], text: 'See this.', target: __S.msgs[0].id })`,
    '[data-c="text"]',
    300,
  ],
  [
    'forward over reply left',
    `document.activeElement?.blur(); __key('Escape'); if (__toast() !== 'draft kept. C resume. Shift C new.') throw new Error('toast: ' + __toast())`,
    '.row',
    300,
  ],
  ['forward over reply row', ROOM, '.draftrow', 500],
  [
    'forward over reply kept',
    `const d = [...document.querySelectorAll('.draftrow')].map((r) => r.textContent); document.activeElement?.blur(); __key('c'); if (d.length !== 1 || !d[0].includes('Plan B.')) throw new Error('draft rows: ' + d)`,
    '[data-c="text"]',
    300,
  ],
  [
    'forward over reply forward back',
    `const v = __val('[data-c="text"]'), m = __S.composer.mode; __key('D', { ctrlKey: true, shiftKey: true }); if (!v.startsWith('See this.') || m !== 'forward') throw new Error(m + ': ' + v)`,
    '.draftrow',
    300,
  ],
  // a forward sent from there: the reply stays its draft
  [
    'forward sent over reply',
    `__run('forward', { to: ['a@b.c'], text: 'See this.', target: __S.msgs[0].id })`,
    '[data-c="text"]',
    300,
  ],
  [
    'forward sent over reply send',
    `const set = localStorage.getItem('dude:settings'); localStorage.setItem('dude:settings', JSON.stringify({ ...JSON.parse(set), undoSeconds: 0 })); __run('send'); localStorage.setItem('dude:settings', set); return __until(() => __toast() === 'sent.').catch(() => { throw new Error('toast: ' + __toast()); }).then(() => { document.activeElement?.blur(); __key('Escape'); })`,
    '.row',
    300,
  ],
  ['forward sent over reply back', ROOM, '.draftrow', 500],
  [
    'forward sent over reply kept',
    `const d = [...document.querySelectorAll('.draftrow')].map((r) => r.textContent); document.activeElement?.blur(); __key('r'); if (d.length !== 1 || !d[0].includes('Plan B.')) throw new Error('draft rows: ' + d)`,
    '[data-c="text"]',
    300,
  ],
  [
    'forward sent over reply clean',
    `const v = __val('[data-c="text"]'); __key('D', { ctrlKey: true, shiftKey: true }); delete __B.saveDraft; if (!v.startsWith('Plan B.')) throw new Error('reply: ' + v)`,
    undefined,
    300,
  ],
  // a kept mail opened from Drafts (G D) is that kept mail: left again it is kept once, and C brings back no older
  // copy of it, nor one that was sent from there
  [
    'held draft',
    `${DRAFTS}; document.activeElement?.blur(); __key('Escape'); __run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail Y', text: 'Mail Y.' }); document.activeElement?.blur(); __key('Escape'); return __until(() => __drafts.size === 1)`,
    undefined,
    0,
  ],
  ['held draft open', OPEN_DRAFT('Mail Y.'), undefined, 0],
  [
    'held draft edit',
    `__type('[data-c="text"]', 'Mail Y, edited.'); document.activeElement?.blur(); __key('Escape'); __key('c'); return __until(() => __val('[data-c="text"]')?.startsWith('Mail Y'))`,
    undefined,
    0,
  ],
  [
    'held draft once',
    `const v = __val('[data-c="text"]'); ${AWAY_0}; __key('c'); const s = __val('[data-c="subject"]'), t = __val('[data-c="text"]'); document.activeElement?.blur(); __key('Escape'); if (!v.startsWith('Mail Y, edited.') || s) throw new Error('C gave: ' + v + ', then: ' + s + ' ' + t + '; Drafts: ' + ${IN_DRAFTS})`,
    '.row',
    0,
  ],
  [
    'held draft sent',
    `__run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail X', text: 'Mail X.' }); document.activeElement?.blur(); __key('Escape'); return __until(() => [...__drafts.values()].some((m) => m.text.startsWith('Mail X.'))).then(() => { ${OPEN_DRAFT('Mail X.')} })`,
    undefined,
    0,
  ],
  ['held draft sent go', SEND_NOW, undefined, 0],
  [
    'held draft sent gone',
    `document.activeElement?.blur(); __key('c'); const s = __val('[data-c="subject"]'); document.activeElement?.blur(); __key('Escape'); if (s || __drafts.size) throw new Error('C gave: ' + s + '; Drafts: ' + ${IN_DRAFTS})`,
    '.row',
    0,
  ],
  // two mails kept: C says so, and C again (once you leave the one it gave) brings the other; the last one says no more
  [
    'kept count',
    `__run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail A', text: 'Mail A.' }); document.activeElement?.blur(); __key('Escape'); __run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail B', text: 'Mail B.' }); document.activeElement?.blur(); __key('Escape'); __key('c'); const v = __val('[data-c="text"]'), t = __toast(); if (!v.startsWith('Mail B.') || t !== '2 kept. C again for next.') throw new Error('C gave: ' + v + ', toast: ' + t)`,
    undefined,
    0,
  ],
  [
    'kept count next',
    `document.activeElement?.blur(); __key('Escape'); const t = __toast(); __key('c'); const v = __val('[data-c="text"]'); if (t !== 'draft kept. C for next. Shift C new.' || !v.startsWith('Mail A.') || __toast() !== '2 kept. C again for next.') throw new Error('left: ' + t + ', C gave: ' + v + ', ' + __toast())`,
    undefined,
    0,
  ],
  [
    'kept count last',
    `const n = () => [...document.querySelectorAll('#toast > div')].filter((d) => d.textContent.includes('for next')).length, was = n(); ${AWAY_0}; __key('c'); const v = __val('[data-c="text"]'); ${AWAY_0}; if (!v.startsWith('Mail B.') || n() !== was || __drafts.size) throw new Error('C gave: ' + v + ', toasts: ' + n() + ' (' + was + '); Drafts: ' + ${IN_DRAFTS})`,
    '.row',
    0,
  ],
  // with a draft kept, C brings it back and Shift+C writes a blank mail, the kept one still kept (IM3)
  [
    'new mail',
    `__run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail N', text: 'Mail N.' }); document.activeElement?.blur(); __key('Escape'); const t = __toast(); __key('C', { shiftKey: true }); if (t !== 'draft kept. C resume. Shift C new.' || __S.screen !== 'compose' || __val('[data-c="subject"]') !== '' || __val('[data-c="to"]') !== '') throw new Error('toast: ' + t + ', Shift+C gave: ' + __S.screen + ' ' + __val('[data-c="subject"]'))`,
    undefined,
    0,
  ],
  // on the compose page with no field focused, 0 shows the day beside the mail and - = + move it; nothing is typed
  [
    'compose day keys',
    `document.activeElement?.blur(); const day = __S.calDay, p0 = __S.pane; __key('0'); if (__S.pane === p0) throw new Error('0 did nothing'); if (__S.pane !== 'calendar') __key('0'); return __until(() => document.querySelector('.cal-pane')).then(() => { __key('='); const d1 = __S.calDay; __key('-'); __key('+'); __key('-'); if (d1 <= day || __S.calDay !== day) throw new Error('day moved ' + (d1 - day) + ', back ' + (__S.calDay - day)); if (__S.pane !== p0) __key('0'); if (__S.pane !== p0 || __S.screen !== 'compose' || __val('[data-c="to"]') !== '' || __val('[data-c="subject"]') !== '') throw new Error('pane ' + __S.pane + ', ' + __S.screen + ', to ' + __val('[data-c="to"]')); })`,
    undefined,
    0,
  ],
  [
    'new mail kept',
    `document.activeElement?.blur(); __key('Escape'); __key('c'); const s = __val('[data-c="subject"]'); ${AWAY_0}; if (s !== 'Mail N') throw new Error('C gave: ' + s)`,
    '.row',
    0,
  ],
  // send later's someday says the date the mail goes out; remind's stays a shrug (IM8)
  [
    'later someday',
    `__run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail S8', text: 'Mail S8.' }); __press('send-later')`,
    '.cmd li',
    300,
  ],
  [
    'later someday date',
    `const r = [...document.querySelectorAll('.cmd li')].find((l) => l.textContent.startsWith('someday')), d = new Date(Date.now() + 90 * 864e5); if (!r || r.textContent.includes('ツ') || !r.textContent.includes(d.toLocaleDateString([], { day: 'numeric', month: 'short' }))) throw new Error('someday reads: ' + r?.textContent); __key('Escape'); document.activeElement?.blur(); ${AWAY_0}`,
    '.row',
    300,
  ],
  ['remind someday', `__key('h')`, '.cmd li', 300],
  [
    'remind someday shrug',
    `const r = [...document.querySelectorAll('.cmd li')].find((l) => l.textContent.startsWith('someday')); if (!r?.textContent.includes('(ツ)')) throw new Error('someday reads: ' + r?.textContent); __key('Escape')`,
  ],
  // a mail open on the compose screen: a plan's step that writes a new one says so, and keeps none that never opens
  [
    'compose busy',
    `__key('g'); __key('i'); return __until(() => !!document.querySelector('.row')).then(() => { __run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail Z', text: 'Mail Z.' }); return __fails('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail Y' }, 'mail open already. send or leave it first.'); })`,
    undefined,
    0,
  ],
  [
    'compose busy none',
    `__key('D', { ctrlKey: true, shiftKey: true }); __key('c'); const s = __val('[data-c="subject"]'); document.activeElement?.blur(); __key('Escape'); if (s) throw new Error('C gave: ' + s)`,
    '.row',
    0,
  ],
  // a kept mail C brought back, cleared and left: it goes, and its copy in Drafts goes too
  [
    'cleared draft',
    `__run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail W', text: 'Mail W.' }); document.activeElement?.blur(); __key('Escape'); return __until(() => __drafts.size === 1).then(() => { __key('c'); __type('[data-c="to"]', ''); __type('[data-c="subject"]', ''); __type('[data-c="text"]', ''); document.activeElement?.blur(); __key('Escape'); return __until(() => !__drafts.size, 1000).catch(() => { throw new Error('left in Drafts: ' + ${IN_DRAFTS}); }); })`,
    '.row',
    0,
  ],
  // a reply open, then / and a search: the reply stays with its conversation as its draft, whether the search
  // opens another mail or Esc goes back
  [
    'search reply',
    `__key('g'); __key('a'); return __until(() => ${LISTED}).then(() => { ${ROOM}; return __until(() => __S.msgs.length > 0); })`,
    undefined,
    0,
  ],
  [
    'search reply write',
    `__run('reply', { text: 'Plan S.', target: __S.msgs[0].id }); localStorage.setItem('dude:recent:' + __S.account.email, JSON.stringify(['a'])); document.activeElement?.blur(); __key('/'); return __until(() => !!document.querySelector('.recent'))`,
    undefined,
    0,
  ],
  [
    'search reply other',
    `document.querySelector('.recent').click(); return __until(() => [...document.querySelectorAll('.row')].find((r) => !r.textContent.includes('Room booking'))).then((r) => { r.click(); return __until(() => __S.screen === 'thread'); })`,
    undefined,
    0,
  ],
  [
    'search reply kept',
    `document.activeElement?.blur(); __key('Escape'); __key('g'); __key('a'); return __until(() => ${LISTED}).then(() => { ${ROOM}; return __until(() => document.querySelector('.draftrow')?.textContent.includes('Plan S.')); })`,
    undefined,
    0,
  ],
  // the first Esc shuts the words the empty box lists, the second leaves the search
  [
    'search reply esc',
    `document.activeElement?.blur(); __key('r'); document.activeElement?.blur(); __key('/'); __key('Escape'); __key('Escape'); return __until(() => __S.screen === 'thread' && document.querySelector('.draftrow')?.textContent.includes('Plan S.'))`,
    undefined,
    0,
  ],
  [
    'search reply clean',
    `document.activeElement?.blur(); __key('r'); __key('D', { ctrlKey: true, shiftKey: true })`,
    undefined,
    0,
  ],
  // a notification clicked while a new mail is being written: its conversation opens, and the mail is kept (C)
  [
    'notice',
    `__run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail N', text: 'Mail N.' }); __notified(__S.threads.find((t) => t.subject.includes('Room booking')).id); return __until(() => __S.screen === 'thread' && __S.open.subject.includes('Room booking'))`,
    undefined,
    0,
  ],
  [
    'notice kept',
    `document.activeElement?.blur(); __key('Escape'); __key('c'); const v = __val('[data-c="text"]'); __key('D', { ctrlKey: true, shiftKey: true }); if (!v.startsWith('Mail N.')) throw new Error('C gave: ' + v)`,
    '.row',
    0,
  ],
  // Shift C on the compose page, no field focused: a blank new mail, the open one kept, as Shift C does everywhere (UR5)
  [
    'compose shift c',
    `__run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail S', text: 'Mail S.' }); document.activeElement?.blur(); __key('C', { shiftKey: true }); const got = __S.screen + ' ' + __val('[data-c="subject"]') + ' ' + __val('[data-c="to"]'), t = __toast(); document.activeElement?.blur(); __key('Escape'); __key('c'); const v = __val('[data-c="text"]'); __key('D', { ctrlKey: true, shiftKey: true }); if (got !== 'compose  ' || !t.startsWith('draft kept.') || !v.startsWith('Mail S.')) throw new Error('Shift C gave: ' + got + ', toast: ' + t + ', C gave: ' + v)`,
    '.row',
    0,
  ],
  // a send that fails because the login is dead: the bar asks you to log in again, and the toast still says the mail
  // didn't go and where it is
  [
    'login dead',
    `window.__wasSend = __B.send; __B.send = () => Promise.reject(new Error('SIGNIN_NEEDED Token has been expired or revoked.')); __run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail L', text: 'Mail L.' }); const set = localStorage.getItem('dude:settings'); localStorage.setItem('dude:settings', JSON.stringify({ ...JSON.parse(set), undoSeconds: 0 })); __run('send'); localStorage.setItem('dude:settings', set); return __until(() => document.querySelector('.authbar') && __toast().startsWith('not sent')).then(() => { if (__toast() !== 'not sent: sign-in dead. draft kept. C resume. Shift C new.') throw new Error('toast: ' + __toast()); })`,
    undefined,
    0,
  ],
  // the bar sits under the app, not over it, and the app's top stays where it was: only what sits on its bottom edge rises
  // (IM15, UR3). Toasts rise above it
  [
    'login dead bar',
    `const a = document.querySelector('.authbar').getBoundingClientRect(), s = document.querySelector('.shell').getBoundingClientRect(), t = document.querySelector('#toast').getBoundingClientRect(); if (s.top !== 0) throw new Error('the app moved down: ' + s.top); if (a.top < s.bottom) throw new Error('the bar covers the app: ' + a.top + ' over ' + s.bottom); if (t.bottom > a.top) throw new Error('a toast over the bar: ' + t.bottom + ' past ' + a.top)`,
  ],
  [
    'login dead kept',
    `__B.send = __wasSend; __click('[data-a="relogin"]'); return __until(() => !document.querySelector('.authbar')).then(() => { __key('c'); const v = __val('[data-c="text"]'); __key('D', { ctrlKey: true, shiftKey: true }); if (!v.startsWith('Mail L.')) throw new Error('C gave: ' + v); return __until(() => ![...__drafts.values()].some((m) => m.subject === 'Mail L'), 4000); })`, // the 3 s undo, then its copy goes
    '.row',
    0,
  ],
  // a reply's older copy left in Drafts (the delete after a save failed, or the server gives no uids), its Message-ID
  // another save's of the same draft: sending the reply takes every copy of it out of Drafts, so none comes back as the
  // conversation's draft. Room booking's copies come in as other servers give them, by related
  [
    'reply copy',
    `__B.deleteDraft = async (u, key) => { __drafts.delete(u); for (const [k, m] of __drafts) if (key && m.messageId?.startsWith('<dude.draft.' + key + '.')) __drafts.delete(k); }; window.__rel = 0; __B.related = async (t) => { const r = t.subject.includes('Room booking') ? [...__drafts].filter(([, m]) => m.subject.startsWith('Re: ')).map(([u, m]) => ({ id: 'dr' + u, uid: u, folder: 'drafts', draft: true, subject: m.subject, messageId: m.messageId, date: Date.now(), from: { name: 'You', address: 'you@example.edu' }, to: [{ name: '', address: m.to }], text: m.text, attachments: [] })) : []; __rel++; return r; }; __key('g'); __key('a'); return __until(() => ${LISTED}).then(() => { ${ROOM}; return __until(() => __S.msgs.length > 0); })`,
    undefined,
    0,
  ],
  [
    'reply copy write',
    `__run('reply', { text: 'Plan O.', target: __S.msgs[0].id }); document.activeElement?.blur(); __key('Escape'); return __until(() => __drafts.size === 1).then(() => { const [, m] = [...__drafts][0]; __drafts.set(990, { ...m, text: 'Plan O, older.', messageId: m.messageId?.replace('@', '0@') }); })`,
    undefined,
    0,
  ],
  [
    'reply copy send',
    `${ROOM}; return __until(() => document.querySelector('.draftrow')?.textContent.includes('Plan O.')).then(() => { document.activeElement?.blur(); __key('r'); return __until(() => __val('[data-c="text"]')?.startsWith('Plan O.')); }).then(() => { ${SEND_NOW} })`,
    undefined,
    0,
  ],
  [
    'reply copy gone',
    `document.activeElement?.blur(); __key('Escape'); const n = __rel; ${ROOM}; return __until(() => __rel > n).then(() => { const d = [...document.querySelectorAll('.draftrow')].map((r) => r.textContent); delete __B.related; if (d.length || __drafts.size) throw new Error('draft rows: ' + d + '; Drafts: ' + ${IN_DRAFTS}); })`,
    undefined,
    0,
  ],
  // a look at the conversation that answers only after its reply went, with the reply's copy from before it left
  // Drafts: that copy shows no draft row, then or when the conversation opens again (R on it would send it twice)
  [
    'late copy write',
    `window.__lates = []; window.__holdRel = false; __B.related = (t) => { const r = t.subject.includes('Room booking') ? [...__drafts].filter(([, m]) => m.subject.startsWith('Re: ')).map(([u, m]) => ({ id: 'dr' + u, uid: u, folder: 'drafts', draft: true, subject: m.subject, messageId: m.messageId, date: Date.now(), from: { name: 'You', address: 'you@example.edu' }, to: [{ name: '', address: m.to }], text: m.text, attachments: [] })) : []; return __holdRel ? new Promise((ok) => __lates.push(() => ok(r))) : Promise.resolve(r); }; __run('reply', { text: 'Plan L.', target: __S.msgs[0].id }); document.activeElement?.blur(); __key('Escape'); return __until(() => __drafts.size === 1).then(() => new Promise((r) => setTimeout(r)))`,
    undefined,
    0,
  ],
  [
    'late copy send',
    `__holdRel = true; ${ROOM}; return __until(() => __lates.length > 0).then(() => { document.activeElement?.blur(); __key('r'); return __until(() => __val('[data-c="text"]')?.startsWith('Plan L.')); }).then(() => { ${SEND_NOW} }).then(() => { __holdRel = false; for (const f of __lates) f(); return new Promise((r) => setTimeout(r, 50)); }).then(() => { const d = [...document.querySelectorAll('.draftrow')].map((r) => r.textContent); if (d.length || __drafts.size) throw new Error('draft rows: ' + d + '; Drafts: ' + ${IN_DRAFTS}); document.activeElement?.blur(); __key('Escape'); ${ROOM}; return __until(() => __S.open?.subject.includes('Room booking') && __S.msgs.length > 0); }).then(() => new Promise((r) => setTimeout(r, 50))).then(() => { const d = [...document.querySelectorAll('.draftrow')].map((r) => r.textContent); delete __B.related; if (d.length) throw new Error('opened again, draft rows: ' + d); })`,
    undefined,
    0,
  ],
  // Sign Out: what's kept (a mail for C, a conversation's reply) stays with its account. The next account's C gives none
  // of it, its conversations show no draft of it, and no save or delete of it reaches that account. Signed in again,
  // the first account finds them in Drafts (the reply its conversation's draft), and C gives back only what earlier
  // steps kept that Drafts lacks
  [
    'sign out',
    `__drafts.clear(); window.__me = __S.account.email; window.__wrong = []; const save = __B.saveDraft, del = __B.deleteDraft; __B.saveDraft = (m) => { if (__S.account?.email !== __me) __wrong.push('save ' + m.text); return save(m); }; __B.deleteDraft = (u, k) => { if (__S.account?.email !== __me) __wrong.push('delete ' + u); return del(u, k); }; document.activeElement?.blur(); __key('Escape'); __key('g'); __key('a'); return __until(() => ${LISTED}).then(() => { __run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail K', text: 'Mail K.' }); document.activeElement?.blur(); __key('Escape'); ${ROOM}; return __until(() => __S.open?.subject.includes('Room booking') && __S.msgs.length > 0); }).then(() => { __run('reply', { text: 'Plan K.', target: __S.msgs[0].id }); document.activeElement?.blur(); __key('Escape'); return __until(() => __drafts.size === 2); }).then(() => { window.__acc = __B.accounts; __B.accounts = async () => [{ ...(await __acc.call(__B))[0], email: 'other@example.edu' }]; return __press('sign-out'); }).then(() => { return __until(() => !!document.querySelector('[data-a="start"]')).then(() => { __click('[data-a="start"]'); return __until(() => !!document.querySelector('[data-a="demo"]')); }).then(() => __click('[data-a="demo"]')); }).then(() => __until(() => __S.account?.email === 'other@example.edu' && !!document.querySelector('.row'))).then(() => { __key('g'); __key('a'); return __until(() => ${LISTED}); })`,
    undefined,
    0,
  ],
  [
    'sign out none',
    `__key('c'); const v = __val('[data-c="text"]') || ''; document.activeElement?.blur(); __key('Escape'); if (/Mail K|Plan K/.test(v)) throw new Error('C gave the other account its ' + v); ${ROOM}; return __until(() => __S.open?.subject.includes('Room booking') && !!document.querySelector('.msg')).then(() => { const d = [...document.querySelectorAll('.draftrow')].map((r) => r.textContent); if (d.length) throw new Error('draft rows: ' + d); if (__drafts.size !== 2) throw new Error('Drafts: ' + ${IN_DRAFTS}); if (__wrong.length) throw new Error('to other@example.edu: ' + __wrong); })`,
    undefined,
    0,
  ],
  [
    'sign out back',
    `document.activeElement?.blur(); __key('Escape'); __B.accounts = __acc; let n = 0; return __press('sign-out').then(() => { n = JSON.parse(localStorage.getItem('dude:kept:' + __me) || '[]').length; return ${DEMO_IN}; }).then(() => __until(() => __S.account?.email === __me && !!document.querySelector('.row'))).then(() => n && __until(() => __toast().endsWith('C resume. Shift C new.'))).then(() => { const got = []; for (let i = 0; i < n; i++) { __key('c'); got.push((__val('[data-c="text"]') || '').split('\\n')[0]); __key('D', { ctrlKey: true, shiftKey: true }); } if (got.some((v) => /Mail K|Plan K/.test(v))) throw new Error('C gave what Drafts has: ' + got); if (__wrong.length) throw new Error('to other@example.edu: ' + __wrong); ${RELATED}; __key('g'); __key('a'); return __until(() => ${LISTED}); }).then(() => { ${ROOM}; return __until(() => document.querySelector('.draftrow')?.textContent.includes('Plan K.')).catch(() => { throw new Error('no draft row Plan K; Drafts: ' + ${IN_DRAFTS}); }); }).then(() => { document.activeElement?.blur(); __key('Escape'); __key('g'); __key('d'); return __until(() => [...document.querySelectorAll('.row')].some((r) => r.textContent.includes('Mail K'))); })`,
    undefined,
    0,
  ],
  // AP8: a send a sign-out stops in its undo wait settles: a plan step awaiting it stops, in the words the next start
  // says. The mail comes back for C
  [
    'send stop out',
    "document.activeElement?.blur(); __key('Escape'); __run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail W', text: 'Mail W.' }); " +
      `const set = localStorage.getItem('dude:settings'); localStorage.setItem('dude:settings', JSON.stringify({ ...JSON.parse(set), undoSeconds: 60 })); const p = __run('send'); localStorage.setItem('dude:settings', set); let said = null; p.then(() => { said = 'went'; }, (e) => { said = e.message; }); return __press('sign-out').then(() => __until(() => said !== null, 2000)).then(() => { if (said !== 'not sent: you signed out before it went.') throw new Error('send said: ' + said); return ${DEMO_IN}; }).then(() => __until(() => __S.account?.email === __me && !!document.querySelector('.row'))).then(() => __until(() => __toast() === 'not sent: you signed out before it went. C resume. Shift C new.')).then(() => { document.activeElement?.blur(); __key('c'); const v = __val('[data-c="subject"]'); ${AWAY_0}; if (v !== 'Mail W') throw new Error('C gave: ' + v); })`,
    undefined,
    0,
  ],
];
