// The smoke's shared snippets: the steps' js pieces and the step type (smoke.ts runs them, smoke/<chapter>.ts holds them)
// Edit Series from the palette, on the date `find` gives
export const editSeries = (n: string, find: string): [string, string, string?, number?][] => [
  [`${n} open`, `${find}.click()`, '[data-e="when"]', 300],
  [`${n} cmd`, `__key('k', { ctrlKey: true })`, '.cmd input', 200],
  [`${n} pick`, `__type('.cmd input', 'edit series')`, '.cmd li', 100],
  [`${n} go`, `__key('Enter')`, undefined, 300],
];
// what 'ev calls' sends, as 0.5.13's form sent it (times as tomorrow's clock reads them, the new event's ids as ID and EV)
export const EV_CALLS =
  '[["calCreate",{"id":"EV","title":"Probe ev","start":"10:00","end":"11:00","allDay":false,"showAs":"busy","where":"","notes":"n1","guests":["pat@x.com"]}],["calUpdate","ID",{"id":"EV","title":"Probe ev","start":"12:00","end":"13:00","allDay":false,"showAs":"busy","where":"","notes":"n1","attendees":[]}],["calUpdate","ID",{"id":"EV","title":"Probe ev","start":"12:00","end":"13:00","allDay":false,"showAs":"busy","where":"","notes":"n1","guests":["pat@x.com","sam@x.com"],"attendees":[]}],["calRoomsFree",["u357@example.edu"],"12:00","13:00",null],["calUpdate","ID",{"id":"EV","title":"Probe ev","start":"12:00","end":"13:00","allDay":false,"showAs":"busy","where":"Main building, U357 (Studio) [8]","notes":"n1","attendees":[],"room":{"name":"Main building, U357 (Studio) [8]","address":"u357@example.edu"}}]]';
export const SERIES = `[...document.querySelectorAll('.cal-ev')].find((c) => c.textContent.includes('Series test'))`;
export const TEAM = `[...document.querySelectorAll('.cal-chip')].find((c) => c.textContent === 'Team day')`;
// the blocks of C12's series, left to right
export const MAILSER = `[...document.querySelectorAll('.cal-ev')].filter((c) => c.textContent.includes('Mail series'))`;
// the week shown isn't today's: Edit Series didn't send it to the series' first date
export const AWAY = `if (document.querySelector('.wk-dh.today')) throw new Error('week went to the first date')`;

// each key pressed until the pick stays put, from the calendar `box` at its top: every pick in `box` must be in view
// (`el` is the picked element, `id` names it), and `box` must have scrolled `min` times
export const inView = (box: string, el: string, id: string, keys: string[], min: number) =>
  `const b = document.querySelector('${box}'), wait = () => new Promise((r) => setTimeout(r, 20)); let moved = 0; return (async () => { b.scrollTop = 0; await wait(); for (const key of ${JSON.stringify(keys)}) { for (let i = 0; i < 60; i++) { const was = ${id}, top = b.scrollTop; __key(key); await wait(); if (${id} === was) break; if (b.scrollTop !== top) moved++; const s = ${el}, br = b.getBoundingClientRect(), sr = s.getBoundingClientRect(); if (s.closest('${box}') && (sr.top < br.top - 1 || sr.bottom > br.bottom + 1)) throw new Error(key + ' to ' + ${id} + ': out of view at ' + b.scrollTop); } } if (moved < ${min}) throw new Error('scrolled ' + moved + ' times'); })()`;

// Attach with the file picker stubbed: it picks `file`
export const PICK = (file: string) =>
  `const click = HTMLInputElement.prototype.click; HTMLInputElement.prototype.click = function () { HTMLInputElement.prototype.click = click; const d = new DataTransfer(); d.items.add(new File(['plan'], '${file}', { type: 'text/plain' })); this.files = d.files; this.onchange(); }; __press('attach-files')`;
// a reply to the conversation's first mail with the file `file`
export const attachFile = (n: string, file: string): [string, string, string?, number?] => [
  `${n} attach`,
  `__run('reply', { text: 'Plan attached.', target: __S.msgs[0].id }); ${PICK(file)}`,
  '.cfile',
  300,
];
// that reply, sent at once (no undo wait)
export const replyWithFile = (n: string, file: string): [string, string, string?, number?][] => [
  attachFile(n, file),
  [
    `${n} send`,
    `const set = localStorage.getItem('dude:settings'); localStorage.setItem('dude:settings', JSON.stringify({ ...JSON.parse(set), undoSeconds: 0 })); __run('send'); return __until(() => __toast() === 'sent.', 3000).catch(() => { throw new Error('toast: ' + __toast()); }).finally(() => localStorage.setItem('dude:settings', set))`,
    undefined,
    200,
  ],
];
// send with a 1 s undo wait, then the js `then` while it waits
export const SEND_1S = (then: string) =>
  `const set = localStorage.getItem('dude:settings'); localStorage.setItem('dude:settings', JSON.stringify({ ...JSON.parse(set), undoSeconds: 1 })); __run('send'); localStorage.setItem('dude:settings', set); ${then}`;
// the open conversation's file chip by name, clicked
export const FILE = (name: string) =>
  `[...document.querySelectorAll('.att')].find((a) => a.textContent.includes('${name}')).click()`;
// the side pane's mail from the sender, by subject
export const PANE_SUBJ = `[...document.querySelectorAll('.contact [data-open] .subj')].map((s) => s.textContent).join('|')`;
// the search zzodd gives n mails (Odd sender 1, 2, …, newest first), from `a`, and the side pane beside it shows that
// sender a moment later (the pane's searches go in __asks). A stand-in keeps the demo's own function to put back
// (__srch): B's is wrapped (core.ts guard), and putting a wrapped one back wraps it twice, one more tick on every call
export const ONE_FROM = (a: string, n = 1) =>
  `window.__asks = []; window.__srch = __demo.search; __B.search = (q) => (__asks.push(q), q === 'zzodd' ? Promise.resolve({ threads: Array.from({ length: ${n} }, (_, i) => ({ id: 'odd:' + (i + 1), folder: 'INBOX', uids: [i + 1], subject: 'Odd sender ' + (i + 1), from: { name: 'Odd', address: '${a}' }, to: [], date: Date.now() - i * 6e4, unread: false, starred: false, list: false, count: 1, snippet: 'odd.', size: 1 })), partial: false }) : __srch.call(__B, q)); __key('/'); __type('.sq', 'zzodd'); __key('Enter'); return __until(() => __S.view === 'search' && !__S.loading && document.querySelector('.contact .em')?.textContent === '${a}').then(() => new Promise((r) => setTimeout(r, 300)))`;
// the palette's rows for `words`, then back where it was
export const CMD_ROWS = (words: string) =>
  `__key('k', { ctrlKey: true }); __type('.cmd input', '${words}'); return new Promise((r) => setTimeout(r, 50)).then(() => { const t = [...document.querySelectorAll('.cmd li .t')].map((x) => x.textContent); __key('Escape'); return t; })`;
export const ROOM = `[...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Room booking')).click()`;
// All Mail drawn, Room booking in it (earlier steps take it out of the inbox; the rows of the folder before can stay a
// moment after G A)
export const LISTED = `__S.view === 'all' && !__S.loading && [...document.querySelectorAll('.row')].some((r) => r.textContent.includes('Room booking'))`;
// a Drafts folder in the page (uids from 981): saves and deletes land in __drafts, G D lists it, and a mail in it
// opens as the server gives it
export const DRAFTS = `window.__drafts = new Map(); let uid = 980; window.__was = { list: __B.list, thread: __B.thread }; __B.saveDraft = async (m) => { __drafts.set(++uid, m); if (m.replaceUid) __drafts.delete(m.replaceUid); return { uid }; }; __B.deleteDraft = async (u) => { __drafts.delete(u); }; __B.list = (v) => (v === 'drafts' ? Promise.resolve([...__drafts].map(([u, m]) => ({ id: 'dr' + u, uid: u, folder: 'drafts', draft: true, subject: m.subject, from: { name: 'Me', address: 'me@x.y' }, to: [{ name: '', address: m.to }], snippet: m.text, date: Date.now(), unread: false }))) : __was.list.call(__B, v)); __B.thread = (t, o) => (String(t.id).startsWith('dr') ? Promise.resolve([{ id: t.id, uid: t.uid, folder: 'drafts', draft: true, subject: t.subject, from: t.from, to: t.to, date: Date.now(), text: __drafts.get(t.uid).text, html: __drafts.get(t.uid).html, messageId: __drafts.get(t.uid).messageId, inReplyTo: __drafts.get(t.uid).inReplyTo, attachments: [] }]) : __was.thread.call(__B, t, o))`;
// G D, then the mail in Drafts whose row has `text` opens
export const OPEN_DRAFT = (text: string) =>
  `__key('g'); __key('d'); return __until(() => [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('${text}'))).then((r) => { r.click(); return __until(() => __val('[data-c="text"]')?.startsWith('${text}')); })`;
// send at once (no undo wait), done once the toast says so
export const SEND_NOW = `const set = localStorage.getItem('dude:settings'); localStorage.setItem('dude:settings', JSON.stringify({ ...JSON.parse(set), undoSeconds: 0 })); __run('send'); localStorage.setItem('dude:settings', set); return __until(() => __toast() === 'sent.')`;
// from the sign-in screen into the demo
export const DEMO_IN = `__until(() => !!document.querySelector('[data-a="start"]')).then(() => { __click('[data-a="start"]'); return __until(() => !!document.querySelector('[data-a="demo"]')); }).then(() => __click('[data-a="demo"]'))`;
// send with a 60 s undo wait (it waits), or with none (it goes at once)
export const SEND_60 = `{ const set = localStorage.getItem('dude:settings'); localStorage.setItem('dude:settings', JSON.stringify({ ...JSON.parse(set), undoSeconds: 60 })); __run('send'); localStorage.setItem('dude:settings', set); }`;
// the undo wait, in seconds, from now on: a throw-away reads it when it's made
export const UNDO = (n: number) =>
  `localStorage.setItem('dude:settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('dude:settings') || '{}'), undoSeconds: ${n} }))`;
// thrown away (Ctrl+Shift+D) with no undo wait: its copies leave Drafts at once
// the effort steps' stubs of main's ai calls (the 'ai off' step's, smaller): Claude Code found, an OpenRouter key that
// works, X: Think takes reasoning (its top provider answers 32000 at most) and X: Plain does not; __ef holds each call,
// __efRows the effort list's rows, __efBad the effort's red hint. Settings opens after (Ctrl+,)
export const EFFORT_AI = `window.__ef = []; const rec = (k, f) => { __B[k] = (...a) => (__ef.push([k, ...a]), f(...a)); }; rec('aiSetup', async () => ({ key: true, kept: 'keyring', claude: true })); rec('aiModels', async (p) => (p === 'claude' ? { models: ['sonnet', 'opus'].map((id) => ({ id, name: id })), key: null } : { models: [{ id: 'x/think', name: 'X: Think', thinks: true, maxOut: 32000 }, { id: 'x/plain', name: 'X: Plain' }], key: { ok: true, keyLeft: null, used: 1, left: 2 } })); rec('ai', async () => ({ json: { answer: 'hi.' }, usage: { input: 10, output: 2, cost: null, ms: 5 } })); rec('aiStop', async () => {}); window.__efRows = () => [...document.querySelectorAll('#sugg-aieffort .sg b')].map((b) => b.textContent).join(); window.__efPicked = () => document.querySelector('#sugg-aieffort .sg[aria-selected="true"] b')?.textContent ?? null; window.__efSet = () => JSON.parse(localStorage.getItem('dude:settings')); window.__efBad = () => document.getElementById('ai-effort-bad')?.textContent ?? null; window.__efAsk = () => { const n = __ef.filter((c) => c[0] === 'ai').length; document.activeElement?.blur(); __click('[data-a="ai-test"]'); return __until(() => __ef.filter((c) => c[0] === 'ai').length > n).then(() => __ef.filter((c) => c[0] === 'ai').at(-1)[1]); }`;
export const AWAY_0 = `{ const set = localStorage.getItem('dude:settings'); localStorage.setItem('dude:settings', JSON.stringify({ ...JSON.parse(set), undoSeconds: 0 })); __key('D', { ctrlKey: true, shiftKey: true }); localStorage.setItem('dude:settings', set); }`;
export const SEND_0 = `{ const set = localStorage.getItem('dude:settings'); localStorage.setItem('dude:settings', JSON.stringify({ ...JSON.parse(set), undoSeconds: 0 })); __run('send'); localStorage.setItem('dude:settings', set); }`;
// Room booking's replies in Drafts come with it, as other servers give them. Only its own: another conversation's
// reply (Sure., which the start saves back) would be a draft row here, and the newer by a clock tick is the one shown
export const RELATED = `__B.related = async (t) => (t.subject.includes('Room booking') ? [...__drafts].filter(([, m]) => m.subject.startsWith('Re: Room booking')).map(([u, m]) => ({ id: 'dr' + u, uid: u, folder: 'drafts', draft: true, subject: m.subject, messageId: m.messageId, date: Date.now(), from: { name: 'You', address: 'you@example.edu' }, to: [{ name: '', address: m.to }], text: m.text, attachments: [] })) : [])`;
// what Drafts holds: each mail's first line
export const IN_DRAFTS = `[...__drafts.values()].map((m) => m.text.split('\\n')[0]).sort().join(', ')`;
export const OTHER = `[...document.querySelectorAll('.row')].find((r) => !r.textContent.includes('Room booking')).click()`;
// from another mail back to Room booking: the reply that didn't go out is its draft, text and file, and no copy of it shows
export const backToDraft = (n: string, file: string): [string, string, string?, number?][] => [
  [`${n} leave`, `document.activeElement?.blur(); __key('Escape')`, '.row', 300],
  [`${n} room`, ROOM, '.draftrow', 500],
  [
    `${n} kept`,
    `if ([...document.querySelectorAll('.att')].some((a) => a.textContent.includes('${file}')) || [...document.querySelectorAll('.msg .dt')].some((d) => d.textContent === 'sending…')) throw new Error('a copy of it shows'); if (!document.querySelector('.draftrow').textContent.includes('Plan attached.')) throw new Error('draft row: ' + document.querySelector('.draftrow').textContent); document.activeElement?.blur(); __key('r')`,
    '[data-c="text"]',
    300,
  ],
  [
    `${n} kept file`,
    `if (!__val('[data-c="text"]').startsWith('Plan attached.') || !document.querySelector('.cfile')?.textContent.includes('${file}')) throw new Error('reply: ' + __val('[data-c="text"]')); __key('D', { ctrlKey: true, shiftKey: true })`,
    undefined,
    300,
  ],
];

// the To row, its caret, its pills (their hover) and its text, checked
export const T = `'[data-c="to"]'`;
export const caret = (n: string) =>
  `if (__ed(document.querySelector(${T})).caret() !== ${n}) throw new Error('caret at ' + __ed(document.querySelector(${T})).caret());`;
export const pillsAre = (want: string) =>
  `if (JSON.stringify(__pills('to')) !== JSON.stringify(${want})) throw new Error('pills ' + JSON.stringify(__pills('to')));`;
export const toIs = (want: string) =>
  `if (__val(${T}) !== ${want}) throw new Error('to ' + JSON.stringify(__val(${T})));`;
// a click in the To row, right of its last pill, as the mouse gives it
export const CLICK_PAST = `{ const r = document.querySelector(${T}).getBoundingClientRect(), x = r.right - 20, y = r.top + r.height / 2, el = document.elementFromPoint(x, y); for (const type of ['mousedown', 'mouseup']) el.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true, button: 0, detail: 1 })); }`;
// a click right of the To row's first line, which wraps to three to five: between its last pill and the row's edge
export const CLICK_PAST_TOP = `{ const r = document.querySelector(${T}).getBoundingClientRect(), ps = [...document.querySelectorAll('[data-c="to"] .cm-pill')].map((p) => p.getBoundingClientRect()), lines = new Set(ps.map((p) => p.top)).size, last = ps.filter((p) => p.top === ps[0].top).at(-1), x = (last.right + r.right) / 2, y = last.top + last.height / 2, el = document.elementFromPoint(x, y); if (lines < 3 || lines > 5 || r.right - last.right < 8) throw new Error(lines + ' lines, ' + (r.right - last.right) + ' px past'); for (const type of ['mousedown', 'mouseup']) el.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true, button: 0, detail: 1 })); }`;
// the pills steps' conversation, one opened before them, so it is in the window's cache. An open shows the cached
// messages first and takes the server's only when they differ: the stub's have other ids (__otherIds), a step waits for
// them, and after it opens the conversation again on the real ones (the cache then holds what it held before)
export const NOTES = `[...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Course assistants meeting notes'))`;
export const STUBBED = (stub: string) => `__until(() => __S.msgs.at(-1)?.from?.address === '${stub}')`;
export const REAL_AGAIN = (stub: string) =>
  `__until(() => document.querySelector('.row')).then(() => { ${NOTES}.click(); return __until(() => __S.msgs.length && !__S.msgs.some((m) => m.from?.address === '${stub}')); }).then(() => { __key('Escape'); return __until(() => !!document.querySelector('.row')); })`;
// [what, js run in the page, a selector that must then be there, ms to wait at most: until the selector shows if it
// wasn't there before, else until the page is quiet (__quiet); js after sleep: sleeps the whole wait]
export type Step = [string, string, string?, number?];
// weeks start on Monday, as 'settings monday' leaves them for every chapter after the board's in one window
export const MONDAY = `localStorage.setItem('dude:cal:monday', 'true')`;
// a chapter's first step: the demo signed in, its inbox listed; monday: with weeks that start on Monday
export const START = (title: string, monday = false): Step => [
  `${title} start`,
  `${monday ? `${MONDAY}; ` : ''}return ${DEMO_IN}`,
  '.row',
  2000,
];
