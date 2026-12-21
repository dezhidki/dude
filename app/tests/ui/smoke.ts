// UI smoke test: the screens in a real (hidden) window, built with Solid's development checks, driven
// through a short demo session. It fails on a screen that doesn't show up, an uncaught error, or any
// console warning or error (Solid reports ignored store writes and other slips as warnings).
// Run: npm run smoke (CI runs it under xvfb on Linux). The steps run in chapters, each in its own window, side by side
// (CHAPTERS).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app, BrowserWindow } from 'electron';

const dist = path.resolve(process.argv.at(-1) ?? 'dist-dev');

// Edit Series from the palette, on the date `find` gives
const editSeries = (n: string, find: string): [string, string, string?, number?][] => [
  [`${n} open`, `${find}.click()`, '[data-e="when"]', 300],
  [`${n} cmd`, `__key('k', { ctrlKey: true })`, '.cmd input', 200],
  [`${n} pick`, `__type('.cmd input', 'edit series')`, '.cmd li', 100],
  [`${n} go`, `__key('Enter')`, undefined, 300],
];
// what 'ev calls' sends, as 0.5.13's form sent it (times as tomorrow's clock reads them, the new event's ids as ID and EV)
const EV_CALLS =
  '[["calCreate",{"id":"EV","title":"Probe ev","start":"10:00","end":"11:00","allDay":false,"showAs":"busy","where":"","notes":"n1","guests":["pat@x.com"]}],["calUpdate","ID",{"id":"EV","title":"Probe ev","start":"12:00","end":"13:00","allDay":false,"showAs":"busy","where":"","notes":"n1","attendees":[]}],["calUpdate","ID",{"id":"EV","title":"Probe ev","start":"12:00","end":"13:00","allDay":false,"showAs":"busy","where":"","notes":"n1","guests":["pat@x.com","sam@x.com"],"attendees":[]}],["calRoomsFree",["u357@example.edu"],"12:00","13:00",null],["calUpdate","ID",{"id":"EV","title":"Probe ev","start":"12:00","end":"13:00","allDay":false,"showAs":"busy","where":"Main building, U357 (Studio) [8]","notes":"n1","attendees":[],"room":{"name":"Main building, U357 (Studio) [8]","address":"u357@example.edu"}}]]';
const SERIES = `[...document.querySelectorAll('.cal-ev')].find((c) => c.textContent.includes('Series test'))`;
const TEAM = `[...document.querySelectorAll('.cal-chip')].find((c) => c.textContent === 'Team day')`;
// the blocks of C12's series, left to right
const MAILSER = `[...document.querySelectorAll('.cal-ev')].filter((c) => c.textContent.includes('Mail series'))`;
// the week shown isn't today's: Edit Series didn't send it to the series' first date
const AWAY = `if (document.querySelector('.wk-dh.today')) throw new Error('week went to the first date')`;

// each key pressed until the pick stays put, from the calendar `box` at its top: every pick in `box` must be in view
// (`el` is the picked element, `id` names it), and `box` must have scrolled `min` times
const inView = (box: string, el: string, id: string, keys: string[], min: number) =>
  `const b = document.querySelector('${box}'), wait = () => new Promise((r) => setTimeout(r, 20)); let moved = 0; return (async () => { b.scrollTop = 0; await wait(); for (const key of ${JSON.stringify(keys)}) { for (let i = 0; i < 60; i++) { const was = ${id}, top = b.scrollTop; __key(key); await wait(); if (${id} === was) break; if (b.scrollTop !== top) moved++; const s = ${el}, br = b.getBoundingClientRect(), sr = s.getBoundingClientRect(); if (s.closest('${box}') && (sr.top < br.top - 1 || sr.bottom > br.bottom + 1)) throw new Error(key + ' to ' + ${id} + ': out of view at ' + b.scrollTop); } } if (moved < ${min}) throw new Error('scrolled ' + moved + ' times'); })()`;

// Attach with the file picker stubbed: it picks `file`
const PICK = (file: string) =>
  `const click = HTMLInputElement.prototype.click; HTMLInputElement.prototype.click = function () { HTMLInputElement.prototype.click = click; const d = new DataTransfer(); d.items.add(new File(['plan'], '${file}', { type: 'text/plain' })); this.files = d.files; this.onchange(); }; __press('attach-files')`;
// a reply to the conversation's first mail with the file `file`
const attachFile = (n: string, file: string): [string, string, string?, number?] => [
  `${n} attach`,
  `__run('reply', { text: 'Plan attached.', target: __S.msgs[0].id }); ${PICK(file)}`,
  '.cfile',
  300,
];
// that reply, sent at once (no undo wait)
const replyWithFile = (n: string, file: string): [string, string, string?, number?][] => [
  attachFile(n, file),
  [
    `${n} send`,
    `const set = localStorage.getItem('dude:settings'); localStorage.setItem('dude:settings', JSON.stringify({ ...JSON.parse(set), undoSeconds: 0 })); __run('send'); return __until(() => __toast() === 'sent.', 3000).catch(() => { throw new Error('toast: ' + __toast()); }).finally(() => localStorage.setItem('dude:settings', set))`,
    undefined,
    200,
  ],
];
// send with a 1 s undo wait, then the js `then` while it waits
const SEND_1S = (then: string) =>
  `const set = localStorage.getItem('dude:settings'); localStorage.setItem('dude:settings', JSON.stringify({ ...JSON.parse(set), undoSeconds: 1 })); __run('send'); localStorage.setItem('dude:settings', set); ${then}`;
// the open conversation's file chip by name, clicked
const FILE = (name: string) =>
  `[...document.querySelectorAll('.att')].find((a) => a.textContent.includes('${name}')).click()`;
// the side pane's mail from the sender, by subject
const PANE_SUBJ = `[...document.querySelectorAll('.contact [data-open] .subj')].map((s) => s.textContent).join('|')`;
// the search zzodd gives n mails (Odd sender 1, 2, …, newest first), from `a`, and the side pane beside it shows that
// sender a moment later (the pane's searches go in __asks). A stand-in keeps the demo's own function to put back
// (__srch): B's is wrapped (core.ts guard), and putting a wrapped one back wraps it twice, one more tick on every call
const ONE_FROM = (a: string, n = 1) =>
  `window.__asks = []; window.__srch = __demo.search; __B.search = (q) => (__asks.push(q), q === 'zzodd' ? Promise.resolve({ threads: Array.from({ length: ${n} }, (_, i) => ({ id: 'odd:' + (i + 1), folder: 'INBOX', uids: [i + 1], subject: 'Odd sender ' + (i + 1), from: { name: 'Odd', address: '${a}' }, to: [], date: Date.now() - i * 6e4, unread: false, starred: false, list: false, count: 1, snippet: 'odd.', size: 1 })), partial: false }) : __srch.call(__B, q)); __key('/'); __type('.sq', 'zzodd'); __key('Enter'); return __until(() => __S.view === 'search' && !__S.loading && document.querySelector('.contact .em')?.textContent === '${a}').then(() => new Promise((r) => setTimeout(r, 300)))`;
// the palette's rows for `words`, then back where it was
const CMD_ROWS = (words: string) =>
  `__key('k', { ctrlKey: true }); __type('.cmd input', '${words}'); return new Promise((r) => setTimeout(r, 50)).then(() => { const t = [...document.querySelectorAll('.cmd li .t')].map((x) => x.textContent); __key('Escape'); return t; })`;
const ROOM = `[...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Room booking')).click()`;
// All Mail drawn, Room booking in it (earlier steps take it out of the inbox; the rows of the folder before can stay a
// moment after G A)
const LISTED = `__S.view === 'all' && !__S.loading && [...document.querySelectorAll('.row')].some((r) => r.textContent.includes('Room booking'))`;
// a Drafts folder in the page (uids from 981): saves and deletes land in __drafts, G D lists it, and a mail in it
// opens as the server gives it
const DRAFTS = `window.__drafts = new Map(); let uid = 980; window.__was = { list: __B.list, thread: __B.thread }; __B.saveDraft = async (m) => { __drafts.set(++uid, m); if (m.replaceUid) __drafts.delete(m.replaceUid); return { uid }; }; __B.deleteDraft = async (u) => { __drafts.delete(u); }; __B.list = (v) => (v === 'drafts' ? Promise.resolve([...__drafts].map(([u, m]) => ({ id: 'dr' + u, uid: u, folder: 'drafts', draft: true, subject: m.subject, from: { name: 'Me', address: 'me@x.y' }, to: [{ name: '', address: m.to }], snippet: m.text, date: Date.now(), unread: false }))) : __was.list.call(__B, v)); __B.thread = (t, o) => (String(t.id).startsWith('dr') ? Promise.resolve([{ id: t.id, uid: t.uid, folder: 'drafts', draft: true, subject: t.subject, from: t.from, to: t.to, date: Date.now(), text: __drafts.get(t.uid).text, html: __drafts.get(t.uid).html, messageId: __drafts.get(t.uid).messageId, inReplyTo: __drafts.get(t.uid).inReplyTo, attachments: [] }]) : __was.thread.call(__B, t, o))`;
// G D, then the mail in Drafts whose row has `text` opens
const OPEN_DRAFT = (text: string) =>
  `__key('g'); __key('d'); return __until(() => [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('${text}'))).then((r) => { r.click(); return __until(() => __val('[data-c="text"]')?.startsWith('${text}')); })`;
// send at once (no undo wait), done once the toast says so
const SEND_NOW = `const set = localStorage.getItem('dude:settings'); localStorage.setItem('dude:settings', JSON.stringify({ ...JSON.parse(set), undoSeconds: 0 })); __run('send'); localStorage.setItem('dude:settings', set); return __until(() => __toast() === 'sent.')`;
// from the sign-in screen into the demo
const DEMO_IN = `__until(() => !!document.querySelector('[data-a="start"]')).then(() => { __click('[data-a="start"]'); return __until(() => !!document.querySelector('[data-a="demo"]')); }).then(() => __click('[data-a="demo"]'))`;
// send with a 60 s undo wait (it waits), or with none (it goes at once)
const SEND_60 = `{ const set = localStorage.getItem('dude:settings'); localStorage.setItem('dude:settings', JSON.stringify({ ...JSON.parse(set), undoSeconds: 60 })); __run('send'); localStorage.setItem('dude:settings', set); }`;
// the undo wait, in seconds, from now on: a throw-away reads it when it's made
const UNDO = (n: number) =>
  `localStorage.setItem('dude:settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('dude:settings') || '{}'), undoSeconds: ${n} }))`;
// thrown away (Ctrl+Shift+D) with no undo wait: its copies leave Drafts at once
// the effort steps' stubs of main's ai calls (the 'ai off' step's, smaller): Claude Code found, an OpenRouter key that
// works, X: Think takes reasoning (its top provider answers 32000 at most) and X: Plain does not; __ef holds each call,
// __efRows the effort list's rows, __efBad the effort's red hint. Settings opens after (Ctrl+,)
const EFFORT_AI = `window.__ef = []; const rec = (k, f) => { __B[k] = (...a) => (__ef.push([k, ...a]), f(...a)); }; rec('aiSetup', async () => ({ key: true, kept: 'keyring', claude: true })); rec('aiModels', async (p) => (p === 'claude' ? { models: ['sonnet', 'opus'].map((id) => ({ id, name: id })), key: null } : { models: [{ id: 'x/think', name: 'X: Think', thinks: true, maxOut: 32000 }, { id: 'x/plain', name: 'X: Plain' }], key: { ok: true, keyLeft: null, used: 1, left: 2 } })); rec('ai', async () => ({ json: { answer: 'hi.' }, usage: { input: 10, output: 2, cost: null, ms: 5 } })); rec('aiStop', async () => {}); window.__efRows = () => [...document.querySelectorAll('#sugg-aieffort .sg b')].map((b) => b.textContent).join(); window.__efPicked = () => document.querySelector('#sugg-aieffort .sg[aria-selected="true"] b')?.textContent ?? null; window.__efSet = () => JSON.parse(localStorage.getItem('dude:settings')); window.__efBad = () => document.getElementById('ai-effort-bad')?.textContent ?? null; window.__efAsk = () => { const n = __ef.filter((c) => c[0] === 'ai').length; document.activeElement?.blur(); __click('[data-a="ai-test"]'); return __until(() => __ef.filter((c) => c[0] === 'ai').length > n).then(() => __ef.filter((c) => c[0] === 'ai').at(-1)[1]); }`;
const AWAY_0 = `{ const set = localStorage.getItem('dude:settings'); localStorage.setItem('dude:settings', JSON.stringify({ ...JSON.parse(set), undoSeconds: 0 })); __key('D', { ctrlKey: true, shiftKey: true }); localStorage.setItem('dude:settings', set); }`;
const SEND_0 = `{ const set = localStorage.getItem('dude:settings'); localStorage.setItem('dude:settings', JSON.stringify({ ...JSON.parse(set), undoSeconds: 0 })); __run('send'); localStorage.setItem('dude:settings', set); }`;
// Room booking's replies in Drafts come with it, as other servers give them. Only its own: another conversation's
// reply (Sure., which the start saves back) would be a draft row here, and the newer by a clock tick is the one shown
const RELATED = `__B.related = async (t) => (t.subject.includes('Room booking') ? [...__drafts].filter(([, m]) => m.subject.startsWith('Re: Room booking')).map(([u, m]) => ({ id: 'dr' + u, uid: u, folder: 'drafts', draft: true, subject: m.subject, messageId: m.messageId, date: Date.now(), from: { name: 'You', address: 'you@example.edu' }, to: [{ name: '', address: m.to }], text: m.text, attachments: [] })) : [])`;
// what Drafts holds: each mail's first line
const IN_DRAFTS = `[...__drafts.values()].map((m) => m.text.split('\\n')[0]).sort().join(', ')`;
const OTHER = `[...document.querySelectorAll('.row')].find((r) => !r.textContent.includes('Room booking')).click()`;
// from another mail back to Room booking: the reply that didn't go out is its draft, text and file, and no copy of it shows
const backToDraft = (n: string, file: string): [string, string, string?, number?][] => [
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
const T = `'[data-c="to"]'`;
const caret = (n: string) =>
  `if (__ed(document.querySelector(${T})).caret() !== ${n}) throw new Error('caret at ' + __ed(document.querySelector(${T})).caret());`;
const pillsAre = (want: string) =>
  `if (JSON.stringify(__pills('to')) !== JSON.stringify(${want})) throw new Error('pills ' + JSON.stringify(__pills('to')));`;
const toIs = (want: string) => `if (__val(${T}) !== ${want}) throw new Error('to ' + JSON.stringify(__val(${T})));`;
// a click in the To row, right of its last pill, as the mouse gives it
const CLICK_PAST = `{ const r = document.querySelector(${T}).getBoundingClientRect(), x = r.right - 20, y = r.top + r.height / 2, el = document.elementFromPoint(x, y); for (const type of ['mousedown', 'mouseup']) el.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true, button: 0, detail: 1 })); }`;
// a click right of the To row's first line, which wraps to three to five: between its last pill and the row's edge
const CLICK_PAST_TOP = `{ const r = document.querySelector(${T}).getBoundingClientRect(), ps = [...document.querySelectorAll('[data-c="to"] .cm-pill')].map((p) => p.getBoundingClientRect()), lines = new Set(ps.map((p) => p.top)).size, last = ps.filter((p) => p.top === ps[0].top).at(-1), x = (last.right + r.right) / 2, y = last.top + last.height / 2, el = document.elementFromPoint(x, y); if (lines < 3 || lines > 5 || r.right - last.right < 8) throw new Error(lines + ' lines, ' + (r.right - last.right) + ' px past'); for (const type of ['mousedown', 'mouseup']) el.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true, button: 0, detail: 1 })); }`;
// the pills steps' conversation, one opened before them, so it is in the window's cache. An open shows the cached
// messages first and takes the server's only when they differ: the stub's have other ids (__otherIds), a step waits for
// them, and after it opens the conversation again on the real ones (the cache then holds what it held before)
const NOTES = `[...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Course assistants meeting notes'))`;
const STUBBED = (stub: string) => `__until(() => __S.msgs.at(-1)?.from?.address === '${stub}')`;
const REAL_AGAIN = (stub: string) =>
  `__until(() => document.querySelector('.row')).then(() => { ${NOTES}.click(); return __until(() => __S.msgs.length && !__S.msgs.some((m) => m.from?.address === '${stub}')); }).then(() => { __key('Escape'); return __until(() => !!document.querySelector('.row')); })`;
// [what, js run in the page, a selector that must then be there, ms to wait at most: until the selector shows if it
// wasn't there before, else until the page is quiet (__quiet); js after sleep: sleeps the whole wait]
type Step = [string, string, string?, number?];
// weeks start on Monday, as 'settings monday' leaves them for every chapter after the board's in one window
const MONDAY = `localStorage.setItem('dude:cal:monday', 'true')`;
// a chapter's first step: the demo signed in, its inbox listed; monday: with weeks that start on Monday
const START = (title: string, monday = false): Step => [
  `${title} start`,
  `${monday ? `${MONDAY}; ` : ''}return ${DEMO_IN}`,
  '.row',
  2000,
];
// the chapters, each by its title and the name of its first step: each runs in a window of its own, side by
// side, from that step up to the next chapter's. A chapter's first steps build what it needs (the demo, stubs, a
// screen), so none leans on what another left behind
const CHAPTERS: [string, string][] = [
  ['editor', 'sign-in screen'],
  ['esc', 'esc start'],
  ['week', 'week start'],
  ['board', 'board start'],
  ['frame', 'frame start'],
  ['commands', 'commands start'],
  ['done', 'done start'],
  ['drafts', 'drafts start'],
  ['quit', 'quit start'],
  ['copy', 'copy start'],
  ['resume', 'resume start'],
  ['people', 'people start'],
  ['ai and notes', 'ai start'],
  ['notes keys', 'notes keys start'],
  ['ai plans', 'ai plans start'],
  ['notes sync', 'notes sync start'],
  ['notes links', 'notes links start'],
];
// the longest chapter takes about this long, in seconds
const CHAPTER_S = 40;
const STEPS: Step[] = [
  ['sign-in screen', '0', '[data-a="start"]'],
  ['go', `__click('[data-a="start"]')`, '[data-a="demo"]'],
  ['sign-in named', `__named()`],
  ['demo mailbox', `__click('[data-a="demo"]')`, '.row', 700],
  ['tips list', `__tips()`],
  ['next', `__key('j')`, '.row.sel'],
  ['open', `__key('Enter')`, '.msg', 500],
  ['tips thread', `__tips()`],
  ['thread targets', `__targets()`],
  ['reply', `__key('r')`, '[data-c="text"]', 300],
  ['tips reply', `__tips()`],
  ['write', `__type('[data-c="text"]', 'Thursday works.')`],
  // Esc out of the palette gives the reply box its focus back: the next letter is typed, not a mail key
  ['palette esc', `__key('k', { ctrlKey: true })`, '.cmd input', 200],
  // a dialog is modal to a screen reader: the palette, the keys sheet, the lock (IM11)
  [
    'palette modal',
    `if (document.querySelector('.cmd[role="dialog"]')?.getAttribute('aria-modal') !== 'true') throw new Error('palette not modal')`,
  ],
  [
    'palette esc focus',
    `__key('Escape'); if (document.activeElement !== document.querySelector('[data-c="text"]')) throw new Error('focus on ' + document.activeElement?.tagName)`,
  ],
  // a command that opens the keys sheet takes the focus out of the reply under it; Esc gives it back
  [
    'palette keys focus',
    `const t = document.querySelector('[data-c="text"]'); return __cmd('Keys').then(() => { if (!document.querySelector('.keys')) throw new Error('no keys sheet'); if (document.activeElement === t) throw new Error('reply has the focus under the keys sheet'); __key('Escape'); if (document.activeElement !== t) throw new Error('focus on ' + document.activeElement?.tagName); })`,
  ],
  // the writing box is a CodeMirror editor (editor.ts) with the box's data-c on its content element
  [
    'editor mounted',
    `const t = document.querySelector('[data-c="text"]'); if (!document.querySelector('.composer .cm-editor') || !t.classList.contains('cm-content') || t.getAttribute('spellcheck') !== 'true') throw new Error('message box is no editor')`,
  ],
  // a redraw (Show Cc) keeps the editor and its caret
  [
    'editor no remount',
    `const e = document.querySelector('.composer .editor .cm-editor'); e.__k = 1; __ed(e).view.dispatch({ selection: { anchor: 3 } }); __key('C', { ctrlKey: true, shiftKey: true })`,
    '[data-c="cc"]',
    600, // also past CodeMirror's 500 ms: the next typing is an undo step of its own
  ],
  [
    'editor no remount kept',
    `const e = document.querySelector('.composer .editor .cm-editor'); if (e.__k !== 1) throw new Error('editor remounted'); if (__ed(e).caret() !== 3) throw new Error('caret at ' + __ed(e).caret())`,
  ],
  [
    'editor undo',
    `__type('[data-c="text"]', 'undo me'); __key('z', { ctrlKey: true }); if (__val('[data-c="text"]') !== 'Thursday works.') throw new Error('undo gave ' + __val('[data-c="text"]'))`,
  ],
  // a pasted URL over a selection makes a link; with nothing selected it is pasted as is
  [
    'paste link',
    `__type('[data-c="text"]', 'see docs'); const t = document.querySelector('[data-c="text"]'); __ed(t).view.dispatch({ selection: { anchor: 4, head: 8 } }); const dt = new DataTransfer(); dt.setData('text/plain', 'https://a.fi'); t.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))`,
  ],
  [
    'paste link made',
    `return __until(() => __val('[data-c="text"]') === 'see [docs](https://a.fi)', 2000).catch(() => { throw new Error('paste gave ' + __val('[data-c="text"]')); })`,
  ],
  [
    'paste link undo',
    `__key('z', { ctrlKey: true }); if (__val('[data-c="text"]') !== 'see docs') throw new Error('undo gave ' + __val('[data-c="text"]'))`,
  ],
  // AO18: an edit a script makes in the paste's own task is the last undo step, not the paste: no link then, and nothing
  // put in at stale places
  [
    'paste link script',
    `__type('[data-c="text"]', 'see docs'); const t = document.querySelector('[data-c="text"]'), v = __ed(t).view; v.dispatch({ selection: { anchor: 4, head: 8 } }); const dt = new DataTransfer(); dt.setData('text/plain', 'https://a.fi'); t.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); v.dispatch({ changes: { from: 0, insert: '!' } }); return new Promise((r) => setTimeout(r, 1200)).then(() => { if (__val('[data-c="text"]') !== '!see https://a.fi') throw new Error('paste gave ' + __val('[data-c="text"]')); })`,
  ],
  [
    'paste plain',
    `__type('[data-c="text"]', 'see '); const t = document.querySelector('[data-c="text"]'); __ed(t).view.dispatch({ selection: { anchor: 4 } }); const dt = new DataTransfer(); dt.setData('text/plain', 'https://a.fi'); t.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))`,
  ],
  [
    'paste plain made',
    `if (__val('[data-c="text"]') !== 'see https://a.fi') throw new Error('paste gave ' + __val('[data-c="text"]'))`,
  ],
  // over a selection in code no link is made: the paste the box held back goes in as it would have (looks worker: no)
  [
    'paste code',
    `__type('[data-c="text"]', '\`\`\`js\\nlet docs\\n\`\`\`'); const t = document.querySelector('[data-c="text"]'); __ed(t).view.dispatch({ selection: { anchor: 10, head: 14 } }); const dt = new DataTransfer(); dt.setData('text/plain', 'https://a.fi'); t.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))`,
  ],
  [
    'paste code made',
    `return __until(() => __val('[data-c="text"]') === '\`\`\`js\\nlet https://a.fi\\n\`\`\`', 2000).catch(() => { throw new Error('paste gave ' + JSON.stringify(__val('[data-c="text"]'))); })`,
  ],
  // a bare URL is link-coloured; the URL and the brackets of a link are dimmed
  [
    'link colours',
    `__type('[data-c="text"]', '[docs](https://a.fi) https://b.fi'); const l = document.querySelector('[data-c="text"] .cm-line'), sp = (x) => [...l.querySelectorAll('span')].find((e) => e.textContent === x); return __until(() => sp('https://a.fi') && sp('https://b.fi'), 2000).catch(() => { throw new Error('no url spans'); }).then(() => { const a = sp('https://a.fi'), b = sp('https://b.fi'); const lk = getComputedStyle(l).getPropertyValue('--link').trim(), c = (e) => getComputedStyle(e).color; const probe = document.createElement('i'); probe.style.color = lk; l.append(probe); const want = c(probe); probe.remove(); if (c(b) !== want) throw new Error('bare url is ' + c(b) + ', want ' + want); if (c(a) === want) throw new Error('url in a link is link-coloured'); const br = [...l.querySelectorAll('span')].find((e) => e.textContent.includes('(')); if (!br || c(br) === want) throw new Error('( of a link is link-coloured'); })`,
  ],
  // a format key in the real box: Ctrl+B on a selected word
  [
    'bold key',
    `__type('[data-c="text"]', 'make bold'); __ed(document.querySelector('[data-c="text"]')).view.dispatch({ selection: { anchor: 5, head: 9 } }); __key('b', { ctrlKey: true }); if (__val('[data-c="text"]') !== 'make **bold**') throw new Error('Ctrl+B gave ' + __val('[data-c="text"]'))`,
  ],
  // what goes out is what was typed: a tab, trailing spaces, a blank line, marks
  [
    'editor send key',
    `__type('[data-c="text"]', 'a\\tb  \\n\\n*c* \`d\`'); document.querySelector('[data-c="text"]').focus(); const was = window.__lastSent; __key('Enter', { ctrlKey: true }); return __until(() => window.__lastSent !== was, 5000)`,
  ],
  [
    'editor sends as typed',
    `if (!window.__lastSent?.text.startsWith('a\\tb  \\n\\n*c* \`d\`')) throw new Error('sent ' + JSON.stringify(window.__lastSent?.text))`,
  ],
  // the HTML that goes out comes from the looks worker
  [
    'editor sends html',
    `if (!window.__lastSent?.html.includes('<i>c</i>')) throw new Error('sent html ' + JSON.stringify(window.__lastSent?.html.slice(0, 120)))`,
  ],
  // AL5: a URL pasted over a selection and sent at once goes with the mail: the box pastes it at once, and the link
  // comes after
  ['paste send compose', `__key('c')`, '[data-c="to"]', 300],
  [
    'paste send',
    `__type('[data-c="to"]', 'a@b.c'); __type('[data-c="text"]', 'see docs'); const t = document.querySelector('[data-c="text"]'); __ed(t).view.dispatch({ selection: { anchor: 4, head: 8 } }); const dt = new DataTransfer(); dt.setData('text/plain', 'https://a.fi'); t.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); const was = window.__lastSent; t.focus(); __key('Enter', { ctrlKey: true }); return __until(() => window.__lastSent !== was, 5000).then(() => { if (!window.__lastSent.text.startsWith('see https://a.fi')) throw new Error('sent ' + JSON.stringify(window.__lastSent.text)); })`,
  ],
  // code whose parse takes seconds (it froze the window): the worker is stopped 1 s after the send asked, and the mail
  // goes then, its HTML its text (AL4)
  ['slow code compose', `__key('c')`, '[data-c="to"]', 300],
  [
    'slow code send',
    `__type('[data-c="to"]', 'a@b.c'); __type('[data-c="text"]', '\`\`\`js\\n' + '(*'.repeat(40000) + '\\n\`\`\`'); const set = localStorage.getItem('dude:settings'); localStorage.setItem('dude:settings', JSON.stringify({ ...JSON.parse(set), undoSeconds: 0 })); const was = window.__lastSent, t0 = Date.now(); __run('send'); localStorage.setItem('dude:settings', set); return __until(() => window.__lastSent !== was, 3000).then(() => { const ms = Date.now() - t0, m = window.__lastSent; if (ms > 2000 || !m.html.startsWith('<div style="white-space:pre-wrap">\`\`\`js') || !m.text.startsWith('\`\`\`js')) throw new Error(ms + ' ms, html ' + JSON.stringify(m.html.slice(0, 40)) + ', text ' + JSON.stringify(m.text.slice(0, 9))); })`,
  ],
  // AL2: a box whose text the worker gave up on asks again only once it is shorter: each such job holds about 2 GB for
  // its second, and a few back to back crashed the window
  ['dead box compose', `__key('c')`, '[data-c="to"]', 300],
  [
    'dead box',
    `const P = Worker.prototype.postMessage, v = __ed(document.querySelector('[data-c="text"]')).view, wait = (ms) => new Promise((r) => setTimeout(r, ms)); window.__asks = 0; Worker.prototype.postMessage = function (m) { if (m?.ask?.marks != null) __asks++; return P.call(this, m); }; __type('[data-c="text"]', '\`\`\`js\\n' + '(*'.repeat(40000) + '\\n\`\`\`'); return wait(1500).then(() => { __asks = 0; v.dispatch({ changes: { from: v.state.doc.length, insert: 'x' } }); return wait(300); }).then(() => { if (__asks) throw new Error('asked again at its size: ' + __asks); v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'short' } }); return __until(() => __asks > 0, 1000).catch(() => { throw new Error('not asked once shorter'); }); }).finally(() => { Worker.prototype.postMessage = P; })`,
  ],
  // AO6: a short box whose job ran out (it waited behind a long one) is asked again at the next key, not plain for good
  [
    'dead box short',
    `const P = Worker.prototype.postMessage, v = __ed(document.querySelector('[data-c="text"]')).view, wait = (ms) => new Promise((r) => setTimeout(r, ms)); let drop = true; window.__asks = 0; Worker.prototype.postMessage = function (m) { if (m?.ask?.marks != null) { __asks++; if (drop) { drop = false; return; } } return P.call(this, m); }; v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'Hi **b**' } }); return wait(1300).then(() => { __asks = 0; v.dispatch({ changes: { from: v.state.doc.length, insert: ' x' } }); return __until(() => __asks > 0, 1000).catch(() => { throw new Error('a short box stayed plain: not asked again'); }); }).finally(() => { Worker.prototype.postMessage = P; })`,
  ],
  ['dead box discard', `__key('D', { ctrlKey: true, shiftKey: true })`, undefined, 300],
  // a forward in place of a reply: the box starts afresh, and undo never brings back the reply's text
  ['editor swap reply', `__key('r')`, '[data-c="text"]', 300],
  ['editor swap type', `__type('[data-c="text"]', 'old text'); __key('Escape')`],
  ['editor swap forward', `__key('f')`, '[data-c="quote"]', 300],
  [
    'editor swap',
    `document.querySelector('[data-c="text"]').focus(); for (let i = 1; i <= 2; i++) { __key('z', { ctrlKey: true }); if (__val('[data-c="text"]').includes('old text')) throw new Error('undo ' + i + ' brought back the reply'); }`,
  ],
  ['editor swap discard', `__key('D', { ctrlKey: true, shiftKey: true })`, undefined, 300],
  // the reply the forward set aside is kept with the conversation: opened again, R brings it back
  ['editor kept list', `__key('Escape')`, '.row', 300],
  ['editor kept open', `__key('Enter')`, '.msg', 500],
  [
    'editor kept reply',
    `localStorage.setItem('dude:snippets', JSON.stringify([{ id: 's1', name: 'sig', text: 'XY' }])); __key('r')`,
    '[data-c="text"]',
    300,
  ],
  // a snippet lands at the caret of a box that isn't focused (Esc, then ;), and the caret ends after it
  [
    'editor snippet type',
    `if (__val('[data-c="text"]') !== 'old text') throw new Error('kept reply not in the box'); __type('[data-c="text"]', 'ab'); __ed(document.activeElement).view.dispatch({ selection: { anchor: 1 } }); __key('Escape')`,
  ],
  ['editor snippet pick', `__key(';')`, '.cmd li', 300],
  ['editor snippet use', `__enter()`, undefined, 300],
  [
    'editor snippet at caret',
    `const v = __val('[data-c="text"]'), at = __ed(document.querySelector('[data-c="text"]')).caret(); if (v !== 'aXYb' || at !== 3) throw new Error(v + ', caret at ' + at)`,
  ],
  ['editor snippet discard', `__key('D', { ctrlKey: true, shiftKey: true })`, undefined, 300],
  ['back to list', `__key('Escape')`, '.row', 300],
  // ---------- chapter: esc
  START('esc'),
  // the second mail picked, as the editor chapter leaves it
  ['esc next', `__key('j')`, '.row.sel'],
  // Esc in a field leaves it, the mail open, even an empty reply: the screen's keys work (0 shows the day beside, = moves
  // it), and a hint says Enter writes again, at the caret. Esc that closes a list in the field closes only that
  ['esc open', `__key('Enter')`, '.msg', 500],
  // in a narrow column (the day pane open, a small window) the back arrow keeps clear of the title and the cards (IM5)
  [
    'narrow arrow',
    `const t = document.querySelector('.thread'); t.style.width = '520px'; const b = document.querySelector('.back').getBoundingClientRect(), r = document.createRange(); r.selectNodeContents(document.querySelector('.thead h1')); const h = r.getBoundingClientRect(), m = document.querySelector('.msg').getBoundingClientRect(); t.style.width = ''; if (h.left < b.right + 8 || m.left < b.right) throw new Error('arrow to ' + b.right + ', title from ' + h.left + ', card from ' + m.left)`,
  ],
  ['esc reply', `if (__S.pane === 'calendar') __press('toggle-calendar'); __key('r')`, '[data-c="text"]', 300],
  [
    'esc leave',
    `const hint = () => getComputedStyle(document.querySelector('.chint')).display; if (hint() !== 'none') throw new Error('hint while writing'); __key('Escape'); if (document.activeElement !== document.body || !__S.composer) throw new Error('focus on ' + document.activeElement?.tagName + ', composer ' + !!__S.composer); if (hint() === 'none' || document.querySelector('.chint').textContent !== 'Enter: write. Esc: close.') throw new Error('no hint')`,
    undefined,
    0,
  ],
  [
    'esc keys',
    `const day = __S.calDay; __key('0'); return __until(() => document.querySelector('.cal-pane')).then(() => { __key('='); if (__S.calDay <= day) throw new Error('= kept the day'); __key('-'); __key('0'); if (__S.calDay !== day || __S.pane === 'calendar' || __val('[data-c="text"]') !== '' || !__S.composer) throw new Error('day ' + (__S.calDay - day) + ', pane ' + __S.pane + ', text ' + JSON.stringify(__val('[data-c="text"]'))); })`,
    undefined,
    0,
  ],
  [
    'esc enter',
    `__key('Enter'); const t = document.querySelector('[data-c="text"]'); if (document.activeElement !== t) throw new Error('focus on ' + document.activeElement?.tagName); __type('[data-c="text"]', 'Thursday works.'); __ed(t).view.dispatch({ selection: { anchor: 8 } }); __key('Escape'); __key('Enter'); if (document.activeElement !== t || __ed(t).caret() !== 8) throw new Error('focus on ' + document.activeElement?.tagName + ', caret at ' + __ed(t).caret()); if (getComputedStyle(document.querySelector('.chint')).display !== 'none') throw new Error('hint while writing')`,
    undefined,
    0,
  ],
  [
    'esc subject',
    `const s = document.querySelector('[data-c="subject"]'); s.focus(); s.setSelectionRange(3, 3); __key('Escape'); if (document.activeElement !== document.body) throw new Error('stayed'); __key('Enter'); if (document.activeElement !== s || s.selectionStart !== 3) throw new Error('focus on ' + document.activeElement?.tagName + ', caret at ' + s.selectionStart)`,
    undefined,
    0,
  ],
  [
    'esc sugg',
    `const to = document.querySelector('[data-c="to"]'); __type('[data-c="to"]', ''); __typeAt('[data-c="to"]', 'maya'); return __until(() => document.querySelector('#sugg-to .sg')).then(() => { __key('Escape'); if (document.querySelector('#sugg-to') || document.activeElement !== to) throw new Error('list ' + !!document.querySelector('#sugg-to') + ', focus on ' + document.activeElement?.tagName); })`,
    undefined,
    0,
  ],
  // a second Esc with no field focused does what Esc did in the field: a reply with words keeps its draft as the mail
  // closes; an empty one goes, and Z brings it back
  [
    'esc twice',
    `__key('Escape'); if (document.activeElement !== document.body || !__S.composer) throw new Error('first Esc closed it'); __key('Escape')`,
    '.row',
    300,
  ],
  ['esc kept', `__key('Enter')`, '.draftrow', 500],
  ['esc kept reply', `__key('r')`, '[data-c="text"]', 300],
  ['esc empty file', `__type('[data-c="text"]', ''); ${PICK('esc.txt')}`, '.cfile', 300],
  [
    'esc empty away',
    `document.querySelector('[data-c="text"]').focus(); __key('Escape'); if (!__S.composer) throw new Error('first Esc threw it away'); __key('Escape'); if (__S.composer || __S.screen !== 'thread' || __toast() !== 'draft gone. Z undo') throw new Error('composer ' + !!__S.composer + ', ' + __S.screen + ', toast ' + __toast()); __key('z'); if (__toast() !== 'undone.') throw new Error('toast: ' + __toast()); return __until(() => document.querySelector('.cfile'))`,
    undefined,
    0,
  ],
  [
    'esc empty done',
    `if (__val('[data-c="text"]') !== '' || !document.querySelector('.cfile').textContent.includes('esc.txt')) throw new Error('back: ' + __val('[data-c="text"]')); document.querySelector('[data-c="text"]').focus(); ${AWAY_0}; __key('Escape')`,
    '.row',
    300,
  ],
  // Ctrl+Tab from a field not in the focus order (here hidden) moves nowhere
  [
    'ctrl tab lost',
    `document.activeElement?.blur(); const x = document.createElement('input'); x.style.display = 'none'; document.body.append(x); x.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', ctrlKey: true, bubbles: true, cancelable: true })); x.remove(); if (document.activeElement !== document.body) throw new Error('focus went to ' + document.activeElement?.outerHTML.slice(0, 60))`,
  ],
  ['palette', `__key('k', { ctrlKey: true })`, '.cmd input'],
  // 8 commands show at once, not 5
  [
    'palette rows',
    `const ul = document.querySelector('.cmd ul'), n = ul.clientHeight / ul.querySelector('li').offsetHeight; if (n < 8) throw new Error(n + ' rows show')`,
  ],
  ['palette search', `__type('.cmd input', 'star')`, '.cmd li'],
  // a screen reader hears the picked row: the box points at it
  [
    'palette aria',
    `const i = document.querySelector('.cmd input'), on = document.getElementById(i.getAttribute('aria-activedescendant') || ''); if (i.getAttribute('role') !== 'combobox' || !on?.classList.contains('on') || on.getAttribute('role') !== 'option' || on.parentElement.id !== i.getAttribute('aria-controls')) throw new Error('picked row not told: ' + i.outerHTML.slice(0, 200))`,
  ],
  // one way to set the theme: appearance finds both Set Theme rows, and Switch Theme is gone
  [
    'palette theme',
    `__type('.cmd input', 'appearance'); const t = [...document.querySelectorAll('.cmd li .t')].map((x) => x.textContent).join(' | '); if (t !== 'Set Theme: Carbon | Set Theme: Light') throw new Error('rows: ' + t)`,
  ],
  // with no row, the box points at none
  [
    'palette aria none',
    `__type('.cmd input', 'qqxzzq'); const i = document.querySelector('.cmd input'), id = i.getAttribute('aria-activedescendant'); if (document.querySelector('.cmd li') || (id && !document.getElementById(id))) throw new Error('points at ' + id)`,
  ],
  // the split prompt says what Backspace in it does: back to the palette
  ['split prompt', `__type('.cmd input', 'new split inbox'); __key('Enter')`, undefined, 100],
  [
    'split prompt back',
    `const p = document.querySelector('.cmd input').placeholder; if (__S.overlay?.mode !== 'split' || !p.includes('Backspace')) throw new Error('prompt: ' + __S.overlay?.mode + ' ' + p); __key('Backspace'); if (__S.overlay?.mode !== '') throw new Error('Backspace left ' + __S.overlay?.mode)`,
  ],
  ['palette close', `__key('Escape')`],
  // move a one-message row: a later step needs the conversation with replies
  ['move row', `while (document.querySelector('.row.sel .cnt')) __key('j')`, '.row.sel'],
  ['move picker', `__key('v')`, '.cmd input'],
  ['new folder row', `__type('.cmd input', 'Keepers')`, '.cmd li'],
  [
    'new folder text',
    `if (!document.querySelector('.cmd li')?.textContent.includes('New Folder: Keepers')) throw new Error('no new folder row')`,
  ],
  ['new folder make', `__key('Enter')`, undefined, 300],
  ['folder menu', `__key('ArrowLeft')`, '.sidemenu', 300],
  [
    'folder listed',
    `if (![...document.querySelectorAll('.sm-item')].some((b) => b.textContent.includes('Keepers'))) throw new Error('folder not listed')`,
  ],
  // the folder, split and app shown are current to a screen reader
  [
    'folder menu aria',
    `const cur = [...document.querySelectorAll('.sm-item[aria-current]')].map((b) => b.textContent); if (cur.length !== 1 || !cur[0].startsWith('Important')) throw new Error('current: ' + cur.join(', ')); if (document.querySelector('[data-a="go-mail"]').getAttribute('aria-current') !== 'page' || document.querySelector('[data-a="go-cal"]').hasAttribute('aria-current') || document.querySelector('.split.on')?.getAttribute('aria-current') !== 'true') throw new Error('rail or split not current')`,
  ],
  // the folder J moves to carries the bar a picked mail row has, not just hover's grey
  [
    'folder menu pick',
    `__key('j'); if (getComputedStyle(document.querySelector('.sm-item.on')).boxShadow === 'none') throw new Error('the picked folder has no bar')`,
  ],
  ['folder menu close', `__key('Escape')`],
  // AP6: the folder is made but the move into it fails: it says the move failed, not that no folder was made (the
  // folder made is a stand-in: the menu's list stays as it was)
  [
    'new folder move fail',
    `const D = __demo; window.__act0 = D.act; window.__mk0 = D.folderCreate; D.act = async () => { throw new Error('boom'); }; D.folderCreate = async (path) => ({ path, name: path }); document.activeElement?.blur(); __key('v'); __type('.cmd input', 'Losers'); return __until(() => document.querySelector('.cmd li')?.textContent.includes('New Folder: Losers')).then(() => { __key('Enter'); return __until(() => /boom/.test(__toast() || ''), 2000); }).then(() => new Promise((r) => setTimeout(r, 100))).then(() => { D.act = __act0; D.folderCreate = __mk0; if (__toast() !== 'no work: boom') throw new Error('toast: ' + __toast()); })`,
  ],
  // a palette jump from an inline reply keeps the reply: it's there when the mail opens again
  ['jump reply open', `__key('Enter')`, '.msg', 500],
  ['jump reply', `__key('r')`, '[data-c="text"]', 300],
  ['jump reply write', `__type('[data-c="text"]', 'kept reply')`],
  ['jump palette', `__key('k', { ctrlKey: true })`, '.cmd input'],
  ['jump folder', `__type('.cmd input', 'go to keepers')`, '.cmd li'],
  ['jump go', `__key('Enter')`, undefined, 500],
  ['jump back', `__key('g'); __key('i')`, '.row .dr', 600],
  ['jump reopen', `__click('.row:has(.dr)')`, '.msg', 500],
  ['jump resume', `__key('r')`, '[data-c="text"]', 300],
  ['jump kept', `if (__val('[data-c="text"]') !== 'kept reply') throw new Error('reply text lost')`],
  ['jump discard', `__key('D', { ctrlKey: true, shiftKey: true }); __key('Escape')`, '.row', 300],
  ['search', `__key('/')`, '.sq', 300],
  ['tips search', `__tips()`],
  [
    'search words listed',
    `if (document.querySelector('.search-head .sugg .sg b')?.textContent !== 'from:') throw new Error('empty box lists no words')`,
  ],
  ['search hint', `__type('.sq', 'f')`, '.search-head .sugg .sg'],
  [
    'search hint under box',
    `const d = document.querySelector('.search-head .sugg').getBoundingClientRect().left - document.querySelector('.sq').getBoundingClientRect().left; if (Math.abs(d) > 1) throw new Error('list off the box by ' + d)`,
  ],
  [
    'search hint up',
    `__key('ArrowUp'); const on = document.querySelectorAll('.search-head .sugg .sg'); if (!on[on.length - 1]?.classList.contains('on')) throw new Error('up did not reach the last row'); __key('ArrowDown')`,
  ],
  [
    'search hint aria',
    `const i = document.querySelector('.sq'), on = document.getElementById(i.getAttribute('aria-activedescendant') || ''); if (i.getAttribute('role') !== 'combobox' || i.getAttribute('aria-expanded') !== 'true' || !on?.classList.contains('on') || on.parentElement.id !== i.getAttribute('aria-controls')) throw new Error('picked hint not told: ' + i.outerHTML.slice(0, 200))`,
  ],
  [
    'search hint take',
    `__key('Tab'); if (!document.querySelector('.sq').value.startsWith('from:')) throw new Error('hint not taken')`,
  ],
  ['search words', `__type('.sq', 'from:maya')`],
  ['search run', `__key('Enter')`, '.row', 500],
  ['search close', `__key('Escape')`, undefined, 400],
  // an empty box lists the recent searches first: ↓ Enter runs one
  ['search recent', `__key('/')`, '.search-head .sugg .sg', 300],
  [
    'search recent listed',
    `const r = document.querySelector('.search-head .sugg .sg'); if (r.querySelector('b').textContent !== 'from:maya' || r.querySelector('span').textContent !== 'recent') throw new Error('first row: ' + r.textContent); __key('ArrowDown'); __key('Enter')`,
    '.row',
    500,
  ],
  [
    'search recent run',
    `if (__S.search?.q !== 'from:maya') throw new Error('ran ' + __S.search?.q); __key('Escape')`,
    undefined,
    400,
  ],
  ['search recent closed', `if (__S.search) throw new Error('Esc left the search open')`],
  // Tab takes the first row, a recent one too, but only Enter runs it
  ['search recent tab', `__key('/')`, '.search-head .sugg .sg', 300],
  ['search recent tab takes', `__key('Tab')`],
  [
    'search recent tab kept',
    `if (__S.screen !== 'search' || document.querySelector('.sq').value !== 'from:maya') throw new Error('Tab ran it, or took nothing: ' + __S.screen + ' ' + document.querySelector('.sq')?.value); __key('Escape'); __key('Escape')`,
    undefined,
    400,
  ],
  ['search recent tab closed', `if (__S.search) throw new Error('Esc left the search open')`],
  // TQ8: while the index fills, its hits show first and the server's are added under them, each once; a whole answer
  // asks the server nothing more
  [
    'search fills',
    `window.__sw = [__B.search, __B.searchServer]; __B.search = async (q) => ({ threads: (await __sw[0].call(__B, q)).threads.slice(0, 1), partial: true }); __B.searchServer = async (q) => (await __sw[0].call(__B, q)).threads; return __sw[0].call(__B, 'from:maya').then((r) => { const all = r.threads.map((t) => t.id).join(' '); if (r.threads.length < 2) throw new Error('want 2 hits: ' + all); __key('/'); __type('.sq', 'from:maya'); __key('Enter'); return __until(() => __S.threads.map((t) => t.id).join(' ') === all).catch(() => { throw new Error('shown: ' + __S.threads.map((t) => t.id).join(' ') + ', want ' + all); }); })`,
  ],
  [
    'search whole',
    `__key('Escape'); window.__asked = 0; __B.search = async (q) => ({ ...(await __sw[0].call(__B, q)), partial: false }); __B.searchServer = async () => { __asked++; return []; }; __key('/'); __type('.sq', 'from:maya'); __key('Enter'); return new Promise((r) => setTimeout(r, 300)).then(() => { if (!__S.threads.length || __asked) throw new Error(__S.threads.length + ' shown, server asked ' + __asked); }).finally(() => { [__B.search, __B.searchServer] = __sw; __key('Escape'); })`,
    undefined,
    400,
  ],
  ['compose', `__key('c')`, '[data-c="to"]', 300],
  ['tips compose', `__tips()`],
  ['compose targets', `__targets()`],
  [
    'compose row cue',
    `const c = getComputedStyle(document.querySelector('[data-c="to"]').closest('.crow').querySelector(':scope > b')).color; if (document.activeElement !== document.querySelector('[data-c="to"]') || c !== __brand()) throw new Error('To ' + c + ', not ' + __brand())`,
  ],
  // only the field lights its name: not the Cc button beside it
  [
    'compose row cue button',
    `document.querySelector('[data-a="showcc"]').focus(); const c = getComputedStyle(document.querySelector('[data-c="to"]').closest('.crow').querySelector(':scope > b')).color; if (c === __brand()) throw new Error('To lit with the focus on Cc')`,
  ],
  // on the compose page B is a letter: its event button names no key
  [
    'compose event tip',
    `const t = document.querySelector('.composer [data-a="event"]').title; if (__S.screen !== 'compose' || t !== 'Create Event') throw new Error(__S.screen + ' tooltip: ' + t)`,
  ],
  ['compose subject', `__type('[data-c="subject"]', 'hi')`],
  ['compose tab', `__key('Tab')`, undefined, 100],
  [
    'tab lands at start',
    `const t = document.activeElement; if (t?.dataset.c !== 'text' || __ed(t).caret() !== 0) throw new Error('caret not at start')`,
  ],
  // a long draft: Tab from the subject shows the start of the text, not its end
  ['compose long', `__type('[data-c="text"]', 'line\\n'.repeat(200))`, undefined, 200],
  ['compose long tab', `document.querySelector('[data-c="subject"]').focus(); __key('Tab')`, undefined, 200],
  [
    'long tab shows start',
    `const t = document.querySelector('[data-c="text"]'); let p = t.parentElement; while (p.scrollHeight <= p.clientHeight) p = p.parentElement; const y = t.getBoundingClientRect().top - p.getBoundingClientRect().top; if (y < 0 || y > p.clientHeight) throw new Error('caret off screen: ' + Math.round(y))`,
  ],
  ['compose type', `__type('[data-c="text"]', 'bye')`],
  // C on the compose screen brings you back to the open message; it is not replaced
  ['compose again', `__key('k', { ctrlKey: true })`, '.cmd input', 200],
  ['compose again pick', `__type('.cmd input', 'compose')`, '.cmd li', 100],
  ['compose again go', `__key('Enter')`, '[data-c="text"]', 300],
  [
    'compose again kept',
    `if (!__val('[data-c="text"]').includes('bye')) throw new Error('C replaced the open message')`,
  ],
  ['discard', `__key('D', { ctrlKey: true, shiftKey: true })`, '.row', 300],
  // the rail's 2 and 3 work on the compose page and on search, as its tooltips say; the mail is kept, as on Esc
  ['compose rail', `__key('c')`, '[data-c="text"]', 300],
  [
    'compose rail 2',
    `__type('[data-c="subject"]', 'rail'); document.activeElement.blur(); if (__S.screen !== 'compose') throw new Error('on ' + __S.screen); __key('2')`,
    '.wk',
    300,
  ],
  [
    'compose rail kept',
    `if (!__toast().startsWith('draft kept.')) throw new Error('toast: ' + __toast()); __key('c')`,
    '[data-c="text"]',
    300,
  ],
  [
    'compose rail resumed',
    `if (__val('[data-c="subject"]') !== 'rail') throw new Error('subject: ' + __val('[data-c="subject"]')); __key('D', { ctrlKey: true, shiftKey: true })`,
    '.wk',
    300,
  ],
  ['compose rail back', `__key('1')`, '.row', 300],
  ['search rail', `__key('/')`, '.sq', 300],
  ['search rail 3', `document.activeElement.blur(); __key('3')`, '.tb', 300],
  ['search rail back', `__key('1')`, '.row', 300],
  // Esc twice in the box leaves a new message (the first leaves the box), and the editor goes with it
  ['editor esc compose', `__key('c')`, '[data-c="text"]', 300],
  [
    'editor esc',
    `window.__old = __ed(document.querySelector('[data-c="text"]')); document.querySelector('[data-c="text"]').focus(); __key('Escape'); __key('Escape')`,
    '.row',
    300,
  ],
  ['editor esc again', `__key('c')`, '[data-c="text"]', 300],
  [
    'editor esc destroyed',
    `const n = document.querySelectorAll('.editor .cm-editor').length; if (n !== 1 || !window.__old.view.destroyed) throw new Error(n + ' editors, old one ' + (window.__old.view.destroyed ? '' : 'not ') + 'destroyed')`,
  ],
  ['editor esc leave', `__key('Escape'); __key('Escape')`, '.row', 300],
  // RTA: Mod Shift E turns it on, and what goes out has Reply-To = you, then the Cc as it is at send time (a lone To is left out)
  ['rta compose', `__key('c')`, '[data-c="to"]', 300],
  [
    'rta to',
    `__type('[data-c="to"]', 'sam@y.fi'); __key('C', { ctrlKey: true, shiftKey: true })`,
    '[data-c="cc"]',
    200,
  ],
  [
    'rta cc',
    `__type('[data-c="cc"]', 'kim@z.fi'); __type('[data-c="to"]', 'sam@y.fi'); __type('[data-c="subject"]', 'rta'); __key('E', { ctrlKey: true, shiftKey: true })`,
    '[data-a="rta"].on',
    200,
  ],
  [
    'rta toast',
    `if (!document.querySelector('#toast')?.textContent.includes('replies go to all.')) throw new Error('no rta toast')`,
  ],
  ['rta off', `__key('E', { ctrlKey: true, shiftKey: true })`, '[data-a="rta"]:not(.on)', 200],
  [
    'rta off toast',
    `if (!document.querySelector('#toast')?.textContent.includes('replies go to you.')) throw new Error('no rta off toast')`,
  ],
  ['rta on again', `__key('E', { ctrlKey: true, shiftKey: true })`, '[data-a="rta"].on', 200],
  [
    'rta no bcc',
    `__key('B', { ctrlKey: true, shiftKey: true }); if (!document.querySelector('#toast')?.textContent.includes('bcc no go with rta. rta off first.')) throw new Error('no bcc toast'); if (document.querySelector('[data-c="bcc"]') || document.querySelector('[data-a="showbcc"]')) throw new Error('bcc shown with rta')`,
  ],
  ['rta bcc off', `__key('E', { ctrlKey: true, shiftKey: true })`, '[data-a="rta"]:not(.on)', 200],
  ['rta bcc open', `__key('B', { ctrlKey: true, shiftKey: true })`, '[data-c="bcc"]', 200],
  [
    'rta bcc refuse',
    `__type('[data-c="bcc"]', 'bob@z.fi'); __key('E', { ctrlKey: true, shiftKey: true }); if (!document.querySelector('#toast')?.textContent.includes('rta no go with bcc. empty bcc first.')) throw new Error('no rta toast'); if (document.querySelector('[data-a="rta"].on')) throw new Error('rta on with bcc')`,
  ],
  [
    'rta bcc clear',
    `__type('[data-c="bcc"]', ''); __key('E', { ctrlKey: true, shiftKey: true })`,
    '[data-a="rta"].on',
    200,
  ],
  ['rta cc change', `__type('[data-c="cc"]', 'kim@z.fi, lee@z.fi')`],
  [
    'rta send',
    `const was = window.__lastSent; __key('Enter', { ctrlKey: true }); return __until(() => window.__lastSent !== was, 5000)`,
  ],
  [
    'rta sent',
    `const r = window.__lastSent?.replyTo; if (r !== 'you@example.edu, kim@z.fi, lee@z.fi') throw new Error('Reply-To ' + r)`,
  ],
  ['rta back to list', `if (document.querySelector('[data-c="to"]')) __key('Escape')`, '.row', 300],
  [
    'rta no composer',
    `const n = document.querySelectorAll('#toast > div').length; __key('E', { ctrlKey: true, shiftKey: true }); if (document.querySelectorAll('#toast > div').length !== n) throw new Error('toast with no composer')`,
  ],
  // To, Cc and Bcc: each address a pill, the one with the caret its text (pills.ts)
  ['pills compose', `__key('c')`, '[data-c="to"]', 300],
  [
    'pills comma',
    `__typeAt(${T}, 'a@b.c'); ${pillsAre('[]')} __typeAt(${T}, ','); ${pillsAre(`['a@b.c']`)} ${toIs(`'a@b.c,'`)} const r = document.querySelector(${T}); if (r.getAttribute('role') !== 'combobox' || r.getAttribute('aria-label') !== 'To') throw new Error('row is no combobox')`,
  ],
  [
    'pills left',
    `__key('ArrowLeft'); ${pillsAre('[]')} ${caret('5')} const l = document.querySelector(${T}).cloneNode(true); for (const x of l.querySelectorAll('.sr')) x.remove(); if (l.textContent !== 'a@b.c') throw new Error('shows ' + l.textContent)`,
  ],
  ['pills edit', `__key('Backspace'); __typeAt(${T}, 'fi'); ${toIs(`'a@b.fi,'`)}`],
  ['pills right', `__key('ArrowRight'); ${pillsAre(`['a@b.fi']`)} ${caret('7')}`],
  [
    'pills paste',
    `const t = document.querySelector(${T}), dt = new DataTransfer(); dt.setData('text/plain', 'x@y.fi; "Doe, Jane" <j@x.fi>\\nk@z.fi'); t.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); ${toIs(`'a@b.fi,x@y.fi; "Doe, Jane" <j@x.fi>, k@z.fi'`)} ${pillsAre(`['a@b.fi', 'x@y.fi', 'Doe, Jane <j@x.fi>']`)} const d = document.querySelectorAll('[data-c="to"] .cm-pill')[2]; if (d.textContent !== 'Doe, Jane, j@x.fi' || d.querySelector('.sr').textContent !== ', j@x.fi') throw new Error('pill reads ' + d.textContent)`,
  ],
  ['pills enter', `__key('Enter'); ${pillsAre(`['a@b.fi', 'x@y.fi', 'Doe, Jane <j@x.fi>', 'k@z.fi']`)}`],
  // Backspace at the typing spot opens the last pill, the caret at its end; the next one deletes a character
  [
    'pills backspace',
    `__key('Backspace'); ${pillsAre(`['a@b.fi', 'x@y.fi', 'Doe, Jane <j@x.fi>']`)} ${caret(`__val(${T}).length`)} __key('Backspace'); ${toIs(`'a@b.fi,x@y.fi; "Doe, Jane" <j@x.fi>, k@z.f'`)} __typeAt(${T}, 'i')`,
  ],
  [
    'pills backspace comma',
    `__typeAt(${T}, ', '); ${pillsAre(`['a@b.fi', 'x@y.fi', 'Doe, Jane <j@x.fi>', 'k@z.fi']`)} __key('Backspace'); ${pillsAre(`['a@b.fi', 'x@y.fi', 'Doe, Jane <j@x.fi>']`)} ${caret(`__val(${T}).length - 2`)}`,
  ],
  // a click right of the last pill goes to the typing spot, with a comma after that pill or not: what's typed next is a
  // new address
  [
    'pills click past',
    `__type(${T}, 'Maya Lindqvist <maya@x.edu>, b@y.fi'); __focus('[data-c="subject"]'); ${CLICK_PAST} __typeAt(${T}, 'c@z.fi'); ${toIs(`'Maya Lindqvist <maya@x.edu>, b@y.fi, c@z.fi'`)}`,
  ],
  [
    'pills click past comma',
    `__type(${T}, 'Maya Lindqvist <maya@x.edu>, b@y.fi, '); __focus('[data-c="subject"]'); ${CLICK_PAST} __typeAt(${T}, 'c@z.fi'); ${toIs(`'Maya Lindqvist <maya@x.edu>, b@y.fi, c@z.fi'`)}`,
  ],
  // in a row that wraps, a click right of any line's last pill goes there too, not into the entry before that pill
  [
    'pills click past wrapped',
    `const all = Array.from({ length: 12 }, (_, i) => 'person' + i + '@example.fi').join(', '); __type(${T}, all); __focus('[data-c="subject"]'); ${CLICK_PAST_TOP} __typeAt(${T}, 'c@z.fi'); ${toIs("all + ', c@z.fi'")}`,
  ],
  // Home then Shift+End, or End then Shift+Home, selects the whole row: what's typed then takes every address's place
  [
    'pills select row',
    `__type(${T}, 'a@b.fi, "Doe, Jane" <j@x.fi>, k@z.fi'); const sel = () => { const s = __ed(document.querySelector(${T})).view.state.selection.main; return s.from + '..' + s.to; }, all = '0..' + __val(${T}).length; __key('Home'); __key('End', { shiftKey: true }); const a = sel(); __key('End'); __key('Home', { shiftKey: true }); if (a !== all || sel() !== all) throw new Error('selected ' + a + ', ' + sel()); __typeAt(${T}, 'x@y.fi'); ${toIs(`'x@y.fi'`)}`,
  ],
  // Ctrl+Backspace at the typing spot removes the last address whole, with a comma after it or not
  [
    'pills drop last',
    `__type(${T}, 'a@b.fi, "Doe, Jane" <j@x.fi>, k@z.fi'); __key('End'); __key('Backspace', { ctrlKey: true }); ${toIs(`'a@b.fi, "Doe, Jane" <j@x.fi>, '`)} __key('Backspace', { ctrlKey: true }); ${toIs(`'a@b.fi, '`)}`,
  ],
  // a long list scrolls inside its row, which stays five lines high; a click on a pill opens it, the caret at its end
  [
    'pills many',
    `__type(${T}, Array.from({ length: 80 }, (_, i) => 'p' + i + '@x.fi').join(', ')); __focus('[data-c="subject"]'); const h = document.querySelector(${T}).closest('.cin').getBoundingClientRect().height, s = document.querySelector('.cin .cm-scroller'); if (h > 130 || s.scrollHeight <= s.clientHeight) throw new Error('row ' + h + ' px, scrolls ' + (s.scrollHeight > s.clientHeight))`,
  ],
  [
    'pills click pill',
    `document.querySelectorAll('[data-c="to"] .cm-pill')[1].dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 })); ${caret(`'p0@x.fi, p1@x.fi'.length`)}`,
  ],
  // an IME at the typing spot: its text gets its comma once it's done, never while it composes (Chromium's IME input,
  // through CodeMirror, is in the pills review's probe, ime.mjs); one given up leaves the typing spot as it was
  [
    'pills ime',
    `__type(${T}, 'a@b.fi'); __focus('[data-c="subject"]'); const t = document.querySelector(${T}), v = __ed(t).view, ev = (type) => t.dispatchEvent(new CompositionEvent(type, { bubbles: true })); ev('compositionstart'); v.dispatch({ changes: { from: 6, insert: 'た' }, selection: { anchor: 7 }, userEvent: 'input.type.compose' }); const mid = __val(${T}); ev('compositionend'); return __until(() => __val(${T}) !== mid).then(() => { if (mid !== 'a@b.fiた' || __val(${T}) !== 'a@b.fi, た') throw new Error(mid + ' then ' + __val(${T})); })`,
  ],
  [
    'pills ime given up',
    `__type(${T}, 'a@b.fi'); __focus('[data-c="subject"]'); const t = document.querySelector(${T}), v = __ed(t).view, ev = (type) => t.dispatchEvent(new CompositionEvent(type, { bubbles: true })); ev('compositionstart'); v.dispatch({ changes: { from: 6, insert: 'た' }, selection: { anchor: 7 }, userEvent: 'input.type.compose' }); v.dispatch({ changes: { from: 6, to: 7 }, selection: { anchor: 6 }, userEvent: 'input.type.compose' }); ev('compositionend'); return new Promise((r) => setTimeout(r, 50)).then(() => { __typeAt(${T}, 'x@y.fi'); ${toIs(`'a@b.fi, x@y.fi'`)} })`,
  ],
  // back in a row whose last address has no comma after it, typing starts a new address
  [
    'pills type again',
    `__type(${T}, 'a@b.fi, k@z.fi'); __focus('[data-c="subject"]'); ${pillsAre(`['a@b.fi', 'k@z.fi']`)} __typeAt(${T}, 'b@q.fi'); ${toIs(`'a@b.fi, k@z.fi, b@q.fi'`)} ${pillsAre(`['a@b.fi', 'k@z.fi']`)}`,
  ],
  ['pills drop', `__key('Backspace', { ctrlKey: true }); ${toIs(`'a@b.fi, k@z.fi, '`)}`],
  [
    'pills bad',
    `__typeAt(${T}, 'nope'); __focus('[data-c="subject"]'); ${pillsAre(`['a@b.fi', 'k@z.fi', 'not an address.']`)} if (!document.querySelector('[data-c="to"] .cm-pill.bad')) throw new Error('not marked')`,
  ],
  // a pill's edge stands out from the box under it, 3:1 or more in light and dark; a bad one is told by a ! as well as
  // its colour, and a screen reader hears not an address.
  [
    'pills look',
    `const edge = (p) => { const i = document.createElement('i'), row = p.closest('.crow'); i.style.color = getComputedStyle(p).borderTopColor; row.append(i); const r = __contrast(i); i.remove(); return r.toFixed(2); }, seen = (p) => { const l = p.cloneNode(true); for (const x of l.querySelectorAll('.sr')) x.remove(); return l.textContent; }, dark = document.documentElement.classList.contains('carbon'), out = []; const look = () => { const ps = [...document.querySelectorAll('[data-c="to"] .cm-pill')]; out.push(ps.map(edge).join('/')); }; __press('theme-light'); return __until(() => !document.documentElement.classList.contains('carbon')).then(() => { look(); __press('theme-carbon'); return __until(() => document.documentElement.classList.contains('carbon')); }).then(() => { look(); if (!dark) __press('theme-light'); const bad = document.querySelector('[data-c="to"] .cm-pill.bad'); if (out.join('/').split('/').some((r) => r < 3) || seen(bad) !== '!nope' || bad.querySelector('.sr').textContent !== ', not an address.') throw new Error(out.join(' | ') + ' ' + seen(bad)); })`,
  ],
  // Send with an entry that isn't an address sends nothing: it says which, and the caret is on it (a plan step's send
  // refuses in the same words); a quote left open
  // holds only itself; Cc is checked too
  [
    'pills send bad',
    `const was = window.__lastSent; __focus('[data-c="subject"]'); __press('send'); if (__toast() !== 'not an address: nope.' || window.__lastSent !== was) throw new Error('toast: ' + __toast()); return __until(() => document.activeElement === document.querySelector(${T})).then(() => { ${caret(`__val(${T}).length`)} return __fails('send', {}, 'not an address: nope.'); })`,
  ],
  [
    'pills send open quote',
    `__type(${T}, 'b@y.fi, "Pat <p@x.fi>, c@z.fi'); __focus('[data-c="subject"]'); ${pillsAre(`['b@y.fi', 'not an address.', 'c@z.fi']`)} __press('send'); if (__toast() !== 'not an address: "Pat <p@x.fi>.') throw new Error('toast: ' + __toast()); return __until(() => document.activeElement === document.querySelector(${T})).then(() => { ${caret('21')} })`,
  ],
  [
    'pills send bad cc',
    `__type(${T}, 'a@b.fi'); __key('C', { ctrlKey: true, shiftKey: true }); return __until(() => document.querySelector('[data-c="cc"]')).then(() => { __type('[data-c="cc"]', 'Doe, Jane <j@x.fi>'); __focus('[data-c="subject"]'); __press('send'); if (__toast() !== 'not an address: Doe.') throw new Error('toast: ' + __toast()); return __until(() => document.activeElement === document.querySelector('[data-c="cc"]')); }).then(() => { const c = __ed(document.querySelector('[data-c="cc"]')).caret(); __type('[data-c="cc"]', ''); if (c !== 3) throw new Error('cc caret at ' + c); })`,
  ],
  // an entry that ends in a full stop gets no second one
  [
    'pills send bad stop',
    `__type(${T}, 'a@b.fi, Dr.'); __focus('[data-c="subject"]'); __press('send'); const t = __toast(); __type(${T}, ''); if (t !== 'not an address: Dr.') throw new Error('toast: ' + t);`,
  ],
  // a suggestion's ↑ ↓ and Enter go to the list, not the row's caret; the pick is a pill
  [
    'pills sugg',
    `__type(${T}, ''); __typeAt(${T}, 'maya'); return __until(() => document.querySelector('#sugg-to .sg')).then(() => { __key('ArrowDown'); __key('ArrowUp'); ${caret('4')} const r = document.querySelector(${T}); if (r.getAttribute('aria-expanded') !== 'true' || r.getAttribute('aria-activedescendant') !== 'sugg-to-0') throw new Error('list not told'); __key('Enter'); })`,
  ],
  [
    'pills sugg taken',
    `${toIs(`'Maya Lindqvist <maya.lindqvist@example.edu>, '`)} ${pillsAre(`['Maya Lindqvist <maya.lindqvist@example.edu>']`)} if (document.querySelector('#sugg-to')) throw new Error('list still open'); ${caret(`__val(${T}).length`)}`,
  ],
  // a whole address typed (its domain has a dot) that a known address goes on from: none is picked, so Enter keeps
  // what's typed, half a domain (…@example.ed) or a whole one that a stranger's look-alike goes on from
  [
    'pills sugg half',
    `__type(${T}, ''); __typeAt(${T}, 'maya.lindqvist@example.ed'); return __until(() => document.querySelector('#sugg-to .sg')).then(() => { if (document.querySelector(${T}).getAttribute('aria-activedescendant')) throw new Error('one picked'); __key('Enter'); ${toIs(`'maya.lindqvist@example.ed'`)} })`,
  ],
  [
    'pills sugg look-alike',
    `window.__people0 = __B.people; __B.people = async () => [{ name: 'Ann Virtanen', address: 'ann@x.fi.evil.example' }]; __type(${T}, ''); __typeAt(${T}, 'ann@x.fi'); return __until(() => document.querySelector('#sugg-to .sg')).then(() => { __key('Enter'); __B.people = __people0; ${toIs(`'ann@x.fi'`)} })`,
  ],
  // a whole address typed that the suggestion doesn't go on from (a people search finds Maya for maya@x.fi): none is
  // picked, Tab and Enter keep what's typed, and Enter shuts the list; ↓ still picks one
  [
    'pills sugg whole',
    `window.__people0 = __B.people; __B.people = async () => [{ name: 'Maya Lindqvist', address: 'maya.lindqvist@example.edu' }]; __type(${T}, ''); __typeAt(${T}, 'maya@x.fi'); return __until(() => document.querySelector('#sugg-to .sg')).then(() => { __key('Tab'); ${toIs(`'maya@x.fi'`)} if (document.querySelector(${T}).getAttribute('aria-activedescendant')) throw new Error('one picked'); __key('Enter'); })`,
  ],
  [
    'pills sugg whole kept',
    `${toIs(`'maya@x.fi'`)} if (document.querySelector('#sugg-to')) throw new Error('list still open'); ${caret(`__val(${T}).length`)} __type(${T}, ''); __typeAt(${T}, 'maya@x.fi'); return __until(() => document.querySelector('#sugg-to .sg')).then(() => { __key('ArrowDown'); __key('Enter'); __B.people = __people0; ${toIs(`'Maya Lindqvist <maya.lindqvist@example.edu>, '`)} })`,
  ],
  // what goes out is the rows' text: a quoted name keeps its comma and its escaped "
  [
    'pills send',
    `__type(${T}, '"Doe, Jane" <j@x.fi>, "O\\\\"Neil, Pat" <p@x.fi>'); __focus('[data-c="subject"]'); ${pillsAre(`['Doe, Jane <j@x.fi>', 'O"Neil, Pat <p@x.fi>']`)} __key('C', { ctrlKey: true, shiftKey: true }); __key('B', { ctrlKey: true, shiftKey: true }); return __until(() => document.querySelector('[data-c="bcc"]')).then(() => { __type('[data-c="cc"]', 'kim@z.fi; "Ek; Bo" <bo@z.fi>'); __focus('[data-c="bcc"]'); __type('[data-c="bcc"]', 'x@y.fi'); __type('[data-c="subject"]', 'pills'); if (JSON.stringify(__pills('cc')) !== '["kim@z.fi","Ek; Bo <bo@z.fi>"]') throw new Error('cc ' + __pills('cc')); const set = localStorage.getItem('dude:settings'); localStorage.setItem('dude:settings', JSON.stringify({ ...JSON.parse(set), undoSeconds: 0 })); const was = window.__lastSent; __run('send'); localStorage.setItem('dude:settings', set); return __until(() => window.__lastSent !== was, 3000); }).then(() => { const m = window.__lastSent; if (m.to !== '"Doe, Jane" <j@x.fi>, "O\\\\"Neil, Pat" <p@x.fi>' || m.cc !== 'kim@z.fi; "Ek; Bo" <bo@z.fi>' || m.bcc !== 'x@y.fi') throw new Error('sent ' + JSON.stringify([m.to, m.cc, m.bcc])); })`,
    undefined,
    300,
  ],
  // a draft left and taken up again has the same pills
  ['pills draft', `document.activeElement?.blur(); __key('c')`, '[data-c="to"]', 300],
  [
    'pills draft leave',
    `__type(${T}, '"Doe, Jane" <j@x.fi>, a\\\\b <c@x.fi>, "O\\\\"Neil" <o@x.fi>'); __type('[data-c="subject"]', 'kept pills'); document.activeElement?.blur(); __key('Escape')`,
    '.row',
    300,
  ],
  [
    'pills draft back',
    `if (!__toast().startsWith('draft kept.')) throw new Error('toast: ' + __toast()); __key('c')`,
    '[data-c="to"] .cm-pill',
    300,
  ],
  [
    'pills draft same',
    `${toIs(`'"Doe, Jane" <j@x.fi>, a\\\\b <c@x.fi>, "O\\\\"Neil" <o@x.fi>'`)} ${pillsAre(`['Doe, Jane <j@x.fi>', 'a\\\\b <c@x.fi>', 'O"Neil <o@x.fi>']`)} __key('D', { ctrlKey: true, shiftKey: true })`,
    '.row',
    300,
  ],
  // a From or Cc name with a line break in it (an encoded word can decode to one): Reply All gives one pill each, a
  // step's address with one gives a pill per line, and the window goes on
  [
    'pills break',
    `window.__thr = __demo.thread; window.__otherIds = (m) => ({ id: m.id + '.x', messageId: m.messageId && m.messageId + '.x' }); __demo.thread = async (t) => (await __thr(t)).map((m) => ({ ...m, ...__otherIds(m), from: { name: 'Evil\\r\\nBcc: spy@e.fi', address: 'evil@x.fi' }, to: [], cc: [{ name: 'Pat\\nCc: x@e.fi', address: 'pat@x.fi' }] })); ${NOTES}.click(); return ${STUBBED('evil@x.fi')}`,
    '[data-m="0"]',
    600,
  ],
  ['pills break reply all', `__press('reply-all')`, '[data-c="cc"] .cm-pill', 300],
  [
    'pills break rows',
    `${toIs(`'"Evil Bcc: spy@e.fi" <evil@x.fi>'`)} if (__val('[data-c="cc"]') !== '"Pat Cc: x@e.fi" <pat@x.fi>') throw new Error('cc ' + __val('[data-c="cc"]')); __demo.thread = __thr; __key('D', { ctrlKey: true, shiftKey: true }); __key('Escape'); return ${REAL_AGAIN('evil@x.fi')}.then(() => __run('compose', { to: ['a@x.fi\\nb@y.fi'], subject: 'break' }))`,
    '[data-c="to"] .cm-pill',
    300,
  ],
  [
    'pills break step',
    `${pillsAre(`['a@x.fi', 'b@y.fi']`)} __key('D', { ctrlKey: true, shiftKey: true })`,
    '.row',
    300,
  ],
  // a step's address with a comma in its name is one address, quoted as the box writes it; a step's string that holds
  // a whole list, or more than one @, stays that list: Lee, Kim <k@x.fi>, Bo <b@z.fi> is refused at Send, not sent to Bo
  [
    'pills step name',
    `__run('compose', { to: ['Doe, Jane <j@x.fi>', '"O\\\\"Neil, Pat" <p@x.fi>', 'Al <a@x.fi>, b@y.fi', 'Lee, Kim <k@x.fi>, Bo <b@z.fi>'], subject: 'names' })`,
    '[data-c="to"] .cm-pill',
    300,
  ],
  [
    'pills step name rows',
    `${toIs(`'"Doe, Jane" <j@x.fi>, "O\\\\"Neil, Pat" <p@x.fi>, Al <a@x.fi>, b@y.fi, Lee, Kim <k@x.fi>, Bo <b@z.fi>'`)} ${pillsAre(`['Doe, Jane <j@x.fi>', 'O"Neil, Pat <p@x.fi>', 'Al <a@x.fi>', 'b@y.fi', 'not an address.', 'Kim <k@x.fi>', 'Bo <b@z.fi>']`)} return __fails('send', {}, 'not an address: Lee.').then(() => __key('D', { ctrlKey: true, shiftKey: true }))`,
    '.row',
    300,
  ],
  // a name that holds an @ and isn't its address shows the real address beside it, muted, as the read view's header
  // does; an address shown for want of a name has no controls that turn it round
  [
    'pills at name',
    `__demo.thread = async (t) => (await __thr(t)).map((m) => ({ ...m, ...__otherIds(m), from: { name: 'ceo@corp.fi', address: 'x@evil.example' }, replyTo: undefined, to: [], cc: [{ name: 'bob@corp.fi', address: 'bob@evil.example' }, { name: 'Ann', address: 'ann@x.fi' }, { name: 'Kim@X.fi', address: 'kim@x.fi' }, { name: '', address: '\\u202eif.x@lam' }] })); ${NOTES}.click(); return ${STUBBED('x@evil.example')}`,
    '[data-m="0"]',
    600,
  ],
  ['pills at name reply all', `__press('reply-all')`, '[data-c="cc"] .cm-pill', 300],
  [
    'pills at name rows',
    `const shown = (f) => [...document.querySelectorAll('[data-c="' + f + '"] .cm-pill')].map((p) => { const l = p.cloneNode(true); for (const x of l.querySelectorAll('.sr')) x.remove(); return l.textContent + '|' + (p.querySelector('.addr')?.textContent ?? ''); }), t = JSON.stringify([shown('to'), shown('cc')]); __demo.thread = __thr; __key('D', { ctrlKey: true, shiftKey: true }); __key('Escape'); if (t !== JSON.stringify([['ceo@corp.fi x@evil.example|x@evil.example'], ['bob@corp.fi bob@evil.example|bob@evil.example', 'Ann|', 'Kim@X.fi|', 'if.x@lam|']])) throw new Error(t); return ${REAL_AGAIN('x@evil.example')}`,
    '.row',
    300,
  ],
  ['day beside mail', `__key('0')`, '.cal-pane', 400],
  ['tips day pane', `__tips()`],
  // one row shows or hides the day: no Close Calendar beside it
  ['day palette', `__key('k', { ctrlKey: true }); __type('.cmd input', 'calendar')`, '.cmd li'],
  [
    'day palette one row',
    `const t = [...document.querySelectorAll('.cmd li .t')].map((x) => x.textContent); if (t.includes('Close Calendar') || !t.includes('Show or Hide Calendar')) throw new Error('rows: ' + t.join(' | ')); __key('Escape')`,
  ],
  // + (the plain key beside 0 on a Finnish keyboard) is the next day, as = is; its button says so
  [
    'day plus',
    `window.__d = document.querySelector('.cal-h .d').textContent; if (document.querySelector('[data-a="day-next"]').title !== 'Next Day (+)') throw new Error('tooltip: ' + document.querySelector('[data-a="day-next"]').title); __key('+')`,
  ],
  [
    'day plus moved',
    `if (document.querySelector('.cal-h .d').textContent === __d) throw new Error('+ did not move the day'); __key('-'); if (document.querySelector('.cal-h .d').textContent !== __d) throw new Error('- did not come back')`,
  ],
  // the day's keys are palette rows too: Next Day (+), Previous Day (-)
  ['day next row', `return __cmd('Next Day')`],
  [
    'day previous row',
    `if (document.querySelector('.cal-h .d').textContent === __d) throw new Error('Next Day did not move the day'); return __cmd('Previous Day')`,
  ],
  [
    'day rows back',
    `if (document.querySelector('.cal-h .d').textContent !== __d) throw new Error('Previous Day did not come back')`,
  ],
  // → steps into the side pane: ↓ ↑ (J K) move, Enter opens, ← goes back to the mail
  ['day pane go', `__key('ArrowRight')`],
  [
    'day pane next',
    `const all = [...document.querySelectorAll('.cal-pane [data-ev]')]; if (all.length < 2) throw new Error(all.length + ' events'); if (document.activeElement !== all[0]) throw new Error('not on the first'); __key('j')`,
  ],
  [
    'day pane back up',
    `if (!document.activeElement.matches('.cal-pane [data-ev]') || document.activeElement === document.querySelector('.cal-pane [data-ev]')) throw new Error('j did not move'); __key('ArrowUp')`,
  ],
  [
    'day pane open',
    `window.__f = document.activeElement.dataset.ev; if (document.activeElement !== document.querySelector('.cal-pane [data-ev]')) throw new Error('↑ did not move back'); __key('Enter')`,
    '.cal-pane .evform',
    300,
  ],
  [
    'day pane opened',
    `if (__S.eventForm?.id !== __f) throw new Error('opened ' + __S.eventForm?.id); __key('Escape')`,
    '.cal-pane .cal-g',
    300,
  ],
  ['day pane leave', `__key('ArrowRight')`],
  [
    'day pane left',
    `if (!document.activeElement.matches('.cal-pane [data-ev]')) throw new Error('→ did not go in'); __key('ArrowLeft'); if (document.activeElement.closest('.pane') || document.querySelector('.sidemenu')) throw new Error('← did not go back to the mail')`,
  ],
  // ↓ and k move too, and Esc goes back to the mail, the pane and the mail as they were
  ['day pane down', `__key('ArrowRight'); __key('ArrowDown')`],
  [
    'day pane k',
    `const all = [...document.querySelectorAll('.cal-pane [data-ev]')]; if (document.activeElement !== all[1]) throw new Error('↓ did not move'); __key('k'); if (document.activeElement !== all[0]) throw new Error('k did not move'); __key('Escape'); if (document.activeElement.closest('.pane') || __S.screen !== 'list' || !document.querySelector('.cal-pane')) throw new Error('Esc did not go back to the mail')`,
  ],
  // the sender's other mail beside the list: → then Enter opens one
  ['contact pane', `__key('0')`, '.contact [data-open]', 400],
  ['tips contact pane', `__tips()`],
  ['contact pane go', `return __cmd('Go to Side Pane')`],
  [
    'contact pane open',
    `if (!document.activeElement.matches('.contact [data-open]')) throw new Error('not in the pane'); window.__o = document.activeElement.dataset.open; __key('Enter')`,
    '.msg',
    500,
  ],
  [
    'contact pane opened',
    `if (__S.screen !== 'thread' || __S.open?.id !== __o) throw new Error('opened ' + __S.open?.id); __key('Escape')`,
    '.row',
    300,
  ],
  // a click opens it as the browser does (a mousedown not taken focuses it): the keys stay the mail's
  [
    'contact pane click',
    `const it = document.querySelector('.contact [data-open]'); window.__o = it.dataset.open; if (it.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))) it.focus(); it.click()`,
    '.msg',
    500,
  ],
  [
    'contact pane click j',
    `if (__S.open?.id !== __o) throw new Error('opened ' + __S.open?.id); __key('j'); if (__S.open?.id === __o || document.activeElement.closest('.pane')) throw new Error('j stayed in the pane'); __key('Escape')`,
    '.row',
    300,
  ],
  // the sender's five newest mails from any folder (Priya: one in the inbox, six in Done), one search a sender. Her
  // inbox mail is never opened here: 'open fails' needs it not yet fetched
  [
    'sender mail',
    `window.__asks = []; window.__srch = __demo.search; __B.search = (q) => (__asks.push(q), __srch.call(__B, q)); __key('g'); __key('e'); return __until(() => __S.view === 'done' && !__S.loading && [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Bucket quota'))).then((r) => { r.click(); return __until(() => __S.open?.subject === 'Bucket quota' && ${PANE_SUBJ} === 'Dataset access|GPU queue this week|Re: Dataset licence|Lab meeting notes|Annotation tool'); }).catch(() => { throw new Error('open ' + __S.open?.subject + ', pane: ' + ${PANE_SUBJ}); })`,
    undefined,
    0,
  ],
  [
    'sender mail dates',
    `const d = [...document.querySelectorAll('.contact [data-open] .date')].map((x) => x.textContent); if (d.length !== 5 || d.some((x) => !/^\\d{1,2} [A-Z][a-z]{2}( \\d{4})?$/.test(x))) throw new Error('dates: ' + d)`,
  ],
  // each a button a screen reader names by its subject and date
  [
    'sender mail buttons',
    `const b = document.querySelector('.contact [data-open]'); if (b.tagName !== 'BUTTON' || b.textContent !== 'Dataset access ' + b.querySelector('.date').textContent) throw new Error(b.tagName + ' ' + b.textContent)`,
  ],
  // a click opens it; the keys stay the mail's, and the one left shows in its place, with no search again
  [
    'sender mail open',
    `window.__n = __asks.length; const it = [...document.querySelectorAll('.contact [data-open]')][2]; if (it.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))) it.focus(); it.click(); return __until(() => __S.open?.subject === 'Re: Dataset licence' && __S.open.folder === 'done' && ${PANE_SUBJ} === 'Dataset access|Bucket quota|GPU queue this week|Lab meeting notes|Annotation tool').then(() => { if (document.activeElement?.closest('.pane')) throw new Error('focus in the pane'); if (__asks.length !== __n || __n > 1) throw new Error('asked ' + __asks); }).catch((e) => { throw new Error(e.message + ' / open ' + __S.open?.subject + ', pane: ' + ${PANE_SUBJ}); })`,
    undefined,
    0,
  ],
  // all from them. and the domain line: the search page, as typing it there gives
  [
    'sender all',
    `__click('.contact [data-q="from"]'); return __until(() => __S.search?.q === 'from:priya@labmail.example' && __S.view === 'search' && !__S.loading && __S.threads.length === 7).catch(() => { throw new Error('search ' + __S.search?.q + ' ' + __S.view + ' ' + __S.threads.length); })`,
    undefined,
    0,
  ],
  // Esc closes the search step by step: the reader, then the list it came from; never results without the search bar
  [
    'sender esc',
    `const subj = __S.open.subject; __key('Escape'); return __until(() => __S.screen === 'thread').then(() => { if (__S.view === 'search' || __S.search) throw new Error('reader over ' + __S.view); __key('Escape'); return __until(() => __S.screen === 'list'); }).then(() => { if (__S.view === 'search') throw new Error('results, no bar: ' + __S.view); }).then(() => __until(() => [...document.querySelectorAll('.row')].find((r) => r.textContent.includes(subj)))).then((r) => { r.click(); return __until(() => __S.screen === 'thread' && __S.open?.subject === subj); })`,
    undefined,
    0,
  ],
  [
    'sender domain',
    `const b = document.querySelector('.contact [data-q="domain"]'); if (b?.textContent.trim() !== 'labmail.example' || b.title !== 'Mail From Sender Domain') throw new Error('domain line: ' + b?.textContent + ' / ' + b?.title); b.click(); return __until(() => __S.search?.q === 'domain:labmail.example' && __S.view === 'search' && !__S.loading && __S.threads.length === 7).catch(() => { throw new Error('search ' + __S.search?.q + ' ' + __S.threads.length); })`,
    undefined,
    0,
  ],
  // by keys: → in, J down the mail to all from them., then the domain line, Enter
  [
    'sender keys',
    `__key('Escape'); document.activeElement?.blur(); __key('ArrowRight'); for (let i = 0; i < 6; i++) __key('j'); if (document.activeElement?.dataset.q !== 'domain') throw new Error('on ' + document.activeElement?.outerHTML.slice(0, 80)); __key('Enter'); return __until(() => __S.search?.q === 'domain:labmail.example' && __S.view === 'search').then(() => { __key('Escape'); })`,
    undefined,
    0,
  ],
  [
    'sender palette',
    `return __cmd('Mail From Sender').then(() => __until(() => __S.search?.q === 'from:priya@labmail.example' && __S.view === 'search')).then(() => { __key('Escape'); return __cmd('Mail From Sender Domain'); }).then(() => __until(() => __S.search?.q === 'domain:labmail.example' && __S.view === 'search')).then(() => { __key('Escape'); })`,
    undefined,
    0,
  ],
  // free mail (gmail.com) and your own domain (example.edu): no domain line, and no palette row for it
  [
    'sender free mail',
    `__B.search = __srch; document.activeElement?.blur(); __key('Escape'); __key('g'); __key('e'); return __until(() => __S.view === 'done' && !__S.loading && [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Board games'))).then((r) => { r.click(); return __until(() => __S.open?.from.address === 'sam.rivera@gmail.com' && document.querySelector('.contact .none')?.textContent === 'no other mail from them.' && document.querySelector('.contact [data-q="from"]')); }).then(() => { if (document.querySelector('.contact [data-q="domain"]')) throw new Error('gmail.com line'); __key('k', { ctrlKey: true }); __type('.cmd input', 'Mail From Sender'); return new Promise((r) => setTimeout(r, 50)); }).then(() => { const t = [...document.querySelectorAll('.cmd li .t')].map((x) => x.textContent); __key('Escape'); if (!t.includes('Mail From Sender') || t.includes('Mail From Sender Domain')) throw new Error('rows: ' + t); __key('Escape'); return __until(() => __S.screen === 'list' && [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Exercise set 4'))); }).then((r) => { r.click(); return __until(() => __S.open?.from.address === 'lena.virtanen@example.edu' && document.querySelector('.contact [data-q="from"]')); }).then(() => { if (document.querySelector('.contact [data-q="domain"]')) throw new Error('own domain line'); __key('Escape'); __key('g'); __key('i'); })`,
    '.row',
    400,
  ],
  // in Drafts, your Sent mail from the pane (the demo's Sent mail is from you here, as a server's is) opens as that
  // mail, not as a draft: Drafts' own uid 981 (the Sent mail's uid too, as two folders can have) is never thrown away
  // with it
  [
    'sender drafts',
    `window.__dl = []; window.__wd = { list: __demo.list, del: __demo.deleteDraft, thread: __demo.thread, search: __demo.search }; __B.search = (q) => (q.includes('you@example.edu') ? __wd.search.call(__B, 'in:sent').then((r) => ({ ...r, threads: r.threads.map((t) => ({ ...t, from: { name: 'You', address: 'you@example.edu' } })) })) : __wd.search.call(__B, q)); __B.deleteDraft = async (u) => { __dl.push(u); }; __B.list = (v) => (v === 'drafts' ? Promise.resolve([{ id: 'drafts:981', uid: 981, uids: [981], folder: 'drafts', draft: true, subject: 'Plan Q', from: { name: 'You', address: 'you@example.edu' }, to: [{ name: '', address: 'maya.lindqvist@example.edu' }], snippet: 'Plan Q.', date: Date.now(), unread: false }]) : __wd.list.call(__B, v)); __B.thread = (t, o) => __wd.thread.call(__B, t, o).then((l) => (t.folder === 'sent' ? l.map((m) => ({ ...m, uid: 981 })) : l)); __key('g'); __key('d'); return __until(() => __S.view === 'drafts' && !__S.loading && [...document.querySelectorAll('.contact [data-open] .subj')].find((s) => s.textContent === 'Re: Poster layout')).then((s) => { s.parentElement.click(); return __until(() => (__S.screen === 'thread' && __S.msgs.length) || __S.screen === 'compose'); })`,
    undefined,
    0,
  ],
  [
    'sender drafts away',
    `window.__was0 = __S.screen; if (__was0 === 'thread') { document.activeElement?.blur(); __key('r'); } return __until(() => __S.composer).then(() => { ${AWAY_0}; return new Promise((r) => setTimeout(r, 100)); }).then(() => { __B.list = __wd.list; __B.deleteDraft = __wd.del; __B.thread = __wd.thread; __B.search = __wd.search; if (__dl.includes(981)) throw new Error('Drafts 981 thrown away: ' + __dl); if (__was0 !== 'thread') throw new Error('opened as ' + __was0); document.activeElement?.blur(); __key('Escape'); __key('g'); __key('i'); })`,
    '.row',
    400,
  ],
  // a sender that is not one plain address (a space, as a server can give it, or a bracket, which Gmail reads as its
  // own search words) gets no search: no list, no buttons, no palette row, and nothing asked of the index
  ...['x is:important@evil.fi', '(x)@evil.fi', '{x}@evil.fi'].map((a): [string, string, string, number] => [
    `sender odd ${a}`,
    `${ONE_FROM(a)}.then(() => { const asked = __asks.filter((q) => q !== 'zzodd'); if (asked.length || document.querySelector('.contact [data-open], .contact [data-q], .contact .none')) throw new Error('asked ' + asked + ', pane: ' + document.querySelector('.contact').innerHTML.slice(0, 300)); ${CMD_ROWS('Mail From Sender')}; }).then((t) => { __B.search = __srch; __key('Escape'); if (t.some((x) => x.startsWith('Mail From Sender'))) throw new Error('palette: ' + t); })`,
    '.row',
    400,
  ]),
  // nor does one with more mail in the list, but the list's own mail from them shows, as it asks for nothing
  [
    'sender odd rows',
    `${ONE_FROM('x is:important@evil.fi', 2)}.then(() => { const asked = __asks.filter((q) => q !== 'zzodd'), p = ${PANE_SUBJ}, more = document.querySelector('.contact [data-q], .contact .none'); __B.search = __srch; __key('Escape'); if (asked.length || p !== 'Odd sender 2' || more) throw new Error('asked ' + asked + ', pane: ' + p); })`,
    '.row',
    400,
  ],
  // an answer for the sender the pane has left (it came late) never takes the place of the one it shows now
  [
    'sender late',
    `window.__srch = __demo.search; const hit = (i, a) => ({ id: 'late:' + i, folder: 'INBOX', uids: [i], subject: 'Late ' + i, from: { name: a, address: a }, to: [], date: Date.now() - i * 6e4, unread: false, starred: false, list: false, count: 1, snippet: '.', size: 1 }); __B.search = (q) => q === 'zzlate' ? Promise.resolve({ threads: [hit(1, 'a@late.fi'), hit(2, 'b@now.fi')], partial: false }) : q === 'from:a@late.fi' ? new Promise((r) => setTimeout(() => r({ threads: [], partial: false }), 600)) : q.startsWith('from:') ? Promise.resolve({ threads: [], partial: false }) : __srch.call(__B, q); __key('/'); __type('.sq', 'zzlate'); __key('Enter'); return __until(() => __S.view === 'search' && !__S.loading && document.querySelector('.contact .em')?.textContent === 'a@late.fi').then(() => new Promise((r) => setTimeout(r, 250))).then(() => { document.activeElement?.blur(); __key('j'); return __until(() => document.querySelector('.contact .em')?.textContent === 'b@now.fi' && document.querySelector('.contact .none')); }).then(() => new Promise((r) => setTimeout(r, 700))).then(() => { const em = document.querySelector('.contact .em')?.textContent, none = document.querySelector('.contact .none'), txt = document.querySelector('.contact')?.textContent; __B.search = __srch; __key('Escape'); if (em !== 'b@now.fi' || !none) throw new Error('pane: ' + txt); }).catch((e) => { __B.search = __srch; throw e; })`,
    '.row',
    400,
  ],
  // an index still filling answers in part: the folder's own mail from them shows beside it, and never "no other mail"
  [
    'sender partial',
    `window.__srch = __demo.search; __B.search = (q) => (q.startsWith('from:') ? Promise.resolve({ threads: [], partial: true }) : __srch.call(__B, q)); __key('g'); __key('e'); return __until(() => __S.view === 'done' && !__S.loading && [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Bucket quota'))).then((r) => { r.click(); return __until(() => __S.open?.subject === 'Bucket quota' && ${PANE_SUBJ} === 'GPU queue this week|Re: Dataset licence|Lab meeting notes|Annotation tool|Welcome to the lab'); }).then(() => new Promise((r) => setTimeout(r, 300))).then(() => { __B.search = __srch; if (document.querySelector('.contact .none') || ${PANE_SUBJ} !== 'GPU queue this week|Re: Dataset licence|Lab meeting notes|Annotation tool|Welcome to the lab') throw new Error('pane: ' + document.querySelector('.contact')?.textContent); }).catch((e) => { __B.search = __srch; throw new Error(e.message + ' / pane: ' + ${PANE_SUBJ}); })`,
    undefined,
    0,
  ],
  // mail thrown away leaves the pane: it is asked again once the move is done (then put back in Done, as it was)
  [
    'sender moved',
    `document.activeElement?.blur(); __key('Escape'); return __until(() => [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Annotation tool'))).then((r) => { r.click(); return __until(() => __S.open?.subject === 'Annotation tool' && __S.msgs.length); }).then(() => { window.__ann = __S.open.id; __press('trash'); return __until(() => __S.screen === 'list' && !__S.threads.some((t) => t.id === __ann)); }).then(() => { [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Bucket quota')).click(); return __until(() => __S.open?.subject === 'Bucket quota' && ${PANE_SUBJ} === 'Dataset access|GPU queue this week|Re: Dataset licence|Lab meeting notes|Welcome to the lab'); }).catch(() => { throw new Error('pane: ' + ${PANE_SUBJ}); }).finally(() => __B.act({ id: __ann }, 'done'))`,
    undefined,
    0,
  ],
  // J held through mail from three senders asks once, for the one it rests on (Priya again: she was left on the way)
  [
    'sender rest',
    `document.activeElement?.blur(); __key('Escape'); __key('g'); __key('i'); return __until(() => __S.view === 'inbox' && !__S.loading).then(() => { __key('g'); __key('e'); return __until(() => __S.view === 'done' && !__S.loading && __S.sel === 0 && __S.threads.some((t) => t.subject === 'Annotation tool')); }).then(() => new Promise((r) => setTimeout(r, 400))).then(() => { window.__asks = []; window.__srch = __demo.search; __B.search = (q) => (__asks.push(q), __srch.call(__B, q)); for (let i = 0; i < 4; i++) __key('j'); return new Promise((r) => setTimeout(r, 400)); }).then(() => { __B.search = __srch; const a = __S.threads[__S.sel]?.from.address; if (__asks.join() !== 'from:' + a) throw new Error('asked ' + __asks + ', on ' + a); __key('g'); __key('i'); })`,
    '.row',
    400,
  ],
  // an index that is on but holds no mail (it failed to start, or is another account's) is not asked: the server's
  // search would answer in its place
  [
    'sender index empty',
    `window.__asks = []; window.__srch = __demo.search; __B.search = (q) => (__asks.push(q), __srch.call(__B, q)); __B.indexStatus = async () => ({ on: true, mails: 0, bytes: 0, pct: 0, done: false }); __key('/'); return __until(() => __S.index?.on).then(() => { __key('Escape'); if (__S.screen === 'search') __key('Escape'); return __until(() => __S.screen === 'list' && document.querySelector('.contact [data-q]')); }).then(() => { __key('j'); __key('j'); return new Promise((r) => setTimeout(r, 400)); }).then(() => { __B.search = __srch; __B.indexStatus = async () => ({ on: false, mails: 0, bytes: 0, pct: 0, done: false }); __key('/'); return __until(() => __S.index && !__S.index.on); }).then(() => { __B.indexStatus = undefined; __key('Escape'); if (__S.screen === 'search') __key('Escape'); if (__asks.length) throw new Error('asked ' + __asks); })`,
    '.row',
    400,
  ],
  // the pane's searches are not ones you typed: none goes in the recent searches
  [
    'sender recent',
    `__click('.contact [data-q="from"]'); return __until(() => __S.view === 'search' && __S.search?.q.startsWith('from:') && !__S.loading).then(() => { const q = __S.search.q, recent = JSON.parse(localStorage.getItem('dude:recent:you@example.edu') || '[]'); __key('Escape'); if (recent.includes(q)) throw new Error('recent: ' + recent); })`,
    '.row',
    400,
  ],
  // with a mail picked (X goes on to the next), Mail From Sender searches the sender the pane shows: the highlighted
  // mail's
  [
    'sender picked',
    `__key('g'); __key('e'); return __until(() => __S.view === 'done' && !__S.loading && __S.threads[0]?.subject === 'Bucket quota').then(() => { __key('x'); if (__S.picked.size !== 1 || document.querySelector('.contact .em')?.textContent !== 'lena.virtanen@example.edu') throw new Error('pane: ' + document.querySelector('.contact .em')?.textContent); return __cmd('Mail From Sender'); }).then(() => __until(() => __S.view === 'search' && !!__S.search?.q)).then(() => { const q = __S.search.q; __key('Escape'); __key('g'); __key('i'); if (q !== 'from:lena.virtanen@example.edu') throw new Error('searched ' + q); })`,
    '.row',
    400,
  ],
  // more free mail: no domain line
  [
    'sender free mail aol.com',
    `${ONE_FROM('kim@aol.com')}.then(() => { const d = document.querySelector('.contact [data-q="domain"]'); __B.search = __srch; __key('Escape'); if (d) throw new Error('domain line: ' + d.textContent); })`,
    '.row',
    400,
  ],
  [
    'sender free mail luukku.com',
    `${ONE_FROM('kim@luukku.com')}.then(() => { const d = document.querySelector('.contact [data-q="domain"]'); __B.search = __srch; __key('Escape'); if (d) throw new Error('domain line: ' + d.textContent); })`,
    '.row',
    400,
  ],
  ['contact pane done', `__key('0')`, '.cal-pane', 400],
  // ---------- chapter: week
  START('week'),
  ['week pane', `__key('0')`, '.cal-pane', 400],
  ['week', `__key('2')`, '.wk', 400],
  ['tips week', `__tips()`],
  // one clock: the hours read as an event's time does, 13:00 where events read 13:00 (IM1)
  [
    'week clock',
    `const t = new Date(2000, 0, 1, 13).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }), h12 = /[ap]m/i.test(t), hr = document.querySelectorAll('.wk-hrs span')[12].textContent; if (hr !== (h12 ? '1 pm' : t)) throw new Error('13 reads ' + hr + ', an event at 13 reads ' + t)`,
  ],
  [
    'week plus',
    `window.__d = document.querySelector('.wk-dh span').textContent; if (document.querySelector('[data-a="wk-next"]').title !== 'Next Week (+)') throw new Error('tooltip: ' + document.querySelector('[data-a="wk-next"]').title); __key('+')`,
  ],
  [
    'week plus moved',
    `if (document.querySelector('.wk-dh span').textContent === __d) throw new Error('+ did not move the week'); __key('-'); if (document.querySelector('.wk-dh span').textContent !== __d) throw new Error('- did not come back')`,
  ],
  // j / ↓ and k / ↑ pick the week's events in reading order, with the board card's bar; Enter opens the pick
  ['week pick', `__key('j')`, '.wk .sel'],
  [
    'week pick one',
    `const s = document.querySelectorAll('.wk .sel'); if (s.length !== 1 || !s[0].matches('.cal-ev, .cal-chip')) throw new Error(s.length + ' picked'); window.__p = __S.todoSel; __key('ArrowDown')`,
  ],
  [
    'week pick next',
    `if (__S.todoSel === __p || document.querySelectorAll('.wk .sel').length !== 1) throw new Error('↓ did not move the pick'); __key('k')`,
  ],
  ['week pick back', `if (__S.todoSel !== __p) throw new Error('k did not move it back'); __key('j')`],
  ['week pick up', `if (__S.todoSel === __p) throw new Error('j did not move'); __key('ArrowUp')`],
  ['week pick open', `if (__S.todoSel !== __p) throw new Error('↑ did not move back'); __key('Enter')`, '.evform', 300],
  // the form's time hint is in that clock too (IM1)
  [
    'week pick hint',
    `const p = document.querySelector('[data-e="when"]').placeholder, t = new Date(2000, 0, 1, 15).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).toLowerCase().replace(/\\s/g, ' '); if (p !== 'change time: fri ' + t + ' 1 h') throw new Error('hint: ' + p + ', the clock: ' + t)`,
  ],
  // the form's fields are named, its buttons take a 24px click, and its key hint stays one line beside delete (IM9, IM14, IM15)
  [
    'week pick named',
    `const h = document.querySelector('.evbtns span'), r = h.getBoundingClientRect(), row = h.parentElement.getBoundingClientRect(); if (r.height > 24) throw new Error('the hint wraps: ' + r.height + 'px'); if (r.right > row.right - 36) throw new Error('the hint runs out of the form: ' + r.right + ' past ' + (row.right - 36)); __targets(); __named()`,
  ],
  [
    'week pick opened',
    `if (!__p.endsWith('|' + __S.eventForm?.id)) throw new Error('opened ' + __S.eventForm?.id); __key('Escape')`,
    '.wk',
    300,
  ],
  // Edit Event opens the pick on the week too, not only on the board
  [
    'week edit event',
    `if (document.querySelector('.evform')) throw new Error('form still open'); return __cmd('Edit Event')`,
    '.evform',
    300,
  ],
  [
    'week edit event opened',
    `if (!__p.endsWith('|' + __S.eventForm?.id)) throw new Error('opened ' + __S.eventForm?.id); __key('Escape')`,
    '.wk',
    300,
  ],
  // the pick stops at the week's ends, as the board's and the side pane's do
  [
    'week pick ends',
    `for (let i = 0; i < 60; i++) __key('k'); const a = __S.todoSel; __key('k'); if (__S.todoSel !== a) throw new Error('k went round'); for (let i = 0; i < 60; i++) __key('j'); const b = __S.todoSel; __key('j'); if (__S.todoSel !== b || a === b) throw new Error('j went round')`,
  ],
  // with a pick, Enter on a focused button is the button's, and a todo typed beside the week stays
  [
    'week pick button',
    `window.__d = document.querySelector('.wk-dh span').textContent; document.querySelector('[data-a="wk-next"]').focus(); __enter()`,
  ],
  [
    'week pick button pressed',
    `if (__S.eventForm || document.querySelector('.wk-dh span').textContent === __d) throw new Error('Enter opened the pick'); __key('-'); document.activeElement.blur(); if (!document.querySelector('.wk .sel')) throw new Error('no pick')`,
  ],
  ['week pick todo', `__key('d')`, '[data-todo="title"]', 300],
  [
    'week pick todo typed',
    `__type('[data-todo="title"]', 'Week todo kept'); document.activeElement.blur(); __key('Enter')`,
    undefined,
    300,
  ],
  [
    'week pick todo kept',
    `if (__S.eventForm || __val('[data-todo="title"]') !== 'Week todo kept') throw new Error('todo gone, event ' + __S.eventForm?.id); __click('[data-a="close-todo"]')`,
  ],
  // j k on the week, and in the day beside the mail, bring a pick off screen into view, and it stays there: events at
  // 1:00 and 22:00 on the day in view. The demo's own calEvents goes back, not B's wrapper of it: a wrapper on a wrapper
  // answers later
  [
    'far events',
    `window.__wce = __demo.calEvents; const t = __S.calDay; __B.calEvents = async (f, to) => [...(await __wce.call(__demo, f, to)), { id: 'far-early', title: 'Early bird', start: t + 3600e3, end: t + 2 * 3600e3 }, { id: 'far-late', title: 'Late owl', start: t + 22 * 3600e3, end: t + 23 * 3600e3 }].filter((e) => e.start < to && e.end > f); __press('refresh-calendar')`,
    '.wk [data-ev="far-late"]',
    600,
  ],
  ['week pick first', `for (let i = 0; i < 60; i++) __key('k')`, undefined, 100],
  ['week pick in view', inView('.wk-b', `document.querySelector('.wk .sel')`, '__S.todoSel', ['j', 'k'], 2)],
  ['pane far', `__key('1'); if (__S.pane !== 'calendar') __key('0')`, '.cal-pane [data-ev="far-late"]', 600],
  ['pane first', `__key('ArrowRight')`, undefined, 100],
  [
    'pane in view',
    inView('.cal-pane .cal-b', 'document.activeElement', 'document.activeElement.dataset.ev', ['j', 'k'], 2),
  ],
  [
    'far events gone',
    `document.activeElement.blur(); __demo.calEvents = __wce; __press('refresh-calendar'); __key('2'); return __until(() => !document.querySelector('[data-ev="far-late"]') && !__S.cal.loading.size)`,
    '.wk',
    400,
  ],
  ['new event', `__key('b')`, '[data-e="title"]', 300],
  ['tips event form', `__tips()`],
  // a field with no ring shows where the caret is: its row's icon lights up
  [
    'event row cue',
    `const i = document.querySelector('[data-e="when"]'); i.focus(); const c = getComputedStyle(i.closest('.evrow').querySelector(':scope > span')).color; __focus('[data-e="title"]'); if (c !== __brand()) throw new Error('when row icon ' + c + ', not ' + __brand())`,
  ],
  ['event when', `__type('[data-e="when"]', 'dec 9 - dec 11')`, '.evparsed', 300],
  [
    'event all day',
    `if (!document.querySelector('.evparsed').textContent.includes('all day')) throw new Error('not all day'); __type('[data-e="when"]', '')`,
  ],
  // a range typed backwards runs into next year: the readback shows the year
  ['event backwards', `__type('[data-e="when"]', 'dec 11 - dec 9')`, '.evparsed', 300],
  [
    'event backwards year',
    `if (!/20\\d\\d/.test(document.querySelector('.evparsed').textContent)) throw new Error('no year'); __type('[data-e="when"]', '')`,
  ],
  ['event close', `__key('Escape')`],
  ['show as default', `__key('b')`, '[data-e="show"]', 300],
  [
    'show as busy',
    `if (__val('[data-e="show"]') !== 'busy') throw new Error('not busy: ' + __val('[data-e="show"]')); if (document.querySelector('[data-e="show"]').getAttribute('spellcheck') !== 'false') throw new Error('spell-checked')`,
  ],
  // a field that lists its choices: all of them on focus, the one it shows highlighted
  ['show as list', `__focus('[data-e="show"]')`, '.evform .sugg .sg', 100],
  [
    'show as list all',
    `const r = [...document.querySelectorAll('.evform .sugg .sg')].map((x) => x.textContent); if (r.join() !== 'free,maybe,busy,away,elsewhere' || document.querySelector('.evform .sugg .sg.on').textContent !== 'busy') throw new Error('rows: ' + r.join())`,
  ],
  // typing narrows it; Enter takes the highlighted one. Another field's change before it (the form drawn again) leaves
  // the typing be
  ['show as type', `__type('[data-e="show"]', 'a')`, '.evform .sugg .sg.on', 100],
  [
    'show as type away',
    `const r = [...document.querySelectorAll('.evform .sugg .sg')].map((x) => x.textContent); if (r.join() !== 'away') throw new Error('rows: ' + r.join()); const t = document.querySelector('[data-e="title"]'); t.value = 'x'; t.dispatchEvent(new Event('input', { bubbles: true })); return new Promise((res) => requestAnimationFrame(() => setTimeout(res, 50))).then(() => { if (__val('[data-e="show"]') !== 'a') throw new Error('typing put back: ' + __val('[data-e="show"]')); __key('Enter'); if (__val('[data-e="show"]') !== 'away' || document.querySelector('.evform .sugg')) throw new Error('not taken: ' + __val('[data-e="show"]')); })`,
  ],
  [
    'show as save',
    `__type('[data-e="title"]', 'Holiday'); __type('[data-e="when"]', 'all day'); __key('Enter', { ctrlKey: true })`,
    '.cal-chip.away',
    400,
  ],
  [
    'show as chip',
    `if (![...document.querySelectorAll('.cal-chip.away')].some((c) => c.textContent === 'Holiday')) throw new Error('no Holiday chip')`,
  ],
  [
    'show as reopen',
    `[...document.querySelectorAll('.cal-chip.away')].find((c) => c.textContent === 'Holiday').click()`,
    '[data-e="show"]',
    300,
  ],
  [
    'show as reopen away',
    `if (__val('[data-e="show"]') !== 'away') throw new Error('not away: ' + __val('[data-e="show"]')); __key('Escape')`,
    undefined,
    300,
  ],
  // ↓ then Tab takes the next choice; typing after the shown choice replaces it; half-typed goes back on leaving
  ['show as tab', `__key('b')`, '[data-e="show"]', 300],
  [
    'show as tab takes',
    `__focus('[data-e="show"]'); __key('ArrowDown'); __key('Tab'); if (__val('[data-e="show"]') !== 'away' || document.querySelector('.evform .sugg')) throw new Error('tab gave ' + __val('[data-e="show"]'))`,
  ],
  [
    'show as typed after',
    `const el = document.querySelector('[data-e="show"]'); el.value = 'awayf'; el.dispatchEvent(new Event('input', { bubbles: true })); const r = [...document.querySelectorAll('.evform .sugg .sg')].map((x) => x.textContent); if (el.value !== 'f' || r.join() !== 'free') throw new Error(el.value + ' rows: ' + r.join())`,
  ],
  [
    'show as half back',
    `__type('[data-e="show"]', 'zz'); __focus('[data-e="title"]'); if (__val('[data-e="show"]') !== 'away') throw new Error('left as ' + __val('[data-e="show"]')); __key('Escape')`,
    undefined,
    300,
  ],
  // an event with no showAs (today, so always in view): the field is empty
  [
    'show as none open',
    `[...document.querySelectorAll('.cal-ev')].find((c) => c.textContent.includes('Lunch with Jun')).click()`,
    '.evshow',
    300,
  ],
  [
    'show as none',
    `if (__val('[data-e="show"]') !== '') throw new Error('shows ' + __val('[data-e="show"]')); __key('Escape')`,
  ],
  // a change before the details load keeps the server's notes, and saving doesn't wipe them
  [
    'notes kept open',
    `[...document.querySelectorAll('.cal-ev')].find((c) => c.textContent.includes('Lunch with Jun')).click(); __type('[data-e="title"]', 'Lunch with Jun.')`,
    '[data-e="notes"]',
    300,
  ],
  [
    'notes kept',
    `if (__val('[data-e="notes"]') !== 'Bring the receipts.') throw new Error('notes: ' + __val('[data-e="notes"]')); __key('Enter', { ctrlKey: true })`,
  ],
  [
    'notes kept reopen',
    `[...document.querySelectorAll('.cal-ev')].find((c) => c.textContent.includes('Lunch with Jun.')).click()`,
    '[data-e="notes"]',
    300,
  ],
  [
    'notes kept saved',
    `if (__val('[data-e="notes"]') !== 'Bring the receipts.') throw new Error('saved notes: ' + __val('[data-e="notes"]')); __key('Escape')`,
  ],
  // mail on events: attached in dude only (no calendar write, so no mail to guests), shown in the form, opened,
  // Esc back to the event, ✕ to remove, a ✉ in the week
  ['ev mail week', `if (__S.screen !== 'calendar') __key('2')`, '.wk', 400],
  ['ev mail open', `window.__w0 = __calWrites.length; __ev_click('Lunch with Jun')`, '[data-e="title"]', 300],
  ['ev mail picker', `return __cmd('Attach Mail to Event')`, '.cmd input', 200],
  ['ev mail pick', `window.__subj = __S.threads[0].subject; __key('Enter')`, '.evform .tb-mail', 300],
  [
    'ev mail row',
    `if (__toast() !== 'mail on event.') throw new Error('toast: ' + __toast()); if (document.querySelector('.evform .tb-mail span').textContent !== __subj) throw new Error('row: ' + document.querySelector('.evform .tb-mail').textContent); if (__calWrites.length !== __w0) throw new Error('wrote to the calendar: ' + __calWrites)`,
  ],
  [
    'ev mail not twice',
    `document.activeElement.blur(); __key('M', { ctrlKey: true, shiftKey: true }); if (!document.querySelector('.cmd input')) throw new Error('no picker'); if ([...document.querySelectorAll('.cmd li .t')].some((l) => l.textContent === __subj)) throw new Error('picker offers it again'); __key('Escape')`,
  ],
  ['ev mail close', `document.activeElement.blur(); __key('Escape')`, '.cal-ev [aria-label="has mail"]', 300],
  [
    'ev mail mark',
    `const has = (t) => [...document.querySelectorAll('.cal-ev')].find((c) => c.textContent.includes(t)).querySelector('[aria-label="has mail"]'); if (!has('Lunch with Jun')) throw new Error('no mark'); if (has('Standup')) throw new Error('mark on an event with no mail')`,
  ],
  ['ev mail reopen', `__ev_click('Lunch with Jun')`, '.evform .tb-mail', 300],
  // the mail row is a button: Tab reaches it, Enter opens the mail
  [
    'ev mail go',
    `const b = document.querySelector('.evform .tb-mail button:not([data-rmmail])'); if (!b || b.tabIndex < 0) throw new Error('no button to Tab to'); const sub = b.querySelector('span'); if (sub.title !== sub.textContent) throw new Error('subject not whole on hover: ' + sub.title); b.focus(); __enter()`,
    '.msg',
    500,
  ],
  [
    'ev mail thread',
    `if (__S.screen !== 'thread') throw new Error('screen ' + __S.screen); if (document.querySelector('.evform')) throw new Error('event form over the mail'); __key('Escape')`,
    '.evform .tb-mail',
    300,
  ],
  [
    'ev mail back',
    `if (__S.screen !== 'calendar' || __S.eventForm?.id !== 'cl') throw new Error('back on ' + __S.screen + ' ' + __S.eventForm?.id)`,
  ],
  ['ev mail remove', `__click('.evform [data-rmmail]')`, undefined, 200],
  [
    'ev mail removed',
    `if (document.querySelector('.evform .tb-mail')) throw new Error('row still there'); if (JSON.parse(localStorage.getItem('dude:eventMails') || '{}').cl) throw new Error('kept'); document.activeElement.blur(); __key('Escape')`,
    undefined,
    300,
  ],
  [
    'ev mail unmarked',
    `if ([...document.querySelectorAll('.cal-ev [aria-label="has mail"]')].length) throw new Error('mark still there')`,
  ],
  // someone else's meeting (tomorrow: next week on a Saturday or Sunday): it can have mail too
  ['ev mail theirs week', `if (!document.querySelector('[data-ev="cm"]')) __key('ArrowRight')`, undefined, 400],
  ['ev mail theirs', `__click('[data-ev="cm"]')`, '.evview', 300],
  ['ev mail theirs picker', `return __cmd('Attach Mail to Event')`, '.cmd input', 200],
  ['ev mail theirs pick', `__key('Enter')`, '.evview .tb-mail', 300],
  [
    'ev mail theirs row',
    `if (__toast() !== 'mail on event.') throw new Error('toast: ' + __toast()); if (__calWrites.length !== __w0) throw new Error('wrote to the calendar: ' + __calWrites); __click('.evview [data-rmmail]')`,
    undefined,
    200,
  ],
  [
    'ev mail theirs removed',
    `if (document.querySelector('.evview .tb-mail')) throw new Error('row still there'); __key('Escape'); if (document.querySelector('.wk-dh.today') === null) __key('ArrowLeft')`,
    undefined,
    300,
  ],
  // D10: an event whose details don't load says so: its notes and guests aren't shown
  ['ev detail week', `if (!document.querySelector('[data-ev="cm"]')) __key('ArrowRight')`, undefined, 400],
  [
    'ev detail fail',
    `window.__cd = __B.calDetail; __B.calDetail = () => Promise.reject(new Error('no net')); __click('[data-ev="cm"]'); return __until(() => __toast() === 'event details no load: no net').catch(() => { throw new Error('toast: ' + __toast()); }).finally(() => { __B.calDetail = __cd; })`,
  ],
  [
    'ev detail back',
    `__key('Escape'); if (document.querySelector('.wk-dh.today') === null) __key('ArrowLeft')`,
    undefined,
    300,
  ],
  // a new event holds its mail until it is saved: same row, key and picker; Esc drops it; a repeating one takes none
  [
    'ev mail new',
    `document.activeElement?.blur(); window.__k0 = localStorage.getItem('dude:eventMails'); __key('b')`,
    '[data-e="title"]',
    300,
  ],
  [
    'ev mail new type',
    `__type('[data-e="title"]', 'Held mail'); document.activeElement.blur(); __key('M', { ctrlKey: true, shiftKey: true })`,
    '.cmd input',
    200,
  ],
  ['ev mail new pick', `window.__subj = __S.threads[0].subject; __key('Enter')`, '.evform .tb-mail', 300],
  [
    'ev mail new row',
    `if (__toast() !== 'mail on event.') throw new Error('toast: ' + __toast()); if (document.querySelector('.evform .tb-mail span').textContent !== __subj) throw new Error('row: ' + document.querySelector('.evform .tb-mail').textContent); if (localStorage.getItem('dude:eventMails') !== __k0) throw new Error('stored before save'); if (__calWrites.length !== __w0) throw new Error('wrote to the calendar: ' + __calWrites)`,
  ],
  ['ev mail new go', `__click('.evform .tb-mail')`, '.msg', 500],
  ['ev mail new back', `__key('Escape')`, '.evform .tb-mail', 300],
  [
    'ev mail new kept',
    `if (__S.screen !== 'calendar' || __val('[data-e="title"]') !== 'Held mail') throw new Error('back on ' + __S.screen + ' ' + __val('[data-e="title"]')); __type('[data-e="when"]', 'every day 15.00'); if (!document.querySelector('.evform .tb-mail')) throw new Error('mail row gone on a repeating event'); __type('[data-e="when"]', '')`,
    '.evform .tb-mail',
    200,
  ],
  ['ev mail new save', `document.activeElement.blur(); __key('Enter', { ctrlKey: true })`, undefined, 700],
  [
    'ev mail new saved',
    `const c = [...document.querySelectorAll('.cal-ev')].find((x) => x.textContent.includes('Held mail')); if (!c?.querySelector('[aria-label="has mail"]')) throw new Error('no mark on the saved event'); if (__calWrites.length !== __w0 + 1) throw new Error('writes: ' + __calWrites); c.click()`,
    '.evform .tb-mail',
    300,
  ],
  [
    'ev mail new saved row',
    `if (document.querySelector('.evform .tb-mail span').textContent !== __subj) throw new Error('row: ' + document.querySelector('.evform .tb-mail').textContent); __click('.evform [data-rmmail]'); document.activeElement.blur(); __key('Escape')`,
    undefined,
    300,
  ],
  ['ev mail new esc', `__key('b')`, '[data-e="title"]', 300],
  [
    'ev mail new esc pick',
    `document.activeElement.blur(); window.__k1 = localStorage.getItem('dude:eventMails'); __key('M', { ctrlKey: true, shiftKey: true })`,
    '.cmd input',
    200,
  ],
  ['ev mail new esc held', `__key('Enter')`, '.evform .tb-mail', 300],
  ['ev mail new esc rm', `__click('.evform [data-rmmail]')`, undefined, 200],
  [
    'ev mail new esc rm gone',
    `if (document.querySelector('.evform .tb-mail')) throw new Error('held mail still there'); __click('.evform [data-a="attach-mail"]')`, // the button, as Ctrl+Shift+M above
    '.cmd input',
    200,
  ],
  ['ev mail new esc again', `__key('Enter')`, '.evform .tb-mail', 300],
  [
    'ev mail new esc close',
    `document.activeElement.blur(); __key('Escape'); if (document.querySelector('.evform')) throw new Error('form open'); if (localStorage.getItem('dude:eventMails') !== __k1) throw new Error('stored on Esc')`,
    undefined,
    300,
  ],
  // beside the mail list: Esc from the event's mail comes back to the list with the day pane on the event
  ['ev mail list', `__key('1')`, undefined, 400],
  [
    'ev mail list pane',
    `if (__S.screen === 'thread') __key('Escape'); if (!document.querySelector('.cal-pane')) __key('0')`,
    '.cal-pane',
    400,
  ],
  // after 23.30 the event saved above, at the next half hour, is tomorrow's, and the pane went with it
  ['ev mail list today', `document.querySelector('.cal-pane [data-a="day-today"]')?.click()`],
  ['ev mail pane open', `__ev_click('Lunch with Jun')`, '.cal-pane .evform', 300],
  ['ev mail pane picker', `return __cmd('Attach Mail to Event')`, '.cmd input', 200],
  ['ev mail pane pick', `__key('Enter')`, '.cal-pane .tb-mail', 300],
  [
    'ev mail pane go',
    `document.querySelector('.cal-pane .tb-mail button:not([data-rmmail])').focus(); __enter()`,
    '.msg',
    500,
  ],
  ['ev mail pane back', `__key('Escape')`, '.cal-pane .evform .tb-mail', 300],
  [
    'ev mail pane back on',
    `if (__S.screen !== 'list' || __S.pane !== 'calendar' || __S.eventForm?.id !== 'cl') throw new Error('back on ' + __S.screen + ' ' + __S.pane + ' ' + __S.eventForm?.id); __click('.cal-pane [data-rmmail]')`,
    undefined,
    200,
  ],
  ['ev mail pane done', `document.activeElement.blur(); __key('Escape'); __key('2')`, '.wk', 400],
  // beside a mail being read: Esc from the event's mail comes back to that mail, with the pane on the event
  ['ev mail read', `document.activeElement.blur(); __key('1')`, '.row', 400],
  ['ev mail read open', `document.activeElement.blur(); __key('Enter')`, '.msg', 500],
  ['ev mail read pane', `if (!document.querySelector('.cal-pane')) __key('0')`, '.cal-pane', 400],
  ['ev mail read event', `window.__a = __S.open.id; __ev_click('Lunch with Jun')`, '.cal-pane .evform', 300],
  ['ev mail read picker', `return __cmd('Attach Mail to Event')`, '.cmd input', 200],
  ['ev mail read pick', `__key('Enter')`, '.cal-pane .tb-mail', 300],
  ['ev mail read go', `__click('.cal-pane .tb-mail')`, '.msg', 500],
  ['ev mail read back', `__key('Escape')`, '.cal-pane .evform .tb-mail', 400],
  [
    'ev mail read back on',
    `if (__S.screen !== 'thread' || __S.open?.id !== __a || !__S.msgs.length || __S.eventForm?.id !== 'cl') throw new Error('back on ' + __S.screen + ' ' + __S.open?.id + ' ' + __S.msgs.length + ' ' + __S.eventForm?.id); __click('.cal-pane [data-rmmail]')`,
    undefined,
    200,
  ],
  ['ev mail read done', `document.activeElement.blur(); __key('Escape'); __key('Escape'); __key('2')`, '.wk', 400],
  // an event opened on the board: Esc from its mail goes back to the board
  ['ev mail board', `__key('3')`, '.tb-ev', 400],
  ['ev mail board open', `document.activeElement?.blur(); __click('.tb-ev')`, '.evform', 300],
  ['ev mail board picker', `return __cmd('Attach Mail to Event')`, '.cmd input', 200],
  ['ev mail board pick', `__key('Enter')`, '.evform .tb-mail', 300],
  ['ev mail board go', `__click('.evform .tb-mail')`, '.msg', 500],
  ['ev mail board back', `__key('Escape')`, '.evform .tb-mail', 400],
  [
    'ev mail board back on',
    `if (__S.screen !== 'board') throw new Error('back on ' + __S.screen); __click('.evform [data-rmmail]')`,
    undefined,
    200,
  ],
  ['ev mail board done', `document.activeElement.blur(); __key('Escape'); __key('2')`, '.wk', 400],
  // where: the organisation's rooms, free first; ↑ ↓ and Enter take one
  ['room new event', `__key('b')`, '[data-e="title"]', 300],
  // free/busy held till ↓ is pressed: answered before it, the rows would be sorted already (a slow machine's flake)
  [
    'room list',
    `const f = __B.calRoomsFree, held = new Promise((ok) => (window.__roomGo = ok)); window.__roomFree = f; __B.calRoomsFree = (...a) => held.then(() => f.apply(__B, a)); __type('[data-e="when"]', 'all day'); __type('[data-e="where"]', 'u35')`,
    '.evform .sugg .sg',
    100,
  ],
  [
    'room none highlighted',
    `if (document.querySelector('.evform .sugg .sg.on')) throw new Error('a room is highlighted before any key'); __key('Tab'); if (__val('[data-e="where"]') !== 'u35') throw new Error('tab took a room: ' + __val('[data-e="where"]')); __key('ArrowDown'); __B.calRoomsFree = __roomFree; __roomGo()`,
    '.evform .sugg .sg.on span:not(:empty)', // free/busy came
    700,
  ],
  [
    'room tags',
    `const r = [...document.querySelectorAll('.evform .sugg .sg')]; if (!r[0].textContent.includes('U357') || !r[0].textContent.includes('free.') || !r[1].textContent.includes('busy.') || !r[1].classList.contains('on')) throw new Error('rooms: ' + r.map((x) => x.textContent).join(' | '))`,
  ],
  [
    'room pick',
    `__key('ArrowUp'); __key('Enter'); if (__val('[data-e="where"]') !== 'Main building, U357 (Studio) [8]') throw new Error('where: ' + __val('[data-e="where"]'))`,
  ],
  ['room list closed', `if (document.querySelector('.evform .sugg')) throw new Error('list open after a pick')`],
  [
    'room other place',
    `if (!document.querySelector('.evroom')) throw new Error('no room line'); __type('[data-e="where"]', 'Zoom'); if (document.querySelector('.evroom')) throw new Error('room kept for another place')`,
  ],
  // the same rooms and time are asked once, even when the answer left a room out
  [
    'room ask',
    `window.__roomAsks = 0; __type('[data-e="where"]', 'dipoli'); return __until(() => window.__roomAsks === 1)`,
    '.evform .sugg .sg',
    700,
  ],
  [
    'room ask same rows',
    `if (window.__roomAsks !== 1) throw new Error('asks: ' + window.__roomAsks); __type('[data-e="where"]', 'dipoli ')`,
    '.evform .sugg .sg',
    700,
  ],
  [
    'room asked once',
    `if (window.__roomAsks !== 1) throw new Error('asked again: ' + window.__roomAsks); __key('Escape')`,
    '.evform:not(:has(.sugg))',
  ],
  // typing on: the highlight stays on its room, and is gone when that room is
  ['room follow', `__type('[data-e="where"]', 'main'); __key('ArrowDown')`, '.evform .sugg .sg.on'],
  [
    'room follow gone',
    `if (!document.querySelector('.evform .sugg .sg.on').textContent.includes('U357')) throw new Error('not U357'); __type('[data-e="where"]', 'main seminar')`,
    '.evform .sugg .sg',
  ],
  [
    'room follow none',
    `const on = document.querySelector('.evform .sugg .sg.on'); if (on) throw new Error('highlight moved to ' + on.textContent); __key('Escape')`,
    '.evform:not(:has(.sugg))',
  ],
  ['room repick', `__type('[data-e="where"]', 'u357')`, '.evform .sugg .sg', 700],
  [
    'room repick take',
    `__key('ArrowDown'); __key('Enter'); if (__val('[data-e="where"]') !== 'Main building, U357 (Studio) [8]') throw new Error('where: ' + __val('[data-e="where"]'))`,
  ],
  [
    'room line',
    `if (document.querySelector('.evroom')?.textContent !== 'room books on save.') throw new Error('line: ' + document.querySelector('.evroom')?.textContent); __type('[data-e="title"]', 'Room test'); __key('Enter', { ctrlKey: true })`,
    undefined,
    500,
  ],
  // where changed before the event's details came: the room no longer named is not put back
  [
    'room race',
    `[...document.querySelectorAll('.cal-chip')].find((c) => c.textContent === 'Room test').click(); __type('[data-e="where"]', 'Zoom')`,
    '[data-e="where"]',
    500,
  ],
  [
    'room race none',
    `if (document.querySelector('.evroom')) throw new Error('room back: ' + document.querySelector('.evroom').textContent); __key('Escape')`,
    undefined,
    300,
  ],
  [
    'room reopen',
    `[...document.querySelectorAll('.cal-chip')].find((c) => c.textContent === 'Room test').click()`,
    '.evroom',
    500,
  ],
  [
    'room not a guest',
    `if (document.querySelector('.evroom').textContent !== 'room accepted.') throw new Error('answer: ' + document.querySelector('.evroom').textContent); if (__val('[data-e="guests"]').includes('u357')) throw new Error('room in who')`,
  ],
  [
    'room keep on edit',
    `__type('[data-e="where"]', 'Main building, U357 (Studio) [8] – laptop'); if (!document.querySelector('.evroom')) throw new Error('room dropped')`,
  ],
  [
    'room free',
    `__type('[data-e="where"]', ''); if (document.querySelector('.evroom')) throw new Error('room kept'); __key('Enter', { ctrlKey: true })`,
    undefined,
    500,
  ],
  [
    'room freed',
    `[...document.querySelectorAll('.cal-chip')].find((c) => c.textContent === 'Room test').click()`,
    '[data-e="where"]',
    500,
  ],
  [
    'room gone',
    `if (document.querySelector('.evroom')) throw new Error('room still booked'); __key('Escape')`,
    undefined,
    300,
  ],
  // a new form asks free/busy afresh (a room booked since reads busy); an event kept here offers no rooms
  [
    'room fresh form',
    `const d = new Date(); d.setHours(0, 0, 0, 0); localStorage.setItem('dude:events', JSON.stringify([...JSON.parse(localStorage.getItem('dude:events') || '[]'), { id: 'evlocal', title: 'Local room', start: d.getTime(), end: d.getTime() + 864e5, allDay: true, where: '', notes: '', guests: [] }])); __key('b')`,
    '[data-e="title"]',
    300,
  ],
  // an empty where offers the rooms booked before: U357, booked above
  ['room recent', `document.querySelector('[data-e="where"]').focus()`, '.evform .sugg .sg', 700],
  [
    'room recent rows',
    `const r = [...document.querySelectorAll('.evform .sugg .sg')]; if (r.length !== 1 || !r[0].textContent.includes('U357') || document.querySelector('.evform .sugg .sg.on')) throw new Error('recent: ' + r.map((x) => x.textContent).join(' | '))`,
  ],
  [
    'room fresh ask',
    `window.__roomAsks = 0; __type('[data-e="when"]', 'all day'); __type('[data-e="where"]', 'u35')`,
    '.evform .sugg .sg',
    700,
  ],
  [
    'room fresh asked',
    `if (window.__roomAsks !== 1) throw new Error('asks: ' + window.__roomAsks); __key('Escape'); __key('Escape')`,
    undefined,
    300,
  ],
  [
    'room local',
    `[...document.querySelectorAll('.cal-chip')].find((c) => c.textContent === 'Local room').click()`,
    '[data-e="where"]',
    300,
  ],
  ['room local none', `__type('[data-e="where"]', 'u35')`, '.evform:not(:has(.sugg))', 700],
  [
    'room local done',
    `__key('Escape'); localStorage.setItem('dude:events', JSON.stringify(JSON.parse(localStorage.getItem('dude:events')).filter((x) => x.id !== 'evlocal')))`,
    undefined,
    300,
  ],
  // one letter is enough; a room with a word starting with it comes first, before a free one that only holds it
  ['room letter form', `__key('b')`, '[data-e="title"]', 300],
  [
    'room letter',
    `__type('[data-e="when"]', 'all day'); __type('[data-e="where"]', 'd')`,
    '.evform .sugg .sg span:not(:empty)',
    700,
  ],
  [
    'room letter first',
    `const r = [...document.querySelectorAll('.evform .sugg .sg')].map((x) => x.textContent); if (r.length !== 3 || !r[0].includes('Dipoli') || !r[1].includes('U357') || !r[1].includes('free.') || !r[2].includes('busy.')) throw new Error('rows: ' + r.join(' | ')); __key('Escape'); __key('Escape')`,
    undefined,
    300,
  ],
  // a refused free/busy ask says so, and the next change asks again
  [
    'room refused form',
    `window.__free = __demo.calRoomsFree; __demo.calRoomsFree = () => Promise.reject(new Error('calendar: ErrorProxyRequestNotAllowed')); __key('b')`,
    '[data-e="title"]',
    300,
  ],
  [
    'room refused',
    `__type('[data-e="when"]', 'all day'); __type('[data-e="where"]', 'u35'); return __until(() => __toast() === 'room check fail: calendar: ErrorProxyRequestNotAllowed')`,
  ],
  [
    'room refused again',
    `__demo.calRoomsFree = __free; __type('[data-e="where"]', 'u35 ')`,
    '.evform .sugg .sg span:not(:empty)',
    700,
  ],
  ['room refused close', `__key('Escape'); __key('Escape')`, undefined, 300],
  // every …: the line says what repeats and how often; saving makes one series
  ['series form', `__key('b')`, '[data-e="title"]', 300],
  [
    'series line',
    `__type('[data-e="title"]', 'Series test'); __type('[data-e="when"]', 'every day 13.30 1 h 3 times')`,
    '.evparsed',
    100,
  ],
  [
    'series line says',
    `const t = document.querySelector('.evparsed').textContent; if (!t.startsWith('every day 13:30–14:30, ') || !t.endsWith('. 3 times.')) throw new Error('line: ' + t)`,
  ],
  ['series save', `__key('Enter', { ctrlKey: true })`, undefined, 400],
  [
    'series made',
    `if (![...document.querySelectorAll('.cal-ev')].some((c) => c.textContent.includes('Series test'))) throw new Error('no date shown'); if (!document.querySelector('#toast')?.textContent.includes('series in calendar. 3 times.')) throw new Error('toast: ' + document.querySelector('#toast')?.textContent)`,
  ],
  // every … in one date's form: refused, the form stays
  [
    'series one date',
    `[...document.querySelectorAll('.cal-ev')].find((c) => c.textContent.includes('Series test')).click()`,
    '[data-e="when"]',
    300,
  ],
  [
    'series one date refused',
    `__type('[data-e="when"]', 'every day 15.00'); if (document.querySelector('.evparsed').textContent !== '“every …” only on new event or Edit Series.') throw new Error('line: ' + document.querySelector('.evparsed').textContent); __key('Enter', { ctrlKey: true }); if (!document.querySelector('#toast')?.textContent.includes('“every …” only on new event or Edit Series.')) throw new Error('no refusal'); if (!document.querySelector('[data-e="when"]')) throw new Error('form closed'); __key('Escape')`,
    undefined,
    300,
  ],
  // Edit Series: the whole series in the form, its rule as every … text
  ...editSeries('series edit', SERIES),
  [
    'series edit when',
    `window.__w = __val('[data-e="when"]'); if (!/^every day 13\\.30-14\\.30 from [a-z]{3} \\d{1,2} \\d{4} 3 times$/.test(window.__w)) throw new Error('when: ' + window.__w)`,
  ],
  // a title change alone sends no rule or time: single-date changes stay
  [
    'series title only',
    `__type('[data-e="title"]', 'Series test.'); __key('Enter', { ctrlKey: true })`,
    undefined,
    400,
  ],
  [
    'series title sent',
    `const u = window.__seriesUpdate; if (u?.title !== 'Series test.' || u.repeat !== undefined || u.start !== undefined) throw new Error('sent: ' + JSON.stringify(u)); if (!document.querySelector('#toast')?.textContent.includes('series changed.')) throw new Error('no toast')`,
  ],
  ...editSeries('series again', SERIES),
  [
    'series refuse',
    `__type('[data-e="when"]', '15.00-16.00'); if (document.querySelector('.evparsed').textContent !== 'series need “every …”.') throw new Error('line: ' + document.querySelector('.evparsed').textContent); __key('Enter', { ctrlKey: true }); if (!document.querySelector('#toast')?.textContent.includes('series need “every …”. to stop it: Delete Series, or until.')) throw new Error('no refusal')`,
  ],
  [
    'series time',
    `__type('[data-e="when"]', window.__w.replace('13.30-14.30', '15.00-16.00')); if (!document.querySelector('.evparsed').textContent.endsWith(' moved or skipped dates lost on save.')) throw new Error('no warning'); __key('Enter', { ctrlKey: true })`,
    undefined,
    400,
  ],
  [
    'series time saved',
    `if (!window.__seriesUpdate?.repeat || new Date(window.__seriesUpdate.start).getHours() !== 15) throw new Error('sent: ' + JSON.stringify(window.__seriesUpdate)); if (!/(3|15)[:.]00/.test(${SERIES}?.textContent ?? '')) throw new Error('block: ' + ${SERIES}?.textContent)`,
  ],
  // Delete Series from one date: every date goes
  ['series delete open', `${SERIES}.click()`, '[data-e="when"]', 300],
  ['series delete cmd', `__key('k', { ctrlKey: true })`, '.cmd input', 200],
  ['series delete pick', `__type('.cmd input', 'delete series')`, '.cmd li', 100],
  ['series delete go', `__key('Enter')`, undefined, 400],
  [
    'series gone',
    `if (${SERIES}) throw new Error('a date is left'); if (!document.querySelector('#toast')?.textContent.includes('series gone.')) throw new Error('no toast')`,
  ],
  // a series every … can't say (the demo's yearly Team day), opened a year on: its first time in when, and a line
  // saying so; saved as it is, its rule stays. The week stays a year on, open, closed and saved (not the first date's)
  [
    'series later',
    `__key('k', { ctrlKey: true }); __type('.cmd input', 'jump to date'); __key('Enter')`,
    '.cmd[aria-label="jump to date"] input',
    200,
  ],
  [
    'series later date',
    `const d = new Date(); d.setFullYear(d.getFullYear() + 1); __type('.cmd input', ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'][d.getMonth()] + ' ' + d.getDate() + ' ' + d.getFullYear()); __key('Enter')`,
    '.wk:not(:has(.wk-dh.today)) .cal-chip',
    400,
  ],
  ...editSeries('series elsewhere', TEAM),
  [
    'series elsewhere line',
    `${AWAY}; if (!/^[a-z]{3} \\d{1,2} \\d{4} all day$/.test(__val('[data-e="when"]')) || !document.querySelector('.evparsed').textContent.endsWith(' · repeats as set elsewhere.')) throw new Error('when: ' + __val('[data-e="when"]') + ', line: ' + document.querySelector('.evparsed').textContent); __key('Escape')`,
    undefined,
    300,
  ],
  ['series elsewhere closed', AWAY],
  ...editSeries('series elsewhere again', TEAM),
  ['series elsewhere save', `__key('Enter', { ctrlKey: true })`, undefined, 400],
  [
    'series elsewhere kept',
    `${AWAY}; const u = window.__seriesUpdate; if (u?.title !== 'Team day' || u.repeat !== undefined || u.start !== undefined) throw new Error('sent: ' + JSON.stringify(u)); __key('t')`,
    '.wk-dh.today',
    300,
  ],
  // a room on it is refused as on a series written here: the rule, kept as loaded, has no end
  ...editSeries('series elsewhere room', TEAM),
  ['series elsewhere room list', `__type('[data-e="where"]', 'u357')`, '.evform .sugg .sg', 300],
  [
    'series elsewhere room save',
    `__key('ArrowDown'); __key('Enter'); if (!document.querySelector('.evroom')) throw new Error('no room line'); window.__seriesUpdate = null; __key('Enter', { ctrlKey: true }); if (__toast() !== 'room no book a series with no end. give until or times.') throw new Error('toast: ' + __toast())`,
    '[data-e="title"]',
    300,
  ],
  [
    'series elsewhere room refused',
    `if (window.__seriesUpdate) throw new Error('sent: ' + JSON.stringify(window.__seriesUpdate)); __key('Escape')`,
    undefined,
    300,
  ],
  // a room on a series: free/busy over every date (the demo's U357 is taken on a series); a series with no end: refused
  ['series room form', `__key('b')`, '[data-e="title"]', 300],
  [
    'series room',
    `__type('[data-e="title"]', 'Series room'); __type('[data-e="when"]', 'every day 13.30 3 times'); __type('[data-e="where"]', 'u357')`,
    '.evform .sugg .sg span:not(:empty)',
    700,
  ],
  [
    'series room busy',
    `const r = document.querySelector('.evform .sugg .sg'); if (!r.textContent.includes('busy.')) throw new Error('row: ' + r.textContent); __key('ArrowDown'); __key('Enter')`,
    '.evroom',
  ],
  [
    'series room no end',
    `__type('[data-e="when"]', 'every day 13.30'); __key('Enter', { ctrlKey: true }); if (!document.querySelector('#toast')?.textContent.includes('room no book a series with no end. give until or times.')) throw new Error('no refusal'); if (!document.querySelector('[data-e="when"]')) throw new Error('form closed'); __key('Escape')`,
    undefined,
    300,
  ],
  // the form and a plan step refuse alike (FQ4): no name, until and times both, a room on a series with no end. The
  // plan step's own no-name refusals are cmd event moved, cmd series delete and cmd todo refused
  ['refusals form', `document.activeElement?.blur(); __key('Escape'); __key('b')`, '[data-e="title"]', 300],
  [
    'refusals event',
    `__key('Enter', { ctrlKey: true }); if (__toast() !== 'event need name.') throw new Error('toast: ' + __toast()); __type('[data-e="title"]', 'Refused'); __type('[data-e="when"]', 'every day 13.30 until feb 2 3 times'); __key('Enter', { ctrlKey: true }); if (__toast() !== 'until or times. not both.') throw new Error('toast: ' + __toast()); document.activeElement?.blur(); __key('Escape'); const cs = __B.calSeries; __B.calSeries = async (id) => ({ ...(await cs.call(__B, id)), attendees: [{ name: 'U357', email: 'u357@example.edu', status: 'ACCEPTED', room: true }] }); return __fails('edit-series', { target: __evId('Team day'), repeat: { every: 'year' } }, 'room no book a series with no end. give until or times.').finally(() => { __B.calSeries = cs; })`,
    undefined,
    300,
  ],
  ['refusals todo form', `__key('d')`, '[data-todo="title"]', 300],
  [
    'refusals todo',
    `__type('[data-todo="title"]', ' '); __key('Enter', { ctrlKey: true }); if (__toast() !== 'todo need name.') throw new Error('toast: ' + __toast()); __click('[data-a="close-todo"]')`,
    undefined,
    300,
  ],
  ['mail again', `__key('1')`, '.row', 300],
  // ---------- chapter: board
  START('board'),
  // a mail that fails to open (a dropped connection) tries again by itself while it's open
  [
    'open fails',
    `window.__threadFails = 1; [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Dataset access')).click()`,
    '.thread',
    300,
  ],
  [
    'open fails says',
    `if (document.querySelector('.msg')) throw new Error('opened at once'); if (!document.querySelector('#toast')?.textContent.includes('trying again.')) throw new Error('toast: ' + document.querySelector('#toast')?.textContent)`,
    '.msg',
    5500,
  ],
  ['open fails back', `__key('Escape')`, '.row', 300],
  ['board', `__key('3')`, '.tb-col.today', 400],
  // the week's title is day first, as every date is: 13 – 19 Dec; the add button's tooltip names its key (IM13)
  [
    'board title',
    `const h = document.querySelector('.tb-h h1').textContent, a = document.querySelector('.tb-add')?.title; if (!/^\\d{1,2}( \\S+)? – \\d{1,2} \\S+$/.test(h)) throw new Error('title: ' + h); if (a !== 'New Todo (D)') throw new Error('add: ' + a)`,
  ],
  // the tick ring is named by what it does, and takes a click 24px across, a card's 14px ring and an event's 12px (IM10).
  // Rings with all their target in the window: the board scrolls to today, and on a Monday the Sunday is left of it
  [
    'board ring',
    `const rings = ['.tb-card .tb-ring', '.tb-ev .tb-ring'].map((q) => [...document.querySelectorAll(q)].find((x) => { const b = x.getBoundingClientRect(); return b.left > 6 && b.top > 6 && b.right + 6 < innerWidth && b.bottom + 6 < innerHeight; })); if (!rings[0] || !rings[1]) throw new Error('no card or event ring'); for (const r of rings) { const b = r.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2; if (!r.getAttribute('aria-label') || r.getAttribute('aria-label') !== r.title) throw new Error('ring named ' + r.getAttribute('aria-label')); for (const [dx, dy] of [[11.5, 0], [-11.5, 0], [0, 11.5], [0, -11.5]]) { const at = document.elementFromPoint(x + dx, y + dy); if (at !== r) throw new Error('a click ' + dx + ',' + dy + ' from a ' + b.width + 'px ring hits ' + at?.className); } }`,
  ],
  [
    'board plus',
    `window.__d = document.querySelector('.tb-h h1').textContent; if (document.querySelector('.tb-h [data-a="wk-next"]').title !== 'Next Week (+)') throw new Error('tooltip: ' + document.querySelector('.tb-h [data-a="wk-next"]').title); __key('+')`,
  ],
  [
    'board plus moved',
    `if (document.querySelector('.tb-h h1').textContent === __d) throw new Error('+ did not move the week'); __key('-'); if (document.querySelector('.tb-h h1').textContent !== __d) throw new Error('- did not come back')`,
  ],
  // … and the board's: Next Week (+), Previous Week (-)
  ['board next row', `return __cmd('Next Week')`],
  [
    'board previous row',
    `if (document.querySelector('.tb-h h1').textContent === __d) throw new Error('Next Week did not move the board'); return __cmd('Previous Week')`,
  ],
  [
    'board rows back',
    `if (document.querySelector('.tb-h h1').textContent !== __d) throw new Error('Previous Week did not come back')`,
  ],
  ['board todos', '0', '.tb-card'],
  ['board events', '0', '.tb-ev'],
  ['board leaves', `__key('1')`, '.row', 300],
  ['board again', `__key('3')`, '.tb-card.sel', 400],
  [
    'board tab',
    `window.__s = document.querySelector('.tb-card.sel, .tb-ev.sel')?.textContent; __key('Tab')`,
    '.tb-card.sel, .tb-ev.sel',
  ],
  [
    'board tab moved',
    `const c = document.querySelector('.tb-card.sel, .tb-ev.sel')?.textContent; if (c === window.__s) throw new Error('tab did not move'); if (document.activeElement?.classList.contains('tb-ring')) throw new Error('tab on ring'); __key('Tab', { shiftKey: true })`,
  ],
  [
    'board tab back',
    `if (document.querySelector('.tb-card.sel, .tb-ev.sel')?.textContent !== window.__s) throw new Error('shift tab did not come back')`,
  ],
  // a past event starts done (the tabbed card depends on today's date), so E must flip it, not set it
  [
    'board tab e',
    `__key('Tab'); __key('Tab'); window.__c = document.querySelector('.tb-card.sel, .tb-ev.sel')?.textContent; window.__d = !!document.querySelector('.tb-card.sel.done, .tb-ev.sel.done'); __key('e')`,
    undefined,
    200,
  ],
  [
    'board tab e done',
    `if (!!document.querySelector('.tb-card.sel.done, .tb-ev.sel.done') === window.__d) throw new Error('e did not flip the tabbed card'); __key('e')`,
    undefined,
    200,
  ],
  [
    'board tab e undone',
    `if (!!document.querySelector('.tb-card.sel.done, .tb-ev.sel.done') !== window.__d) throw new Error('e did not undo'); if (document.querySelector('.tb-card.sel, .tb-ev.sel')?.textContent !== window.__c) throw new Error('sel moved'); __key('Tab', { shiftKey: true }); __key('Tab', { shiftKey: true })`,
  ],
  ['board filter', `__click('.tb-filter')`, '.tb-filter.on'],
  // under the filter someday is empty: focused there, its head is marked, then the thesis card is picked again
  [
    'board empty day',
    `for (let i = 0; i < 9; i++) __key('ArrowRight'); const d = document.querySelector('.tb-col.focus .tb-dh .d'); if (!d?.closest('.someday') || d.closest('.tb-col').querySelector('.tb-card, .tb-ev')) throw new Error('focus not on an empty someday'); if (getComputedStyle(d).outlineStyle === 'none') throw new Error('the focused empty day has no mark'); __click('[data-todo-id="demo1"]')`,
    '.tb-card.sel[data-todo-id="demo1"]',
  ],
  ['board filter off', `__click('.tb-filter.on')`, '.tb-card.sel'],
  // the selected card is the thesis one: under the poster filter it is hidden, and E must not touch it
  [
    'filter hides sel',
    `window.__n = localStorage.getItem('dude:todos'); __click('.tb-filter:nth-child(2)')`,
    '.tb-filter.on',
  ],
  [
    'filter sel visible',
    `if (document.querySelector('.tb-card.sel') && !document.querySelector('.tb-col .tb-card.sel[data-todo-id]')) throw new Error('hidden sel'); __key('e')`,
    undefined,
    200,
  ],
  [
    'filter e untouched',
    `if (localStorage.getItem('dude:todos') !== window.__n) throw new Error('E acted on a hidden card')`,
  ],
  ['filter quick add', `__click('.tb-col.focus .tb-add')`, '[data-todo="quick"]'],
  ['filter quick type', `__type('[data-todo="quick"]', 'Filtered one')`],
  ['filter quick enter', `__key('Enter')`, '.tb-card.fresh'],
  ['filter quick close', `__key('Escape'); __click('.tb-filter.on')`, '.tb-filter:not(.on)'],
  ['filter back', `__key('3')`, '.tb-card'],
  ['todo done', `__key('e')`, '.tb-card.done.sel'],
  ['todo undo', `__key('z')`, undefined, 300],
  ['todo move', `__key('ArrowRight', { shiftKey: true })`, '.tb-col.focus:not(.today) .tb-card.sel'],
  ['quick add', `__click('.tb-col.focus .tb-add')`, '[data-todo="quick"]'],
  [
    'quick hint',
    `const h = document.querySelector('.tb-hint')?.textContent; if (h !== 'Shift+Enter: open it.') throw new Error('hint: ' + h)`,
  ],
  ['quick type', `__type('[data-todo="quick"]', 'Buy paper')`],
  ['quick enter', `__key('Enter')`, '.tb-card.fresh'],
  ['quick close', `__key('Escape')`],
  ['new todo', `__key('d')`, '[data-todo="title"]', 300],
  ['todo title', `__type('[data-todo="title"]', 'Print poster')`],
  // someday, not a weekday: on Fridays and Saturdays "fri" is next week, off the board
  ['todo when', `__type('[data-todo="when"]', 'someday')`, '.tb-col.someday .tb-card.draft'],
  // the empty label field says its keys
  [
    'todo label hint',
    `const p = document.querySelector('[data-todo="labelq"]').placeholder; if (!p.includes('Enter') || !p.includes(',')) throw new Error('label field: ' + p)`,
  ],
  ['todo label', `__type('[data-todo="labelq"]', 'Poster')`],
  ['todo label add', `__key('Enter')`, '.tb-chip'],
  ['todo task', `__type('[data-todo="taskq"]', 'check margins')`],
  ['todo task add', `__key('Enter')`, '.tb-task'],
  // a task's ring: Tab reaches it, Space ticks it, Enter unticks it
  [
    'todo task tick',
    `const r = document.querySelector('.tb-task .tb-ring'); if (r.tabIndex < 0) throw new Error('Tab skips the ring'); if (r.title !== 'Tick Task (Space)') throw new Error('tooltip: ' + r.title); r.focus(); if (r.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }))) r.click()`,
    '.tb-task.done',
  ],
  [
    'todo task untick',
    `__enter(); if (document.querySelector('.tb-task.done')) throw new Error('Enter did not untick')`,
  ],
  // the new card, not the quick add's: someday's fresh card with its task
  ['todo save', `__key('Enter', { ctrlKey: true })`, '.tb-col.someday .tb-card.fresh .pg', 300],
  ['todo open', `__key('Enter')`, '[data-todo="title"]', 300],
  ['todo close', `document.activeElement.blur(); __key('Escape')`],
  ['mail for todo', `__key('1')`, '.row', 300],
  ['open mail', `__key('Enter')`, '.msg', 500],
  ['todo from mail', `__key('d')`, '.tb-mail', 300],
  ['todo from mail save', `__key('Enter', { ctrlKey: true })`, '.todo-of', 300],
  ['attach on board', `__key('3')`, '.tb-card.sel', 400],
  ['attach open', `__key('Enter')`, '[data-todo="title"]', 300],
  ['attach picker', `document.activeElement.blur(); __key('M', { ctrlKey: true, shiftKey: true })`, '.cmd input'],
  ['attach pick', `__key('Enter')`, undefined, 300],
  ['attach close', `__key('Escape')`],
  // a todo on a mail that has since gone (done, trashed, deleted elsewhere): opening it must not throw.
  // 1 goes back to the mail the board was opened from (the one above), so .msg, not .row
  [
    'stale todo',
    `const l = JSON.parse(localStorage.getItem('dude:todos')); l.push({ id: 'stale', title: 'stale', day: null, mails: [{ id: 'nope', folder: 'inbox', subject: 'gone', from: { name: 'Gone', address: 'g@x.example' }, to: [], date: 0, unread: false, starred: false, list: false, count: 1, snippet: '', size: 0 }] }); localStorage.setItem('dude:todos', JSON.stringify(l)); __key('1')`,
    '.msg',
    300,
  ],
  ['stale board', `__key('3')`, '[data-todo-id="stale"]', 400],
  ['stale open', `__click('[data-todo-id="stale"] .ml')`, undefined, 500],
  ['stale back', `__key('Escape')`, '.tb', 300],
  // AO4, AP3: a todo kept by 0.5.15, or from a search row, has no mids. Its row's Message-ID may be another folder's
  // mail (your reply in Sent, the newest), so it opens by its account and gets mids then: from the next open its mail
  // at its place must hold one of them, or it says so
  [
    'old todo',
    `const D = __demo, l = JSON.parse(localStorage.getItem('dude:todos')), kept = JSON.stringify([l, localStorage.getItem('dude:eventMails')]), real = { ...__S.threads.find((t) => !kept.includes('"' + t.id + '"')), acct: __S.account.email }; window.__was = { thread: D.thread }; D.thread = async (t, o) => (await __was.thread.call(D, t, o)).map((m, i) => ({ ...m, messageId: '<old-' + i + '@demo>', folder: t.folder, uid: t.uids?.[i] })); const { mids, ...ref } = { ...real, messageId: '<other@demo>', uids: [7] }; l.push({ id: 'old', title: 'old', day: null, mails: [ref] }); localStorage.setItem('dude:todos', JSON.stringify(l)); __key('1'); __key('3')`,
    '[data-todo-id="old"]',
    400,
  ],
  ['old open', `__click('[data-todo-id="old"] .ml')`, '.msg', 500],
  [
    'old mids',
    `const m = __todo('old').mails[0]; if (m.mids?.join() !== '<old-0@demo>') throw new Error('mids: ' + JSON.stringify(m.mids)); __demo.thread = async (t, o) => (await __was.thread.call(__demo, t, o)).map((m, i) => ({ ...m, messageId: '<new-' + i + '@demo>', folder: t.folder, uid: t.uids?.[i] })); __key('Escape'); __key('1'); __key('3')`,
    '[data-todo-id="old"]',
    300,
  ],
  [
    'old other',
    `__click('[data-todo-id="old"] .ml'); return __until(() => __toast() === 'mail not here.', 2000).then(() => { if (__S.screen !== 'board') throw new Error('opened: ' + __S.screen); __demo.thread = __was.thread; localStorage.setItem('dude:todos', JSON.stringify(JSON.parse(localStorage.getItem('dude:todos')).filter((t) => t.id !== 'old'))); __key('1'); __key('3'); })`,
    '.tb',
    300,
  ],
  ['settings', `__key(',', { ctrlKey: true })`, '.thread', 300],
  ['tips settings', `__tips()`],
  // settings: its fields and each row of choices are named by their heading; headings go h1, h2 (IM9, IM12)
  [
    'settings named',
    `__named(); const bad = [...document.querySelectorAll('.settings .seg')].filter((g) => !(g.tagName === 'FIELDSET' || g.getAttribute('role') === 'group') || !document.getElementById(g.getAttribute('aria-labelledby'))?.textContent); if (bad.length) throw new Error(bad.length + ' choice rows with no name: ' + bad.map((g) => g.textContent).join(', ')); if (document.querySelector('.settings h3')) throw new Error('settings goes h1 to h3')`,
  ],
  // an empty signature says so beside settings, not an empty preview (IM12)
  [
    'settings no signature',
    `__type('[data-set="signature"]', ''); return __until(() => [...document.querySelectorAll('.contact .hint')].some((p) => p.textContent === 'no signature.'))`,
  ],
  // any server tells dude when mail lands (IMAP IDLE), not only Outlook
  [
    'settings push hint',
    `const h = [...document.querySelectorAll('.settings .hint')].find((p) => p.textContent.includes('when mail lands'))?.textContent; if (h !== 'server tells dude when mail lands. timer is backup.') throw new Error('hint: ' + h)`,
  ],
  [
    'settings pressed',
    `const bad = [...document.querySelectorAll('.settings .seg')].filter((g) => [...g.children].some((b) => !b.hasAttribute('aria-pressed')) || g.querySelectorAll('[aria-pressed="true"]').length !== 1 || g.querySelector('[aria-pressed="true"]') !== g.querySelector('.on')); if (bad.length) throw new Error('not pressed: ' + bad.map((g) => g.textContent).join(', '))`,
  ],
  [
    'settings no index in demo',
    `if ([...document.querySelectorAll('h2')].some((h) => h.textContent === 'search index')) throw new Error('index section in the demo')`,
  ],
  [
    'settings signature',
    `__type('[data-set="signature"]', 'Bye,\\n*Me*'); if (!document.querySelector('.settings .cm-editor')) throw new Error('no editor'); const g = JSON.parse(localStorage.getItem('dude:settings')).signature; if (g !== 'Bye,\\n*Me*') throw new Error('stored ' + JSON.stringify(g))`,
  ],
  [
    'settings signature ctrl tab',
    `document.querySelector('[data-set="signature"]').focus(); __key('Tab', { ctrlKey: true }); if (document.activeElement?.closest('.settings .cm-editor')) throw new Error('Ctrl Tab stayed in the signature box')`,
  ],
  ['settings signature blur', `__key('Escape')`],
  ['settings close', `__key('Escape')`, '.row', 300],
  // the rail's keys work on settings, as its tooltips say, but not in a field
  ['settings keys', `__key(',', { ctrlKey: true })`, '.settings', 300],
  [
    'settings key in a field',
    `document.querySelector('[data-set="signature"]').focus(); __key('2'); if (__S.screen !== 'settings') throw new Error('2 in the signature went to ' + __S.screen); document.activeElement.blur()`,
  ],
  ['settings key 2', `__key('2')`, '.wk', 300],
  ['settings key 3 open', `__key(',', { ctrlKey: true })`, '.settings', 300],
  ['settings key 3', `__key('3')`, '.tb', 300],
  ['settings key 1 open', `__key(',', { ctrlKey: true })`, '.settings', 300],
  ['settings key 1', `__key('1')`, '.row', 300],
  ['settings rail mail open', `__key(',', { ctrlKey: true })`, '.settings', 300],
  ['settings rail mail', `__click('[data-a="go-mail"]')`, '.row', 300],
  ['keys', `__key('?')`, '.keys'],
  [
    'keys modal',
    `if (document.querySelector('.keys').closest('[role="dialog"]')?.getAttribute('aria-modal') !== 'true') throw new Error('keys not modal')`,
  ],
  // every group can be reached: the sheet grows down, not off to the right, scrolls to its last group, shows its
  // scrollbar, and has the focus, so ↓ ↑ and Page Down scroll it
  [
    'keys reach',
    `const k = document.querySelector('.keys'), r = k.getBoundingClientRect(), off = [...k.querySelectorAll('h5')].filter((h) => h.getBoundingClientRect().left >= r.right - 1).map((h) => h.textContent); if (k.scrollWidth > k.clientWidth || off.length) throw new Error('off to the right: ' + off.join(', ')); if (document.activeElement !== k) throw new Error('focus on ' + document.activeElement?.tagName); if (!/auto|scroll/.test(getComputedStyle(k).overflowY)) throw new Error('no scroll'); k.scrollTop = 1e9; const end = [...k.querySelectorAll('section > div')].at(-1).getBoundingClientRect(), kr = k.getBoundingClientRect(); if (end.top < kr.top || end.bottom > Math.min(kr.bottom, innerHeight)) throw new Error('last line not reached: ' + Math.round(end.top) + ' in ' + Math.round(kr.top) + '-' + Math.round(kr.bottom)); k.scrollTop = 0; const bar = getComputedStyle(k).scrollbarColor; if (bar.startsWith('rgba(0, 0, 0, 0)') || bar.startsWith('transparent')) throw new Error('its bar hides, so nothing says more lies below: ' + bar)`,
  ],
  // the sheet is the table's keys: each command's and plain key's on its line, and no key the table lacks
  [
    'keys from table',
    `const lines = [...document.querySelectorAll('.keys section > div')].map((d) => [d.firstElementChild.textContent, [...d.querySelectorAll('.ch')].map((c) => [...c.querySelectorAll('.key')].map((k) => k.textContent).join('+'))]), all = __keys(); const miss = all.filter((r) => !lines.some(([n, ks]) => n === r.t && ks.includes(r.k))).map((r) => r.t + ' ' + r.k); if (miss.length) throw new Error('not in the sheet: ' + miss.join(', ')); const extra = lines.flatMap(([n, ks]) => ks.filter((k) => !all.some((r) => r.t === n && r.k === k)).map((k) => n + ' ' + k)); if (extra.length) throw new Error('no such key: ' + extra.join(', ')); for (const [n, k] of [['Go to Drafts', 'G+D'], ['Go to Spam', 'G+!'], ['Label', 'L'], ['Expand / Collapse All Messages', 'Shift+O'], ['Select All from Here', 'Ctrl+Shift+A'], ['Settings', 'Ctrl+,'], ['New Todo', 'D'], ['Next Message', 'N'], ['Next in Side Pane', 'J'], ['Previous in Side Pane', '↑'], ['Open from Side Pane', 'Enter'], ['Leave Side Pane', '←'], ['Card Below', 'J'], ['Card Above', 'K'], ['Mark Todo Done', 'X'], ['Add Label', ','], ['Remove Last Label', 'Backspace'], ['Next Week', '→'], ['Save Open File', 'S']]) if (!lines.some(([x, ks]) => x === n && ks.includes(k))) throw new Error('no ' + n + ' ' + k); if (lines.filter(([n]) => n === 'Next Split Inbox').length !== 1) throw new Error('Tab split twice'); const group = (n) => [...document.querySelectorAll('.keys section')].filter((s) => [...s.querySelectorAll(':scope > div > span:first-child')].some((x) => x.textContent === n)).map((s) => s.querySelector('h5').textContent).join(); if (group('Next Day') !== 'go' || group('Previous Day') !== 'go') throw new Error('day keys in ' + group('Next Day'))`,
  ],
  ['keys close', `__key('Escape')`],
  ['keys board', `__key('?')`, '.keys h5'],
  [
    'keys has board',
    `if (![...document.querySelectorAll('.keys h5')].some((h) => h.textContent === 'board')) throw new Error('no board keys')`,
  ],
  ['keys board close', `__key('Escape')`],
  // a todo's mail is read as a conversation whatever the list shows: on Drafts too, not opened as a draft
  ['drafts list', `__key('g'); __key('d')`, undefined, 500],
  ['drafts board', `__key('3')`, '.tb-card', 400],
  ['tips board', `__tips()`],
  // B on the board makes an event, as the + beside the month says
  ['board b', `__key('b')`, '[data-e="title"]', 300],
  ['board b close', `__key('Escape')`, undefined, 200],
  // a done event fades, but its time line still reads in light: 4.5:1 at least
  [
    'done event light',
    `__press('theme-light'); if (!document.querySelector('.tb-ev.done:not(.local, .pending, .inv)')) { window.__tick = document.querySelector('.tb-ev:not(.done, .local, .pending, .inv, .allday) .tb-ring'); __tick.click(); }`,
    '.tb-ev.done:not(.local, .pending, .inv) .tm',
  ],
  [
    'done event time contrast',
    `return __settled().then(() => { const r = __contrast(document.querySelector('.tb-ev.done:not(.local, .pending, .inv) .tm')); window.__tick?.click(); __press('theme-carbon'); if (r < 4.5) throw new Error('time ' + r.toFixed(2) + ':1'); })`,
  ],
  ['todo mail from drafts', `__click('.tb-card:not([data-todo-id="stale"]) .ml')`, '.msg', 600],
  ['todo mail back', `__key('Escape')`, '.tb', 300],
  // a todo's mail opened from its form: the form steps aside (on a narrow window it would cover the
  // mail), and one Esc brings back the board with the form and what was typed in it
  ['form mail open', `__click('.tb-card:not([data-todo-id="stale"]):has(.ml)')`, '[data-todo="notes"]', 300],
  ['form mail note', `__type('[data-todo="notes"]', 'kept note')`],
  ['tips todo form', `__tips()`],
  ['form mail', `document.querySelector('.tb-mail button:not([data-rmmail])').focus(); __enter()`, '.msg', 600],
  ['form mail aside', `if (document.querySelector('.todo-pane')) throw new Error('the form covers the mail')`],
  ['form mail back', `__key('Escape')`, '.tb', 300],
  [
    'form mail kept',
    `if (document.querySelector('[data-todo="notes"]')?.value !== 'kept note') throw new Error('form or edits lost')`,
  ],
  // Enter on the form's focused save button is the button's: it saves, the board doesn't reopen the todo
  ['save button', `document.querySelector('[data-a="save-todo"]').focus(); __enter()`, undefined, 300],
  [
    'save button saved',
    `if (document.querySelector('.todo-pane') || !localStorage.getItem('dude:todos').includes('kept note')) throw new Error('Enter on save did not save')`,
  ],
  // settings from a todo's mail: settings alone, no form beside it, and Esc lands on the list with no form
  ['settings from todo mail', `__click('.tb-card:not([data-todo-id="stale"]):has(.ml)')`, '[data-todo="notes"]', 300],
  ['settings from todo mail go', `__type('[data-todo="notes"]', 'kept note'); __click('.tb-mail')`, '.msg', 600],
  ['settings from todo mail open', `__key(',', { ctrlKey: true })`, '[data-weekends]', 300],
  [
    'settings from todo mail alone',
    `if (document.querySelector('.todo-pane, .evform') || !document.querySelector('.sigprev')) throw new Error('a form beside settings, or no signature'); __key('Escape')`,
    '[data-a="menu"]',
    300,
  ],
  [
    'settings from todo mail back',
    `if (__S.screen !== 'list' || __S.todoForm?.notes !== 'kept note' || !document.querySelector('.todo-pane')) throw new Error('back on ' + __S.screen + ', note ' + __S.todoForm?.notes); __click('[data-a="close-todo"]')`,
  ],
  // … and on a mail it saves too, not a reply-all
  ['mail inbox', `__key('1'); __key('g'); __key('i')`, '.row', 600],
  [
    'mail inbox open',
    `window.__n = JSON.parse(localStorage.getItem('dude:todos')).length; __key('Enter')`,
    '.msg',
    500,
  ],
  ['mail todo', `__key('d')`, '.tb-mail', 300],
  ['mail save button', `document.querySelector('[data-a="save-todo"]').focus(); __enter()`, undefined, 300],
  [
    'mail save button saved',
    `if (document.querySelector('[data-c="text"]') || document.querySelector('.todo-pane') || JSON.parse(localStorage.getItem('dude:todos')).length !== window.__n + 1) throw new Error('Enter on save: no save, or a reply')`,
  ],
  // a todo made from a mail doesn't take the board's label filter (not shown on the mail screen)
  ['mail back', `__key('Escape'); __key('3')`, '.tb', 400],
  ['mail filter', `__click('.tb-filter')`, '.tb-filter.on'],
  ['mail filter list', `__key('1')`, '.row', 300],
  ['mail filter todo', `__key('d')`, '.tb-mail', 300],
  ['mail filter none', `if (document.querySelector('.todo-pane .tb-chip')) throw new Error('took the board filter')`],
  ['mail filter close', `document.activeElement.blur(); __key('Escape'); __key('3')`, '.tb-filter.on', 400],
  ['mail filter off', `__click('.tb-filter.on')`, '.tb-filter:not(.on)'],
  // a search hit opened from a todo's mail: Esc goes back to the results, not to the board
  ['hit mail', `__click('.tb-card:not([data-todo-id="stale"]) .ml')`, '.msg', 600],
  ['hit search', `__key('/')`, '.sq', 300],
  ['hit words', `__type('.sq', 'maya')`],
  ['hit run', `__key('Enter')`, '.row', 700],
  ['hit open', `document.activeElement.blur(); __key('Enter')`, '.msg', 700],
  ['hit back', `__key('Escape')`, '.row', 400],
  ['hit not board', `if (document.querySelector('.tb')) throw new Error('Esc from a search hit went to the board')`],
  ['hit close', `__key('Escape'); __key('3')`, '.tb', 400],
  // under a filter, a redraw reads the todos a few times, not once per card
  ['many filter', `__click('.tb-filter')`, '.tb-filter.on'],
  [
    'many todos',
    `const d = new Date(), k = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'), l = JSON.parse(localStorage.getItem('dude:todos')); for (let i = 0; i < 40; i++) l.push({ id: 'many' + i, title: 'many ' + i, day: k }); localStorage.setItem('dude:todos', JSON.stringify(l)); __click('.tb-col.today .tb-add')`,
    '[data-todo="quick"]',
  ],
  ['many type', `__type('[data-todo="quick"]', 'Today one')`],
  ['many add', `__key('Enter'); __key('Escape')`, '.tb-col.today .tb-card.sel'],
  [
    'many reads',
    `let n = 0; const g = Storage.prototype.getItem; Storage.prototype.getItem = function (k) { n += k === 'dude:todos'; return g.call(this, k); }; try { __key('e'); } finally { Storage.prototype.getItem = g; } if (n > 20) throw new Error(n + ' reads of the todos for one key')`,
  ],
  ['many filter off', `__click('.tb-filter.on')`, '.tb-filter:not(.on)'],
  // Z keeps the last 50 steps, not every copy of the todos since the app started
  [
    'undo cap',
    `for (let i = 0; i < 59; i++) __key('e'); for (let i = 0; i < 51; i++) __key('z'); if (!document.querySelector('#toast > div:last-child')?.textContent.includes('nothing undo')) throw new Error('Z went back past 50 steps')`,
    undefined,
    300,
  ],
  // the same toast again replaces the one showing: no stack of copies (IM6)
  [
    'toast once',
    `__key('z'); __key('z'); const n = [...document.querySelectorAll('#toast > div')].filter((d) => d.textContent === 'nothing undo.').length; if (n !== 1) throw new Error(n + ' toasts say nothing undo.')`,
  ],
  // the palette doesn't offer a todo off the week shown
  ['off week', `__key('=')`, undefined, 300],
  ['off week palette', `__key('k', { ctrlKey: true })`, '.cmd input'],
  ['off week type', `__type('.cmd input', 'delete todo')`],
  [
    'off week no delete',
    `if ([...document.querySelectorAll('.cmd li')].some((l) => l.textContent.includes('Delete Todo'))) throw new Error('Delete Todo offered off the week')`,
  ],
  ['off week close', `__key('Escape'); __key('t')`, '.tb-card.sel', 300],
  // with weekends hidden, a todo on a weekend day still has its column
  ['weekends palette', `__key('k', { ctrlKey: true })`, '.cmd input'],
  ['weekends type', `__type('.cmd input', 'hide weekends')`, '.cmd li'],
  ['weekends hide', `__key('Enter')`, undefined, 300],
  ['weekend todo', `__key('d')`, '[data-todo="title"]', 300],
  ['weekend title', `__type('[data-todo="title"]', 'Weekend thing')`],
  ['weekend when', `__type('[data-todo="when"]', [0, 6].includes(new Date().getDay()) ? 'today' : 'sat')`],
  ['weekend save', `__key('Enter', { ctrlKey: true })`, '.tb-card.fresh', 300],
  [
    'weekend shown',
    `if (localStorage.getItem('dude:cal:weekends') !== 'false' || ![...document.querySelectorAll('.tb-col:not(.someday) .tb-card .t')].some((t) => t.textContent === 'Weekend thing')) throw new Error('a weekend todo is on no column')`,
  ],
  // D on the week: a new todo for the day in view
  ['week todo', `__key('2'); __key('d')`, '[data-todo="title"]', 400],
  ['week todo close', `document.activeElement.blur(); __key('Escape')`],
  // the board keeps the calendar's side pane (month, account) when nothing is open
  ['board side', `__key('3')`, '.pane.board-side .mm-g', 400],
  // the pane steps aside below 1782px (8 columns of 168px, the pane and the rail), so every column shows whole; 0 opens it
  // on demand, and the columns scroll beside it
  ['board 1400', 'resize:1400', '.tb-col', 400],
  ['board 1400 whole', '__boardFits(false)'],
  ['board 1400 zero', `__key('0')`, '.pane.board-side.asked', 300],
  [
    'board 1400 pane',
    `if (getComputedStyle(document.querySelector('.pane.board-side')).display === 'none') throw new Error('0 did not open the pane')`,
  ],
  ['board 1400 zero off', `__key('0')`, '.pane.board-side:not(.asked)', 300],
  // the palette's Show or Hide Calendar (key 0) does what 0 does here: the board's pane, not the mail's day pane (FF3)
  [
    'board palette zero',
    `window.__pane = [__S.pane, localStorage.getItem('dude:pane')]; __press('toggle-calendar')`,
    '.pane.board-side.asked',
    300,
  ],
  [
    'board palette zero same',
    `if (getComputedStyle(document.querySelector('.pane.board-side')).display === 'none' || __S.pane !== __pane[0] || localStorage.getItem('dude:pane') !== __pane[1]) throw new Error('pane ' + __S.pane + ', saved ' + localStorage.getItem('dude:pane'))`,
  ],
  ['board palette zero off', `__press('toggle-calendar')`, '.pane.board-side:not(.asked)', 300],
  // 0 opens it in a narrow window too: beside the columns, which scroll; on a phone over them (FF2). The week's pane
  // still steps aside there: only the board asked (FF6)
  ['board 1100', 'resize:1100', '.tb-col', 400],
  ['board 1100 zero', `__key('0')`, '.pane.board-side.asked', 300],
  [
    'board 1100 pane',
    `const p = document.querySelector('.pane.board-side'), g = document.querySelector('.tb-cols'); if (getComputedStyle(p).display === 'none' || g.getBoundingClientRect().right > p.getBoundingClientRect().left + 1) throw new Error('0 did not open the pane beside the columns')`,
  ],
  ['board 1100 week', `__key('2')`, '.wk', 400],
  [
    'board 1100 week pane',
    `const p = document.querySelector('.pane.cal-side'); if (p.matches('.asked') || getComputedStyle(p).display !== 'none') throw new Error('the week took the board pane')`,
  ],
  ['board 700', `__key('3')`, '.pane.board-side.asked', 400],
  ['board 700 size', 'resize:700', '.tb-col', 400],
  [
    'board 700 pane',
    `const p = getComputedStyle(document.querySelector('.pane.board-side')); if (p.display === 'none' || p.position !== 'fixed') throw new Error('pane ' + p.display + ' ' + p.position)`,
  ],
  ['board 700 zero off', `__key('0')`, '.pane.board-side:not(.asked)', 300],
  [
    'board 700 gone',
    `if (getComputedStyle(document.querySelector('.pane.board-side')).display !== 'none') throw new Error('0 did not close the pane')`,
  ],
  // the head's icons stay clear of the pane at its narrowest, 769 px
  ['board edge zero', `__key('0')`, '.pane.board-side.asked', 300],
  // 27 Dec – 2 Jan: the widest title of the year
  ['board edge week', `__press('next-week'); __press('next-week')`, '.tb-h h1', 300],
  ['board edge 769', 'resize:769', '.tb-col', 400],
  [
    'board edge 769 head',
    `const p = document.querySelector('.pane.board-side').getBoundingClientRect(); for (const b of document.querySelectorAll('.tb-h > button')) { const r = b.getBoundingClientRect(); if (r.width < 24 || r.right > p.left + 0.5) throw new Error((b.dataset.a || b.textContent) + ' is ' + r.width + ' wide and ends at ' + r.right + ', the pane starts at ' + p.left + ' (' + innerWidth + ' px)') }`,
  ],
  ['board edge 780', 'resize:780', '.tb-col', 400],
  [
    'board edge 780 head',
    `const p = document.querySelector('.pane.board-side').getBoundingClientRect(); for (const b of document.querySelectorAll('.tb-h > button')) { const r = b.getBoundingClientRect(); if (r.width < 24 || r.right > p.left + 0.5) throw new Error((b.dataset.a || b.textContent) + ' is ' + r.width + ' wide and ends at ' + r.right + ', the pane starts at ' + p.left + ' (' + innerWidth + ' px)') }`,
  ],
  ['board edge 790', 'resize:790', '.tb-col', 400],
  [
    'board edge 790 head',
    `const p = document.querySelector('.pane.board-side').getBoundingClientRect(); for (const b of document.querySelectorAll('.tb-h > button')) { const r = b.getBoundingClientRect(); if (r.width < 24 || r.right > p.left + 0.5) throw new Error((b.dataset.a || b.textContent) + ' is ' + r.width + ' wide and ends at ' + r.right + ', the pane starts at ' + p.left + ' (' + innerWidth + ' px)') }`,
  ],
  ['board edge zero off', `__key('0')`, '.pane.board-side:not(.asked)', 300],
  ['board edge today', `__press('today')`],
  ['board 1600 whole', 'resize:1600', '.tb-col', 400],
  ['board 1600 whole check', '__boardFits(false)'],
  ['board 1800 whole', 'resize:1800', '.tb-col', 400],
  ['board 1800 whole check', '__boardFits(true)'],
  ['board back 1400', 'resize:1400', '.tb-col', 400],
  // weekends / declined / week start live in settings now, shared by the week and the board
  ['week options gone', `__key('2')`, '.wk', 400],
  [
    'week no checkboxes',
    `if (document.querySelector('.cal-opt')) throw new Error('week options still in the side pane')`,
  ],
  ['settings week', `__key(',', { ctrlKey: true })`, '[data-weekends="show"]', 300],
  ['settings weekends', `__click('[data-weekends="show"]')`, '[data-weekends="show"].on'],
  ['settings monday', `__click('[data-monday="mon"]')`, '[data-monday="mon"].on'],
  [
    'settings saved',
    `if (localStorage.getItem('dude:cal:weekends') !== 'true' || localStorage.getItem('dude:cal:monday') !== 'true') throw new Error('week options not saved')`,
  ],
  ['board follows', `__key('Escape'); __key('3')`, '.tb-col:first-child .tb-dh', 400],
  [
    'board starts monday',
    `if (!/^Mon/.test(document.querySelector('.tb-col:first-child .tb-dh').textContent.trim())) throw new Error('board week does not start on monday')`,
  ],
  // weekends on, eight columns: the pane shows from 1782px (1344 + 398 + 40) and every column still fits; a pixel less, it steps aside
  ['board 1782', 'resize:1782', '.tb-col', 400],
  ['board 1782 whole', '__boardFits(true)'],
  ['board 1781', 'resize:1781', '.tb-col', 400],
  ['board 1781 whole', '__boardFits(false)'],
  ['board 1782 back', 'resize:1400', '.tb-col', 400],
  // ---------- chapter: frame
  START('frame', true),
  // a mail can't reach local files: no file: image, no link that moves its frame to a file
  ['frame list', `__key('1'); __key('g'); __key('o')`, '.row', 400],
  [
    'frame open',
    `[...document.querySelectorAll('.row')].find((r) => r.textContent.includes('keyboard tricks')).click()`,
    '.msg.open iframe',
    1700, // past any timer that once sized the frame
  ],
  // an image that loads late still gets room
  [
    'frame late image',
    `const d = document.querySelector('.msg.open iframe').contentDocument, i = d.createElement('img'); i.src = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="400"/>'); d.body.append(i)`,
  ],
  [
    'frame grown',
    `const f = document.querySelector('.msg.open iframe'), h = f.contentDocument.body.scrollHeight; if (f.offsetHeight < h) throw new Error('frame ' + f.offsetHeight + 'px for ' + h + 'px of mail')`,
  ],
  // a pre with a long line wraps in its layout table, so the paragraphs beside it stay in the frame; a line kept wide
  // (white-space:pre) scrolls sideways, and the frame grows by that scrollbar instead of scrolling down too (IM7)
  [
    'frame wide',
    `const d = document.querySelector('.msg.open iframe').contentDocument, i = d.createElement('img'); d.body.insertAdjacentHTML('beforeend', '<table id="w1"><tr><td><pre>' + 'for f in *.txt; do mv; done '.repeat(12) + '</pre><p>after it</p></td></tr></table><pre id="w2" style="white-space:pre">' + 'wide '.repeat(200) + '</pre>'); i.src = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'); d.body.append(i)`,
  ],
  [
    'frame wide fits',
    `const d = document.querySelector('.msg.open iframe').contentDocument, de = d.documentElement, t = d.getElementById('w1').getBoundingClientRect().width, [sw, cw, sh, ch] = [de.scrollWidth, de.clientWidth, de.scrollHeight, de.clientHeight]; d.getElementById('w1').remove(); d.getElementById('w2').remove(); if (t > cw) throw new Error('a pre widens its table to ' + t + 'px in ' + cw + 'px'); if (sw <= cw) throw new Error('no line runs wide'); if (sh > ch) throw new Error('the frame scrolls down: ' + sh + 'px in ' + ch + 'px')`,
  ],
  // no <link> looks up a host, nor one in a frame of the mail's own (the newsletter nests one, written &lt;link)
  [
    'images off nested',
    `const n = document.querySelector('.msg.open iframe').contentDocument.querySelector('link, iframe, frame, object, embed'); if (n) throw new Error('a mail has a link or a frame: ' + n.outerHTML)`,
  ],
  // remote images stay off until I shows them (the run's https answers with a picture)
  [
    'images off',
    `const d = document.querySelector('.msg.open iframe').contentDocument, logo = d.querySelector('img[src^="https:"]'); if (!document.querySelector('.imgbar')?.textContent.startsWith('images off.')) throw new Error('no images bar'); if (!logo || logo.naturalWidth) throw new Error('remote image loaded'); __key('i')`,
    undefined,
    500,
  ],
  [
    'images shown',
    `const logo = document.querySelector('.msg.open iframe').contentDocument.querySelector('img[src^="https:"]'); if (document.querySelector('.imgbar')) throw new Error('bar after I'); if (!logo?.naturalWidth) throw new Error('I showed no image')`,
  ],
  [
    'frame file image',
    `const d = document.querySelector('.msg.open iframe').contentDocument, i = d.createElement('img'); i.id = 'local'; i.src = document.querySelector('link[rel=icon]').href; d.body.append(i)`,
  ],
  // sleep: quiet doesn't see the frame navigate, and 'frame no file' must look once a navigation would be done
  [
    'frame file link',
    `sleep:const d = document.querySelector('.msg.open iframe').contentDocument; if (d.getElementById('local').naturalWidth) throw new Error('a mail showed a local file'); const a = d.createElement('a'); a.href = location.href; a.target = '_self'; d.body.append(a); a.click()`,
    undefined,
    500,
  ],
  [
    'frame no file',
    `let u = ''; try { u = document.querySelector('.msg.open iframe').contentDocument?.URL ?? ''; } catch {} if (u.startsWith('file:')) throw new Error('a mail moved its frame to ' + u); __key('Escape')`,
    '.row',
    300,
  ],
  // opened again they are off again; "always from" a domain keeps them on, and settings can remove it
  [
    'images again',
    `[...document.querySelectorAll('.row')].find((r) => r.textContent.includes('keyboard tricks')).click()`,
    '[data-imgfrom="weeklybyte.example"]',
    500,
  ],
  ['images always', `__click('[data-imgfrom="weeklybyte.example"]')`, undefined, 300],
  [
    'images always kept',
    `if (document.querySelector('.imgbar')) throw new Error('bar after always'); if (!JSON.parse(localStorage.getItem('dude:settings')).imagesFrom?.includes('weeklybyte.example')) throw new Error('always not kept'); __key(',', { ctrlKey: true })`,
    '[data-rmimages="weeklybyte.example"]',
    300,
  ],
  ['images remove', `__click('[data-rmimages="weeklybyte.example"]')`, undefined, 200],
  [
    'images removed',
    `if (document.querySelector('[data-rmimages]') || JSON.parse(localStorage.getItem('dude:settings')).imagesFrom.length) throw new Error('not removed'); __key('Escape')`,
    '.row',
    300,
  ],
  // only a plain From counts for "always from": a@evil@weeklybyte.example is not from weeklybyte.example, nor is
  // a From that desktop marks odd (two From lines, a list, a comment, a route); http images never load, so no bar
  ['images odd list', `if (__S.screen === 'thread') __key('Escape')`, '.row', 300],
  [
    'images odd',
    `window.__thr = __demo.thread; __demo.thread = async (t) => { const l = await __thr(t), m = l.find((x) => x.html?.includes('weeklybyte')); return m ? [{ ...m, messageId: '<w@x>' }, { ...m, id: m.id + '.o', messageId: '<o@x>', date: m.date + 1, from: { name: 'Odd', address: 'evil@attacker.example@weeklybyte.example' } }, { ...m, id: m.id + '.f', messageId: '<f@x>', date: m.date + 2, from: { name: 'Bob', address: 'bob@weeklybyte.example' }, oddFrom: true }, { ...m, id: m.id + '.h', messageId: '<h@x>', date: m.date + 3, html: '<p>old news.</p><img src="http://weeklybyte.example/p.gif">' }, { ...m, id: m.id + '.t', messageId: '<w@x>', date: m.date + 4 }, { ...m, id: m.id + '.d', uid: 98, folder: 'drafts', draft: true, messageId: '<d98@x>', date: m.date + 5, html: null, text: 'a draft.' }] : l; }; [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('keyboard tricks')).click()`,
    '[data-m="1"]',
    600,
  ],
  ['images odd all', `__key('O')`, '[data-m="0"] .imgbar', 300],
  // I on a draft shows the last real mail, as Load Images does; not another mail with its Message-ID
  ['images odd draft', `__key('ArrowDown')`, '.msg.draftrow.focus', 300],
  ['images odd i', `__key('i')`, undefined, 300],
  [
    'images odd twin',
    `if (document.querySelector('[data-m="4"] .imgbar')) throw new Error('I on a draft showed no mail'); if (!document.querySelector('[data-m="0"] .imgbar')) throw new Error('showing a mail showed another with its Message-ID')`,
  ],
  [
    'images odd always',
    `for (const i of [1, 2]) { const o = document.querySelector('[data-m="' + i + '"]'); if (!o.querySelector('.imgbar') || o.querySelector('[data-imgfrom]')) throw new Error('always offered for an odd From: ' + i); } const h = document.querySelector('[data-m="3"]'); if (!h?.matches('.open')) throw new Error('http mail not open'); if (h.querySelector('.imgbar')) throw new Error('a bar for http images, which never load'); __click('[data-m="0"] [data-imgfrom="weeklybyte.example"]')`,
    undefined,
    300,
  ],
  [
    'images odd kept off',
    `if (document.querySelector('[data-m="0"] .imgbar')) throw new Error('always did not show the mail'); if (!document.querySelector('[data-m="1"] .imgbar')) throw new Error('a@evil@weeklybyte.example counted as weeklybyte.example'); if (!document.querySelector('[data-m="2"] .imgbar')) throw new Error('an odd From counted as weeklybyte.example'); __key(',', { ctrlKey: true })`,
    '[data-rmimages="weeklybyte.example"]',
    300,
  ],
  [
    'images odd done',
    `__click('[data-rmimages="weeklybyte.example"]'); __demo.thread = __thr; __key('Escape')`,
    undefined,
    300,
  ],
  ['images odd out', `__key('Escape')`, '.row', 300],
  // remote images written any way a mail can (a second srcset candidate, image-set(), an SVG image, a poster, a base
  // address, a > in a quoted value before it, a link's own style, CSS in <!-- -->) get the bar, so Load Images (I) can
  // show them; a mail with links only gets none
  [
    'images kinds',
    `window.__thr = __demo.thread; const kinds = ['<img srcset="data:image/gif;base64,R0 1x, https://weeklybyte.example/p.gif 2x">', '<div style="background:image-set(\\'https://weeklybyte.example/p.gif\\' 1x)">x</div>', '<svg><image href="https://weeklybyte.example/p.gif"/></svg>', '<video poster="https://weeklybyte.example/p.gif"></video>', '<base href="https://weeklybyte.example/"><img src="p.gif">', '<p>hi</p><img alt="a > b" src="https://weeklybyte.example/p.gif">', '<img title="->" src="https://weeklybyte.example/p.gif">', '<a href="https://weeklybyte.example/" style="background:url(https://weeklybyte.example/bg.png)">go</a>', '<style><!-- td > p {color:red} .h{background:url(https://weeklybyte.example/bg.png)} --></style><p>x</p>', '<p>see <a href="https://weeklybyte.example/">https://weeklybyte.example/</a> or go to https://weeklybyte.example/x now.</p>']; __demo.thread = async (t) => { const l = await __thr(t), m = l.find((x) => x.html?.includes('weeklybyte')); return m ? kinds.map((html, i) => ({ ...m, id: m.id + '.k' + i, messageId: '<k' + i + '@x>', date: m.date + i, html })) : l; }; [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('keyboard tricks')).click()`,
    '[data-m="9"]',
    600,
  ],
  ['images kinds all', `__key('O')`, '.msg.open[data-m="9"]', 300],
  [
    'images kinds bar',
    `const no = [0, 1, 2, 3, 4, 5, 6, 7, 8].filter((i) => !document.querySelector('[data-m="' + i + '"] .imgbar')), links = !!document.querySelector('[data-m="9"] .imgbar'); __demo.thread = __thr; __key('Escape'); if (no.length) throw new Error('no bar: ' + no); if (links) throw new Error('a bar for links')`,
    '.row',
    300,
  ],
  // a free-mail domain is millions of senders: "always" names only the sender there, in the bar and in the palette
  [
    'images freemail',
    `window.__thr = __demo.thread; __demo.thread = async (t) => { const l = await __thr(t), m = l.find((x) => x.html?.includes('weeklybyte')); return m ? [{ ...m, from: { name: 'Ann', address: 'ann@gmail.com' } }] : l; }; [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('keyboard tricks')).click()`,
    '[data-imgfrom="ann@gmail.com"]',
    600,
  ],
  [
    'images freemail bar',
    `if (document.querySelector('[data-imgfrom="gmail.com"]')) throw new Error('always from gmail.com offered'); __key('k', { ctrlKey: true })`,
    '.cmd input',
    200,
  ],
  ['images freemail palette', `__type('.cmd input', 'always load images')`, '.cmd li', 200],
  [
    'images freemail sender',
    `const t = [...document.querySelectorAll('.cmd li')].map((l) => l.textContent); if (!t.some((x) => x.includes('from Sender')) || t.some((x) => x.includes('from Domain'))) throw new Error('palette: ' + t); __key('Escape')`,
    undefined,
    200,
  ],
  ['images freemail out', `__demo.thread = __thr; __key('Escape')`, '.row', 300],
  // Microsoft's and Yahoo's other free-mail domains too
  [
    'images freemail more',
    `window.__thr = __demo.thread; const ds = ['msn.com', 'windowslive.com', 'ymail.com', 'rocketmail.com']; __demo.thread = async (t) => { const l = await __thr(t), m = l.find((x) => x.html?.includes('weeklybyte')); return m ? ds.map((d, i) => ({ ...m, id: m.id + '.f' + i, messageId: '<f' + i + '@x>', date: m.date + i, from: { name: 'Ann', address: 'ann@' + d } })) : l; }; [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('keyboard tricks')).click()`,
    '[data-m="3"]',
    600,
  ],
  ['images freemail more all', `__key('O')`, '.msg.open[data-m="0"] .imgbar', 300],
  [
    'images freemail more bar',
    `const ds = ['msn.com', 'windowslive.com', 'ymail.com', 'rocketmail.com'], dom = ds.filter((d) => document.querySelector('[data-imgfrom="' + d + '"]')), who = ds.filter((d) => !document.querySelector('[data-imgfrom="ann@' + d + '"]')); __demo.thread = __thr; __key('Escape'); if (dom.length || who.length) throw new Error('domains offered: ' + dom + '; senders not: ' + who)`,
    '.row',
    300,
  ],
  // a plain-text mail's links: Outlook's text<https://…> and a quoted address link without the > or the quote (a new
  // Message-ID: an open thread redraws only for a mail it didn't have)
  [
    'text links',
    `window.__thr = __demo.thread; __demo.thread = async (t) => { const l = await __thr(t), m = l.find((x) => x.html?.includes('weeklybyte')); return m ? [{ ...m, id: m.id + '.t', messageId: '<t@x>', html: undefined, text: 'Join the meeting<https://zoom.us/j/123?pwd=abc> or see "https://x.example/a". Link:https://x.example/b [https://x.example/c]' }] : l; }; [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('keyboard tricks')).click()`,
    '.msg.open pre a',
    600,
  ],
  [
    'text links href',
    `const h = [...document.querySelectorAll('.msg.open pre a')].map((a) => a.getAttribute('href')).join(' '); __demo.thread = __thr; __key('Escape'); if (h !== 'https://zoom.us/j/123?pwd=abc https://x.example/a https://x.example/b https://x.example/c') throw new Error(h)`,
    '.row',
    300,
  ],
  // an odd From shows each address in it as a pill, and says odd from. unless all it shows is the header's own address
  [
    'odd from',
    `window.__thr = __demo.thread; __demo.thread = async (t) => { const l = await __thr(t), m = l.find((x) => x.html?.includes('weeklybyte')); return m ? [{ ...m, from: { name: 'Bob', address: 'bob@weeklybyte.example' }, oddFrom: true, froms: ['bob@weeklybyte.example', 'evil@attacker.example'] }, { ...m, id: m.id + '.p', messageId: '<p@x>', date: m.date + 1, from: { name: 'Bob', address: 'bob@x.com' }, oddFrom: true, froms: ['bob@xn--x-.com'] }, { ...m, id: m.id + '.e', messageId: '<e@x>', date: m.date + 2, from: { name: 'Bob <bob@x.com>', address: '' }, oddFrom: true, froms: ['bob@x.com'] }, { ...m, id: m.id + '.s', messageId: '<s@x>', date: m.date + 3, from: { name: 'Bob', address: 'bob@x.com' }, oddFrom: true, froms: ['bob@x.com'] }, { ...m, id: m.id + '.n', messageId: '<n@x>', date: m.date + 4, from: { name: '', address: 'bob0@x.com' }, oddFrom: true, froms: [...Array(12)].map((_, i) => 'bob' + i + '@x.com') }] : l; }; [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('keyboard tricks')).click()`,
    '[data-m="4"]',
    600,
  ],
  ['odd from all', `__key('O')`, '.msg.open[data-m="0"] .froms', 300],
  [
    'odd from pills',
    `const n = document.querySelector('[data-m="4"] .froms'), more = [n?.querySelectorAll('.pill').length, n?.textContent.endsWith('+2 more.')]; const t = [0, 1, 2, 3].map((i) => { const f = document.querySelector('[data-m="' + i + '"] .froms'); return f ? [f.textContent, [...f.querySelectorAll('.pill')].map((x) => x.textContent).join()] : null; }); __demo.thread = __thr; __key('Escape'); if (t[0]?.[1] !== 'bob@weeklybyte.example,evil@attacker.example' || !t[0][0].startsWith('odd from.') || t[1]?.[1] !== 'bob@xn--x-.com' || !t[1][0].startsWith('odd from.') || t[2]?.[1] !== 'bob@x.com' || !t[2][0].startsWith('odd from.') || t[3]?.[1] !== 'bob@x.com' || t[3][0].includes('odd from') || more.join() !== '10,true') throw new Error(JSON.stringify([t, more]))`,
    '.row',
    300,
  ],
  // a reply shows the mail it answers under the writing box, folded like quoted text in a message
  // the dots under a message say what a click does, and whether the quote shows
  ['dots list', `__key('1'); __key('g'); __key('i')`, '.row', 400],
  [
    'dots thread',
    `[...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Poster layout')).click()`,
    '.msg.open .dots[data-q]',
    600,
  ],
  [
    'dots say',
    `const d = () => document.querySelector('.msg.open .dots[data-q]'), was = d().title + ' ' + d().getAttribute('aria-expanded'); d().click(); const now = [d().title, d().getAttribute('aria-label'), d().getAttribute('aria-expanded')].join(' '); d().click(); if (was !== 'Show Quoted Text false' || now !== 'Hide Quoted Text Hide Quoted Text true') throw new Error(was + ' / ' + now); __key('Escape')`,
    '.row',
    300,
  ],
  ['quote list', `__key('1'); __key('g'); __key('i')`, '.row .cnt', 400],
  ['quote thread', `document.querySelector('.row .cnt').closest('.row').click()`, '.msg.mrow[data-m="0"]', 600],
  ['quote older', `__click('.msg.mrow[data-m="0"]')`, '.msg.open[data-m="0"]', 300],
  ['quote older reply', `__click('.msg.open[data-m="0"] [data-a="reply"]')`, '.composer .dots', 300],
  // a reply's quote starts folded; Tab from the message box opens it and goes in, Shift Tab comes back
  ['quote tab', `document.querySelector('[data-c="text"]').focus(); __key('Tab')`, '[data-c="quote"].cm-content', 200],
  [
    'quote focused',
    `if (document.activeElement?.dataset.c !== 'quote') throw new Error('Tab did not focus the quote'); __key('Tab', { shiftKey: true })`,
    undefined,
    100,
  ],
  ['quote shift tab', `if (document.activeElement?.dataset.c !== 'text') throw new Error('Shift Tab did not go back')`],
  // lists: Tab indents a list line and stays in the box; Ctrl Tab moves fields instead
  [
    'list tab',
    `__type('[data-c="text"]', '- a'); const e = document.querySelector('[data-c="text"]'); __ed(e).view.dispatch({ selection: { anchor: 3 } }); __key('Enter'); __key('Tab')`,
    undefined,
    100,
  ],
  [
    'list tab indented',
    `if (__val('[data-c="text"]') !== '- a\\n    - ' || document.activeElement?.dataset.c !== 'text') throw new Error('Tab on a list: ' + JSON.stringify(__val('[data-c="text"]'))); __key('Tab', { shiftKey: true })`,
    undefined,
    100,
  ],
  [
    'list shift tab',
    `if (__val('[data-c="text"]') !== '- a\\n- ' || document.activeElement?.dataset.c !== 'text') throw new Error('Shift Tab on a list: ' + JSON.stringify(__val('[data-c="text"]'))); __key('Tab', { ctrlKey: true })`,
    undefined,
    200,
  ],
  [
    'ctrl tab to quote',
    `if (document.activeElement?.dataset.c !== 'quote') throw new Error('Ctrl Tab did not focus the quote'); __key('Tab', { ctrlKey: true, shiftKey: true })`,
    undefined,
    100,
  ],
  [
    'ctrl shift tab back',
    `if (document.activeElement?.dataset.c !== 'text') throw new Error('Ctrl Shift Tab did not go back'); __type('[data-c="text"]', '')`,
  ],
  [
    'quote is older',
    `const b = document.querySelector('.msg.open[data-m="0"] .body').textContent.trim().slice(0, 20); if (!b || !__val('[data-c="quote"]').includes(b)) throw new Error('reply quotes the wrong mail')`,
  ],
  [
    'quote looks quoted',
    `if (!document.querySelector('.cquote .cm-q')) throw new Error('reply quote has no quoted line')`,
  ],
  [
    'quote seamless',
    `const q = getComputedStyle(document.querySelector('[data-c="quote"]')), t = getComputedStyle(document.querySelector('[data-c="text"]')); for (const k of ['fontSize', 'fontFamily', 'lineHeight']) if (q[k] !== t[k]) throw new Error('quote ' + k + ' differs'); if (q.borderTopWidth !== '0px' || q.backgroundColor !== 'rgba(0, 0, 0, 0)' || q.boxShadow !== 'none') throw new Error('quote has a box'); const ql = document.querySelector('[data-c="quote"] .cm-line:not(.cm-q)'), ml = document.querySelector('[data-c="text"] .cm-line'); if (!ql || !ml) throw new Error('no line to compare'); if (getComputedStyle(ql).paddingLeft !== getComputedStyle(ml).paddingLeft) throw new Error('quote lines are indented ' + getComputedStyle(ql).paddingLeft + ' vs ' + getComputedStyle(ml).paddingLeft)`,
  ],
  ['quote fold', `__click('.composer .dots')`, undefined, 200],
  ['quote folded', `if (document.querySelector('[data-c="quote"]')) throw new Error('quote not folded')`],
  ['quote discard', `__click('[data-a="discard"]')`, undefined, 300],
  // your own > lines stay in view in the sent copy; only the reply's quote is the folded part
  ['mine reply', `__click('.msg.open[data-m="0"] [data-a="reply"]')`, '[data-c="text"]', 300],
  ['mine write', `__type('[data-c="text"]', 'see below\\n> mine')`],
  ['mine send', `__key('Enter', { ctrlKey: true })`, undefined, 300],
  [
    'mine shown',
    `const b = [...document.querySelectorAll('.msg.open .body')].pop(), s = b?.querySelector('iframe')?.srcdoc ?? ''; const d = new DOMParser().parseFromString(s, 'text/html'), bq = [...d.querySelectorAll('blockquote')].find((x) => x.textContent.includes('mine')), gq = d.querySelector('.gmail_quote'); if (!bq) throw new Error('own quote lost'); if (bq.closest('.gmail_quote, [type=cite]')) throw new Error('own quote under the fold'); if (!gq?.textContent.includes('wrote:')) throw new Error('reply quote not marked for the fold'); return __until(() => window.__lastSent?.text.startsWith('see below'), 5000)`,
  ],
  // AL3: a reply's own part and its quote go under Gmail's clip together, not each on its own
  ['clip reply', `document.activeElement?.blur(); __key('r')`, '[data-c="text"]', 300],
  ['clip quote', `__click('.composer .dots')`, '[data-c="quote"]', 200],
  [
    'clip send',
    `const js = '\`\`\`js\\n' + 'const a = "ä"; // x\\n'.repeat(400) + '\`\`\`'; __type('[data-c="text"]', js); __type('[data-c="quote"]', 'On x wrote:\\n' + js.replace(/^/gm, '> ')); const set = localStorage.getItem('dude:settings'); localStorage.setItem('dude:settings', JSON.stringify({ ...JSON.parse(set), undoSeconds: 0 })); const was = window.__lastSent; __run('send'); localStorage.setItem('dude:settings', set); return __until(() => window.__lastSent !== was, 3000).then(() => { const h = window.__lastSent.html, n = new TextEncoder().encode(h).length; if (n > 60000 || !h.includes('gmail_quote')) throw new Error(n + ' bytes'); })`,
  ],
  // a forward starts with the quote open, in a box you can edit
  ['forward list', `__key('Escape')`, '.row', 300],
  [
    'forward open',
    `[...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Photos from the hike')).click()`,
    '.msg',
    500,
  ],
  ['forward quote', `__key('f')`, '[data-c="quote"]', 300],
  [
    'forward is forward',
    `if (!/Forwarded message/.test(__val('[data-c="quote"]'))) throw new Error('forward shows no quote')`,
  ],
  ['forward edit', `__type('[data-c="quote"]', 'only this part.')`],
  ['forward text', `__type('[data-c="text"]', 'one short line.')`, undefined, 100],
  [
    'forward one piece',
    `const t = document.querySelector('[data-c="text"]').getBoundingClientRect(), q = document.querySelector('[data-c="quote"]').getBoundingClientRect(), d = document.querySelector('.composer .dots').getBoundingClientRect(); if (t.height > 60) throw new Error('message box ' + t.height + 'px for one line'); if (q.top - t.bottom > d.height + 12) throw new Error('gap ' + (q.top - t.bottom) + 'px between message and quote'); if (q.height > 44) throw new Error('short quote box ' + q.height + 'px')`,
  ],
  ['forward fold', `__click('.composer .dots')`, undefined, 100],
  ['forward reopen', `__click('.composer .dots')`, '[data-c="quote"]', 100],
  ['forward edit kept', `if (__val('[data-c="quote"]') !== 'only this part.') throw new Error('fold lost the edit')`],
  [
    'forward file listed',
    `if (!document.querySelector('.cfile')?.textContent.includes('ridge.jpg') || document.querySelectorAll('.cfile').length !== 3) throw new Error('forward carries not all files')`,
  ],
  [
    'forward file loaded',
    `if (/…/.test(document.querySelector('.cfiles').textContent)) throw new Error('file still loading')`,
  ],
  ['forward file remove', `__click('[data-rmfile="0"]')`, undefined, 100],
  [
    'forward file gone',
    `if (document.querySelectorAll('.cfile').length !== 2 || document.querySelector('.cfiles').textContent.includes('ridge.jpg')) throw new Error('✕ did not remove the file')`,
  ],
  ['forward to', `__type('[data-c="to"]', 'a@b.c')`],
  ['forward send', `__key('Enter', { ctrlKey: true })`, undefined, 300],
  // the copy that shows in the thread is the whole mail that went out, quote and all
  [
    'forward shown',
    `const b = [...document.querySelectorAll('.msg.open .body')].pop(), s = b?.querySelector('iframe')?.srcdoc ?? b?.textContent ?? ''; if (!s.includes('one short line.') || !s.includes('only this part.')) throw new Error('thread copy lost the forward'); return __until(() => window.__lastSent?.text.startsWith('one short line.'), 5000)`,
  ],
  ['forward sent list', `__key('Escape'); __key('g'); __key('t')`, '.row', 500],
  [
    'forward sent body',
    `const r = [...document.querySelectorAll('.row')].find((x) => x.textContent.includes('Fwd: Photos')); if (!r) throw new Error('forward not in Sent'); if (!r.textContent.includes('only this part.')) throw new Error('edit not sent: ' + r.textContent.slice(0, 80))`,
  ],
  // ---------- chapter: commands
  START('commands', true),
  // what the chapters before leave for these steps: the invitation in a new folder Keepers, a reply sent in Re: Poster
  // layout (two mails in it, for 'cmd reply again'), Lunch with Jun renamed Lunch with Jun. (for 'cmd board lunch')
  [
    'commands pick',
    `__key('j'); while (document.querySelector('.row.sel .cnt')) __key('j'); if (!document.querySelector('.row.sel').textContent.includes('Invitation: Research seminar')) throw new Error('picked ' + document.querySelector('.row.sel').textContent.slice(0, 60))`,
    '.row.sel',
  ],
  [
    'commands keepers made',
    `__key('v'); __type('.cmd input', 'Keepers'); return __until(() => document.querySelector('.cmd li')?.textContent.includes('New Folder: Keepers')).then(() => __key('Enter'))`,
    undefined,
    300,
  ],
  [
    'commands poster reply',
    `[...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Re: Poster layout')).click(); return __until(() => !!document.querySelector('.msg')).then(() => { __key('r'); return __until(() => !!document.querySelector('[data-c="text"]')); }).then(() => { __type('[data-c="text"]', 'Thursday works.'); ${SEND_NOW}; }).then(() => { document.activeElement?.blur(); __key('Escape'); })`,
    '.row',
    300,
  ],
  [
    'commands lunch renamed',
    `__key('2'); return __until(() => [...document.querySelectorAll('.cal-ev')].some((c) => c.textContent.includes('Lunch with Jun'))).then(() => { [...document.querySelectorAll('.cal-ev')].find((c) => c.textContent.includes('Lunch with Jun')).click(); return __until(() => __val('[data-e="notes"]') === 'Bring the receipts.'); }).then(() => { __type('[data-e="title"]', 'Lunch with Jun.'); __key('Enter', { ctrlKey: true }); return __until(() => [...document.querySelectorAll('.cal-ev')].some((c) => c.textContent.includes('Lunch with Jun.'))); }).then(() => __key('1'))`,
    '.row',
    400,
  ],
  // every command has a stable id; inputs are well formed and each says what it is, unlike its others (item 7); a
  // command that creates takes inputs and no target. Edit Series' repeat keeps the rule when left out
  [
    'commands registry',
    `const l = __commands(), ids = l.map((c) => c.id), bad = l.filter((c, i) => ids.indexOf(c.id) !== i || !/^[a-z]+(-[a-z0-9]+)*$/.test(c.id) || c.err || (c.creates && !c.inputs) || (c.creates && c.target) || new Set(c.descs).size !== c.descs.length); if (bad.length) throw new Error('bad: ' + bad.map((c) => c.id + ' ' + (c.err || c.descs.join(' | '))).join(', ')); if (l.length < 103) throw new Error(l.length + ' commands'); const es = l.find((c) => c.id === 'edit-series').descs.at(-1); if (/one event/.test(es)) throw new Error('edit-series repeat: ' + es)`,
    undefined,
    0,
  ],
  // Q23: each key a screen takes (the mail's, the week's, the board's, the composer's chords) is in the keys sheet, so
  // in a tooltip and the palette too: none known only to the code. These work and are not shown, as the sheet says
  [
    'keys shown',
    `const shown = new Set(__keys().map((r) => r.k)), t = __keyTables(), named = { ArrowLeft: '←', ArrowRight: '→', ArrowDown: '↓', ArrowUp: '↑', Escape: 'Esc', ' ': 'Space' }, also = ['=', 'B', 'T'], as = (k) => __chord(named[k] ? [named[k]] : /^[A-Z]$/.test(k) ? ['Shift', k] : [k.length === 1 ? k.toUpperCase() : k]), out = [...new Set([...t.mail, ...t.calendar, ...t.board, ...t.notes])].filter((k) => !also.includes(k) && !(k === 'g' ? [...shown].some((c) => c.startsWith('G+')) : shown.has(as(k)))).concat(t.composer.map((k) => __chord([t.mod, 'Shift', k.toUpperCase()])).filter((c) => !shown.has(c))); if (out.length) throw new Error('not shown: ' + out.join(' '))`,
    undefined,
    0,
  ],
  ['commands unknown', `return __fails('nope', {}, 'no command “nope”.')`, undefined, 0],
  // a command with no inputs runs only from its key or the palette: a plan step never runs it on the selection
  // item 7: Edit Series' repeat says it keeps the rule, and no two descriptions of a todo input are the same
  [
    'commands no inputs',
    `const l = __commands(), want = 'a new rule for the series; leave out to keep its rule', d = l.find((c) => c.id === 'edit-series').descs, t = l.find((c) => c.id === 'edit-todo').descs; if (!d.includes(want)) throw new Error('edit-series descs: ' + d.join(' | ')); if (new Set(t).size !== t.length) throw new Error('edit-todo descs: ' + t.join(' | ')); return __fails('refresh', {}, 'no direct run for “refresh”.')`,
    undefined,
    0,
  ],
  // mail commands with inputs act on the mail named, never on the selection: __t is a row that isn't selected
  ['cmd inbox', `__key('g'); __key('i')`, '.row', 400],
  [
    'cmd star',
    `const sel = document.querySelector('.row.sel').textContent; window.__t = __S.threads.find((t) => !t.list && !t.starred && !t.unread && !/Invitation|Poster/.test(t.subject) && !sel.includes(t.subject)); return __run('star', { target: __t.id, starred: true })`,
    undefined,
    0,
  ],
  [
    'cmd read',
    `if (!__t.starred) throw new Error('not starred'); return __run('mark-read', { target: __t.id, read: false })`,
    undefined,
    0,
  ],
  [
    'cmd done trash spam',
    `const [a, b, c] = __S.threads.filter((t) => t.id !== __t.id && !/Invitation|Poster/.test(t.subject)); window.__gone = [a.id, b.id, c.id]; return Promise.all([__run('mark-done', { target: a.id }), __run('trash', { target: b.id }), __run('mark-spam', { target: c.id })])`,
    undefined,
    300,
  ],
  [
    'cmd not done',
    `if (__S.threads.some((t) => __gone.includes(t.id))) throw new Error('not gone'); return __run('mark-not-done', { target: __t.id })`,
    undefined,
    300,
  ],
  [
    'cmd not here',
    `if (!__toast().startsWith('back in inbox.')) throw new Error('toast: ' + __toast()); if (!__t.unread) throw new Error('not unread'); const n = document.querySelectorAll('.row').length; return __fails('trash', { target: 'nope' }, 'no such mail here.').then(() => __fails('trash', { target: 'cl' }, 'no such mail here.')).then(() => { if (document.querySelectorAll('.row').length !== n) throw new Error('the selection went'); })`,
    undefined,
    0,
  ],
  // item 1: a mail action the server refuses fails the step in its toast's words, and the list comes back
  [
    'cmd act fails',
    `const D = __demo, a = D.act, x = __S.threads.find((t) => t.id !== __t.id && !/Invitation|Poster/.test(t.subject)); D.act = async () => { throw new Error('boom'); }; return __fails('mark-done', { target: x.id }, 'no work: boom').then(() => __fails('move', { target: x.id, folder: 'projects' }, 'no work: boom')).finally(() => { D.act = a; }).then(() => __until(() => !__S.loading && __S.threads.some((t) => t.id === x.id), 3000))`,
    undefined,
    300,
  ],
  // item 2: a plan step's done or remind on a mail neither open nor picked leaves the picks and the open conversation
  // as they are (Z puts the mails back)
  [
    'cmd quiet act',
    `document.activeElement?.blur(); __press('select-conversation'); window.__p = [...__S.picked]; const [b, c] = __S.threads.filter((t) => !__p.includes(t.id) && t.id !== __t.id && !/Invitation|Poster/.test(t.subject)); if (__p.length !== 1 || !c) throw new Error('picks ' + __p); window.__bc = [b.id, c.id]; return __run('mark-done', { target: b.id }).then(() => __run('remind-me', { target: c.id, at: __day(1) + 'T08:00' })).then(() => { if ([...__S.picked].join() !== __p.join()) throw new Error('picks now: ' + [...__S.picked]); })`,
    undefined,
    300,
  ],
  [
    'cmd quiet act back',
    `__key('z'); __key('z'); __key('Escape'); return __until(() => !__S.picked.size && __bc.every((id) => __S.threads.some((t) => t.id === id)), 3000)`,
  ],
  // AP4: a pick gone from the list since (done on the phone, then a refresh) is no pick: E acts on the row at the cursor
  [
    'stale pick',
    `document.activeElement?.blur(); __press('select-conversation'); window.__pk = [...__S.picked]; if (__pk.length !== 1) throw new Error('picks ' + __pk); __key('j'); window.__l2 = __B.list; __B.list = async (w) => (await __l2.call(__B, w)).filter((t) => t.id !== __pk[0]); window.__rows = () => document.querySelectorAll('.row').length; const n0 = __rows(); __press('refresh'); return __until(() => !__S.loading && __rows() === n0 - 1, 3000).then(() => { const n = __rows(); __key('e'); return __until(() => __rows() === n - 1, 2000).catch(() => { throw new Error('E did nothing: picks ' + [...__S.picked]); }); })`,
    undefined,
    300,
  ],
  [
    'stale pick back',
    `__key('z'); __B.list = __l2; __key('Escape'); __press('refresh'); return __until(() => !__S.loading && __S.threads.some((t) => t.id === __pk[0]) && !__S.picked.size, 3000)`,
  ],
  // AP10: rows go from under the palette's pick while it's open (a refresh empties the list): the last row is
  // highlighted and named to a screen reader, and Enter runs that one
  [
    'palette pick gone',
    `document.activeElement?.blur(); __key('Escape'); __key('k', { ctrlKey: true }); __key('ArrowUp'); const n = document.querySelectorAll('.cmd li').length; window.__l3 = __B.list; __B.list = async () => []; __press('refresh'); return __until(() => !__S.loading && document.querySelectorAll('.cmd li').length < n, 3000).then(() => { const on = document.querySelectorAll('.cmd li.on'), i = document.querySelector('.cmd input'), last = [...document.querySelectorAll('.cmd li')].at(-1), got = on.length + ' on, aria ' + i.getAttribute('aria-activedescendant') + ', last ' + last?.id; __B.list = __l3; __key('Escape'); __press('refresh'); return __until(() => !__S.loading && !!document.querySelector('.row'), 3000).then(() => { if (got !== '1 on, aria ' + last.id + ', last ' + last.id || on[0] !== last) throw new Error(got); }); })`,
  ],
  [
    'cmd quiet open',
    `[...document.querySelectorAll('.row')].find((r) => !r.textContent.includes(__t.subject) && !/Invitation|Poster/.test(r.textContent)).click()`,
    '.msg',
    500,
  ],
  [
    'cmd quiet thread',
    `const d = __S.open, e = __S.threads.find((t) => t.id !== d.id && t.id !== __t.id && !/Invitation|Poster/.test(t.subject)); window.__e = e.id; return __run('mark-done', { target: e.id }).then(() => { if (__S.screen !== 'thread' || __S.open?.id !== d.id) throw new Error('closed: ' + __S.screen); })`,
    undefined,
    300,
  ],
  [
    'cmd quiet thread back',
    `__key('Escape'); __key('z'); return __until(() => __S.screen === 'list' && __S.threads.some((t) => t.id === __e), 3000)`,
  ],
  [
    'cmd remind',
    `return __fails('remind-me', { target: __t.id, at: '2020-01-01' }, 'time gone. pick later.').then(() => __run('remind-me', { target: __t.id, at: __day(1) + 'T08:00' }))`,
    undefined,
    300,
  ],
  [
    'cmd unremind',
    `if (!__toast().startsWith('remind')) throw new Error('toast: ' + __toast()); if ([...document.querySelectorAll('.row')].some((r) => r.textContent.includes(__t.subject))) throw new Error('not reminded'); __run('remove-reminder', { target: __t.id })`,
    undefined,
    300,
  ],
  [
    'cmd move',
    `if (__toast() !== 'remind gone.') throw new Error('toast: ' + __toast()); if (![...document.querySelectorAll('.row')].some((r) => r.textContent.includes(__t.subject))) throw new Error('not back'); return __fails('move', { target: __t.id, folder: 'Nope' }, 'no folder “Nope”.').then(() => __fails('label', { target: __t.id, label: 'Nope' }, 'label only on gmail.')).then(() => __run('move', { target: __t.id, folder: 'projects' }))`,
    undefined,
    300,
  ],
  // the invitation is in Keepers: move row put it there
  [
    'cmd keepers',
    `if (!__toast().startsWith('moved to Projects.')) throw new Error('toast: ' + __toast()); if (__S.threads.some((t) => t.id === __t.id)) throw new Error('not moved'); return __cmd('Go to Keepers')`,
    '.row',
    400,
  ],
  [
    'cmd invite',
    `[...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Invitation: Research seminar')).click()`,
    '.msg',
    500,
  ],
  // → in the day beside an invitation reaches the day's events, not the invitation's own block
  [
    'cmd invite pane',
    `if (!document.querySelector('.pane [data-ev="inv"]')) throw new Error('no invitation block'); __key('ArrowRight'); for (let i = 0; i < 9; i++) { if (document.activeElement?.dataset.ev === 'inv') throw new Error('→ reached the invitation'); __key('ArrowDown'); } document.activeElement.blur()`,
  ],
  // - and + move that day with the pane set to the sender, so their rows show too
  [
    'cmd invite day row',
    `window.__pane0 = __S.pane; if (__S.pane === 'calendar') __key('0'); window.__d = document.querySelector('.cal-h .d')?.textContent; return __cmd('Next Day')`,
  ],
  [
    'cmd invite day moved',
    `if (!__d || document.querySelector('.cal-h .d')?.textContent === __d) throw new Error('Next Day did not move the day'); return __cmd('Previous Day').then(() => { if (__S.pane !== __pane0) __key('0'); })`,
  ],
  [
    'cmd rsvp',
    `const D = __demo, r = D.rsvp; D.rsvp = async () => { throw new Error('boom'); }; return __fails('rsvp-yes', { target: 'nope' }, 'no such message here.').then(() => __fails('rsvp-yes', { target: __S.msgs.find((m) => m.invite).id }, 'rsvp fail: boom')).finally(() => { D.rsvp = r; }).then(() => __run('rsvp-maybe', { target: __S.msgs.find((m) => m.invite).id }))`,
    undefined,
    300,
  ],
  [
    'cmd files',
    `if (!__toast().startsWith('maybe.')) throw new Error('toast: ' + __toast()); __key('Escape')`,
    '.row',
    300,
  ],
  // a cancelled invitation refuses a plan step's answer in the words its button says (another uid: the copy read
  // before shows first, and the server's then replaces it)
  [
    'cmd rsvp cancelled',
    `const D = __demo; window.__was = { thread: D.thread }; D.thread = async (t, o) => (await __was.thread.call(D, t, o)).map((m) => (m.invite ? { ...m, uid: m.uid + 1e6, invite: { ...m.invite, cancelled: true } } : m)); [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Invitation: Research seminar')).click(); return __until(() => __S.msgs.some((m) => m.invite?.cancelled), 2000).then(() => __fails('rsvp-yes', { target: __S.msgs.find((m) => m.invite).id }, 'event cancelled. nothing to rsvp.')).finally(() => { D.thread = __was.thread; })`,
  ],
  ['cmd rsvp cancelled out', `__key('Escape')`, '.row', 300],
  ['cmd files inbox', `__key('g'); __key('i')`, '.row', 400],
  // a file card opens on Enter, as a button does: not a reply to all
  [
    'cmd file key open',
    `[...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Photos from the hike')).click()`,
    '.att',
    500,
  ],
  [
    'cmd file key',
    `document.querySelector('.att').focus(); __key('Enter'); if (__S.composer || __toast() !== 'demo. no real file.') throw new Error('Enter on the file: ' + (__S.composer ? 'a reply' : __toast())); document.activeElement.blur(); __key('Escape')`,
    '.row',
    300,
  ],
  // a conversation opened again shows first as it was read, then where the server has its mail now: a mail done since
  // (E while it was being read ahead, or done on the phone) opens its file from Done, by its Message-ID too (a real
  // file: the demo has none). The file is on its first mail: replies sent from here earlier come after it
  [
    'moved file read',
    `const D = __demo; window.__was = { thread: D.thread, data: D.attachmentData }; window.__where = { folder: 'inbox', uid: 1 }; window.__asked = null; D.thread = async (t) => (await __was.thread(t)).map((m) => (t.subject === 'Photos from the hike' ? { ...m, folder: __where.folder, uid: __where.uid, messageId: '<hike@x>' } : m)); D.attachmentData = (...a) => { __asked = [a[0], a[1], a[4]]; return __was.data(...a); }; D.attachment = async () => ({ path: '', name: '' }); [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Photos from the hike')).click(); return __until(() => __S.msgs[0]?.uid === 1)`,
    '.att',
    500,
  ],
  [
    'moved file open',
    `document.activeElement?.blur(); __key('Escape'); __where = { folder: 'done', uid: 9 }; const r = [...document.querySelectorAll('.row')].find((x) => x.textContent.includes('Photos from the hike')); if (!r) throw new Error('no row: ' + __S.screen + ' ' + __S.view); r.click(); return __until(() => __S.msgs[0]?.uid === 9).then(() => { document.querySelector('[data-m="0"]').click(); return __until(() => [...document.querySelectorAll('.att')].find((x) => x.textContent.includes('ridge'))); }).then((a) => { a.click(); return __until(() => __asked); }).then(() => { if (__asked.join() !== 'done,9,<hike@x>') throw new Error('file asked of ' + __asked); })`,
    '.viewer',
    500,
  ],
  [
    'moved file out',
    `Object.assign(__demo, { thread: __was.thread, attachmentData: __was.data }); delete __demo.attachment; __key('Escape'); __key('Escape')`,
    '.row',
    300,
  ],
  [
    'cmd files open',
    `[...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Re: Poster layout')).click()`,
    '.msg',
    500,
  ],
  // unsubscribe and intro take only the open conversation; this one has nothing to unsubscribe from, so both refuse
  [
    'cmd open only',
    `const other = __S.threads.find((t) => t.id !== __S.open.id).id; return __fails('rsvp-yes', { target: __S.msgs[0].id }, 'no invite in that mail.').then(() => __fails('instant-intro', { target: other }, 'no mail open.')).then(() => __fails('unsubscribe', { target: __S.open.id }, 'no unsubscribe in that mail.')).then(() => __fails('unsubscribe-and-mark-done', { target: __S.open.id }, 'no unsubscribe in that mail.'))`,
    undefined,
    0,
  ],
  ['cmd save file', `return __cmd('Save Attachment')`, undefined, 300],
  [
    'cmd save file toast',
    `if (__toast() !== 'demo. no real file.') throw new Error('toast: ' + __toast())`,
    undefined,
    0,
  ],
  // writing commands: the text goes in the box; a reply open already keeps its words, and takes a step's only when
  // it is that reply: its mode, to the mail asked (item 3)
  ['cmd reply', `return __run('reply-all', { text: 'Looks good.' })`, '[data-c="text"]', 300],
  [
    'cmd reply leave',
    `if (!__val('[data-c="text"]').startsWith('Looks good.')) throw new Error('reply: ' + __val('[data-c="text"]')); document.querySelector('[data-c="text"]').focus(); __key('Escape')`,
  ],
  [
    'cmd reply again',
    `const c = __S.composer, other = __S.msgs.find((m) => !m.draft && m.messageId !== c?.inReplyTo); if (c?.mode !== 'replyall' || !other) throw new Error('no reply all open, or one mail'); return __fails('reply', { text: 'x' }, 'reply draft here already. send or discard it first.').then(() => __fails('reply-all', { text: 'x', target: other.id }, 'reply draft here already. send or discard it first.')).then(() => { if (!__S.composer?.text.startsWith('Looks good.')) throw new Error('the reply changed: ' + __S.composer?.text); return __run('reply-all', { text: 'One more thing.' }); })`,
    undefined,
    300,
  ],
  [
    'cmd reply kept',
    `const v = __val('[data-c="text"]'); if (!v.startsWith('One more thing.\\n\\nLooks good.')) throw new Error('draft lost: ' + v); __run('replies-to-all', { on: true }); return __fails('change-bcc', { bcc: ['x@z.fi'] }, 'bcc no go with rta. rta off first.')`,
  ],
  // undo off, so the send goes out at once; set back after
  [
    'cmd send',
    `if (!__S.composer.rta) throw new Error('rta off'); const set = localStorage.getItem('dude:settings'); localStorage.setItem('dude:settings', JSON.stringify({ ...JSON.parse(set), undoSeconds: 0 })); __run('send'); return new Promise((r) => setTimeout(r, 100)).then(() => { const t = __toast(); localStorage.setItem('dude:settings', set); if (t !== 'sent.') throw new Error('toast: ' + t); })`,
    undefined,
    200,
  ],
  // the mail with the file, not the one in focus (the reply just sent); a file on its way or on board holds send later
  [
    'cmd forward',
    `if (__S.composer) throw new Error('not sent: ' + __toast()); __run('forward', { to: ['a@b.c'], text: 'See this.', target: __S.msgs.find((m) => m.attachments.length).id }); return __fails('send-later', { at: __day(1) + 'T08:00' }, 'files still coming. wait.')`,
    '[data-c="to"]',
    300,
  ],
  [
    'cmd forward fields',
    `if (__val('[data-c="to"]') !== 'a@b.c' || !__val('[data-c="text"]').startsWith('See this.') || !document.querySelector('.cfile')) throw new Error('forward: ' + __val('[data-c="to"]')); return __fails('send-later', { at: __day(1) + 'T08:00' }, 'files + later no work. send now.').then(() => __run('discard-draft'))`,
    '.msg',
    300,
  ],
  [
    'cmd compose',
    `window.__saved = 0; __demo.saveDraft = async (d) => { if (d.subject === 'Hi') __saved++; return null; }; return __run('compose', { bcc: ['x@y.z'], subject: 'Hi', text: 'Hello.' })`,
    '[data-c="bcc"]',
    300,
  ],
  // item 6: a new mail from a plan step is saved to Drafts as a typed one is (the demo has no Drafts: a stand-in counts
  // this mail's saves, not the reply left open before, which leaving saves)
  ['cmd compose saved', `return __until(() => __saved > 0, 4000).finally(() => { delete __demo.saveDraft; })`],
  [
    'cmd compose fields',
    `if (__val('[data-c="subject"]') !== 'Hi' || !__val('[data-c="text"]').startsWith('Hello.')) throw new Error('compose: ' + __val('[data-c="subject"]')); return __fails('send', {}, 'need who.').then(() => __fails('compose', { to: ['q@r.s'] }, 'mail open already. send or leave it first.')).then(() => __fails('replies-to-all', { on: true }, 'rta no go with bcc. empty bcc first.'))`,
    undefined,
    0,
  ],
  // the new rows come after the old ones: here "now" and "no" + Enter still run what they ran before Send came
  [
    'cmd palette words',
    `const first = (q) => { __type('.cmd input', q); return new Promise((r) => setTimeout(r, 50)).then(() => document.querySelector('.cmd li .t')?.textContent); }; __key('k', { ctrlKey: true }); return new Promise((r) => setTimeout(r, 100)).then(() => first('now')).then((a) => first('no').then((b) => { __key('Escape'); if (a !== 'Set Theme: Light' || b !== 'Go to Reminders') throw new Error('first rows: ' + a + ', ' + b); }))`,
    '[data-c="text"]',
    0,
  ],
  [
    'cmd change',
    `__run('change-to', { to: ['a@b.c'] }); __run('change-cc', { cc: ['c@d.e'] }); __run('change-subject', { subject: 'Hi again' }); __run('change-text', { text: 'Bye.' }); return __fails('send-later', { at: '2020-01-01T08:00' }, 'time gone. pick later.')`,
    undefined,
    300,
  ],
  [
    'cmd later',
    `if (__val('[data-c="to"]') !== 'a@b.c' || __val('[data-c="cc"]') !== 'c@d.e' || __val('[data-c="subject"]') !== 'Hi again' || __val('[data-c="text"]') !== 'Bye.') throw new Error('change: ' + __val('[data-c="text"]')); return __run('send-later', { at: __day(1) + 'T08:00' })`,
    undefined,
    300,
  ],
  [
    'cmd later gone',
    `if (__S.composer || !__toast().startsWith('send ')) throw new Error('not scheduled: ' + __toast())`,
    undefined,
    0,
  ],
  // item 1: a plan step's send settles once the mail is out, or fails in its toast's words when the server says no
  [
    'cmd send fails',
    `const D = __demo, send = D.send; window.__set = localStorage.getItem('dude:settings'); localStorage.setItem('dude:settings', JSON.stringify({ ...JSON.parse(__set), undoSeconds: 1 })); D.send = async () => { throw new Error('boom'); }; __run('compose', { to: ['a@b.c'], subject: 'Fails', text: 'x' }); return __fails('send', {}, 'not sent: boom. draft kept. C resume. Shift C new.').finally(() => { D.send = send; })`,
    undefined,
    300,
  ],
  ['cmd send fails resume', `document.activeElement?.blur(); __key('c')`, '[data-c="text"]', 300],
  [
    'cmd send waits',
    `if (__val('[data-c="subject"]') !== 'Fails') throw new Error('resumed ' + __val('[data-c="subject"]')); return __run('send').then(() => { localStorage.setItem('dude:settings', __set); if (__toast() !== 'sent.') throw new Error('settled before it went: ' + __toast()); })`,
    undefined,
    300,
  ],
  // the day pane on tomorrow, as a user puts it: the plan steps below make their events there, and a step moves no
  // view (TQ1)
  ['cmd event day', `__press('jump-to-date')`, '.cmd input', 300],
  [
    'cmd event day pick',
    `__type('.cmd input', 'tomorrow'); __key('Enter'); return __until(() => __S.pane === 'calendar' && !!__S.cal.days.get(__day(1))?.list, 3000)`,
  ],
  // event commands: made, changed and deleted without the form; from a thread, no guests unless given
  [
    'cmd event',
    `return __run('create-event', { title: 'Cmd event', start: __day(1) + 'T15:00', end: __day(1) + 'T16:00', where: 'U356' })`,
    undefined,
    400,
  ],
  [
    'cmd event made',
    `if (__toast() !== 'event in calendar.') throw new Error('toast: ' + __toast()); window.__ev = __evId('Cmd event'); if (!__ev) throw new Error('not in the calendar'); return __run('edit-event', { target: __ev, start: __day(1) + 'T17:00', notes: 'Bring slides.' })`,
    undefined,
    400,
  ],
  [
    'cmd event moved',
    `const e = [...__S.cal.days.values()].flatMap((d) => d.list || []).find((x) => x.id === __ev); if (__toast() !== 'event changed.' || new Date(e?.start).getHours() !== 17 || new Date(e?.end).getHours() !== 18) throw new Error(__toast() + ' ' + new Date(e?.start)); return __fails('edit-event', { target: 'cm', title: 'x' }, 'not your event. rsvp instead.').then(() => __fails('rsvp-event-yes', { target: __ev }, 'own event. no rsvp.')).then(() => __fails('create-event', { title: 'x', start: __day(1) + 'T10:00', end: __day(1) + 'T09:00' }, 'ends before it starts.')).then(() => __fails('edit-event', { target: __ev, title: ' ' }, 'event need name.'))`,
    undefined,
    0,
  ],
  // AP7: a plan step's guests on an event keep the answers of those already asked (Google writes them back as given)
  [
    'cmd event guests',
    `const D = __demo, det = D.calDetail, upd = D.calUpdate, att = [{ name: 'Maya', email: 'maya.lindqvist@example.edu', status: 'ACCEPTED' }]; let got = null; D.calDetail = async (id) => (id === __ev ? { notes: '', organizer: null, attendees: att } : det.call(D, id)); D.calUpdate = async (id, ev) => { got = ev; return upd.call(D, id, ev); }; return __run('edit-event', { target: __ev, guests: ['maya.lindqvist@example.edu'] }).then(() => { if (JSON.stringify(got?.attendees) !== JSON.stringify(att)) throw new Error('attendees: ' + JSON.stringify(got?.attendees)); return __until(() => __evId('Cmd event') === __ev, 3000); }).then(() => __run('edit-event', { target: __ev, guests: [] })).finally(() => { D.calDetail = det; D.calUpdate = upd; })`,
    undefined,
    400,
  ],
  ['cmd event rsvp', `return __run('rsvp-event-yes', { target: 'cm' })`, undefined, 400],
  [
    'cmd event rsvp pick',
    `if (!__toast().startsWith('going.')) throw new Error('toast: ' + __toast()); if (__S.eventForm) throw new Error('a form opened'); __ev_click('Thesis chapter 3'); return __until(() => __S.eventForm?.id === 'cm', 3000).then(() => __cmd('RSVP Event: Maybe'))`,
    undefined,
    400,
  ],
  [
    'cmd event delete',
    `if (!__toast().startsWith('maybe.')) throw new Error('toast: ' + __toast()); document.activeElement?.blur(); __key('Escape'); if (__S.eventForm) throw new Error('form stays'); return __run('delete-event', { target: __ev })`,
    undefined,
    400,
  ],
  [
    'cmd event gone',
    `if (__toast() !== 'event gone.' || __evId('Cmd event')) throw new Error('toast: ' + __toast()); document.activeElement?.blur(); __key('b')`,
    '[data-e="title"]',
    300,
  ],
  ['cmd save event', `__type('[data-e="title"]', 'Palette event'); return __cmd('Save Event')`, undefined, 400],
  [
    'cmd save event saved',
    `if (!__toast().startsWith('event in calendar.')) throw new Error('toast: ' + __toast())`,
    undefined,
    0,
  ],
  // todo commands: the todo named, ticks kept, then the board's new palette rows
  [
    'cmd todo',
    `return __run('create-todo', { title: 'Cmd todo', tasks: ['one', 'two'], labels: ['Work'], mail: __S.threads[0].id })`,
    undefined,
    0,
  ],
  [
    'cmd todo edit',
    `window.__td = JSON.parse(localStorage.getItem('dude:todos')).find((t) => t.title === 'Cmd todo'); if (__td?.day !== __day(0) || __td.tasks.length !== 2 || __td.labels.join() !== 'work' || __td.mails.length !== 1 || !localStorage.getItem('dude:todo:labels').includes('"work"')) throw new Error(JSON.stringify(__td)); return __run('edit-todo', { target: __td.id, title: 'Cmd todo 2', day: __day(1), tasks: ['one', 'three'] })`,
    undefined,
    0,
  ],
  [
    'cmd todo done',
    `const t = __todo(__td.id); if (t.title !== 'Cmd todo 2' || t.day !== __day(1) || t.tasks.map((x) => x.t).join() !== 'one,three' || t.mails.length !== 1) throw new Error(JSON.stringify(t)); __run('mark-todo-done', { target: __td.id, done: true }); __run('mark-todo-done', { target: __td.id, done: true }); if (!__todo(__td.id).done) throw new Error('not done')`,
    undefined,
    50,
  ],
  // refusals throw before anything is written: no todo, no new label. '' is no day, and a task needs a name (item 5)
  [
    'cmd todo refused',
    `return __fails('edit-todo', { target: __td.id, title: ' ' }, 'todo need name.').then(() => __fails('create-todo', { title: 'Cmd x', labels: ['Fresh'], day: '' }, 'day? “”.')).then(() => __fails('edit-todo', { target: __td.id, day: '' }, 'day? “”.')).then(() => __fails('create-todo', { title: 'Cmd x', labels: ['Fresh'], tasks: ['one', ' '] }, 'task need name.')).then(() => __fails('create-todo', { title: 'Cmd x', labels: ['Fresh'], mail: 'nope' }, 'no such mail here.')).then(() => __fails('create-todo', { title: 'Cmd x', labels: ['#'] }, 'label? “#”.')).then(() => { if (__todo(__td.id).title !== 'Cmd todo 2' || localStorage.getItem('dude:todo:labels').includes('fresh') || JSON.parse(localStorage.getItem('dude:todos')).some((t) => t.title === 'Cmd x')) throw new Error('written'); })`,
    undefined,
    50,
  ],
  [
    'cmd todo gone',
    `__run('move-todo-to-someday', { target: __td.id }); if (__todo(__td.id).day !== null) throw new Error('not someday'); __run('move-todo-to-tomorrow', { target: __td.id }); if (__todo(__td.id).day !== __day(1)) throw new Error('not tomorrow'); __run('delete-todo', { target: __td.id }); return __fails('delete-todo', { target: __td.id }, 'no such todo here.')`,
    undefined,
    50,
  ],
  ['cmd board', `document.activeElement?.blur(); __key('3')`, '.tb-col', 400],
  // T goes to this week, which loads first when the board was on another: from 23:30 Palette event's form starts
  // tomorrow, and on a Sunday tomorrow is next week
  [
    'cmd board lunch',
    `__key('t'); return __until(() => document.querySelector('.tb-col.today .tb-ev')).then(() => { for (let i = 0; i < 80 && !document.querySelector('.tb-ev.sel')?.title.startsWith('Lunch with Jun.'); i++) __key('Tab'); const c = document.querySelector('.tb-ev.sel'); if (!c?.title.startsWith('Lunch with Jun.')) throw new Error('no lunch card'); window.__was = c.classList.contains('done'); return __cmd('Mark Event Done'); })`,
    undefined,
    300,
  ],
  [
    'cmd board ticked',
    `if (document.querySelector('.tb-ev.sel').classList.contains('done') === __was) throw new Error('no flip'); __run('mark-event-done', { target: 'cl', done: __was })`,
    undefined,
    300,
  ],
  [
    'cmd board edit event',
    `if (document.querySelector('.tb-ev.sel').classList.contains('done') !== __was) throw new Error('not back'); return __cmd('Edit Event')`,
    '[data-e="title"]',
    300,
  ],
  ['cmd board event todo', `return __cmd('Make Todo from Event')`, '[data-todo="title"]', 300],
  [
    'cmd board save todo',
    `if (__val('[data-todo="title"]') !== 'Lunch with Jun.') throw new Error('title: ' + __val('[data-todo="title"]')); return __cmd('Save Todo')`,
    '.tb-card.sel',
    300,
  ],
  ['cmd board edit todo', `return __cmd('Edit Todo')`, '[data-todo="title"]', 300],
  [
    'cmd board close',
    `if (__val('[data-todo="title"]') !== 'Lunch with Jun.') throw new Error('title: ' + __val('[data-todo="title"]')); __click('[data-a="close-todo"]')`,
  ],
  // a series from create-event's repeat; changed and deleted by one date's id. The board goes to tomorrow's week
  // first: the series below start tomorrow, a plan step's event moves no view (TQ1), and on a Sunday tomorrow is next week
  ['cmd series day', `__press('jump-to-date')`, '.cmd input', 300],
  [
    'cmd series day pick',
    `__type('.cmd input', 'tomorrow'); __key('Enter'); return __until(() => __S.calDay === new Date(__day(1) + 'T00:00').getTime() && !!__S.cal.days.get(__day(1))?.list, 3000)`,
  ],
  [
    'cmd series',
    `return __run('create-event', { title: 'Cmd series', start: __day(1) + 'T08:00', end: __day(1) + 'T08:30', repeat: { every: 'day', count: 3 } })`,
    undefined,
    400,
  ],
  [
    'cmd series edit',
    `if (__toast() !== 'series in calendar. 3 times.') throw new Error('toast: ' + __toast()); if (!__evId('Cmd series')) throw new Error('no date shown'); return __run('edit-series', { target: __evId('Cmd series'), title: 'Cmd series.' })`,
    undefined,
    400,
  ],
  [
    'cmd series delete',
    `const u = window.__seriesUpdate; if (u?.title !== 'Cmd series.' || u.repeat !== undefined || __toast() !== 'series changed.') throw new Error('sent: ' + JSON.stringify(u)); return __until(() => __evId('Cmd series.'), 3000).then((id) => __fails('edit-series', { target: id, start: __day(2) + 'T08:00' }, 'series time change needs repeat too.').then(() => __fails('edit-series', { target: id, title: ' ' }, 'event need name.')).then(() => __run('delete-series', { target: id })))`,
    undefined,
    400,
  ],
  [
    'cmd series gone',
    `if (__toast() !== 'series gone.' || __evId('Cmd series.')) throw new Error('toast: ' + __toast())`,
    undefined,
    0,
  ],
  // refused before anything is made; with repeat and only start, Edit Series keeps the series' length. A skip its new
  // rule lacks is refused before anything goes out, as a new series' is
  [
    'cmd series hour',
    `const one = [...__S.cal.days.values()].flatMap((d) => d.list || []).find((x) => !x.series); if (!one) throw new Error('no event shown'); return __fails('delete-series', { target: one.id }, 'not a series.').then(() => __fails('create-event', { title: 'x', start: __day(1) + 'T10:00', repeat: { every: 'day', until: __day(0) } }, 'repeat: no date fits.')).then(() => __fails('create-event', { title: 'x', start: __day(1) + 'T10:00', repeat: { every: 'day', until: __day(3), count: 2 } }, 'until or times. not both.')).then(() => __run('create-event', { title: 'Cmd hour', start: __day(1) + 'T10:00', end: __day(1) + 'T11:00', repeat: { every: 'week', count: 2 } }))`,
    undefined,
    400,
  ],
  [
    'cmd series hour edit',
    `if (__toast() !== 'series in calendar. 2 times.') throw new Error('toast: ' + __toast()); return __run('edit-series', { target: __evId('Cmd hour'), start: __day(1) + 'T12:00', repeat: { every: 'week', count: 2 } })`,
    undefined,
    400,
  ],
  // the series reloads after a change: its id is waited for, not read at once. It stays on the day it was made: a day
  // further on can be in next week, which isn't loaded (a Saturday's __day(2)), and a plan step targets what's loaded
  [
    'cmd series hour kept',
    `const u = window.__seriesUpdate; if (u?.end - u?.start !== 3600e3 || u.repeat?.count !== 2 || __toast() !== 'series changed.') throw new Error('sent: ' + JSON.stringify(u)); window.__seriesUpdate = null; return __until(() => __evId('Cmd hour'), 3000).then((id) => __fails('edit-series', { target: id, start: __day(2) + 'T12:00', repeat: { every: 'week', count: 2, skip: [__day(3)] } }, 'series has no ' + __day(3) + '.')).then(() => { if (window.__seriesUpdate) throw new Error('sent: ' + JSON.stringify(window.__seriesUpdate)); return __until(() => __evId('Cmd hour'), 3000).then((id) => __run('delete-series', { target: id })); })`,
    undefined,
    400,
  ],
  // TQ1: a plan step's event or todo moves no view and keeps the form open as typed
  ['cmd quiet form', `document.activeElement?.blur(); __key('d')`, '[data-todo="title"]', 300],
  [
    'cmd quiet',
    `__type('[data-todo="title"]', 'Typing todo'); window.__v = { pane: __S.pane, day: __S.calDay }; const t = JSON.parse(localStorage.getItem('dude:todos')).find((x) => !x.done); if (!t) throw new Error('no todo'); return __run('create-event', { title: 'Cmd quiet', start: __day(1) + 'T06:00', end: __day(1) + 'T06:30' }).then(() => __run('edit-todo', { target: t.id, notes: 'quiet.' })).then(() => { if (__val('[data-todo="title"]') !== 'Typing todo' || __S.pane !== __v.pane || __S.calDay !== __v.day) throw new Error('view moved: ' + __val('[data-todo="title"]') + ' ' + __S.pane + ' ' + new Date(__S.calDay)); if (__todo(t.id).notes !== 'quiet.') throw new Error('todo not changed'); })`,
    undefined,
    0,
  ],
  ['cmd quiet close', `__click('[data-a="close-todo"]')`, undefined, 300],
  // item 1: a calendar write the server refuses fails the step, in its toast's words
  [
    'cmd cal fails',
    `const D = __demo, no = (m) => async () => { throw new Error(m); }; window.__was = { u: D.calUpdate, us: D.calUpdateSeries, d: D.calDelete, r: D.rsvp, c: D.calCreate }; const q = __evId('Cmd quiet'); if (!q) throw new Error('no event shown'); Object.assign(D, { calUpdate: no('boom'), calDelete: no('boom'), calCreate: no('boom'), rsvp: no('boom'), calUpdateSeries: no('boom') }); return __fails('edit-event', { target: q, title: 'x' }, 'change fail: boom').then(() => __until(() => __evId('Cmd quiet'), 3000)).then((id) => __fails('delete-event', { target: id }, 'delete fail: boom')).then(() => __fails('create-event', { title: 'x', start: __day(1) + 'T12:00', end: __day(1) + 'T13:00', repeat: { every: 'day', count: 2 } }, 'series fail: boom')).then(() => __fails('rsvp-event-yes', { target: 'cm' }, 'rsvp fail: boom')).finally(() => Object.assign(D, { calUpdate: __was.u, calUpdateSeries: __was.us, calDelete: __was.d, rsvp: __was.r, calCreate: __was.c }))`,
    undefined,
    400,
  ],
  // TQ2: a plan step's series with a date left out and one moved, a yearly one, and one of two-day events
  [
    'cmd series skip',
    `return __until(() => __evId('Cmd quiet'), 3000).then(() => __run('delete-event', { target: __evId('Cmd quiet') })).then(() => __run('create-event', { title: 'Cmd skip', start: __day(1) + 'T07:00', end: __day(1) + 'T07:30', repeat: { every: 'day', count: 3, skip: [__day(2)], move: [__day(3) + ' > ' + __day(3) + 'T09:00'] } }))`,
    undefined,
    400,
  ],
  [
    'cmd series skip made',
    `if (__toast() !== 'series in calendar. 2 times.') throw new Error('toast: ' + __toast()); return __until(() => __evId('Cmd skip'), 3000).then((id) => __B.calSeries(id)).then((d) => { const r = d?.series.repeat; if (r?.skip?.length !== 1 || r.move?.[0]?.start !== new Date(__day(3) + 'T09:00').getTime()) throw new Error('rule: ' + JSON.stringify(r)); return __run('delete-series', { target: __evId('Cmd skip') }); }).then(() => __run('create-event', { title: 'Cmd year', start: __day(1), end: __day(2), allDay: true, repeat: { every: 'year', count: 2 } }))`,
    undefined,
    400,
  ],
  // T2: Edit Series on a rule no "every …" says (yearly) fails the step when the calendar says no; one that wrote the
  // series and failed only on its skips or moves says so as is, with no change fail: before it. A failed edit reloads
  // the calendar: each call after one waits for the series to be shown again
  [
    'cmd series year made',
    `if (__toast() !== 'series in calendar. 2 times.') throw new Error('toast: ' + __toast()); const D = __demo, us = D.calUpdateSeries; D.calUpdateSeries = async () => { throw new Error('series skip or move on change: not yet.'); }; return __until(() => __evId('Cmd year'), 3000).then((id) => __fails('edit-series', { target: id, title: 'Cmd year.' }, 'change fail: series skip or move on change: not yet.')).then(() => __until(() => __evId('Cmd year'), 3000)).then((id) => { D.calUpdateSeries = async () => { throw new Error('series changed. skip or move fail: series has no 2027-05-04.'); }; return __fails('edit-series', { target: id, title: 'Cmd year.' }, 'series changed. skip or move fail: series has no 2027-05-04.'); }).finally(() => { D.calUpdateSeries = us; }).then(() => __until(() => __evId('Cmd year'), 3000)).then((id) => __run('delete-series', { target: id })).then(() => __run('create-event', { title: 'Cmd long', start: __day(1), end: __day(3), allDay: true, repeat: { every: 'week', count: 2 } }))`,
    undefined,
    400,
  ],
  [
    'cmd series long made',
    `if (__toast() !== 'series in calendar. 2 times.') throw new Error('toast: ' + __toast()); return __until(() => __evId('Cmd long'), 3000).then((id) => __run('delete-series', { target: id }))`,
    undefined,
    400,
  ],
  // a plan step's intro refuses a conversation holding a reply draft: the palette resumes the draft and stops there.
  // 1 goes back to the conversation the board came from.
  ['cmd intro mail', `document.activeElement?.blur(); __key('1')`, '.msg', 300],
  [
    'cmd intro reply',
    `window.__it = __S.open.subject; return __run('reply', { text: 'Sure.' })`,
    '[data-c="text"]',
    300,
  ],
  ['cmd intro leave', `document.activeElement?.blur(); __key('Escape')`, '.row', 300],
  [
    'cmd intro back',
    `[...document.querySelectorAll('.row')].find((r) => r.textContent.includes(__it)).click()`,
    '.msg',
    500,
  ],
  [
    'cmd intro draft',
    `if (!__S.msgs.some((m) => m.draft)) throw new Error('no draft kept'); return __fails('instant-intro', { target: __S.open.id }, 'reply draft here already. send or discard it first.')`,
    undefined,
    0,
  ],
  // a reply draft dude saved, read back from the server, brings its files, and leaving it changed saves over that copy
  // only once they're in (they come when 'draft files leave' opens the gate, whatever the machine's speed). Left as it
  // was, it saves nothing ('as is leave')
  [
    'draft files list',
    `document.activeElement?.blur(); __key('Escape'); const D = __demo, was = { thread: D.thread, data: D.attachmentData }; window.__saves = []; window.__was = was; D.saveDraft = async (m) => (__saves.push(m), { uid: 78 }); D.deleteDraft = async () => {}; D.attachmentData = (...a) => new Promise((r) => (window.__gate = r)).then(() => was.data(...a)); D.thread = async (t) => { const l = await was.thread(t), last = l.at(-1); return [...l, { ...last, id: t.id + '.d', uid: 77, folder: 'drafts', draft: true, messageId: '<dude.draft.kd77.a@x>', inReplyTo: last.messageId, date: last.date + 1, text: 'here are the files', attachments: [{ filename: 'contract.pdf', type: 'application/pdf', size: 9 }] }]; }`,
    '.row',
  ],
  [
    'draft files open',
    `[...document.querySelectorAll('.row')].find((r) => !r.textContent.includes(__it)).click()`,
    '.msg',
    500,
  ],
  ['draft files resume', `__key('r')`, '.cfile', 300],
  [
    'draft files leave',
    `if (!document.querySelector('.cfile').textContent.includes('contract.pdf')) throw new Error('files: ' + document.querySelector('.cfiles').textContent); __type('[data-c="text"]', 'here are the files. edited.'); document.activeElement?.blur(); __key('Escape'); if (__saves.length) throw new Error('saved over it while its files came: ' + JSON.stringify(__saves[0].files)); __gate(); return __until(() => __saves.length)`,
  ],
  [
    'draft files saved',
    `const s = __saves, D = __demo; Object.assign(D, { thread: __was.thread, attachmentData: __was.data }); delete D.saveDraft; delete D.deleteDraft; if (s.length !== 1 || s[0].replaceUid !== 77 || s[0].files.map((f) => f.name).join() !== 'contract.pdf' || !s[0].files[0].data) throw new Error('saved: ' + JSON.stringify(s.map((x) => [x.replaceUid, x.files.map((f) => f.name)])))`,
  ],
  // a file that never comes: the copy holding it is kept, then and on every later resume of that reply. Each leave is
  // after a change: one left as it was saves nothing ('as is fail leave')
  ['draft lost list', `if (__S.screen === 'thread') __key('Escape')`, '.row', 300],
  [
    'draft lost open',
    `const D = __demo, was = { thread: D.thread, data: D.attachmentData }; window.__was = was; window.__saves = []; window.__dels = []; D.saveDraft = async (m) => (__saves.push(m), { uid: 78 + __saves.length }); D.deleteDraft = async (u) => { __dels.push(u); }; D.attachmentData = () => Promise.reject(new Error('gone')); D.thread = async (t) => { const l = await was.thread(t), last = l.at(-1); return [...l, { ...last, id: t.id + '.d', uid: 77, folder: 'drafts', draft: true, messageId: '<dude.draft.kd77.a@x>', inReplyTo: last.messageId, date: last.date + 1, text: 'here are the files', attachments: [{ filename: 'contract.pdf', type: 'application/pdf', size: 9 }] }]; }; const r = [...document.querySelectorAll('.row')].find((r) => !r.querySelector('.dr') && !r.textContent.includes(__it)); window.__lost = r.querySelector('.subj').textContent; r.click()`,
    '.msg.draftrow',
    500,
  ],
  [
    'draft lost resume',
    `__key('r'); return __until(() => __toast() === 'file not come: contract.pdf. copy in Drafts has it.')`,
  ],
  [
    'draft lost leave',
    `__type('[data-c="text"]', 'here are the files. edited.'); document.activeElement?.blur(); __key('Escape'); return __until(() => __saves.length === 1).then(() => { if (__saves[0].replaceUid || __saves[0].files.length) throw new Error('saved over 77: ' + JSON.stringify([__saves[0].replaceUid, __saves[0].files])); })`,
  ],
  ['draft lost out', `__key('Escape')`, '.row', 300],
  [
    'draft lost back',
    `[...document.querySelectorAll('.row')].find((r) => r.querySelector('.subj').textContent === __lost).click()`,
    '.msg.draftrow',
    500,
  ],
  ['draft lost again', `__key('r')`, '[data-c="text"]', 300],
  // its deletes run as soon as saveDraft answers: one turn later they are all in
  [
    'draft lost kept',
    `__type('[data-c="text"]', 'here are the files. edited again.'); document.activeElement?.blur(); __key('Escape'); return __until(() => __saves.length === 2).then(() => new Promise((r) => setTimeout(r))).then(() => { const D = __demo; Object.assign(D, { thread: __was.thread, attachmentData: __was.data }); delete D.saveDraft; delete D.deleteDraft; if (__dels.includes(77)) throw new Error('deleted 77, the copy holding contract.pdf'); })`,
  ],
  // the same with two files of one name, and only the second never comes: the copy holding both is kept
  ['draft twin list', `if (__S.screen === 'thread') __key('Escape')`, '.row', 300],
  [
    'draft twin open',
    `const D = __demo, was = __was; window.__saves = []; window.__dels = []; D.saveDraft = async (m) => (__saves.push(m), { uid: 78 + __saves.length }); D.deleteDraft = async (u) => { __dels.push(u); }; D.attachmentData = (f, u, n, i) => (i === 1 ? Promise.reject(new Error('gone')) : was.data(f, u, n, i)); const scan = { filename: 'scan.pdf', type: 'application/pdf', size: 9 }; D.thread = async (t) => { const l = await was.thread(t), last = l.at(-1); return [...l, { ...last, id: t.id + '.d', uid: 77, folder: 'drafts', draft: true, messageId: '<dude.draft.kd77.a@x>', inReplyTo: last.messageId, date: last.date + 1, text: 'here are the scans', attachments: [scan, scan] }]; }; const r = [...document.querySelectorAll('.row')].find((r) => !r.querySelector('.dr') && !r.textContent.includes(__it) && r.querySelector('.subj').textContent !== __lost); window.__twin = r.querySelector('.subj').textContent; r.click()`,
    '.msg.draftrow',
    500,
  ],
  [
    'draft twin resume',
    `__key('r'); return __until(() => __toast() === 'file not come: scan.pdf. copy in Drafts has it.')`,
  ],
  [
    'draft twin leave',
    `__type('[data-c="text"]', 'here are the scans. edited.'); document.activeElement?.blur(); __key('Escape'); return __until(() => __saves.length === 1).then(() => { if (__saves[0].replaceUid || __saves[0].files.map((f) => f.name).join() !== 'scan.pdf') throw new Error('saved: ' + JSON.stringify([__saves[0].replaceUid, __saves[0].files.map((f) => f.name)])); })`,
  ],
  ['draft twin out', `__key('Escape')`, '.row', 300],
  [
    'draft twin back',
    `[...document.querySelectorAll('.row')].find((r) => r.querySelector('.subj').textContent === __twin).click()`,
    '.msg.draftrow',
    500,
  ],
  ['draft twin again', `__key('r')`, '[data-c="text"]', 300],
  [
    'draft twin kept',
    `__type('[data-c="text"]', 'here are the scans. edited again.'); document.activeElement?.blur(); __key('Escape'); return __until(() => __saves.length === 2).then(() => new Promise((r) => setTimeout(r))).then(() => { const D = __demo; Object.assign(D, { thread: __was.thread, attachmentData: __was.data }); delete D.saveDraft; delete D.deleteDraft; if (__dels.includes(77)) throw new Error('deleted 77, the copy holding the second scan.pdf'); })`,
  ],
  // a crafted mail of 128 KB: Forward shows its quote box within a second, takes a key, and the window doesn't
  // freeze after (lezer-markdown read it as one paragraph, in one step of 17 s)
  ['huge forward list', `if (__S.screen === 'thread') __key('Escape')`, '.row', 300],
  [
    'huge forward open',
    `window.__thrH = __demo.thread; __demo.thread = async (t) => { const l = await __thrH(t); return [...l.slice(0, -1), { ...l.at(-1), html: null, text: ']*'.repeat(65536), attachments: [] }]; }; [...document.querySelectorAll('.row')].find((r) => !r.querySelector('.dr')).click()`,
    '.msg',
    500,
  ],
  ['huge forward', `window.__t0 = performance.now(); __key('f')`, '[data-c="quote"]', 1000],
  [
    'huge forward usable',
    `const shown = performance.now() - __t0, ed = __ed(document.querySelector('[data-c="quote"]')); if (ed.text().length < 131072) throw new Error('quote holds ' + ed.text().length); const t = performance.now(); ed.view.dispatch({ changes: { from: ed.text().length, insert: '.' }, userEvent: 'input.type' }); const key = performance.now() - t; if (shown + key > 1000) throw new Error('quote box after ' + Math.round(shown) + ' ms, a key ' + Math.round(key) + ' ms'); let last = performance.now(), worst = 0; const iv = setInterval(() => { worst = Math.max(worst, performance.now() - last); last = performance.now(); }, 20); return new Promise((r) => setTimeout(r, 1000)).then(() => { clearInterval(iv); if (worst > 500) throw new Error('window froze ' + Math.round(worst) + ' ms after'); })`,
  ],
  ['huge forward discard', `__demo.thread = __thrH; __click('[data-a="discard"]')`, '.msg', 300],
  // ---------- chapter: done
  START('done', true),
  // a todo on the board with an inbox mail, for 'done view board mail'
  ['done todo', `return __run('create-todo', { title: 'Board todo', mail: __S.threads[0].id })`, undefined, 0],
  // in Done: Mute keeps a mail done, a plan step's Mark Done does nothing, and E puts it back in the inbox
  ['done view', `document.activeElement?.blur(); __key('Escape'); __key('g'); __key('e')`, '.row', 400],
  ['done view mute', `window.__n = document.querySelectorAll('.row').length; return __cmd('Mute')`, undefined, 400],
  [
    'done view stays',
    `if (document.querySelectorAll('.row').length !== __n) throw new Error('mute took it out of Done'); const id = __S.threads[0].id; return __run('mark-done', { target: id }).then(() => { if (!__S.threads.some((t) => t.id === id)) throw new Error('mark done took it out of Done'); if (__toast() !== 'done already.') throw new Error('toast: ' + __toast()); __key('e'); })`,
    undefined,
    400,
  ],
  ['done view e', `if (document.querySelectorAll('.row').length !== __n - 1) throw new Error('e left it in Done')`],
  [
    'done view no zero',
    `__key('k', { ctrlKey: true }); return __until(() => document.querySelector('.cmd input')).then(() => { __type('.cmd input', 'get me to zero'); const r = [...document.querySelectorAll('.cmd li .t')].map((x) => x.textContent); __key('Escape'); if (r.includes('Get Me To Zero')) throw new Error('Get Me To Zero offered in Done'); })`,
  ],
  // Gmail's Done is All Mail, which holds inbox mail too: a row there that still has the Inbox label is not done, so E
  // marks it done, not "back in inbox.", and it stays, done: the next load lists it there too (AJ13)
  [
    'done view gmail',
    `window.__list2 = __B.list; __B.list = (v) => __list2.call(__B, v).then((l) => (v === 'done' ? l.map((t, i) => (i ? t : { ...t, inbox: true })) : l)); __key('g'); __key('e'); return __until(() => __S.view === 'done' && !__S.loading && __S.threads[0]?.inbox && __S.sel === 0)`,
  ],
  [
    'done view gmail e',
    `const id = __S.threads[0].id; __key('e'); return __until(() => __toast().startsWith('done.')).then(() => new Promise((r) => setTimeout(r, 300))).then(() => { __B.list = __list2; const t = __S.threads.find((x) => x.id === id); if (t?.inbox !== false) throw new Error('row: ' + (t ? 'inbox ' + t.inbox : 'gone')); })`,
  ],
  // and E again puts it back in the inbox, where All Mail still lists it: it stays too, in the inbox (AK9)
  [
    'done view gmail e back',
    `const id = __S.threads[0].id; __key('e'); return __until(() => __toast().startsWith('back in inbox.')).then(() => new Promise((r) => setTimeout(r, 300))).then(() => { const t = __S.threads.find((x) => x.id === id); if (t?.inbox !== true) throw new Error('row: ' + (t ? 'inbox ' + t.inbox : 'gone')); })`,
  ],
  // inbox mail opened in Done (a todo's, from the board) is not done: E marks it done
  ['done view board', `__key('3')`, '.tb-card', 400],
  ['done view board mail', `__click('.tb-card:not([data-todo-id="stale"]) .ml')`, '.msg', 600],
  [
    'done view board e',
    `if (!/^inbox$/i.test(__S.open.folder)) throw new Error('not inbox mail: ' + __S.open.folder); __key('e'); if (!__toast().startsWith('done.')) throw new Error('toast: ' + __toast())`,
  ],
  // a todo's mail moved since it was put there (done elsewhere) opens where it is now: E in Done puts that copy back in
  // the inbox (not a stale inbox copy, a no-op said as "done."), and the todo follows it
  [
    'done view moved',
    `const l = JSON.parse(localStorage.getItem('dude:todos')) || []; l.push({ id: 'moved', title: 'moved', day: null, mails: [{ id: 'INBOX:5', folder: 'INBOX', uids: [5], mids: ['<m5@x.example>'], subject: 'Moved mail', from: { name: 'Mo', address: 'mo@x.example' }, to: [], date: 0, unread: false, starred: false, list: false, count: 1, snippet: '', size: 0 }] }); localStorage.setItem('dude:todos', JSON.stringify(l)); window.__thr2 = __B.thread; __B.thread = (t, o) => (t.id === 'INBOX:5' ? Promise.resolve([{ id: 'Archive:77.0', uid: 77, folder: 'Archive', messageId: '<m5@x.example>', subject: 'Moved mail', from: { name: 'Mo', address: 'mo@x.example' }, to: [], date: Date.now(), text: 'Moved.', attachments: [] }]) : __thr2.call(__B, t, o)); document.activeElement?.blur(); if (__S.screen === 'thread') __key('Escape'); __key('2')`,
    '.cal-b',
  ],
  ['done view moved board', `__key('3')`, '[data-todo-id="moved"]', 400],
  [
    'done view moved open',
    `__click('[data-todo-id="moved"] .ml'); return __until(() => __S.screen === 'thread' && __S.msgs.length, 1500).catch(() => { throw new Error('no thread: ' + __S.screen + ' ' + __S.open?.id + ' ' + __toast()); })`,
  ],
  [
    'done view moved e',
    `const m = JSON.parse(localStorage.getItem('dude:todos')).find((t) => t.id === 'moved')?.mails[0]; if (__S.open?.folder !== 'Archive' || m?.id !== 'Archive:77') return Promise.reject(new Error('opened as ' + __S.screen + ' ' + __S.open?.id + ', the todo names ' + m?.id)); window.__acts = []; window.__act1 = __B.act; __B.act = (t, a) => (__acts.push(t.folder + ':' + t.uids + ' ' + a), Promise.resolve({ ...t, folder: 'INBOX', uids: [6], id: 'INBOX:6' })); __key('e'); return __until(() => __acts.length).then(() => { __B.act = __act1; __B.thread = __thr2; if (__acts.join() !== 'Archive:77 undone') throw new Error('acted: ' + __acts); })`,
  ],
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
    `${FILE('plan-a')}; if (__toast() !== 'this copy no open. once sent, open it from Sent.' || __file) throw new Error('toast: ' + __toast())`,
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
      `window.__file = null; ${FILE('plan-c')}; if (__toast() !== 'this copy no open. once sent, open it from Sent.' || __file) throw new Error('toast: ' + __toast())`,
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
      `document.activeElement?.blur(); __key('Escape'); __key('z'); if (__toast() !== 'send stop. reply kept as draft.') throw new Error('toast: ' + __toast())`,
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
  // ---------- chapter: quit
  START('quit', true),
  // Drafts in the page, and a todo for 'full undo' to delete
  ['quit drafts', DRAFTS, undefined, 0],
  ['quit todo', `return __run('create-todo', { title: 'Quit todo' })`, undefined, 0],
  // quit while two sends wait out their undo: neither goes. At the next start the one never saved comes back for C, with
  // word of why; the one whose copy left Drafts meanwhile (sent from the phone) doesn't, then or after another restart.
  // Its save's answer is in before it's sent: a few microtasks after the copy lands
  [
    'quit wait',
    `document.activeElement?.blur(); __key('Escape'); delete __B.related; __drafts.clear(); localStorage.setItem('smoke:wire', '[]'); window.__send0 = __B.send; __B.send = (m) => (localStorage.setItem('smoke:wire', JSON.stringify([...JSON.parse(localStorage.getItem('smoke:wire')), m.subject])), __send0.call(__B, m)); __run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail V', text: 'Mail V.' }); document.activeElement?.blur(); __key('Escape'); return __until(() => __drafts.size === 1).then(() => new Promise((r) => setTimeout(r))).then(() => { __key('c'); ${SEND_60}; __run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail Q', text: 'Mail Q.' }); ${SEND_60}; if (__S.composer || JSON.parse(localStorage.getItem('smoke:wire')).length) throw new Error('not waiting'); })`,
    undefined,
    0,
  ],
  ['quit wait gone', 'location.reload()', undefined, 0],
  [
    'quit wait back',
    `__B.saveDraft = async () => ({ uid: 501 }); __B.deleteDraft = async () => {}; window.__list0 = __B.list; __B.list = (v) => (v === 'drafts' || v === 'sent' ? Promise.resolve([]) : __list0.call(__B, v)); return ${DEMO_IN}.then(() => __until(() => __toast() === 'not sent: you quit before it went. C resume. Shift C new.')).then(() => { const wire = JSON.parse(localStorage.getItem('smoke:wire')); if (wire.length) throw new Error('sent at the quit: ' + wire); })`,
    undefined,
    0,
  ],
  [
    'quit wait mails',
    `__key('c'); const a = __val('[data-c="text"]') || ''; __key('D', { ctrlKey: true, shiftKey: true }); __key('c'); const b = __val('[data-c="subject"]'); document.activeElement?.blur(); __key('Escape'); if (!a.startsWith('Mail Q.') || b) throw new Error('C gave: ' + a.split('\\n')[0] + ', then: ' + b)`,
    '.row',
    0,
  ],
  ['quit wait again', 'location.reload()', undefined, 0],
  [
    'quit wait none',
    `return ${DEMO_IN}.then(() => __until(() => !!__S.account && !!document.querySelector('.row'))).then(() => { const kept = localStorage.getItem('dude:kept:' + __S.account.email), t = __toast(); __key('c'); const s = __val('[data-c="subject"]'); document.activeElement?.blur(); __key('Escape'); if (s || kept || /kept|sent/.test(t)) throw new Error('back after another restart: ' + [s, kept, t]); })`,
    '.row',
    0,
  ],
  // a draft whose Bcc holds an entry that isn't an address (Mom) is kept here at a quit, as no copy in Drafts keeps it.
  // Sent from the phone meanwhile, and the start can't read Drafts (offline): it comes back for C with word that it may
  // have gone, and isn't saved to Drafts again. The next start that reads Drafts, its copy gone, drops it
  [
    'quit bcc',
    `document.activeElement?.blur(); __key('Escape'); window.__bcc = []; __B.saveDraft = async (m) => { __bcc.push(m.subject); return { uid: 601 }; }; __B.deleteDraft = async () => {}; __run('compose', { to: ['maya.lindqvist@example.edu'], bcc: ['Mom'], subject: 'Mail B', text: 'Mail B.' }); document.activeElement?.blur(); __key('Escape'); return __until(() => __bcc.length === 1).then(() => new Promise((r) => setTimeout(r)))`,
    undefined,
    0,
  ],
  ['quit bcc gone', 'location.reload()', undefined, 0],
  [
    'quit bcc back',
    `window.__bcc = []; __B.saveDraft = async (m) => { __bcc.push(m.subject); return { uid: 602 }; }; __B.deleteDraft = async () => {}; window.__list0 = __B.list; __B.list = (v) => (v === 'drafts' ? Promise.reject(new Error('offline')) : __list0.call(__B, v)); return ${DEMO_IN}.then(() => __until(() => __toast().endsWith('C resume. Shift C new.'))).then(() => new Promise((r) => setTimeout(r, 100))).then(() => { const t = __toast(); if (t !== 'draft kept here only, not saved to Drafts: maybe sent or deleted elsewhere. C resume. Shift C new.' || __bcc.length) throw new Error(t + ' saved: ' + __bcc); __key('c'); const s = __val('[data-c="subject"]'), b = __val('[data-c="bcc"]'); document.activeElement?.blur(); __key('Escape'); if (s !== 'Mail B' || b !== 'Mom') throw new Error('C gave: ' + [s, b]); })`,
    '.row',
    0,
  ],
  ['quit bcc again', 'location.reload()', undefined, 0],
  [
    'quit bcc none',
    `window.__list0 = __B.list; __B.list = (v) => (v === 'drafts' ? Promise.resolve([]) : __list0.call(__B, v)); return ${DEMO_IN}.then(() => __until(() => !!__S.account && !!document.querySelector('.row'))).then(() => new Promise((r) => setTimeout(r, 100))).then(() => { const kept = localStorage.getItem('dude:kept:' + __S.account.email), t = __toast(); __key('c'); const s = __val('[data-c="subject"]'); document.activeElement?.blur(); __key('Escape'); __B.list = __list0; if (s || kept || /kept/.test(t)) throw new Error('back after its copy left Drafts: ' + [s, kept, t]); })`,
    '.row',
    0,
  ],
  // quit with two sends on the wire. The server got Mail G (in Sent at the next start): it stays gone, its copies
  // leave Drafts, and nothing is said of it. Mail F never got there: it comes back for C, with word that it may not
  // have gone
  [
    'quit cut',
    `window.__saved = []; __B.saveDraft = async (m) => (__saved.push(m), { uid: 600 + __saved.length }); __B.deleteDraft = async () => {}; window.__wire = 0; __B.send = (m) => { __wire++; if (m.subject === 'Mail G') localStorage.setItem('smoke:sent', m.messageId); return new Promise(() => {}); }; __run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail G', text: 'Mail G.' }); document.activeElement?.blur(); __key('Escape'); return __until(() => __saved.length === 1).then(() => { localStorage.setItem('smoke:gdraft', __saved[0].messageId); __key('c'); ${SEND_0}; __run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail F', text: 'Mail F.' }); ${SEND_0}; return __until(() => __wire === 2); })`,
    undefined,
    0,
  ],
  ['quit cut gone', 'location.reload()', undefined, 0],
  [
    'quit cut back',
    `window.__dels = []; __B.deleteDraft = async (u, k) => { __dels.push(k); }; window.__list0 = __B.list; const id = localStorage.getItem('smoke:sent'); __B.list = (v) => (v === 'sent' ? Promise.resolve([{ id: 'sent:1', folder: 'sent', subject: 'Mail G', from: { name: 'Me', address: 'me@x.y' }, to: [], date: Date.now(), unread: false, starred: false, list: false, count: 1, snippet: 'Mail G.', size: 1, messageId: id, key: id }]) : v === 'drafts' ? Promise.resolve([]) : __list0.call(__B, v)); return ${DEMO_IN}.then(() => __until(() => __toast() === 'maybe not sent. check Sent. C resume. Shift C new.')).then(() => { const k = /^<dude\\.draft\\.(\\w+)\\./.exec(localStorage.getItem('smoke:gdraft'))[1]; return __until(() => __dels.includes(k), 1000).catch(() => { throw new Error('Mail G copies left in Drafts: deleted ' + __dels + ', not ' + k); }); })`,
    undefined,
    0,
  ],
  [
    'quit cut mails',
    `__key('c'); const a = __val('[data-c="text"]') || ''; ${AWAY_0}; __key('c'); const b = __val('[data-c="subject"]'); document.activeElement?.blur(); __key('Escape'); delete __B.deleteDraft; __B.list = __list0; if (!a.startsWith('Mail F.') || b) throw new Error('C gave: ' + a.split('\\n')[0] + ', then: ' + b)`,
    '.row',
    0,
  ],
  // a send on the wire when you sign out, and it fails: the next account gets none of it; back on its account it comes
  // back for C, with word that it didn't go
  [
    'sign out cut',
    `window.__me = __S.account.email; window.__acc = __B.accounts; window.__send1 = __B.send; window.__wire = 0; window.__failed = false; __B.send = () => (__wire++, new Promise((_, no) => setTimeout(() => { __failed = true; no(new Error('no network')); }, 300))); __run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail H', text: 'Mail H.' }); ${SEND_0}; return __until(() => __wire === 1).then(() => { window.__said = []; window.__sayObs = new MutationObserver((ms) => ms.forEach((m) => __said.push(...m.addedNodes))); __sayObs.observe(document.getElementById('toast'), { childList: true }); __B.accounts = async () => [{ ...(await __acc.call(__B))[0], email: 'other@example.edu' }]; return __press('sign-out'); }).then(() => ${DEMO_IN}).then(() => __until(() => __S.account?.email === 'other@example.edu' && !!document.querySelector('.row'))).then(() => __until(() => __failed)).then(() => { document.activeElement?.blur(); __key('c'); const v = __val('[data-c="text"]') || '', said = __said.map((n) => n.textContent).filter((t) => /not sent|kept/.test(t)); document.activeElement?.blur(); __key('Escape'); if (v.includes('Mail H') || said.length) throw new Error('the next account got it: ' + [v.split('\\n')[0], ...said]); })`,
    '.row',
    0,
  ],
  [
    'sign out cut back',
    `__B.accounts = __acc; __B.send = __send1; __said.length = 0; return Promise.resolve(__press('sign-out')).then(() => ${DEMO_IN}).then(() => __until(() => __said.some((n) => n.textContent === 'not sent: failed after you signed out. C resume. Shift C new.'))).then(() => { __sayObs.disconnect(); __key('c'); const v = __val('[data-c="text"]') || ''; __key('D', { ctrlKey: true, shiftKey: true }); if (!v.startsWith('Mail H.')) throw new Error('C gave: ' + v); })`,
    '.row',
    0,
  ],
  // AM6: a sign-out that can't be saved (a keyring that can't read back what it wrote) says the account is back at the
  // next start
  [
    'sign out not saved',
    `const out = __B.signOut, me = __S.account.email; __B.signOut = () => Promise.reject(new Error('no keyring')); return Promise.resolve(__press('sign-out')).then(() => __until(() => __toast() === 'sign-out not saved: no keyring. ' + me + ' back at next start.')).finally(() => { __B.signOut = out; }).then(() => ${DEMO_IN})`,
    '.row',
    0,
  ],
  // a calendar change that fails because the calendar's login is gone says so, and the mail's login bar stays away. The
  // day pane goes to tomorrow first: a plan step's event moves no view (TQ1), so its day is loaded only if shown
  [
    'cal login',
    `__press('jump-to-date'); return __until(() => document.querySelector('.cmd input')).then(() => { __type('.cmd input', 'tomorrow'); __key('Enter'); return __until(() => !!__S.cal.days.get(__day(1))?.list, 3000); }).then(() => __run('create-event', { title: 'Cal L', start: __day(1) + 'T10:00', end: __day(1) + 'T11:00' })).then(() => __until(() => __evId('Cal L'))).then((id) => { window.__calDel = __B.calDelete; __B.calDelete = () => Promise.reject(new Error('CAL_SIGNIN_NEEDED Token has been expired or revoked.')); return __fails('delete-event', { target: id }, 'delete fail: calendar sign-in gone. connect again.'); }).then(() => __until(() => __toast().startsWith('delete fail'), 2000).catch(() => { throw new Error('toast: ' + __toast() + (document.querySelector('.authbar') ? '; the mail login bar is up' : '')); })).then(() => { __B.calDelete = __calDel; if (__toast() !== 'delete fail: calendar sign-in gone. connect again.') throw new Error('toast: ' + __toast()); if (document.querySelector('.authbar')) throw new Error('the mail login bar is up'); })`,
    undefined,
    0,
  ],
  [
    'cal login clean',
    `__B.calDelete = __calDel; return __until(() => __evId('Cal L')).then((id) => Promise.resolve(__run('delete-event', { target: id }))).then(() => __until(() => __toast() === 'event gone.'))`,
    undefined,
    0,
  ],
  // signed out, nothing of the account's mail (its list, the conversation open, its folders) nor its calendar stays;
  // signed in as another, its mail never shows, not even until the new list comes
  [
    'switch clean',
    `window.__me = __S.account.email; window.__acc = __B.accounts; __key('g'); __key('a'); return __until(() => ${LISTED}).then(() => { __key('k', { ctrlKey: true }); return __until(() => __S.folders); }).then(() => { __key('Escape'); ${ROOM}; return __until(() => __S.open?.subject.includes('Room booking') && __S.msgs.length > 0); }).then(() => { __B.accounts = async () => [{ ...(await __acc.call(__B))[0], email: 'other@example.edu' }]; return __press('sign-out'); }).then(() => __until(() => __S.screen === 'signin')).then(() => { const left = [__S.threads.length && 'list ' + __S.threads.length, __S.open && 'open ' + __S.open.subject, __S.msgs.length && 'mails ' + __S.msgs.length, __S.cal.days.size && 'calendar days ' + __S.cal.days.size, __S.folders && 'folders', __S.cal.status && 'calendar status'].filter(Boolean); if (left.length) throw new Error('kept after sign-out: ' + left.join(', ')); })`,
    undefined,
    0,
  ],
  [
    'switch none shown',
    `window.__seen = []; window.__obs = new MutationObserver(() => { for (const r of document.querySelectorAll('.row')) if (!r.textContent.includes('Other only')) __seen.push(r.textContent.slice(0, 40)); }); __obs.observe(document.body, { childList: true, subtree: true, characterData: true }); window.__list = __B.list; __B.list = (v) => (__S.account?.email === 'other@example.edu' ? new Promise((r) => setTimeout(() => r([{ id: 'oo1', uid: 1, folder: 'inbox', subject: 'Other only', from: { name: 'O', address: 'o@x.y' }, to: [], snippet: '', date: Date.now(), unread: false, starred: false, list: false, count: 1, size: 1 }]), 300)) : __list.call(__B, v)); return __until(() => !!document.querySelector('[data-a="start"]')).then(() => { __click('[data-a="start"]'); return __until(() => !!document.querySelector('[data-a="demo"]')); }).then(() => __click('[data-a="demo"]')).then(() => __until(() => __S.account?.email === 'other@example.edu' && !__S.loading)).then(() => { __obs.disconnect(); if (__seen.length) throw new Error('the last account mail shown: ' + __seen.slice(0, 3)); })`,
    undefined,
    0,
  ],
  [
    'switch back',
    `window.__obs?.disconnect(); __B.list = __list; __B.accounts = __acc; return Promise.resolve(__press('sign-out')).then(() => __until(() => !!document.querySelector('[data-a="start"]')).then(() => { __click('[data-a="start"]'); return __until(() => !!document.querySelector('[data-a="demo"]')); }).then(() => __click('[data-a="demo"]'))).then(() => __until(() => __S.account?.email === __me && !!document.querySelector('.row')))`,
    undefined,
    0,
  ],
  // a mail scheduled on one account is that account's alone: with another signed in it is not sent, shown or deleted,
  // even when due; back on its account it is there and goes, from it. One scheduled before they were kept per account
  // never said its account: it is not scheduled, nor sent, but kept as a draft for C
  [
    'scheduled mine',
    `window.__me = __S.account.email; window.__acc = __B.accounts; window.__sent = []; window.__send = __B.send; __B.send = (m) => (__sent.push(__S.account.email + ' ' + m.subject), __send.call(__B, m)); __run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail S', text: 'Mail S.' }); return Promise.resolve(__run('send-later', { at: __day(1) + 'T08:00' })).then(() => { if (!__toast().startsWith('send ')) throw new Error('not scheduled: ' + __toast()); __B.accounts = async () => [{ ...(await __acc.call(__B))[0], email: 'other@example.edu' }]; return __press('sign-out'); }).then(() => __until(() => !!document.querySelector('[data-a="start"]')).then(() => { __click('[data-a="start"]'); return __until(() => !!document.querySelector('[data-a="demo"]')); }).then(() => __click('[data-a="demo"]'))).then(() => __until(() => __S.account?.email === 'other@example.edu' && !!document.querySelector('.row')))`,
    undefined,
    0,
  ],
  [
    'scheduled not theirs',
    `return Promise.resolve().then(() => { const now = Date.now; Date.now = () => now() + 3 * 864e5; return __sendDue().finally(() => { Date.now = now; }); }).then(() => { if (__sent.length) throw new Error('sent: ' + __sent); __press('go-to-scheduled'); return __until(() => __S.view === 'scheduled' && !__S.loading); }).then(() => { const rows = [...document.querySelectorAll('.row')].map((r) => r.textContent.slice(0, 40)); if (rows.length) throw new Error('shown to other@example.edu: ' + rows); })`,
    undefined,
    0,
  ],
  [
    'scheduled back',
    `__B.accounts = __acc; localStorage.setItem('dude:scheduled', JSON.stringify([{ at: Date.now() + 864e5, msg: { to: 'maya.lindqvist@example.edu', subject: 'Mail O', text: 'Mail O.' } }])); return Promise.resolve(__press('sign-out')).then(() => ${DEMO_IN}).then(() => __until(() => __S.account?.email === __me && !!document.querySelector('.row'))).then(() => __until(() => __toast() === 'old scheduled mail not sent. kept as draft. C resume. Shift C new.')).then(() => { __press('go-to-scheduled'); return __until(() => __S.view === 'scheduled' && !__S.loading && !!document.querySelector('.row')); }).then(() => { const rows = [...document.querySelectorAll('.row')].map((r) => r.textContent); if (!rows.some((r) => r.includes('Mail S')) || rows.some((r) => r.includes('Mail O'))) throw new Error('scheduled: ' + rows.map((r) => r.slice(0, 40))); const now = Date.now; Date.now = () => now() + 3 * 864e5; return __sendDue().finally(() => { Date.now = now; }); }).then(() => { __B.send = __send; if (!__sent.includes(__me + ' Mail S') || __sent.some((x) => !x.startsWith(__me + ' ') || x.endsWith(' Mail O'))) throw new Error('sent: ' + __sent); document.activeElement?.blur(); __key('c'); const v = __val('[data-c="text"]') || ''; __key('D', { ctrlKey: true, shiftKey: true }); if (!v.startsWith('Mail O.')) throw new Error('C gave: ' + v); __key('g'); __key('i'); })`,
    undefined,
    0,
  ],
  // a check of the inbox on its way when you sign out (the minute's poll): its answer never reaches the next account,
  // not even as the list shown until that account's own comes; nor do the last account's searches. The demo never
  // polls, so the page plays the desktop for that one poll
  [
    'poll cut',
    `window.__me = __S.account.email; window.__acc = __B.accounts; window.__list = __B.list; window.__held = 0; __B.list = (v) => (__held === 0 ? new Promise((r) => { window.__held = () => r(__list.call(__B, v)); }) : __list.call(__B, v)); window.mail = { notify: async () => {}, setUnread: async () => {} }; __B.demo = false; __poll(); __B.demo = true; delete window.mail; if (typeof __held !== 'function') throw new Error('no poll on its way'); __B.accounts = async () => [{ ...(await __acc.call(__B))[0], email: 'other@example.edu' }]; return Promise.resolve(__press('sign-out')).then(() => { __held(); return new Promise((r) => setTimeout(r, 50)); })`,
    undefined,
    0,
  ],
  [
    'poll cut none',
    `window.__seen = []; window.__obs = new MutationObserver(() => { for (const r of document.querySelectorAll('.row')) if (!r.textContent.includes('Other only')) __seen.push(r.textContent.slice(0, 40)); }); __obs.observe(document.body, { childList: true, subtree: true, characterData: true }); __B.list = (v) => (__S.account?.email === 'other@example.edu' ? new Promise((r) => setTimeout(() => r([{ id: 'oo1', uid: 1, folder: 'inbox', subject: 'Other only', from: { name: 'O', address: 'o@x.y' }, to: [], snippet: '', date: Date.now(), unread: false, starred: false, list: false, count: 1, size: 1 }]), 300)) : __list.call(__B, v)); return ${DEMO_IN}.then(() => __until(() => __S.account?.email === 'other@example.edu' && !__S.loading)).then(() => { __obs.disconnect(); if (__seen.length) throw new Error('the last account poll shown: ' + __seen.slice(0, 3)); document.activeElement?.blur(); __key('/'); return __until(() => __S.screen === 'search'); }).then(() => { const r = [...document.querySelectorAll('.recent')].map((x) => x.textContent); __key('Escape'); if (r.length) throw new Error('the last account searches: ' + r); })`,
    undefined,
    0,
  ],
  [
    'poll cut back',
    `window.__obs?.disconnect(); __B.list = __list; __B.accounts = __acc; return Promise.resolve(__press('sign-out')).then(() => ${DEMO_IN}).then(() => __until(() => __S.account?.email === __me && !!document.querySelector('.row')))`,
    '.row',
    0,
  ],
  // a login that died goes with its account: signed out and in as another, no bar asks to log the last one in again
  [
    'login gone',
    `window.__me = __S.account.email; window.__acc = __B.accounts; window.__list = __B.list; __B.list = () => Promise.reject(new Error('SIGNIN_NEEDED Token has been expired or revoked.')); document.activeElement?.blur(); __key('g'); __key('a'); return __until(() => !!document.querySelector('.authbar')).then(() => { __B.list = __list; __B.accounts = async () => [{ ...(await __acc.call(__B))[0], email: 'other@example.edu' }]; return __press('sign-out'); }).then(() => ${DEMO_IN}).then(() => __until(() => __S.account?.email === 'other@example.edu' && !!document.querySelector('.row'))).then(() => { const bar = document.querySelector('.authbar'); if (bar) throw new Error('bar: ' + bar.textContent); })`,
    undefined,
    0,
  ],
  [
    'login gone back',
    `__B.accounts = __acc; return Promise.resolve(__press('sign-out')).then(() => ${DEMO_IN}).then(() => __until(() => __S.account?.email === __me && !!document.querySelector('.row')))`,
    '.row',
    0,
  ],
  // quit while a scheduled mail goes: at the next start it comes back for C, with word that it may not have gone
  [
    'sched cut',
    `__B.send = () => new Promise(() => {}); __run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail T', text: 'Mail T.' }); return Promise.resolve(__run('send-later', { at: __day(1) + 'T08:00' })).then(() => { const now = Date.now; Date.now = () => now() + 3 * 864e5; void __sendDue(); Date.now = now; if (JSON.parse(localStorage.getItem('dude:scheduled:' + __S.account.email) || '[]').length) throw new Error('not going'); })`,
    undefined,
    0,
  ],
  ['sched cut gone', 'location.reload()', undefined, 0],
  [
    'sched cut back',
    `return ${DEMO_IN}.then(() => __until(() => __toast() === 'maybe not sent. check Sent. C resume. Shift C new.')).then(() => { __key('c'); const v = __val('[data-c="text"]') || ''; __key('D', { ctrlKey: true, shiftKey: true }); if (!v.startsWith('Mail T.')) throw new Error('C gave: ' + v); })`,
    '.row',
    0,
  ],
  // the page dies (a crash: nothing it writes at the end is kept) while a send waits out its undo: at the next start it
  // comes back for C, with word that it may not have gone
  [
    'crash wait',
    `__run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail X', text: 'Mail X.' }); ${SEND_60}; if (__S.composer) throw new Error('not waiting'); Storage.prototype.setItem = Storage.prototype.removeItem = () => {}`,
    undefined,
    0,
  ],
  ['crash wait gone', 'location.reload()', undefined, 0],
  [
    'crash wait back',
    `return ${DEMO_IN}.then(() => __until(() => __toast() === 'maybe not sent. check Sent. C resume. Shift C new.')).then(() => { __key('c'); const v = __val('[data-c="text"]') || ''; __key('D', { ctrlKey: true, shiftKey: true }); if (!v.startsWith('Mail X.')) throw new Error('C gave: ' + v); })`,
    '.row',
    0,
  ],
  // an old scheduled mail never said its account: kept as a draft for C, it goes to no account's Drafts, not even after
  // more restarts, until C resumes it. Then it's a mail of the account you're in: kept again (its save failed), the next
  // start saves it as any other
  [
    'old sched',
    `localStorage.setItem('dude:scheduled', JSON.stringify([{ at: Date.now() + 864e5, msg: { to: 'maya.lindqvist@example.edu', subject: 'Mail U', text: 'Mail U.' } }]))`,
    undefined,
    0,
  ],
  ['old sched gone', 'location.reload()', undefined, 0],
  [
    'old sched back',
    `window.__saved = []; __B.saveDraft = async (m) => (__saved.push(m.subject), { uid: 700 + __saved.length }); __B.deleteDraft = async () => {}; return ${DEMO_IN}.then(() => __until(() => __toast() === 'old scheduled mail not sent. kept as draft. C resume. Shift C new.')).then(() => new Promise((r) => setTimeout(r, 50))).then(() => { if (__saved.length) throw new Error('saved: ' + __saved); })`,
    undefined,
    0,
  ],
  ['old sched again', 'location.reload()', undefined, 0],
  [
    'old sched still',
    `window.__saved = []; __B.saveDraft = async (m) => (__saved.push(m.subject), { uid: 700 + __saved.length }); __B.deleteDraft = async () => {}; return ${DEMO_IN}.then(() => __until(() => __toast() === 'old scheduled mail not sent. kept as draft. C resume. Shift C new.')).then(() => new Promise((r) => setTimeout(r, 50))).then(() => { if (__saved.length) throw new Error('saved after another restart: ' + __saved); window.__tried = 0; __B.saveDraft = () => (__tried++, Promise.reject(new Error('offline'))); document.activeElement?.blur(); __key('c'); const v = __val('[data-c="text"]') || ''; document.activeElement?.blur(); __key('Escape'); if (!v.startsWith('Mail U.')) throw new Error('C gave: ' + v); return __until(() => __tried > 0); }).then(() => new Promise((r) => setTimeout(r)))`,
    undefined,
    0,
  ],
  ['old sched resumed', 'location.reload()', undefined, 0],
  [
    'old sched mine',
    `window.__saved = []; __B.saveDraft = async (m) => (__saved.push(m.subject), { uid: 700 + __saved.length }); __B.deleteDraft = async () => {}; return ${DEMO_IN}.then(() => __until(() => __toast() === 'draft kept. C resume. Shift C new.' && __saved.includes('Mail U'))).then(() => { document.activeElement?.blur(); __key('c'); const v = __val('[data-c="text"]') || ''; ${AWAY_0}; if (!v.startsWith('Mail U.')) throw new Error('C gave: ' + v); })`,
    '.row',
    0,
  ],
  // sign out and back in while two sends are on the wire: neither comes back for C, and nothing says it may not have
  // gone. Then one lands and says sent., and the other fails and comes back for C, with word why, as on any send
  [
    'wire back',
    `window.__me = __S.account.email; window.__held = []; window.__send3 = __B.send; __B.send = (m) => new Promise((ok, no) => __held.push({ s: m.subject, ok, no })); __run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail Y', text: 'Mail Y.' }); ${SEND_0}; __run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail Z', text: 'Mail Z.' }); ${SEND_0}; return __until(() => __held.length === 2).then(() => { window.__said = []; window.__sayObs = new MutationObserver((ms) => ms.forEach((m) => __said.push(...m.addedNodes))); __sayObs.observe(document.getElementById('toast'), { childList: true }); return __press('sign-out'); }).then(() => ${DEMO_IN}).then(() => __until(() => __S.account?.email === __me && !!document.querySelector('.row'))).then(() => new Promise((r) => setTimeout(r, 300))).then(() => { document.activeElement?.blur(); __key('c'); const v = __val('[data-c="subject"]'), said = __said.map((n) => n.textContent).filter((t) => /not sent|kept/.test(t)); document.activeElement?.blur(); __key('Escape'); if (v || said.length) throw new Error('offered while on the wire: ' + [v, ...said]); })`,
    '.row',
    0,
  ],
  [
    'wire back lands',
    `__held.find((x) => x.s === 'Mail Y').ok(); return __until(() => __toast() === 'sent.').then(() => { __held.find((x) => x.s === 'Mail Z').no(new Error('no network')); return __until(() => __toast() === 'not sent: no network. draft kept. C resume. Shift C new.'); }).then(() => { __sayObs.disconnect(); __B.send = __send3; document.activeElement?.blur(); __key('c'); const v = __val('[data-c="text"]') || ''; __key('D', { ctrlKey: true, shiftKey: true }); if (!v.startsWith('Mail Z.')) throw new Error('C gave: ' + v); const left = localStorage.getItem('dude:outbox:' + __me); if (left) throw new Error('outbox: ' + left); })`,
    '.row',
    0,
  ],
  // a mail open at the quit: the next start's save replaces its copy, so Drafts holds the mail once
  [
    'dup write',
    `localStorage.removeItem('smoke:drafts'); window.__saves = 0; window.__dd = () => JSON.parse(localStorage.getItem('smoke:drafts') || '{}'); __B.saveDraft = async (m) => { __saves++; const d = __dd(), u = Math.max(800, ...Object.keys(d).map(Number)) + 1; d[u] = { subject: m.subject, messageId: m.messageId }; if (m.replaceUid) delete d[m.replaceUid]; localStorage.setItem('smoke:drafts', JSON.stringify(d)); return { uid: u }; }; __B.deleteDraft = async (u, k) => { const d = __dd(); for (const x of Object.keys(d)) if (+x === u || (k && d[x].messageId.includes('.' + k + '.'))) delete d[x]; localStorage.setItem('smoke:drafts', JSON.stringify(d)); }; window.__list1 = __B.list; __B.list = (v) => (v === 'drafts' ? Promise.resolve(Object.entries(__dd()).map(([u, m]) => ({ id: 'dr' + u, uid: +u, uids: [+u], folder: 'drafts', draft: true, subject: m.subject, messageId: m.messageId, key: m.messageId, from: { name: 'Me', address: 'me@x.y' }, to: [], snippet: '', date: Date.now(), unread: false, count: 1 }))) : __list1.call(__B, v)); __run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail D', text: 'Mail D.' }); document.activeElement?.blur(); __key('Escape'); return __until(() => Object.keys(__dd()).length === 1).then(() => new Promise((r) => setTimeout(r))).then(() => { document.activeElement?.blur(); __key('c'); return __until(() => __val('[data-c="text"]')?.startsWith('Mail D.')); })`,
    undefined,
    0,
  ],
  ['dup gone', 'location.reload()', undefined, 0],
  [
    'dup back',
    `window.__saves = 0; window.__dd = () => JSON.parse(localStorage.getItem('smoke:drafts') || '{}'); __B.saveDraft = async (m) => { __saves++; const d = __dd(), u = Math.max(800, ...Object.keys(d).map(Number)) + 1; d[u] = { subject: m.subject, messageId: m.messageId }; if (m.replaceUid) delete d[m.replaceUid]; localStorage.setItem('smoke:drafts', JSON.stringify(d)); return { uid: u }; }; __B.deleteDraft = async (u, k) => { const d = __dd(); for (const x of Object.keys(d)) if (+x === u || (k && d[x].messageId.includes('.' + k + '.'))) delete d[x]; localStorage.setItem('smoke:drafts', JSON.stringify(d)); }; window.__list1 = __B.list; __B.list = (v) => (v === 'drafts' ? Promise.resolve(Object.entries(__dd()).map(([u, m]) => ({ id: 'dr' + u, uid: +u, uids: [+u], folder: 'drafts', draft: true, subject: m.subject, messageId: m.messageId, key: m.messageId, from: { name: 'Me', address: 'me@x.y' }, to: [], snippet: '', date: Date.now(), unread: false, count: 1 }))) : __list1.call(__B, v)); return ${DEMO_IN}.then(() => __until(() => __toast() === 'draft kept. C resume. Shift C new.' && __saves > 0)).then(() => new Promise((r) => setTimeout(r, 50))).then(() => { const d = Object.entries(__dd()); if (d.length !== 1) throw new Error('copies in Drafts: ' + d.map(([u, m]) => u + ' ' + m.subject)); document.activeElement?.blur(); __key('c'); const v = __val('[data-c="text"]') || ''; ${AWAY_0}; if (!v.startsWith('Mail D.')) throw new Error('C gave: ' + v); })`,
    '.row',
    0,
  ],
  // nothing is saved at the quit: the words typed since the last save wait in localStorage, and the next start puts them
  // in Drafts over dude's own copy
  [
    'nosave write',
    `localStorage.removeItem('smoke:drafts'); window.__saves = 0; window.__dd = () => JSON.parse(localStorage.getItem('smoke:drafts') || '{}'); __B.saveDraft = async (m) => { __saves++; const d = __dd(), u = Math.max(800, ...Object.keys(d).map(Number)) + 1; d[u] = { subject: m.subject, messageId: m.messageId, text: m.text }; if (m.replaceUid) delete d[m.replaceUid]; localStorage.setItem('smoke:drafts', JSON.stringify(d)); return { uid: u }; }; __B.deleteDraft = async (u, k) => { const d = __dd(); for (const x of Object.keys(d)) if (+x === u || (k && d[x].messageId.includes('.' + k + '.'))) delete d[x]; localStorage.setItem('smoke:drafts', JSON.stringify(d)); }; window.__list1 = __B.list; __B.list = (v) => (v === 'drafts' ? Promise.resolve(Object.entries(__dd()).map(([u, m]) => ({ id: 'dr' + u, uid: +u, uids: [+u], mids: [m.messageId], folder: 'drafts', draft: true, subject: m.subject, messageId: m.messageId, key: m.messageId, from: { name: 'Me', address: 'me@x.y' }, to: [], snippet: '', date: Date.now(), unread: false, count: 1 }))) : __list1.call(__B, v)); __run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail G', text: 'Mail G.' }); document.activeElement?.blur(); __key('Escape'); return __until(() => Object.keys(__dd()).length === 1).then(() => new Promise((r) => setTimeout(r))).then(() => { document.activeElement?.blur(); __key('c'); return __until(() => __val('[data-c="text"]')?.startsWith('Mail G.')); }).then(() => { __type('[data-c="text"]', 'Mail G. More words.'); })`,
    undefined,
    0,
  ],
  ['nosave gone', 'location.reload()', undefined, 0],
  [
    'nosave back',
    `const before = Object.values(JSON.parse(localStorage.getItem('smoke:drafts') || '{}')).map((m) => m.text.split('\\n')[0]); if (before.join() !== 'Mail G.') throw new Error('Drafts at the quit: ' + before); window.__saves = 0; window.__dd = () => JSON.parse(localStorage.getItem('smoke:drafts') || '{}'); __B.saveDraft = async (m) => { __saves++; const d = __dd(), u = Math.max(800, ...Object.keys(d).map(Number)) + 1; d[u] = { subject: m.subject, messageId: m.messageId, text: m.text }; if (m.replaceUid) delete d[m.replaceUid]; localStorage.setItem('smoke:drafts', JSON.stringify(d)); return { uid: u }; }; __B.deleteDraft = async (u, k) => { const d = __dd(); for (const x of Object.keys(d)) if (+x === u || (k && d[x].messageId.includes('.' + k + '.'))) delete d[x]; localStorage.setItem('smoke:drafts', JSON.stringify(d)); }; window.__list1 = __B.list; __B.list = (v) => (v === 'drafts' ? Promise.resolve(Object.entries(__dd()).map(([u, m]) => ({ id: 'dr' + u, uid: +u, uids: [+u], mids: [m.messageId], folder: 'drafts', draft: true, subject: m.subject, messageId: m.messageId, key: m.messageId, from: { name: 'Me', address: 'me@x.y' }, to: [], snippet: '', date: Date.now(), unread: false, count: 1 }))) : __list1.call(__B, v)); return ${DEMO_IN}.then(() => __until(() => __toast() === 'draft kept. C resume. Shift C new.' && __saves > 0)).then(() => new Promise((r) => setTimeout(r, 50))).then(() => { const t = Object.values(__dd()).map((m) => m.text.split('\\n')[0]); if (t.join() !== 'Mail G. More words.') throw new Error('Drafts after the start: ' + t); document.activeElement?.blur(); __key('c'); const v = __val('[data-c="text"]') || ''; ${AWAY_0}; if (!v.startsWith('Mail G. More words.')) throw new Error('C gave: ' + v); })`,
    '.row',
    0,
  ],
  // a save on its way at the quit (its answer never came): its copy is dude's all the same, known by its Message-ID. The
  // next start replaces it, so Drafts holds the mail once
  [
    'flight write',
    `localStorage.removeItem('smoke:drafts'); window.__saves = 0; window.__dd = () => JSON.parse(localStorage.getItem('smoke:drafts') || '{}'); __B.saveDraft = async (m) => { __saves++; const d = __dd(), u = Math.max(800, ...Object.keys(d).map(Number)) + 1; d[u] = { subject: m.subject, messageId: m.messageId, text: m.text }; if (m.replaceUid) delete d[m.replaceUid]; localStorage.setItem('smoke:drafts', JSON.stringify(d)); return { uid: u }; }; __B.deleteDraft = async (u, k) => { const d = __dd(); for (const x of Object.keys(d)) if (+x === u || (k && d[x].messageId.includes('.' + k + '.'))) delete d[x]; localStorage.setItem('smoke:drafts', JSON.stringify(d)); }; window.__list1 = __B.list; __B.list = (v) => (v === 'drafts' ? Promise.resolve(Object.entries(__dd()).map(([u, m]) => ({ id: 'dr' + u, uid: +u, uids: [+u], mids: [m.messageId], folder: 'drafts', draft: true, subject: m.subject, messageId: m.messageId, key: m.messageId, from: { name: 'Me', address: 'me@x.y' }, to: [], snippet: '', date: Date.now(), unread: false, count: 1 }))) : __list1.call(__B, v)); __run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail H', text: 'Mail H.' }); document.activeElement?.blur(); __key('Escape'); return __until(() => Object.keys(__dd()).length === 1).then(() => new Promise((r) => setTimeout(r))).then(() => { document.activeElement?.blur(); __key('c'); return __until(() => __val('[data-c="text"]')?.startsWith('Mail H.')); }).then(() => { __type('[data-c="text"]', 'Mail H. On its way.'); const save = __B.saveDraft; __B.saveDraft = (m) => { void save(m); return new Promise(() => {}); }; document.activeElement?.blur(); __key('Escape'); return __until(() => __saves === 2); })`,
    undefined,
    0,
  ],
  ['flight gone', 'location.reload()', undefined, 0],
  [
    'flight back',
    `const before = Object.values(JSON.parse(localStorage.getItem('smoke:drafts') || '{}')).map((m) => m.text.split('\\n')[0]); if (before.join() !== 'Mail H. On its way.') throw new Error('Drafts at the quit: ' + before); window.__saves = 0; window.__dd = () => JSON.parse(localStorage.getItem('smoke:drafts') || '{}'); __B.saveDraft = async (m) => { __saves++; const d = __dd(), u = Math.max(800, ...Object.keys(d).map(Number)) + 1; d[u] = { subject: m.subject, messageId: m.messageId, text: m.text }; if (m.replaceUid) delete d[m.replaceUid]; localStorage.setItem('smoke:drafts', JSON.stringify(d)); return { uid: u }; }; __B.deleteDraft = async (u, k) => { const d = __dd(); for (const x of Object.keys(d)) if (+x === u || (k && d[x].messageId.includes('.' + k + '.'))) delete d[x]; localStorage.setItem('smoke:drafts', JSON.stringify(d)); }; window.__list1 = __B.list; __B.list = (v) => (v === 'drafts' ? Promise.resolve(Object.entries(__dd()).map(([u, m]) => ({ id: 'dr' + u, uid: +u, uids: [+u], mids: [m.messageId], folder: 'drafts', draft: true, subject: m.subject, messageId: m.messageId, key: m.messageId, from: { name: 'Me', address: 'me@x.y' }, to: [], snippet: '', date: Date.now(), unread: false, count: 1 }))) : __list1.call(__B, v)); return ${DEMO_IN}.then(() => __until(() => __toast() === 'draft kept. C resume. Shift C new.' && __saves > 0)).then(() => new Promise((r) => setTimeout(r, 50))).then(() => { const t = Object.values(__dd()).map((m) => m.text.split('\\n')[0]); if (t.join() !== 'Mail H. On its way.') throw new Error('Drafts after the start: ' + t); document.activeElement?.blur(); __key('c'); const v = __val('[data-c="text"]') || ''; ${AWAY_0}; if (!v.startsWith('Mail H. On its way.')) throw new Error('C gave: ' + v); })`,
    '.row',
    0,
  ],
  // the same, but the save on its way added its copy and never deleted the one before: both are dude's, and the next
  // start leaves one
  [
    'flight2 write',
    `localStorage.removeItem('smoke:drafts'); window.__saves = 0; window.__dd = () => JSON.parse(localStorage.getItem('smoke:drafts') || '{}'); __B.saveDraft = async (m) => { __saves++; const d = __dd(), u = Math.max(800, ...Object.keys(d).map(Number)) + 1; d[u] = { subject: m.subject, messageId: m.messageId, text: m.text }; if (m.replaceUid) delete d[m.replaceUid]; localStorage.setItem('smoke:drafts', JSON.stringify(d)); return { uid: u }; }; __B.deleteDraft = async (u, k) => { const d = __dd(); for (const x of Object.keys(d)) if (+x === u || (k && d[x].messageId.includes('.' + k + '.'))) delete d[x]; localStorage.setItem('smoke:drafts', JSON.stringify(d)); }; window.__list1 = __B.list; __B.list = (v) => (v === 'drafts' ? Promise.resolve(Object.entries(__dd()).map(([u, m]) => ({ id: 'dr' + u, uid: +u, uids: [+u], mids: [m.messageId], folder: 'drafts', draft: true, subject: m.subject, messageId: m.messageId, key: m.messageId, from: { name: 'Me', address: 'me@x.y' }, to: [], snippet: '', date: Date.now(), unread: false, count: 1 }))) : __list1.call(__B, v)); __run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail J', text: 'Mail J.' }); document.activeElement?.blur(); __key('Escape'); return __until(() => Object.keys(__dd()).length === 1).then(() => new Promise((r) => setTimeout(r))).then(() => { document.activeElement?.blur(); __key('c'); return __until(() => __val('[data-c="text"]')?.startsWith('Mail J.')); }).then(() => { __type('[data-c="text"]', 'Mail J. On its way.'); const save = __B.saveDraft; __B.saveDraft = (m) => { void save({ ...m, replaceUid: undefined }); return new Promise(() => {}); }; document.activeElement?.blur(); __key('Escape'); return __until(() => __saves === 2); })`,
    undefined,
    0,
  ],
  ['flight2 gone', 'location.reload()', undefined, 0],
  [
    'flight2 back',
    `const before = Object.values(JSON.parse(localStorage.getItem('smoke:drafts') || '{}')).map((m) => m.text.split('\\n')[0]); if (before.join() !== 'Mail J.,Mail J. On its way.') throw new Error('Drafts at the quit: ' + before); window.__saves = 0; window.__dd = () => JSON.parse(localStorage.getItem('smoke:drafts') || '{}'); __B.saveDraft = async (m) => { __saves++; const d = __dd(), u = Math.max(800, ...Object.keys(d).map(Number)) + 1; d[u] = { subject: m.subject, messageId: m.messageId, text: m.text }; if (m.replaceUid) delete d[m.replaceUid]; localStorage.setItem('smoke:drafts', JSON.stringify(d)); return { uid: u }; }; __B.deleteDraft = async (u, k) => { const d = __dd(); for (const x of Object.keys(d)) if (+x === u || (k && d[x].messageId.includes('.' + k + '.'))) delete d[x]; localStorage.setItem('smoke:drafts', JSON.stringify(d)); }; window.__list1 = __B.list; __B.list = (v) => (v === 'drafts' ? Promise.resolve(Object.entries(__dd()).map(([u, m]) => ({ id: 'dr' + u, uid: +u, uids: [+u], mids: [m.messageId], folder: 'drafts', draft: true, subject: m.subject, messageId: m.messageId, key: m.messageId, from: { name: 'Me', address: 'me@x.y' }, to: [], snippet: '', date: Date.now(), unread: false, count: 1 }))) : __list1.call(__B, v)); return ${DEMO_IN}.then(() => __until(() => __toast() === 'draft kept. C resume. Shift C new.' && __saves > 0)).then(() => new Promise((r) => setTimeout(r, 50))).then(() => { const t = Object.values(__dd()).map((m) => m.text.split('\\n')[0]); if (t.join() !== 'Mail J. On its way.') throw new Error('Drafts after the start: ' + t); document.activeElement?.blur(); __key('c'); const v = __val('[data-c="text"]') || ''; ${AWAY_0}; if (!v.startsWith('Mail J. On its way.')) throw new Error('C gave: ' + v); })`,
    '.row',
    0,
  ],
  // a mail open at the quit, then changed in another app, which keeps its Message-ID: the next start doesn't put dude's
  // words over that app's. Both stay in Drafts, and the start says so. Thrown away, dude's goes alone
  [
    'theirs write',
    `localStorage.removeItem('smoke:drafts'); window.__saves = 0; window.__dd = () => JSON.parse(localStorage.getItem('smoke:drafts') || '{}'); __B.saveDraft = async (m) => { __saves++; const d = __dd(), u = Math.max(800, ...Object.keys(d).map(Number)) + 1; d[u] = { subject: m.subject, messageId: m.messageId, text: m.text }; if (m.replaceUid) delete d[m.replaceUid]; localStorage.setItem('smoke:drafts', JSON.stringify(d)); return { uid: u }; }; __B.deleteDraft = async (u, k) => { const d = __dd(); for (const x of Object.keys(d)) if (+x === u || (k && d[x].messageId.includes('.' + k + '.'))) delete d[x]; localStorage.setItem('smoke:drafts', JSON.stringify(d)); }; window.__list1 = __B.list; __B.list = (v) => (v === 'drafts' ? Promise.resolve(Object.entries(__dd()).map(([u, m]) => ({ id: 'dr' + u, uid: +u, uids: [+u], mids: [m.messageId], folder: 'drafts', draft: true, subject: m.subject, messageId: m.messageId, key: m.messageId, from: { name: 'Me', address: 'me@x.y' }, to: [], snippet: '', date: Date.now(), unread: false, count: 1 }))) : __list1.call(__B, v)); __run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail E', text: 'Mail E.' }); document.activeElement?.blur(); __key('Escape'); return __until(() => Object.keys(__dd()).length === 1).then(() => new Promise((r) => setTimeout(r))).then(() => { document.activeElement?.blur(); __key('c'); return __until(() => __val('[data-c="text"]')?.startsWith('Mail E.')); }).then(() => { __B.saveDraft = () => Promise.reject(new Error('offline')); })`,
    undefined,
    0,
  ],
  ['theirs gone', 'location.reload()', undefined, 0],
  [
    'theirs back',
    `const d = JSON.parse(localStorage.getItem('smoke:drafts')), [u] = Object.keys(d); d[+u + 1] = { ...d[u], text: 'Phone words.' }; delete d[u]; localStorage.setItem('smoke:drafts', JSON.stringify(d)); window.__saves = 0; window.__dd = () => JSON.parse(localStorage.getItem('smoke:drafts') || '{}'); __B.saveDraft = async (m) => { __saves++; const d = __dd(), u = Math.max(800, ...Object.keys(d).map(Number)) + 1; d[u] = { subject: m.subject, messageId: m.messageId, text: m.text }; if (m.replaceUid) delete d[m.replaceUid]; localStorage.setItem('smoke:drafts', JSON.stringify(d)); return { uid: u }; }; __B.deleteDraft = async (u, k) => { const d = __dd(); for (const x of Object.keys(d)) if (+x === u || (k && d[x].messageId.includes('.' + k + '.'))) delete d[x]; localStorage.setItem('smoke:drafts', JSON.stringify(d)); }; window.__list1 = __B.list; __B.list = (v) => (v === 'drafts' ? Promise.resolve(Object.entries(__dd()).map(([u, m]) => ({ id: 'dr' + u, uid: +u, uids: [+u], mids: [m.messageId], folder: 'drafts', draft: true, subject: m.subject, messageId: m.messageId, key: m.messageId, from: { name: 'Me', address: 'me@x.y' }, to: [], snippet: '', date: Date.now(), unread: false, count: 1 }))) : __list1.call(__B, v)); return ${DEMO_IN}.then(() => __until(() => __toast() === 'changed elsewhere too. both copies kept. C resume. Shift C new.' && __saves > 0)).then(() => new Promise((r) => setTimeout(r, 50))).then(() => { const t = Object.values(__dd()).map((m) => m.text.split('\\n')[0]); if (t.length !== 2 || !t.includes('Phone words.')) throw new Error('Drafts: ' + t); document.activeElement?.blur(); __key('c'); const v = __val('[data-c="text"]') || ''; ${AWAY_0}; if (!v.startsWith('Mail E.')) throw new Error('C gave: ' + v); return __until(() => Object.keys(__dd()).length === 1); }).then(() => { const t = Object.values(__dd()).map((m) => m.text); if (t[0] !== 'Phone words.') throw new Error('Drafts after the throw away: ' + t); })`,
    '.row',
    0,
  ],
  // localStorage full (kept mails with big files can fill it): a check of the inbox, and a load of it, still finish.
  // Only the list kept for the next start's first look is left out. A scheduled mail whose send fails, with no room to
  // go back on its list, stays in the outbox: the next start gives it back for C
  [
    'full sched',
    `window.__send4 = __B.send; __B.send = (m) => (m.subject === 'Mail F' ? Promise.reject(new Error('offline')) : __send4.call(__B, m)); __run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail F', text: 'Mail F.' }); return Promise.resolve(__run('send-later', { at: __day(1) + 'T08:00' })).then(() => { const set = Storage.prototype.setItem, now = Date.now; Storage.prototype.setItem = function (k, v) { if (k.startsWith('dude:scheduled:') && v.includes('Mail F')) throw new DOMException('full', 'QuotaExceededError'); return set.call(this, k, v); }; Date.now = () => now() + 3 * 864e5; return __sendDue().catch(() => {}).finally(() => { Date.now = now; Storage.prototype.setItem = set; __B.send = __send4; }); }).then(() => { if (!Object.keys(localStorage).some((k) => /^dude:(scheduled|outbox):/.test(k) && localStorage.getItem(k).includes('Mail F'))) throw new Error('Mail F lost'); })`,
    undefined,
    0,
  ],
  ['full sched gone', 'location.reload()', undefined, 0],
  [
    'full sched back',
    `return ${DEMO_IN}.then(() => __until(() => __toast() === 'maybe not sent. check Sent. C resume. Shift C new.')).then(() => { document.activeElement?.blur(); __key('c'); const v = __val('[data-c="text"]') || ''; __key('D', { ctrlKey: true, shiftKey: true }); if (!v.startsWith('Mail F.')) throw new Error('C gave: ' + v); })`,
    '.row',
    0,
  ],
  [
    'full poll',
    `window.__fill = () => { let n = 0, k = ''; for (const size of [1 << 18, 1 << 12, 1 << 6]) { try { for (;;) { localStorage.setItem('smoke:fill' + n, 'x'.repeat(size)); k = 'smoke:fill' + n++; } } catch {} } let lo = localStorage.getItem(k).length, hi = lo + 256; while (lo < hi) { const m = (lo + hi + 1) >> 1; try { localStorage.setItem(k, 'x'.repeat(m)); lo = m; } catch { hi = m - 1; } } }; window.__unfill = () => { for (const k of Object.keys(localStorage)) if (k.startsWith('smoke:fill')) localStorage.removeItem(k); }; window.__unread = null; window.mail = { notify: async () => {}, setUnread: async (n) => { __unread = n; } }; __B.demo = false; __fill(); let p; try { p = __poll(); } finally { __B.demo = true; delete window.mail; } return p.then(() => null, (e) => e).then((e) => { __unfill(); if (e || __unread === null) throw new Error('the check stopped: ' + (e?.name || 'no unread count')); })`,
    undefined,
    0,
  ],
  [
    'full load',
    `document.activeElement?.blur(); __key('g'); __key('a'); return __until(() => __S.view === 'all' && !__S.loading).then(() => { __B.demo = false; __fill(); __key('g'); __key('i'); return __until(() => __S.view === 'inbox' && !__S.loading && !!document.querySelector('.row')); }).then(() => new Promise((r) => setTimeout(r, 50))).finally(() => { __B.demo = true; __unfill(); })`,
    '.row',
    0,
  ],
  // with localStorage full, what the user does still happens: a search runs, the calendar pane opens, and an event with
  // a mail on it goes into the calendar once. Only the recent search, the pane for the next start and the link to the
  // mail are left out, and the event says so. What can't happen without the store (a mute) says so
  [
    'full search',
    `window.__fill = () => { let n = 0, k = ''; for (const size of [1 << 18, 1 << 12, 1 << 6]) { try { for (;;) { localStorage.setItem('smoke:fill' + n, 'x'.repeat(size)); k = 'smoke:fill' + n++; } } catch {} } let lo = localStorage.getItem(k).length, hi = lo + 256; while (lo < hi) { const m = (lo + hi + 1) >> 1; try { localStorage.setItem(k, 'x'.repeat(m)); lo = m; } catch { hi = m - 1; } } }; window.__unfill = () => { for (const k of Object.keys(localStorage)) if (k.startsWith('smoke:fill')) localStorage.removeItem(k); }; document.activeElement?.blur(); __key('/'); return __until(() => !!document.querySelector('.sq')).then(() => { __type('.sq', 'maya'); __fill(); try { __key('Enter'); } finally { __unfill(); } return __until(() => __S.search?.q === 'maya', 2000); }).then(() => { document.activeElement?.blur(); __key('Escape'); })`,
    '.row',
    300,
  ],
  [
    'full pane',
    `document.activeElement?.blur(); if (__S.pane === 'calendar') __key('0'); if (__S.pane === 'calendar') throw new Error('calendar open'); __fill(); try { __key('0'); } finally { __unfill(); } if (__S.pane !== 'calendar') throw new Error('pane ' + __S.pane); if (__toast() === 'storage full. not done.') throw new Error('toast: ' + __toast()); __key('0')`,
    undefined,
    300,
  ],
  [
    'full mute',
    `document.activeElement?.blur(); __key('k', { ctrlKey: true }); return __until(() => document.querySelector('.cmd input')).then(() => { __type('.cmd input', 'Mute'); return __until(() => [...document.querySelectorAll('.cmd li')].find((l) => l.querySelector('.t')?.textContent === 'Mute'), 1000).catch(() => { throw new Error('no palette row Mute'); }); }).then((li) => { window.__m0 = localStorage.getItem('dude:muted'); __fill(); try { li.click(); } finally { __unfill(); } return __until(() => __toast() === 'storage full. not done.', 1000); }).then(() => { if (localStorage.getItem('dude:muted') !== __m0) throw new Error('muted'); })`,
    undefined,
    0,
  ],
  [
    'full event week',
    `document.activeElement?.blur(); __key('Escape'); if (__S.screen !== 'calendar') __key('2')`,
    '.wk',
    400,
  ],
  ['full event form', `document.activeElement?.blur(); __key('b')`, '[data-e="title"]', 300],
  [
    'full event picker',
    `__type('[data-e="title"]', 'Full event'); return __cmd('Attach Mail to Event')`,
    '.cmd input',
    200,
  ],
  ['full event pick', `__key('Enter')`, '.evform .tb-mail', 300],
  [
    'full event save',
    `window.__w0 = __calWrites.length; __fill(); document.activeElement.blur(); __key('Enter', { ctrlKey: true }); return __until(() => /^event|^calendar no take/.test(__toast()), 3000).finally(() => __unfill()).then(() => { if (__toast() !== 'event in calendar. storage full: mail not on it.') throw new Error('toast: ' + __toast()); if (__calWrites.length !== __w0 + 1) throw new Error('writes: ' + __calWrites.slice(__w0)); })`,
    undefined,
    0,
  ],
  // Z on a full store: nothing is undone, it says so, and the step stays for the next Z
  [
    'full undo',
    `document.activeElement?.blur(); __key('Escape'); window.__td9 = JSON.parse(localStorage.getItem('dude:todos'))[0]; return Promise.resolve(__run('remind-me', { target: __S.threads[__S.sel].id, at: __day(1) + 'T08:00' })).then(() => __run('delete-todo', { target: __td9.id }))`,
    undefined,
    300,
  ],
  [
    'full undo z',
    `const back = () => JSON.parse(localStorage.getItem('dude:todos')).some((t) => t.id === __td9.id); if (back()) throw new Error('not deleted'); __fill(); try { __key('z'); } finally { __unfill(); } return __until(() => __toast() === 'storage full. not done.', 1000).then(() => { if (back()) throw new Error('undone on a full store'); __key('z'); if (__toast() !== 'undone.' || !back()) throw new Error('next Z: ' + __toast()); })`,
    undefined,
    300,
  ],
  // a big send on the wire leaves room in localStorage: a quit then keeps the open mail. The send's copy kept for the
  // next start goes without its file, and the start says so
  [
    'room write',
    `window.__fill = () => { let n = 0, k = ''; for (const size of [1 << 18, 1 << 12, 1 << 6]) { try { for (;;) { localStorage.setItem('smoke:fill' + n, 'x'.repeat(size)); k = 'smoke:fill' + n++; } } catch {} } let lo = localStorage.getItem(k).length, hi = lo + 256; while (lo < hi) { const m = (lo + hi + 1) >> 1; try { localStorage.setItem(k, 'x'.repeat(m)); lo = m; } catch { hi = m - 1; } } }; window.__unfill = () => { for (const k of Object.keys(localStorage)) if (k.startsWith('smoke:fill')) localStorage.removeItem(k); }; window.__send5 = __B.send; __B.send = () => new Promise(() => {}); document.activeElement?.blur(); __run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail R', text: 'Mail R.' }); const click = HTMLInputElement.prototype.click; HTMLInputElement.prototype.click = function () { HTMLInputElement.prototype.click = click; const d = new DataTransfer(); d.items.add(new File(['b'.repeat(30000)], 'big.txt', { type: 'text/plain' })); this.files = d.files; this.onchange(); }; __press('attach-files'); return __until(() => __S.composer?.files?.length === 1 && !__S.composer.files[0].loading).then(() => { __fill(); const k = 'smoke:fill0'; localStorage.setItem(k, 'x'.repeat(localStorage.getItem(k).length - 45000)); ${SEND_0}; return __until(() => !__S.composer); }).then(() => { __run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail S', text: 'Mail S. ' + 'y'.repeat(6000) }); })`,
    undefined,
    300,
  ],
  ['kept reload', 'location.reload()', undefined, 0],
  [
    'room back',
    `window.__fill = () => { let n = 0, k = ''; for (const size of [1 << 18, 1 << 12, 1 << 6]) { try { for (;;) { localStorage.setItem('smoke:fill' + n, 'x'.repeat(size)); k = 'smoke:fill' + n++; } } catch {} } let lo = localStorage.getItem(k).length, hi = lo + 256; while (lo < hi) { const m = (lo + hi + 1) >> 1; try { localStorage.setItem(k, 'x'.repeat(m)); lo = m; } catch { hi = m - 1; } } }; window.__unfill = () => { for (const k of Object.keys(localStorage)) if (k.startsWith('smoke:fill')) localStorage.removeItem(k); }; __unfill(); return ${DEMO_IN}.then(() => __until(() => / C resume\\. Shift C new\\.$/.test(__toast()))).then(() => { if (__toast() !== 'maybe not sent. check Sent. 2 kept. files not kept: big.txt. add again. C resume. Shift C new.') throw new Error('toast: ' + __toast()); document.activeElement?.blur(); __key('c'); const r = __val('[data-c="subject"]'); __key('D', { ctrlKey: true, shiftKey: true }); __key('c'); const t = __val('[data-c="text"]') || ''; __key('D', { ctrlKey: true, shiftKey: true }); if (r !== 'Mail R' || !t.startsWith('Mail S. yyy')) throw new Error('C gave: ' + r + ', then: ' + t.slice(0, 12)); })`,
    '.row',
    0,
  ],
  // a quit with no room for the open mail's words, even with the inbox list kept for the first look gone (as a real
  // account keeps it): the next start says which mail, and a small one beside it (a send stopped in its undo wait) is
  // kept all the same
  [
    'told write',
    `window.__fill = () => { let n = 0, k = ''; for (const size of [1 << 18, 1 << 12, 1 << 6]) { try { for (;;) { localStorage.setItem('smoke:fill' + n, 'x'.repeat(size)); k = 'smoke:fill' + n++; } } catch {} } let lo = localStorage.getItem(k).length, hi = lo + 256; while (lo < hi) { const m = (lo + hi + 1) >> 1; try { localStorage.setItem(k, 'x'.repeat(m)); lo = m; } catch { hi = m - 1; } } }; window.__unfill = () => { for (const k of Object.keys(localStorage)) if (k.startsWith('smoke:fill')) localStorage.removeItem(k); }; document.activeElement?.blur(); const snap = 'dude:snap:' + __S.account.email; localStorage.setItem(snap, JSON.stringify([{ snippet: 's'.repeat(60000) }])); __run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail U', text: 'Mail U.' }); ${SEND_60}; if (__S.composer) throw new Error('not waiting'); __run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail T', text: ('y'.repeat(79) + '\\n').repeat(Math.ceil(localStorage.getItem(snap).length / 80) + 500) }); __fill()`,
    undefined,
    0,
  ],
  ['told gone', 'location.reload()', undefined, 0],
  [
    'told back',
    `window.__fill = () => { let n = 0, k = ''; for (const size of [1 << 18, 1 << 12, 1 << 6]) { try { for (;;) { localStorage.setItem('smoke:fill' + n, 'x'.repeat(size)); k = 'smoke:fill' + n++; } } catch {} } let lo = localStorage.getItem(k).length, hi = lo + 256; while (lo < hi) { const m = (lo + hi + 1) >> 1; try { localStorage.setItem(k, 'x'.repeat(m)); lo = m; } catch { hi = m - 1; } } }; window.__unfill = () => { for (const k of Object.keys(localStorage)) if (k.startsWith('smoke:fill')) localStorage.removeItem(k); }; __unfill(); return ${DEMO_IN}.then(() => __until(() => { const t = [...document.querySelectorAll('#toast > div')].map((d) => d.textContent); return t.includes('storage full at quit: “Mail T” not kept. check Drafts.') && t.includes('not sent: you quit before it went. C resume. Shift C new.'); })).then(() => { document.activeElement?.blur(); __key('c'); const v = __val('[data-c="subject"]'); __key('D', { ctrlKey: true, shiftKey: true }); if (v !== 'Mail U') throw new Error('C gave: ' + v); })`,
    '.row',
    0,
  ],
  // a reply open at the quit keeps no copy of the original's HTML: with 100k characters free and a 300k-character
  // original, the next start still gives it back
  [
    'quoted open',
    `document.activeElement?.blur(); __key('Escape'); window.__thr = __B.thread; __B.thread = (...a) => __thr.apply(__B, a).then((ms) => ms.map((m) => ({ ...m, html: '<p>' + 'h'.repeat(300000) + '</p>' }))); __key('j'); __key('Enter')`,
    '.msg',
    500,
  ],
  [
    'quoted write',
    `window.__fill = () => { let n = 0, k = ''; for (const size of [1 << 18, 1 << 12, 1 << 6]) { try { for (;;) { localStorage.setItem('smoke:fill' + n, 'x'.repeat(size)); k = 'smoke:fill' + n++; } } catch {} } let lo = localStorage.getItem(k).length, hi = lo + 256; while (lo < hi) { const m = (lo + hi + 1) >> 1; try { localStorage.setItem(k, 'x'.repeat(m)); lo = m; } catch { hi = m - 1; } } }; window.__unfill = () => { for (const k of Object.keys(localStorage)) if (k.startsWith('smoke:fill')) localStorage.removeItem(k); }; if (!(__S.msgs[0].html?.length > 300000)) throw new Error('no big original'); __run('reply', { text: 'Reply V.', target: __S.msgs[0].id }); return __until(() => __val('[data-c="text"]')?.startsWith('Reply V.')).then(() => { __fill(); const k = 'smoke:fill0'; localStorage.setItem(k, 'x'.repeat(localStorage.getItem(k).length - 100000)); })`,
    undefined,
    0,
  ],
  ['quoted gone', 'location.reload()', undefined, 0],
  [
    'quoted back',
    `window.__fill = () => { let n = 0, k = ''; for (const size of [1 << 18, 1 << 12, 1 << 6]) { try { for (;;) { localStorage.setItem('smoke:fill' + n, 'x'.repeat(size)); k = 'smoke:fill' + n++; } } catch {} } let lo = localStorage.getItem(k).length, hi = lo + 256; while (lo < hi) { const m = (lo + hi + 1) >> 1; try { localStorage.setItem(k, 'x'.repeat(m)); lo = m; } catch { hi = m - 1; } } }; window.__unfill = () => { for (const k of Object.keys(localStorage)) if (k.startsWith('smoke:fill')) localStorage.removeItem(k); }; __unfill(); return ${DEMO_IN}.then(() => __until(() => __toast() === 'draft kept. C resume. Shift C new.')).then(() => { document.activeElement?.blur(); __key('c'); const v = __val('[data-c="text"]') || ''; __key('D', { ctrlKey: true, shiftKey: true }); if (!v.startsWith('Reply V.')) throw new Error('C gave: ' + v.slice(0, 20)); })`,
    '.row',
    0,
  ],
  // a mail open at the quit whose file doesn't fit in localStorage: the next start doesn't put a copy without it over
  // the one in Drafts that has it. Both stay, and the start says so. Thrown away, the new one goes alone
  [
    'files write',
    `window.__fill = () => { let n = 0, k = ''; for (const size of [1 << 18, 1 << 12, 1 << 6]) { try { for (;;) { localStorage.setItem('smoke:fill' + n, 'x'.repeat(size)); k = 'smoke:fill' + n++; } } catch {} } let lo = localStorage.getItem(k).length, hi = lo + 256; while (lo < hi) { const m = (lo + hi + 1) >> 1; try { localStorage.setItem(k, 'x'.repeat(m)); lo = m; } catch { hi = m - 1; } } }; window.__unfill = () => { for (const k of Object.keys(localStorage)) if (k.startsWith('smoke:fill')) localStorage.removeItem(k); }; localStorage.removeItem('smoke:drafts'); window.__saves = 0; window.__dd = () => JSON.parse(localStorage.getItem('smoke:drafts') || '{}'); __B.saveDraft = async (m) => { __saves++; const d = __dd(), u = Math.max(800, ...Object.keys(d).map(Number)) + 1; d[u] = { subject: m.subject, messageId: m.messageId, text: m.text, files: (m.files || []).length }; if (m.replaceUid) delete d[m.replaceUid]; localStorage.setItem('smoke:drafts', JSON.stringify(d)); return { uid: u }; }; __B.deleteDraft = async (u, k) => { const d = __dd(); for (const x of Object.keys(d)) if (+x === u || (k && d[x].messageId.includes('.' + k + '.'))) delete d[x]; localStorage.setItem('smoke:drafts', JSON.stringify(d)); }; window.__list1 = __B.list; __B.list = (v) => (v === 'drafts' ? Promise.resolve(Object.entries(__dd()).map(([u, m]) => ({ id: 'dr' + u, uid: +u, uids: [+u], mids: [m.messageId], folder: 'drafts', draft: true, subject: m.subject, messageId: m.messageId, key: m.messageId, from: { name: 'Me', address: 'me@x.y' }, to: [], snippet: '', date: Date.now(), unread: false, count: 1 }))) : __list1.call(__B, v)); document.activeElement?.blur(); __run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail K', text: 'Mail K.' }); const click = HTMLInputElement.prototype.click; HTMLInputElement.prototype.click = function () { HTMLInputElement.prototype.click = click; const d = new DataTransfer(); d.items.add(new File(['b'.repeat(30000)], 'big.txt', { type: 'text/plain' })); this.files = d.files; this.onchange(); }; __press('attach-files'); return __until(() => __S.composer?.files?.length === 1).then(() => { document.activeElement?.blur(); __key('Escape'); return __until(() => Object.values(__dd()).some((m) => m.files === 1)); }).then(() => new Promise((r) => setTimeout(r))).then(() => { document.activeElement?.blur(); __key('c'); return __until(() => __val('[data-c="text"]')?.startsWith('Mail K.')); }).then(() => { __type('[data-c="text"]', 'Mail K. More.'); __fill(); const k = 'smoke:fill0'; localStorage.setItem(k, 'x'.repeat(localStorage.getItem(k).length - 10000)); })`,
    undefined,
    0,
  ],
  ['files gone', 'location.reload()', undefined, 0],
  [
    'files back',
    `window.__fill = () => { let n = 0, k = ''; for (const size of [1 << 18, 1 << 12, 1 << 6]) { try { for (;;) { localStorage.setItem('smoke:fill' + n, 'x'.repeat(size)); k = 'smoke:fill' + n++; } } catch {} } let lo = localStorage.getItem(k).length, hi = lo + 256; while (lo < hi) { const m = (lo + hi + 1) >> 1; try { localStorage.setItem(k, 'x'.repeat(m)); lo = m; } catch { hi = m - 1; } } }; window.__unfill = () => { for (const k of Object.keys(localStorage)) if (k.startsWith('smoke:fill')) localStorage.removeItem(k); }; __unfill(); window.__saves = 0; window.__dd = () => JSON.parse(localStorage.getItem('smoke:drafts') || '{}'); __B.saveDraft = async (m) => { __saves++; const d = __dd(), u = Math.max(800, ...Object.keys(d).map(Number)) + 1; d[u] = { subject: m.subject, messageId: m.messageId, text: m.text, files: (m.files || []).length }; if (m.replaceUid) delete d[m.replaceUid]; localStorage.setItem('smoke:drafts', JSON.stringify(d)); return { uid: u }; }; __B.deleteDraft = async (u, k) => { const d = __dd(); for (const x of Object.keys(d)) if (+x === u || (k && d[x].messageId.includes('.' + k + '.'))) delete d[x]; localStorage.setItem('smoke:drafts', JSON.stringify(d)); }; window.__list1 = __B.list; __B.list = (v) => (v === 'drafts' ? Promise.resolve(Object.entries(__dd()).map(([u, m]) => ({ id: 'dr' + u, uid: +u, uids: [+u], mids: [m.messageId], folder: 'drafts', draft: true, subject: m.subject, messageId: m.messageId, key: m.messageId, from: { name: 'Me', address: 'me@x.y' }, to: [], snippet: '', date: Date.now(), unread: false, count: 1 }))) : __list1.call(__B, v)); return ${DEMO_IN}.then(() => __until(() => __toast() === 'draft kept. files not kept: big.txt. copy in Drafts has them. C resume. Shift C new.' && __saves > 0)).then(() => new Promise((r) => setTimeout(r, 50))).then(() => { const d = Object.values(__dd()).map((m) => m.text.split('\\n')[0] + ' ' + m.files).sort(); if (d.join() !== 'Mail K. 1,Mail K. More. 0') throw new Error('Drafts after the start: ' + d); document.activeElement?.blur(); __key('c'); const v = __val('[data-c="text"]') || ''; ${AWAY_0}; if (!v.startsWith('Mail K. More.')) throw new Error('C gave: ' + v); return __until(() => Object.keys(__dd()).length === 1); }).then(() => { const d = Object.values(__dd()); if (d[0].files !== 1) throw new Error('the copy with the file went'); })`,
    '.row',
    0,
  ],
  // a send whose copy for the next start doesn't fit even without its files: no older send on the wire leaves the
  // outbox for it. The inbox list kept for the next start's first look goes first; still no room, it goes all the same,
  // and dude says to stay open till it's sent
  [
    'outbox keep',
    `window.__fill = () => { let n = 0, k = ''; for (const size of [1 << 18, 1 << 12, 1 << 6]) { try { for (;;) { localStorage.setItem('smoke:fill' + n, 'x'.repeat(size)); k = 'smoke:fill' + n++; } } catch {} } let lo = localStorage.getItem(k).length, hi = lo + 256; while (lo < hi) { const m = (lo + hi + 1) >> 1; try { localStorage.setItem(k, 'x'.repeat(m)); lo = m; } catch { hi = m - 1; } } }; window.__unfill = () => { for (const k of Object.keys(localStorage)) if (k.startsWith('smoke:fill')) localStorage.removeItem(k); }; const me = __S.account.email; window.__ob = () => JSON.parse(localStorage.getItem('dude:outbox:' + me) || '[]').map((x) => x.c.subject).join(); window.__set7 = localStorage.getItem('dude:settings'); localStorage.setItem('dude:settings', JSON.stringify({ ...JSON.parse(__set7), undoSeconds: 0 })); window.__send7 = __B.send; __B.send = () => new Promise(() => {}); document.activeElement?.blur(); __run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail W', text: 'Mail W. ' + 'w'.repeat(20000) }); __run('send'); if (__ob() !== 'Mail W') throw new Error('outbox: ' + __ob()); localStorage.setItem('dude:snap:' + me, JSON.stringify([{ snippet: 's'.repeat(60000) }])); __run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail X', text: 'Mail X.' }); __fill(); __run('send'); __unfill(); const t = [...document.querySelectorAll('#toast > div')].map((d) => d.textContent); if (__S.composer) throw new Error('not sent'); if (__ob() !== 'Mail W,Mail X') throw new Error('outbox: ' + __ob()); if (localStorage.getItem('dude:snap:' + me)) throw new Error('inbox list kept'); if (t.includes('storage full: keep dude open till sent.')) throw new Error('warned')`,
    undefined,
    0,
  ],
  [
    'outbox warn',
    `window.__fill = () => { let n = 0, k = ''; for (const size of [1 << 18, 1 << 12, 1 << 6]) { try { for (;;) { localStorage.setItem('smoke:fill' + n, 'x'.repeat(size)); k = 'smoke:fill' + n++; } } catch {} } let lo = localStorage.getItem(k).length, hi = lo + 256; while (lo < hi) { const m = (lo + hi + 1) >> 1; try { localStorage.setItem(k, 'x'.repeat(m)); lo = m; } catch { hi = m - 1; } } }; window.__unfill = () => { for (const k of Object.keys(localStorage)) if (k.startsWith('smoke:fill')) localStorage.removeItem(k); }; document.activeElement?.blur(); __run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail Y', text: 'Mail Y.' }); __fill(); __run('send'); __unfill(); const t = [...document.querySelectorAll('#toast > div')].map((d) => d.textContent); if (__S.composer) throw new Error('not sent'); if (!t.includes('storage full: keep dude open till sent.')) throw new Error('toasts: ' + t); if (__ob() !== 'Mail W,Mail X') throw new Error('outbox: ' + __ob())`,
    undefined,
    0,
  ],
  [
    'outbox due',
    `document.activeElement?.blur(); __run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail Z', text: 'Mail Z.' }); return Promise.resolve(__run('send-later', { at: __day(1) + 'T08:00' })).then(() => { const warns = () => [...document.querySelectorAll('#toast > div')].filter((d) => d.textContent === 'storage full: keep dude open till sent.'), was = warns(), set = Storage.prototype.setItem, now = Date.now; Storage.prototype.setItem = function (k, v) { if (k.startsWith('dude:outbox:') && v.includes('Mail Z')) throw new DOMException('full', 'QuotaExceededError'); return set.call(this, k, v); }; Date.now = () => now() + 3 * 864e5; try { void __sendDue(); } finally { Date.now = now; Storage.prototype.setItem = set; } return __until(() => warns().some((d) => !was.includes(d))); }).then(() => { if (__ob() !== 'Mail W,Mail X') throw new Error('outbox: ' + __ob()); })`,
    undefined,
    0,
  ],
  [
    'outbox clean',
    `__B.send = __send7; localStorage.setItem('dude:settings', __set7); localStorage.removeItem('dude:outbox:' + __S.account.email); __unfill()`,
    undefined,
    0,
  ],
  // a file added after the last save that came back, then a quit with no room for it: no copy in Drafts has it, so the
  // next start says to add it again, and replaces the copy as ever
  [
    'later write',
    `window.__fill = () => { let n = 0, k = ''; for (const size of [1 << 18, 1 << 12, 1 << 6]) { try { for (;;) { localStorage.setItem('smoke:fill' + n, 'x'.repeat(size)); k = 'smoke:fill' + n++; } } catch {} } let lo = localStorage.getItem(k).length, hi = lo + 256; while (lo < hi) { const m = (lo + hi + 1) >> 1; try { localStorage.setItem(k, 'x'.repeat(m)); lo = m; } catch { hi = m - 1; } } }; window.__unfill = () => { for (const k of Object.keys(localStorage)) if (k.startsWith('smoke:fill')) localStorage.removeItem(k); }; localStorage.removeItem('smoke:drafts'); window.__saves = 0; window.__dd = () => JSON.parse(localStorage.getItem('smoke:drafts') || '{}'); __B.saveDraft = async (m) => { __saves++; const d = __dd(), u = Math.max(800, ...Object.keys(d).map(Number)) + 1; d[u] = { subject: m.subject, messageId: m.messageId, text: m.text, files: (m.files || []).length }; if (m.replaceUid) delete d[m.replaceUid]; localStorage.setItem('smoke:drafts', JSON.stringify(d)); return { uid: u }; }; __B.deleteDraft = async (u, k) => { const d = __dd(); for (const x of Object.keys(d)) if (+x === u || (k && d[x].messageId.includes('.' + k + '.'))) delete d[x]; localStorage.setItem('smoke:drafts', JSON.stringify(d)); }; window.__list1 = __B.list; __B.list = (v) => (v === 'drafts' ? Promise.resolve(Object.entries(__dd()).map(([u, m]) => ({ id: 'dr' + u, uid: +u, uids: [+u], mids: [m.messageId], folder: 'drafts', draft: true, subject: m.subject, messageId: m.messageId, key: m.messageId, from: { name: 'Me', address: 'me@x.y' }, to: [], snippet: '', date: Date.now(), unread: false, count: 1 }))) : __list1.call(__B, v)); document.activeElement?.blur(); __run('compose', { to: ['maya.lindqvist@example.edu'], subject: 'Mail L', text: 'Mail L.' }); document.activeElement?.blur(); __key('Escape'); return __until(() => Object.values(__dd()).some((m) => m.subject === 'Mail L')).then(() => new Promise((r) => setTimeout(r))).then(() => { document.activeElement?.blur(); __key('c'); return __until(() => __val('[data-c="text"]')?.startsWith('Mail L.')); }).then(() => { const click = HTMLInputElement.prototype.click; HTMLInputElement.prototype.click = function () { HTMLInputElement.prototype.click = click; const d = new DataTransfer(); d.items.add(new File(['b'.repeat(30000)], 'big.txt', { type: 'text/plain' })); this.files = d.files; this.onchange(); }; __press('attach-files'); return __until(() => __S.composer?.files?.length === 1 && !__S.composer.files[0].loading); }).then(() => { if (__saves !== 1) throw new Error('saves: ' + __saves); __fill(); const k = 'smoke:fill0'; localStorage.setItem(k, 'x'.repeat(localStorage.getItem(k).length - 10000)); })`,
    undefined,
    0,
  ],
  ['later gone', 'location.reload()', undefined, 0],
  [
    'later back',
    `window.__fill = () => { let n = 0, k = ''; for (const size of [1 << 18, 1 << 12, 1 << 6]) { try { for (;;) { localStorage.setItem('smoke:fill' + n, 'x'.repeat(size)); k = 'smoke:fill' + n++; } } catch {} } let lo = localStorage.getItem(k).length, hi = lo + 256; while (lo < hi) { const m = (lo + hi + 1) >> 1; try { localStorage.setItem(k, 'x'.repeat(m)); lo = m; } catch { hi = m - 1; } } }; window.__unfill = () => { for (const k of Object.keys(localStorage)) if (k.startsWith('smoke:fill')) localStorage.removeItem(k); }; __unfill(); window.__saves = 0; window.__dd = () => JSON.parse(localStorage.getItem('smoke:drafts') || '{}'); __B.saveDraft = async (m) => { __saves++; const d = __dd(), u = Math.max(800, ...Object.keys(d).map(Number)) + 1; d[u] = { subject: m.subject, messageId: m.messageId, text: m.text, files: (m.files || []).length }; if (m.replaceUid) delete d[m.replaceUid]; localStorage.setItem('smoke:drafts', JSON.stringify(d)); return { uid: u }; }; __B.deleteDraft = async (u, k) => { const d = __dd(); for (const x of Object.keys(d)) if (+x === u || (k && d[x].messageId.includes('.' + k + '.'))) delete d[x]; localStorage.setItem('smoke:drafts', JSON.stringify(d)); }; window.__list1 = __B.list; __B.list = (v) => (v === 'drafts' ? Promise.resolve(Object.entries(__dd()).map(([u, m]) => ({ id: 'dr' + u, uid: +u, uids: [+u], mids: [m.messageId], folder: 'drafts', draft: true, subject: m.subject, messageId: m.messageId, key: m.messageId, from: { name: 'Me', address: 'me@x.y' }, to: [], snippet: '', date: Date.now(), unread: false, count: 1 }))) : __list1.call(__B, v)); return ${DEMO_IN}.then(() => __until(() => / C resume\\. Shift C new\\.$/.test(__toast()) && __saves > 0)).then(() => new Promise((r) => setTimeout(r, 50))).then(() => { if (__toast() !== 'draft kept. files not kept: big.txt. add again. C resume. Shift C new.') throw new Error('toast: ' + __toast()); const d = Object.values(__dd()).map((m) => m.text.split('\\n')[0] + ' ' + m.files); if (d.join() !== 'Mail L. 0') throw new Error('Drafts after the start: ' + d); document.activeElement?.blur(); __key('c'); const v = __val('[data-c="text"]') || ''; ${AWAY_0}; if (!v.startsWith('Mail L.')) throw new Error('C gave: ' + v); })`,
    '.row',
    0,
  ],
  // FB3: 0.5.15's one recent list goes to the first account that starts, once (this account's own list is put back after)
  [
    'recent old',
    `const k = 'dude:recent:' + __S.account.email; localStorage.setItem('smoke:recent', localStorage.getItem(k) ?? 'null'); localStorage.removeItem(k); localStorage.setItem('dude:recent', JSON.stringify(['from:maya old']))`,
    undefined,
    0,
  ],
  ['recent gone', 'location.reload()', undefined, 0],
  [
    'recent moved',
    `return ${DEMO_IN}.then(() => __until(() => !!__S.account)).then(() => { const k = 'dude:recent:' + __S.account.email, got = localStorage.getItem(k), old = localStorage.getItem('dude:recent'); if (got !== '["from:maya old"]' || old !== null) throw new Error('recent: ' + got + ', old: ' + old); const was = localStorage.getItem('smoke:recent'); localStorage.removeItem('smoke:recent'); if (was === 'null') localStorage.removeItem(k); else localStorage.setItem(k, was); })`,
    '.row',
    0,
  ],
  // ---------- chapter: copy
  START('copy', true),
  // a copy dude saved in Drafts with a file (before a restart, say) opens with it, shown as any file is.
  // No save goes over the copy while the file is still coming; the save after it, and the send, carry it
  [
    'copy open',
    `${DRAFTS}; __drafts.set(990, { to: 'maya.lindqvist@example.edu', subject: 'Mail Q', text: 'Mail Q.', messageId: '<dude.draft.kq1.a@x.y>', files: [{ name: 'plan.pdf', type: 'application/pdf', data: 'cGxhbg==' }] }); const th = __B.thread; __B.thread = (t, o) => th(t, o).then((ms) => (String(t.id).startsWith('dr') ? ms.map((m) => ({ ...m, attachments: (__drafts.get(m.uid)?.files || []).map((f) => ({ filename: f.name, size: 4, type: f.type })) })) : ms)); __B.attachmentData = (folder, u, name) => new Promise((r) => setTimeout(() => r({ name, type: 'application/pdf', data: 'cGxhbg==' }), 3000)); document.activeElement?.blur(); __key('Escape'); ${OPEN_DRAFT('Mail Q.')}`,
    undefined,
    0,
  ],
  [
    'copy wait',
    `if (__S.composer?.files?.[0]?.name !== 'plan.pdf') throw new Error('files: ' + JSON.stringify(__S.composer?.files)); __type('[data-c="text"]', 'Mail Q. Edited.'); return new Promise((r) => setTimeout(r, 2500)).then(() => { if ([...__drafts.keys()].join() !== '990') throw new Error('saved before its file came: ' + ${IN_DRAFTS}); return __until(() => [...__drafts.values()].find((m) => m.text.startsWith('Mail Q. Edited.')), 6000); }).then(() => { const m = [...__drafts.values()].find((m) => m.text.startsWith('Mail Q. Edited.')); if (__drafts.has(990) || m.files.map((f) => f.name + ' ' + f.data).join() !== 'plan.pdf cGxhbg==') throw new Error('Drafts: ' + ${IN_DRAFTS} + ', files: ' + m.files.map((f) => f.name)); if (!document.querySelector('.cfile')?.textContent.includes('plan.pdf')) throw new Error('no file shown'); })`,
    undefined,
    0,
  ],
  [
    'copy send',
    `window.__out9 = []; window.__send9 = __B.send; __B.send = (m) => { __out9.push(m); return __send9.call(__B, m); }; ${SEND_NOW}`,
    undefined,
    0,
  ],
  [
    'copy sent',
    `__B.send = __send9; if (__out9[0]?.files?.map((f) => f.name).join() !== 'plan.pdf') throw new Error('sent with: ' + __out9[0]?.files?.map((f) => f.name)); if (__drafts.size) throw new Error('Drafts: ' + ${IN_DRAFTS})`,
    '.row',
    0,
  ],
  // the same for a reply's copy, R on its row in the conversation; ✕ takes the file off on purpose, and the next save
  // goes without it
  [
    'copy reply',
    `__drafts.set(990, { to: 'maya.lindqvist@example.edu', subject: 'Re: Room booking', text: 'Reply Q.', messageId: '<dude.draft.kq2.a@x.y>', files: [{ name: 'map.png', type: 'image/png', data: 'bWFw' }] }); __B.attachmentData = async (folder, u, name) => ({ name, type: 'image/png', data: 'bWFw' }); __B.related = async (t) => (t.subject.includes('Room booking') ? [...__drafts].filter(([, m]) => m.subject.startsWith('Re: ')).map(([u, m]) => ({ id: 'dr' + u, uid: u, folder: 'drafts', draft: true, subject: m.subject, messageId: m.messageId, date: Date.now(), from: { name: 'You', address: 'you@example.edu' }, to: [{ name: '', address: m.to }], text: m.text, attachments: (m.files || []).map((f) => ({ filename: f.name, size: 3, type: f.type })) })) : []); document.activeElement?.blur(); __key('Escape'); __key('g'); __key('a'); return __until(() => ${LISTED}).then(() => { ${ROOM}; return __until(() => document.querySelector('.draftrow')?.textContent.includes('Reply Q.')); }).then(() => { document.activeElement?.blur(); __key('r'); return __until(() => __val('[data-c="text"]')?.startsWith('Reply Q.') && __S.composer?.files?.length === 1 && !__S.composer.files[0].loading); })`,
    undefined,
    0,
  ],
  [
    'copy reply save',
    `__type('[data-c="text"]', 'Reply Q. Edited.'); return __until(() => [...__drafts.values()].find((m) => m.text.startsWith('Reply Q. Edited.')), 5000).then(() => { const m = [...__drafts.values()].find((m) => m.text.startsWith('Reply Q. Edited.')); if (__drafts.has(990) || m.files.map((f) => f.name).join() !== 'map.png') throw new Error('Drafts: ' + ${IN_DRAFTS}); __click('[data-rmfile="0"]'); return __until(() => [...__drafts.values()].find((m) => m.text.startsWith('Reply Q. Edited.'))?.files.length === 0, 5000); }).then(() => { if (document.querySelector('.cfile') || __drafts.size !== 1) throw new Error('Drafts: ' + ${IN_DRAFTS}); ${AWAY_0}; return __until(() => !__drafts.size); })`,
    undefined,
    0,
  ],
  // the copy's file doesn't come: dude says so, and its saves go beside that copy, not over it
  [
    'copy fail',
    `__drafts.set(990, { to: 'maya.lindqvist@example.edu', subject: 'Mail N', text: 'Mail N.', messageId: '<dude.draft.kq3.a@x.y>', files: [{ name: 'plan.pdf', type: 'application/pdf', data: 'cGxhbg==' }] }); __B.attachmentData = async () => { throw new Error('offline'); }; document.activeElement?.blur(); __key('Escape'); ${OPEN_DRAFT('Mail N.')}`,
    undefined,
    0,
  ],
  [
    'copy fail save',
    `return __until(() => [...document.querySelectorAll('#toast > div')].some((d) => d.textContent === 'file not come: plan.pdf. copy in Drafts has it.')).then(() => { __type('[data-c="text"]', 'Mail N. Edited.'); return __until(() => [...__drafts.values()].find((m) => m.text.startsWith('Mail N. Edited.')), 5000); }).then(() => { if (__drafts.get(990)?.files?.length !== 1) throw new Error('the copy with the file went: ' + ${IN_DRAFTS}); ${AWAY_0}; return __until(() => __drafts.size === 1); }).then(() => { if (!__drafts.has(990)) throw new Error('Drafts: ' + ${IN_DRAFTS}); __drafts.clear(); })`,
    '.row',
    0,
  ],
  // a quit while the copy's file is still coming: the next start doesn't put a copy without it over the one that has it
  [
    'copy quit',
    `localStorage.setItem('smoke:drafts', JSON.stringify({ 990: { subject: 'Mail M', messageId: '<dude.draft.kq4.a@x.y>', text: 'Mail M.', files: 1 } })); window.__saves = 0; window.__dd = () => JSON.parse(localStorage.getItem('smoke:drafts') || '{}'); __B.saveDraft = async (m) => { __saves++; const d = __dd(), u = Math.max(800, ...Object.keys(d).map(Number)) + 1; d[u] = { subject: m.subject, messageId: m.messageId, text: m.text, files: (m.files || []).length }; if (m.replaceUid) delete d[m.replaceUid]; localStorage.setItem('smoke:drafts', JSON.stringify(d)); return { uid: u }; }; __B.deleteDraft = async (u, k) => { const d = __dd(); for (const x of Object.keys(d)) if (+x === u || (k && d[x].messageId.includes('.' + k + '.'))) delete d[x]; localStorage.setItem('smoke:drafts', JSON.stringify(d)); }; window.__list1 = __B.list; __B.list = (v) => (v === 'drafts' ? Promise.resolve(Object.entries(__dd()).map(([u, m]) => ({ id: 'dr' + u, uid: +u, uids: [+u], mids: [m.messageId], folder: 'drafts', draft: true, subject: m.subject, messageId: m.messageId, key: m.messageId, from: { name: 'Me', address: 'me@x.y' }, to: [], snippet: '', date: Date.now(), unread: false, count: 1 }))) : __list1.call(__B, v)); window.__th3 = __B.thread; __B.thread = (t, o) => (String(t.id).startsWith('dr') ? Promise.resolve([{ id: t.id, uid: t.uid, folder: 'drafts', draft: true, subject: t.subject, from: t.from, to: [{ name: '', address: 'maya.lindqvist@example.edu' }], date: Date.now(), text: __dd()[t.uid].text, messageId: __dd()[t.uid].messageId, attachments: __dd()[t.uid].files ? [{ filename: 'plan.pdf', size: 4, type: 'application/pdf' }] : [] }]) : __th3.call(__B, t, o)); __B.attachmentData = () => new Promise(() => {}); document.activeElement?.blur(); __key('Escape'); __key('g'); __key('d'); return __until(() => [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Mail M'))).then((r) => { r.click(); return __until(() => __val('[data-c="text"]')?.startsWith('Mail M.') && __S.composer?.files?.length === 1); }).then(() => { __type('[data-c="text"]', 'Mail M. Edited.'); })`,
    undefined,
    0,
  ],
  ['copy quit gone', 'location.reload()', undefined, 0],
  [
    'copy quit back',
    `window.__saves = 0; window.__dd = () => JSON.parse(localStorage.getItem('smoke:drafts') || '{}'); __B.saveDraft = async (m) => { __saves++; const d = __dd(), u = Math.max(800, ...Object.keys(d).map(Number)) + 1; d[u] = { subject: m.subject, messageId: m.messageId, text: m.text, files: (m.files || []).length }; if (m.replaceUid) delete d[m.replaceUid]; localStorage.setItem('smoke:drafts', JSON.stringify(d)); return { uid: u }; }; __B.deleteDraft = async (u, k) => { const d = __dd(); for (const x of Object.keys(d)) if (+x === u || (k && d[x].messageId.includes('.' + k + '.'))) delete d[x]; localStorage.setItem('smoke:drafts', JSON.stringify(d)); }; window.__list1 = __B.list; __B.list = (v) => (v === 'drafts' ? Promise.resolve(Object.entries(__dd()).map(([u, m]) => ({ id: 'dr' + u, uid: +u, uids: [+u], mids: [m.messageId], folder: 'drafts', draft: true, subject: m.subject, messageId: m.messageId, key: m.messageId, from: { name: 'Me', address: 'me@x.y' }, to: [], snippet: '', date: Date.now(), unread: false, count: 1 }))) : __list1.call(__B, v)); return ${DEMO_IN}.then(() => __until(() => / C resume\\. Shift C new\\.$/.test(__toast()) && __saves > 0)).then(() => new Promise((r) => setTimeout(r, 50))).then(() => { if (__toast() !== 'draft kept. files not kept: plan.pdf. copy in Drafts has them. C resume. Shift C new.') throw new Error('toast: ' + __toast()); const d = Object.values(__dd()).map((m) => m.text.split('\\n')[0] + ' ' + m.files).sort(); if (d.join() !== 'Mail M. 1,Mail M. Edited. 0') throw new Error('Drafts after the start: ' + d); document.activeElement?.blur(); __key('c'); const v = __val('[data-c="text"]') || ''; ${AWAY_0}; if (!v.startsWith('Mail M. Edited.')) throw new Error('C gave: ' + v); return __until(() => Object.keys(__dd()).length === 1); }).then(() => { if (__dd()[990]?.files !== 1) throw new Error('the copy with the file went'); localStorage.removeItem('smoke:drafts'); })`,
    '.row',
    0,
  ],
  // a forward whose files are still coming at the quit comes back without them, and the next start says so
  [
    'fwd quit',
    `__B.attachmentData = () => new Promise(() => {}); document.activeElement?.blur(); __key('Escape'); __key('g'); __key('i'); return __until(() => [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Photos from the hike'))).then((r) => { r.click(); return __until(() => __S.msgs.some((m) => m.attachments?.length)); }).then(() => { document.activeElement?.blur(); __key('f'); return __until(() => __S.composer?.files?.length === 3); })`,
    undefined,
    0,
  ],
  ['fwd quit gone', 'location.reload()', undefined, 0],
  [
    'fwd quit back',
    `return ${DEMO_IN}.then(() => __until(() => / C resume\\. Shift C new\\.$/.test(__toast()))).then(() => { if (__toast() !== 'draft kept. files not kept: ridge.jpg, summit.jpg, route.gpx. add again. C resume. Shift C new.') throw new Error('toast: ' + __toast()); document.activeElement?.blur(); __key('c'); const v = __val('[data-c="subject"]'), n = __S.composer?.files?.length || 0; __key('D', { ctrlKey: true, shiftKey: true }); if (v !== 'Fwd: Photos from the hike' || n) throw new Error('C gave: ' + v + ' with ' + n + ' files'); })`,
    '.row',
    0,
  ],
  // ✕ on a file of the copy still coming, then its fetch fails: nothing is said of it, and the saves go over the copy
  // as ever
  [
    'as is x',
    `${DRAFTS}; const th = __B.thread; __B.thread = (t, o) => th(t, o).then((ms) => (String(t.id).startsWith('dr') ? ms.map((m) => ({ ...m, attachments: (__drafts.get(m.uid)?.files || []).map((f) => ({ filename: f.name, size: 4, type: f.type })) })) : ms)); __drafts.set(990, { to: 'maya.lindqvist@example.edu', subject: 'Mail R2', text: 'Mail R2.', messageId: '<dude.draft.kr2.a@x.y>', files: [{ name: 'plan.pdf', type: 'application/pdf', data: 'cGxhbg==' }, { name: 'big.bin', type: 'application/octet-stream', data: 'YmlnYmlu' }] }); window.__bigGone = false; __B.attachmentData = (folder, u, name) => (name === 'big.bin' ? new Promise((ok, no) => setTimeout(() => { __bigGone = true; no(new Error('offline')); }, 1000)) : Promise.resolve({ name, type: 'application/pdf', data: 'cGxhbg==' })); document.activeElement?.blur(); __key('Escape'); ${OPEN_DRAFT('Mail R2.')}`,
    undefined,
    0,
  ],
  [
    'as is x go',
    `return __until(() => __S.composer?.files?.length === 2 && !__S.composer.files[0].loading).then(() => { __click('[data-rmfile="1"]'); return __until(() => __bigGone, 2000); }).then(() => { const t = [...document.querySelectorAll('#toast > div')].map((d) => d.textContent); if (t.some((x) => x.startsWith('file not come'))) throw new Error('toasts: ' + t); __type('[data-c="text"]', 'Mail R2. Edited.'); return __until(() => [...__drafts.values()].find((m) => m.text.startsWith('Mail R2. Edited.')), 5000); }).then(() => { const d = [...__drafts.values()]; if (d.length !== 1 || d[0].files.map((f) => f.name).join() !== 'plan.pdf') throw new Error('Drafts: ' + ${IN_DRAFTS}); ${AWAY_0}; return __until(() => !__drafts.size); })`,
    '.row',
    0,
  ],
  // a copy opened and left as it was is in Drafts as it is: no save, not when its file comes after the Esc
  [
    'as is open',
    `__drafts.set(990, { to: 'maya.lindqvist@example.edu', subject: 'Mail S', text: 'Mail S.', messageId: '<dude.draft.ks1.a@x.y>', files: [{ name: 'plan.pdf', type: 'application/pdf', data: 'cGxhbg==' }] }); __B.attachmentData = (folder, u, name) => new Promise((r) => setTimeout(() => r({ name, type: 'application/pdf', data: 'cGxhbg==' }), 500)); document.activeElement?.blur(); __key('Escape'); ${OPEN_DRAFT('Mail S.')}`,
    undefined,
    0,
  ],
  [
    'as is leave',
    `document.activeElement?.blur(); __key('Escape'); return new Promise((r) => setTimeout(r, 2500)).then(() => { if ([...__drafts.keys()].join() !== '990') throw new Error('saved: ' + ${IN_DRAFTS}); })`,
    '.row',
    0,
  ],
  // nor when its file doesn't come, however often it's opened and left: no copy without the file beside it
  [
    'as is fail',
    `__drafts.set(990, { to: 'maya.lindqvist@example.edu', subject: 'Mail V', text: 'Mail V.', messageId: '<dude.draft.kv1.a@x.y>', files: [{ name: 'big.bin', type: 'application/octet-stream', data: 'YmlnYmlu' }] }); __B.attachmentData = async () => { throw new Error('offline'); }; document.activeElement?.blur(); __key('Escape'); ${OPEN_DRAFT('Mail V.')}`,
    undefined,
    0,
  ],
  [
    'as is fail leave',
    `return __until(() => [...document.querySelectorAll('#toast > div')].map((d) => d.textContent).includes('file not come: big.bin. copy in Drafts has it.')).then(() => { document.activeElement?.blur(); __key('Escape'); return new Promise((r) => setTimeout(r, 2500)); }).then(() => { if ([...__drafts.keys()].join() !== '990') throw new Error('saved: ' + ${IN_DRAFTS}); ${OPEN_DRAFT('Mail V.')}; }).then(() => { document.activeElement?.blur(); __key('Escape'); return new Promise((r) => setTimeout(r, 2500)); }).then(() => { if ([...__drafts.keys()].join() !== '990') throw new Error('saved again: ' + ${IN_DRAFTS}); })`,
    '.row',
    0,
  ],
  // another app's copy (its formatting and pictures dude can't show) is never written over: left as it was nothing is
  // saved, and the first change says the edits go beside it. Thrown away, only dude's goes
  [
    'as is theirs',
    `__drafts.set(990, { to: 'maya.lindqvist@example.edu', subject: 'Mail G', text: 'Mail G.', messageId: '<CAgmail123@mail.gmail.com>', files: [] }); document.activeElement?.blur(); __key('Escape'); ${OPEN_DRAFT('Mail G.')}`,
    undefined,
    0,
  ],
  [
    'as is theirs leave',
    `document.activeElement?.blur(); __key('Escape'); return new Promise((r) => setTimeout(r, 2500)).then(() => { if ([...__drafts.keys()].join() !== '990') throw new Error('saved: ' + ${IN_DRAFTS}); ${OPEN_DRAFT('Mail G.')}; })`,
    undefined,
    0,
  ],
  [
    'as is theirs edit',
    `__type('[data-c="text"]', 'Mail G. Edited.'); return __until(() => [...document.querySelectorAll('#toast > div')].map((d) => d.textContent).includes('edits save beside the copy in Drafts. it stays as it was.')).then(() => __until(() => [...__drafts.values()].find((m) => m.text.startsWith('Mail G. Edited.')), 5000)).then(() => { if (__drafts.get(990)?.text !== 'Mail G.' || __drafts.size !== 2) throw new Error('Drafts: ' + ${IN_DRAFTS}); ${AWAY_0}; return __until(() => !__drafts.size).catch(() => { throw new Error('Drafts: ' + ${IN_DRAFTS}); }); })`,
    '.row',
    0,
  ],
  // a file picked on a copy as it was, still being read at the Esc: the copy is saved with it, and C brings it back.
  // A file that can't be read is not attached empty: dude says so
  [
    'as is pick',
    `__drafts.set(990, { to: 'maya.lindqvist@example.edu', subject: 'Mail P', text: 'Mail P.', messageId: '<dude.draft.kp1.a@x.y>', files: [] }); document.activeElement?.blur(); __key('Escape'); ${OPEN_DRAFT('Mail P.')}`,
    undefined,
    0,
  ],
  [
    'as is pick leave',
    `${PICK('late.txt')}; document.activeElement?.blur(); __key('Escape'); return __until(() => [...__drafts.values()].some((m) => m.files?.map((f) => f.name).join() === 'late.txt')).then(() => { if (__drafts.size !== 1) throw new Error('Drafts: ' + ${IN_DRAFTS}); __key('c'); const f = __S.composer?.files?.map((f) => f.name).join(); if (f !== 'late.txt') throw new Error('C gave files: ' + f); const read = FileReader.prototype.readAsDataURL; FileReader.prototype.readAsDataURL = function () { FileReader.prototype.readAsDataURL = read; setTimeout(() => this.onerror?.(new ProgressEvent('error'))); }; ${PICK('gone.txt')}; return __until(() => __toast() === 'file not come: gone.txt.'); }).then(() => { const f = __S.composer?.files?.map((f) => f.name).join(); if (f !== 'late.txt') throw new Error('files: ' + f); ${AWAY_0}; return __until(() => !__drafts.size); })`,
    '.row',
    0,
  ],
  // ---------- chapter: resume
  START('resume', true),
  // Drafts in the page
  ['resume drafts', DRAFTS, undefined, 0],
  // a reply resumed from Drafts has its quote back in the quote box, folded, so it goes out wrapped for mail apps to
  // fold: split at dude's own head line only
  [
    'resume quote',
    `__drafts.set(990, { to: 'maya.lindqvist@example.edu', subject: 'Re: Plan', text: 'Mail Q2.\\n\\nOn Mon 14 Dec 2026 10:00, Maya wrote:\\n> the plan\\n> \\n> more\\n', html: '<p>Mail Q2.</p><div class="gmail_quote">On Mon 14 Dec 2026 10:00, Maya wrote:<blockquote>the plan<br><br>more</blockquote></div>', messageId: '<dude.draft.kq9.a@x.y>', inReplyTo: '<plan@x>' }); document.activeElement?.blur(); __key('Escape'); ${OPEN_DRAFT('Mail Q2.')}`,
    undefined,
    0,
  ],
  [
    'resume quote box',
    `const v = __val('[data-c="text"]'), q = __S.composer?.quote; if (v !== 'Mail Q2.' || q !== 'On Mon 14 Dec 2026 10:00, Maya wrote:\\n> the plan\\n> \\n> more' || !document.querySelector('[data-a="cquote"]')) { ${AWAY_0}; return __until(() => !__drafts.size).then(() => { throw new Error(JSON.stringify([v, q])); }); } __type('[data-c="text"]', 'Mail Q2. Edited.'); return __until(() => [...__drafts.values()].find((m) => m.text.startsWith('Mail Q2. Edited.')), 5000).then((m) => { if (!m.html.includes('gmail_quote') || !m.text.endsWith('> more')) throw new Error(m.text + ' / ' + m.html); ${AWAY_0}; return __until(() => !__drafts.size); })`,
    '.row',
    0,
  ],
  // AJ20: its wrapper's class written another way (a server that rewrites a draft's HTML) folds back too
  [
    'resume quote bare',
    `__drafts.set(992, { to: 'maya.lindqvist@example.edu', subject: 'Re: Plan', text: 'Mail Q4.\\n\\nOn Mon 14 Dec 2026 10:00, Maya wrote:\\n> the plan\\n', html: '<p>Mail Q4.</p><div class=gmail_quote>On Mon 14 Dec 2026 10:00, Maya wrote:<blockquote>the plan</blockquote></div>', messageId: '<dude.draft.kq7.a@x.y>', inReplyTo: '<plan@x>' }); document.activeElement?.blur(); __key('Escape'); ${OPEN_DRAFT('Mail Q4.')}`,
    undefined,
    0,
  ],
  [
    'resume quote bare box',
    `const v = __val('[data-c="text"]'), q = __S.composer?.quote; ${AWAY_0}; return __until(() => !__drafts.size).then(() => { if (v !== 'Mail Q4.' || q !== 'On Mon 14 Dec 2026 10:00, Maya wrote:\\n> the plan') throw new Error(JSON.stringify([v, q])); })`,
    '.row',
    0,
  ],
  // a quote you wrote yourself, with the quote box emptied, stays in the writing box: only dude's own quote box (its
  // gmail_quote wrapper) folds back
  [
    'resume own quote',
    `__drafts.set(991, { to: 'maya.lindqvist@example.edu', subject: 'Re: Plan', text: 'Mail Q3.\\n\\nOn Monday, Bob wrote:\\n> the budget is 5k\\n', html: '<p>Mail Q3.</p><p>On Monday, Bob wrote:<br>&gt; the budget is 5k</p>', messageId: '<dude.draft.kq8.a@x.y>', inReplyTo: '<plan@x>' }); document.activeElement?.blur(); __key('Escape'); ${OPEN_DRAFT('Mail Q3.')}`,
    undefined,
    0,
  ],
  [
    'resume own quote box',
    `const v = __val('[data-c="text"]'), q = __S.composer?.quote; ${AWAY_0}; return __until(() => !__drafts.size).then(() => { if (v?.trimEnd() !== 'Mail Q3.\\n\\nOn Monday, Bob wrote:\\n> the budget is 5k' || q) throw new Error(JSON.stringify([v, q])); })`,
    '.row',
    0,
  ],
  // a quit with a copy open as it was: nothing to keep, and the next start says nothing and saves nothing
  [
    'as is quit',
    `localStorage.setItem('smoke:drafts', JSON.stringify({ 990: { subject: 'Mail J', messageId: '<dude.draft.kj1.a@x.y>', text: 'Mail J.', files: 0 } })); window.__saves = 0; window.__dd = () => JSON.parse(localStorage.getItem('smoke:drafts') || '{}'); __B.saveDraft = async (m) => { __saves++; const d = __dd(), u = Math.max(800, ...Object.keys(d).map(Number)) + 1; d[u] = { subject: m.subject, messageId: m.messageId, text: m.text, files: (m.files || []).length }; if (m.replaceUid) delete d[m.replaceUid]; localStorage.setItem('smoke:drafts', JSON.stringify(d)); return { uid: u }; }; __B.deleteDraft = async (u, k) => { const d = __dd(); for (const x of Object.keys(d)) if (+x === u || (k && d[x].messageId.includes('.' + k + '.'))) delete d[x]; localStorage.setItem('smoke:drafts', JSON.stringify(d)); }; window.__list1 = __B.list; __B.list = (v) => (v === 'drafts' ? Promise.resolve(Object.entries(__dd()).map(([u, m]) => ({ id: 'dr' + u, uid: +u, uids: [+u], mids: [m.messageId], folder: 'drafts', draft: true, subject: m.subject, messageId: m.messageId, key: m.messageId, from: { name: 'Me', address: 'me@x.y' }, to: [], snippet: '', date: Date.now(), unread: false, count: 1 }))) : __list1.call(__B, v)); window.__th3 = __B.thread; __B.thread = (t, o) => (String(t.id).startsWith('dr') ? Promise.resolve([{ id: t.id, uid: t.uid, folder: 'drafts', draft: true, subject: t.subject, from: t.from, to: [{ name: '', address: 'maya.lindqvist@example.edu' }], date: Date.now(), text: __dd()[t.uid].text, messageId: __dd()[t.uid].messageId, attachments: __dd()[t.uid].files ? [{ filename: 'plan.pdf', size: 4, type: 'application/pdf' }] : [] }]) : __th3.call(__B, t, o)); document.activeElement?.blur(); __key('Escape'); __key('g'); __key('d'); return __until(() => [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Mail J'))).then((r) => { r.click(); return __until(() => __val('[data-c="text"]')?.startsWith('Mail J.')); })`,
    undefined,
    0,
  ],
  ['as is quit gone', 'location.reload()', undefined, 0],
  [
    'as is quit back',
    `window.__saves = 0; window.__dd = () => JSON.parse(localStorage.getItem('smoke:drafts') || '{}'); __B.saveDraft = async (m) => { __saves++; const d = __dd(), u = Math.max(800, ...Object.keys(d).map(Number)) + 1; d[u] = { subject: m.subject, messageId: m.messageId, text: m.text, files: (m.files || []).length }; if (m.replaceUid) delete d[m.replaceUid]; localStorage.setItem('smoke:drafts', JSON.stringify(d)); return { uid: u }; }; __B.deleteDraft = async (u, k) => { const d = __dd(); for (const x of Object.keys(d)) if (+x === u || (k && d[x].messageId.includes('.' + k + '.'))) delete d[x]; localStorage.setItem('smoke:drafts', JSON.stringify(d)); }; window.__list1 = __B.list; __B.list = (v) => (v === 'drafts' ? Promise.resolve(Object.entries(__dd()).map(([u, m]) => ({ id: 'dr' + u, uid: +u, uids: [+u], mids: [m.messageId], folder: 'drafts', draft: true, subject: m.subject, messageId: m.messageId, key: m.messageId, from: { name: 'Me', address: 'me@x.y' }, to: [], snippet: '', date: Date.now(), unread: false, count: 1 }))) : __list1.call(__B, v)); return ${DEMO_IN}.then(() => __until(() => document.querySelector('.row'))).then(() => new Promise((r) => setTimeout(r, 1500))).then(() => { const t = [...document.querySelectorAll('#toast > div')].map((d) => d.textContent); if (t.some((x) => x.includes('kept')) || __saves || Object.keys(__dd()).join() !== '990') throw new Error('toasts: ' + t + '; saves: ' + __saves); localStorage.removeItem('smoke:drafts'); })`,
    '.row',
    0,
  ],
  // thrown away on purpose (Ctrl+Shift+D), another app's copy the user opened goes, by the uid they saw (edited, with
  // dude's copy beside it: as is theirs edit)
  [
    'away theirs',
    `${DRAFTS}; const th = __B.thread; __B.thread = (t, o) => th(t, o).then((ms) => (String(t.id).startsWith('dr') ? ms.map((m) => ({ ...m, attachments: (__drafts.get(m.uid)?.files || []).map((f) => ({ filename: f.name, size: 4, type: f.type })) })) : ms)); __drafts.set(990, { to: 'maya.lindqvist@example.edu', subject: 'Mail E', text: 'Mail E.', messageId: '<CAgmail456@mail.gmail.com>', files: [] }); document.activeElement?.blur(); __key('Escape'); ${OPEN_DRAFT('Mail E.')}`,
    undefined,
    0,
  ],
  [
    'away theirs gone',
    `${AWAY_0}; return __until(() => !__drafts.size).catch(() => { throw new Error('Drafts: ' + ${IN_DRAFTS}); })`,
    '.row',
    0,
  ],
  // sent, it goes too: edited, with dude's copy beside it
  [
    'away sent',
    `__drafts.set(990, { to: 'maya.lindqvist@example.edu', subject: 'Mail F', text: 'Mail F.', messageId: '<CAgmail789@mail.gmail.com>', files: [] }); document.activeElement?.blur(); ${OPEN_DRAFT('Mail F.')}`,
    undefined,
    0,
  ],
  [
    'away sent gone',
    `__type('[data-c="text"]', 'Mail F. Edited.'); return __until(() => [...__drafts.values()].find((m) => m.text.startsWith('Mail F. Edited.')), 5000).then(() => { ${SEND_NOW}; }).then(() => __until(() => !__drafts.size).catch(() => { throw new Error('Drafts: ' + ${IN_DRAFTS}); }))`,
    '.row',
    0,
  ],
  // but not one whose file didn't come: it has the file (copy in Drafts has it.), so it stays, as dude's do
  [
    'away fail',
    `__drafts.set(990, { to: 'maya.lindqvist@example.edu', subject: 'Mail H', text: 'Mail H.', messageId: '<CAgmail790@mail.gmail.com>', files: [{ name: 'plan.pdf', type: 'application/pdf', data: 'cGxhbg==' }] }); window.__ad = __B.attachmentData; __B.attachmentData = async () => { throw new Error('offline'); }; document.activeElement?.blur(); ${OPEN_DRAFT('Mail H.')}`,
    undefined,
    0,
  ],
  [
    'away fail kept',
    `return __until(() => [...document.querySelectorAll('#toast > div')].some((d) => d.textContent === 'file not come: plan.pdf. copy in Drafts has it.')).then(() => { __key('D', { ctrlKey: true, shiftKey: true }); return new Promise((r) => setTimeout(r, 1500)); }).then(() => { __B.attachmentData = __ad; if ([...__drafts.keys()].join() !== '990') throw new Error('Drafts: ' + ${IN_DRAFTS}); __drafts.clear(); })`,
    '.row',
    0,
  ],
  // Esc on a reply's copy opened with R, left as it was with no words in it: it stays in Drafts (Esc throws away only an
  // empty reply being written). Its own uid: a sent mail's uids are no drafts (M.sentDrafts), and away sent sent 990
  [
    'away esc',
    `__drafts.set(9990, { to: 'maya.lindqvist@example.edu', subject: 'Re: Room booking', text: '', messageId: '<dude.draft.ke1.a@x.y>', files: [{ name: 'map.png', type: 'image/png', data: 'bWFw' }] }); __B.attachmentData = async (folder, u, name) => ({ name, type: 'image/png', data: 'bWFw' }); __B.related = async (t) => (t.subject.includes('Room booking') ? [...__drafts].filter(([, m]) => m.subject.startsWith('Re: ')).map(([u, m]) => ({ id: 'dr' + u, uid: u, folder: 'drafts', draft: true, subject: m.subject, messageId: m.messageId, date: Date.now(), from: { name: 'You', address: 'you@example.edu' }, to: [{ name: '', address: m.to }], text: m.text, attachments: (m.files || []).map((f) => ({ filename: f.name, size: 3, type: f.type })) })) : []); document.activeElement?.blur(); __key('Escape'); __key('g'); __key('a'); return __until(() => ${LISTED}).then(() => { ${ROOM}; return __until(() => document.querySelector('.draftrow')); }).then(() => { document.activeElement?.blur(); __key('r'); return __until(() => __S.composer?.files?.length === 1 && !__S.composer.files[0].loading); })`,
    undefined,
    0,
  ],
  [
    'away esc kept',
    `document.querySelector('[data-c="text"]').focus(); __key('Escape'); return new Promise((r) => setTimeout(r, 1000)).then(() => { if (!__drafts.has(9990)) throw new Error('Esc threw the copy away'); if (!__S.composer) throw new Error('the reply went'); document.querySelector('[data-c="text"]').focus(); ${AWAY_0}; return __until(() => !__drafts.size); })`,
    undefined,
    0,
  ],
  // Z right after a throw-away brings the mail back as it was: its words and files, its place (C, or its box in its
  // conversation) and its copy in Drafts, which waits out the undo before it goes
  [
    'z away',
    `${UNDO(30)}; __drafts.clear(); __drafts.set(990, { to: 'maya.lindqvist@example.edu', subject: 'Mail U', text: 'Mail U.', messageId: '<dude.draft.ku1.a@x.y>', files: [{ name: 'plan.pdf', type: 'application/pdf', data: 'cGxhbg==' }] }); __B.attachmentData = async (folder, u, name) => ({ name, type: 'application/pdf', data: 'cGxhbg==' }); document.activeElement?.blur(); __key('Escape'); ${OPEN_DRAFT('Mail U.')}`,
    undefined,
    0,
  ],
  [
    'z away gone',
    `return __until(() => __S.composer?.files?.length === 1 && !__S.composer.files[0].loading).then(() => { __type('[data-c="text"]', 'Mail U. Edited.'); return __until(() => [...__drafts.values()].find((m) => m.text.startsWith('Mail U. Edited.')) && !__drafts.has(990), 5000); }).then(() => { document.querySelector('[data-c="text"]').focus(); __key('D', { ctrlKey: true, shiftKey: true }); if (__S.composer) throw new Error('still open'); if (__toast() !== 'draft gone. Z undo') throw new Error('toast: ' + __toast()); return new Promise((r) => setTimeout(r, 1000)); }).then(() => { if (![...__drafts.values()].find((m) => m.text.startsWith('Mail U. Edited.'))) throw new Error('Drafts: ' + ${IN_DRAFTS}); })`,
    '.row',
    0,
  ],
  [
    'z away back',
    `document.activeElement?.blur(); __key('z'); if (__toast() !== 'undone. draft kept. C resume. Shift C new.') throw new Error('toast: ' + __toast()); return new Promise((r) => setTimeout(r, 1000)).then(() => { const d = [...__drafts.values()]; if (d.length !== 1 || !d[0].text.startsWith('Mail U. Edited.') || d[0].files?.length !== 1) throw new Error('Drafts: ' + ${IN_DRAFTS}); __key('c'); return __until(() => __val('[data-c="text"]')?.startsWith('Mail U. Edited.')); }).then(() => { if (__S.composer.files?.map((f) => f.name).join() !== 'plan.pdf') throw new Error('files: ' + __S.composer.files?.map((f) => f.name)); document.querySelector('[data-c="text"]').focus(); ${AWAY_0}; return __until(() => !__drafts.size); })`,
    '.row',
    0,
  ],
  // another app's copy comes back untouched, formatting and all: its delete waited
  [
    'z theirs',
    `${UNDO(30)}; __drafts.set(990, { to: 'maya.lindqvist@example.edu', subject: 'Mail X', text: 'Mail X.', messageId: '<CAgmail791@mail.gmail.com>', files: [] }); document.activeElement?.blur(); __key('Escape'); ${OPEN_DRAFT('Mail X.')}`,
    undefined,
    0,
  ],
  [
    'z theirs back',
    `document.querySelector('[data-c="text"]').focus(); __key('D', { ctrlKey: true, shiftKey: true }); return new Promise((r) => setTimeout(r, 1000)).then(() => { document.activeElement?.blur(); __key('z'); return new Promise((r) => setTimeout(r, 1000)); }).then(() => { if ([...__drafts.keys()].join() !== '990' || __drafts.get(990).text !== 'Mail X.') throw new Error('Drafts: ' + ${IN_DRAFTS}); __key('c'); return __until(() => __val('[data-c="text"]')?.startsWith('Mail X.')); }).then(() => { document.querySelector('[data-c="text"]').focus(); ${AWAY_0}; return __until(() => !__drafts.size); })`,
    '.row',
    0,
  ],
  // a reply thrown away comes back in its box. A fresh one, with nothing to lose, just goes: no toast, no undo
  [
    'z reply',
    `${UNDO(30)}; document.activeElement?.blur(); __key('Escape'); __key('g'); __key('a'); return __until(() => ${LISTED}).then(() => { ${OTHER}; return __until(() => __S.open && !__S.open.subject.includes('Room booking') && __S.msgs.length > 0); }).then(() => { document.activeElement?.blur(); __key('r'); return __until(() => document.querySelector('[data-c="text"]')); }).then(() => { const n = document.querySelectorAll('#toast > div').length; document.querySelector('[data-c="text"]').focus(); __key('D', { ctrlKey: true, shiftKey: true }); if (__S.composer) throw new Error('the fresh reply stayed'); if (document.querySelectorAll('#toast > div').length !== n) throw new Error('toast for nothing: ' + __toast()); document.activeElement?.blur(); __key('r'); return __until(() => document.querySelector('[data-c="text"]')); }).then(() => { __type('[data-c="text"]', 'Plan Z.'); document.querySelector('[data-c="text"]').focus(); __key('D', { ctrlKey: true, shiftKey: true }); if (__S.composer) throw new Error('still open'); if (__toast() !== 'draft gone. Z undo') throw new Error('toast: ' + __toast()); })`,
    undefined,
    0,
  ],
  [
    'z reply back',
    `document.activeElement?.blur(); __key('z'); if (__toast() !== 'undone.') throw new Error('toast: ' + __toast()); if (!__S.composer?.text.startsWith('Plan Z.')) throw new Error('reply: ' + __S.composer?.text); return __until(() => document.querySelector('[data-c="text"]')).then(() => { document.querySelector('[data-c="text"]').focus(); ${AWAY_0}; if (__S.composer) throw new Error('still open'); })`,
    undefined,
    0,
  ],
  // signed out while the undo waits: the copy stays in Drafts (signed in again, nothing deletes it)
  [
    'z out',
    `${UNDO(2)}; __drafts.set(990, { to: 'maya.lindqvist@example.edu', subject: 'Mail Y', text: 'Mail Y.', messageId: '<dude.draft.ky1.a@x.y>', files: [] }); document.activeElement?.blur(); __key('Escape'); ${OPEN_DRAFT('Mail Y.')}`,
    undefined,
    0,
  ],
  [
    'z out kept',
    `document.querySelector('[data-c="text"]').focus(); __key('D', { ctrlKey: true, shiftKey: true }); return Promise.resolve(__press('sign-out')).then(() => ${DEMO_IN}).then(() => __until(() => !!__S.account && !!document.querySelector('.row'))).then(() => new Promise((r) => setTimeout(r, 3000))).then(() => { ${UNDO(3)}; if (!__drafts.has(990)) throw new Error('Drafts: ' + ${IN_DRAFTS}); __drafts.clear(); })`,
    '.row',
    0,
  ],
  // a throw-away whose undo wait runs out without Z: its copy leaves Drafts then, not before
  [
    'z expiry',
    `${UNDO(1)}; __drafts.clear(); __drafts.set(990, { to: 'maya.lindqvist@example.edu', subject: 'Mail W', text: 'Mail W.', messageId: '<dude.draft.kw1.a@x.y>', files: [] }); document.activeElement?.blur(); __key('Escape'); ${OPEN_DRAFT('Mail W.')}`,
    undefined,
    0,
  ],
  [
    'z expiry gone',
    `document.querySelector('[data-c="text"]').focus(); __key('D', { ctrlKey: true, shiftKey: true }); if (__toast() !== 'draft gone. Z undo') throw new Error('toast: ' + __toast()); if (!__drafts.has(990)) throw new Error('gone before the wait'); return __until(() => !__drafts.size, 1500).catch(() => { throw new Error('Drafts after the wait: ' + ${IN_DRAFTS}); }).then(() => { ${UNDO(3)}; })`,
    '.row',
    0,
  ],
  // Z undoes steps in the order you took them: Done pressed just before a throw-away, answered by the server after it,
  // sits under it. Z brings the mail back, and the next Z undoes the Done
  [
    'z order',
    `${UNDO(30)}; window.__act0 = __B.act; window.__acted = 0; __B.act = (...a) => new Promise((r) => setTimeout(r, 800)).then(() => __act0.apply(__B, a)).finally(() => __acted++); document.activeElement?.blur(); __key('Escape'); __key('g'); __key('i'); return __until(() => __S.screen === 'list' && __S.view === 'inbox' && !__S.loading && __S.threads.length > 2)`,
  ],
  [
    'z order press',
    `const was = __S.threads.map((t) => t.id); __key('e'); return __until(() => __S.threads.length === was.length - 1 && document.querySelector('.row.sel')).then(() => { window.__doneId = was.find((id) => !__S.threads.some((t) => t.id === id)); __key('Enter'); return __until(() => __S.open && __S.msgs.length); }).then(() => { __key('r'); return __until(() => document.querySelector('[data-c="text"]')); }).then(() => { __type('[data-c="text"]', 'Plan O.'); document.querySelector('[data-c="text"]').focus(); __key('D', { ctrlKey: true, shiftKey: true }); if (__acted) throw new Error('Done was answered before the throw-away: the step proves nothing'); if (__toast() !== 'draft gone. Z undo') throw new Error('toast: ' + __toast()); return __until(() => __acted === 1, 2000); })`,
  ],
  [
    'z order back',
    `document.activeElement?.blur(); __key('z'); const back = __S.composer?.text; return __until(() => __S.composer || __acted === 2, 2000).then(() => { __B.act = __act0; if (!back?.startsWith('Plan O.')) throw new Error('Z undid the Done, not the throw-away: ' + back); document.querySelector('[data-c="text"]').focus(); ${AWAY_0}; document.activeElement?.blur(); __key('z'); return __until(() => __S.threads.some((t) => t.id === __doneId), 2000).catch(() => { throw new Error('the second Z left the Done'); }); })`,
  ],
  // ---------- chapter: people
  START('people', true),
  // how the sign-in is kept (Linux, no keyring): settings says what each way keeps it safe from, and changes it
  [
    'keys settings',
    `document.activeElement?.blur(); window.__ks = { store: 'plain', ring: false, locked: false, lost: false, ask: true, choices: ['passphrase', 'plain'] }; window.__kept = []; __B.keyStatus = () => Promise.resolve(__ks); __B.keepAs = (s, p) => (__kept.push(s + ':' + (p ?? '')), (__ks = { ...__ks, store: s, ask: false, fromPlain: __ks.store === 'plain' && s !== 'plain' }), Promise.resolve(__ks)); __key(',', { ctrlKey: true })`,
    '[data-keep="passphrase"]',
    400,
  ],
  [
    'keys settings hint',
    `const h = [...document.querySelectorAll('.settings section')].find((x) => x.querySelector('h2')?.textContent === 'sign-in'); if (!h?.textContent.includes('kept as plain text. only your user can read it. not safe from stolen disk') || !h.textContent.includes('mail cache and search index stay plain') || document.querySelector('[data-keep="keyring"]')) throw new Error('sign-in: ' + h?.textContent)`,
  ],
  ['keys set', `__click('[data-keep="passphrase"]')`, '.lock input[data-a="again"]', 300],
  // the lock's fields look like settings' fields (IM15)
  [
    'keys set field',
    `const i = document.querySelector('.lock input'), f = getComputedStyle(i); if (f.height !== '34px' || f.borderRadius !== '4px') throw new Error('field: ' + f.height + ' ' + f.borderRadius)`,
  ],
  [
    'keys set not same',
    `const [a, b] = document.querySelectorAll('.lock input'); a.value = 'one two'; b.value = 'one three'; b.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return __until(() => document.querySelector('.lock-err')?.textContent === 'not same. type again.').then(() => { if (__kept.length) throw new Error('kept: ' + __kept); })`,
  ],
  [
    'keys set ok',
    `const b = document.querySelectorAll('.lock input')[1]; b.value = 'one two'; b.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return __until(() => !document.querySelector('.lock')).then(() => { if (__kept.join() !== 'passphrase:one two' || __toast() !== 'sign-in now passphrase. old backups still hold plain sign-in, and openrouter key if set. to end it: sign out everywhere in google or microsoft account, and remove key at openrouter.') throw new Error(__kept + ' ' + __toast()); })`,
  ],
  [
    'keys plain',
    `return __until(() => document.querySelector('[data-keep="passphrase"].on')).then(() => { __click('[data-keep="plain"]'); return __until(() => __kept.length === 2); }).then(() => { if (__kept[1] !== 'plain:' || __toast() !== 'sign-in now plain text.') throw new Error(__kept + ' ' + __toast()); })`,
  ],
  // AJ7: Enter twice on the passphrase (scrypt takes a moment) sets it once
  [
    'keys set twice',
    `__click('[data-keep="passphrase"]'); return __until(() => document.querySelector('.lock input[data-a="again"]')).then(() => { const [a, b] = document.querySelectorAll('.lock input'); a.value = b.value = 'three four'; window.__n = __kept.length; b.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); b.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return __until(() => !document.querySelector('.lock')); }).then(() => new Promise((r) => setTimeout(r, 300))).then(() => { if (__kept.length !== __n + 1) throw new Error('set ' + (__kept.length - __n) + ' times'); })`,
  ],
  // AJ8: the guide says sway's lines run at the next login; AJ1, AJ14: the start says what it did with the sign-in
  ['keys guide', `__key('Escape'); __lock({ step: 'guide' })`, '.lock pre', 300],
  // a lock step with no field takes the focus on the dialog, so a screen reader says it (IM11)
  [
    'keys guide focus',
    `const l = document.querySelector('.lock'); return __until(() => document.activeElement === l).then(() => { if (l.getAttribute('aria-modal') !== 'true') throw new Error('lock not modal'); })`,
  ],
  [
    'keys guide says',
    `const t = document.querySelector('.lock').textContent; __key('Escape'); if (!t.includes('then log out and in (or run both lines now), then restart dude. first use each login: keyring ask password.')) throw new Error(t)`,
  ],
  // AS8: forgot drops the OpenRouter key with the sign-in, and says so
  [
    'keys forgot',
    `__lock({ step: 'unlock' }); return __until(() => document.querySelector('[data-a="forgot"]')).then(() => { __click('[data-a="forgot"]'); return __until(() => __toast() === 'sign-in dropped, and openrouter key if set. sign in again.'); }).then(() => { if (document.querySelector('.lock')) throw new Error('lock still open'); })`,
  ],
  [
    'keys start aside',
    `__keysAtStart({ ...__ks, aside: true }); return __until(() => __toast() === 'sign-in in keyring not readable. sign in again.').then(() => { __keysAtStart({ ...__ks, store: 'keyring', fromPlain: true }); return __until(() => __toast() === 'old backups still hold plain sign-in, and openrouter key if set. to end it: sign out everywhere in google or microsoft account, and remove key at openrouter.'); }).then(() => __key(',', { ctrlKey: true }))`,
    '.settings',
    300,
  ],
  // macOS and Windows: their keychain, always; nothing to pick
  [
    'keys mac',
    `__ks = { ...__ks, store: 'keyring', ring: true, choices: [] }; __key('Escape'); __key(',', { ctrlKey: true }); return __until(() => document.querySelector('.settings')).then(() => new Promise((r) => setTimeout(r, 300))).then(() => { __B.keyStatus = undefined; __B.keepAs = undefined; const has = !!document.querySelector('[data-keep]'); __key('Escape'); if (has) throw new Error('a choice to pick'); })`,
  ],
  // "always from" a free-mail domain, kept before dude offered only its senders there, loads every sender's images
  // there: the next start takes it out and says so, once
  [
    'wide set',
    `localStorage.setItem('dude:settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('dude:settings') || '{}'), imagesFrom: ['gmail.com', 'ann@gmail.com', 'weeklybyte.example', 'ymail.com'] }))`,
  ],
  ['wide start', 'location.reload()', undefined, 0],
  [
    'wide told',
    `return __until(() => __toast().startsWith('images always from'), 3000).then(() => { const t = __toast(), f = JSON.parse(localStorage.getItem('dude:settings')).imagesFrom.join(); if (t !== 'images always from gmail.com, ymail.com removed. too wide: millions of senders. pick senders one by one.' || f !== 'ann@gmail.com,weeklybyte.example') throw new Error(t + ' / ' + f); })`,
  ],
  ['wide again', 'location.reload()', undefined, 0],
  [
    'wide once',
    `return __until(() => !!document.querySelector('[data-a="start"]'), 3000).then(() => new Promise((r) => setTimeout(r, 300))).then(() => { if (__toast().startsWith('images always from')) throw new Error('told again'); return ${DEMO_IN}; })`,
    '.row',
    600,
  ],
  // B24, C1: an event's time reads one way everywhere, as the event pane says it. Someone else's all-day event opened
  // read-only shows its dates, not clock times
  [
    'when view',
    `window.__cal0 = __B.calEvents; const s = new Date(__day(0) + 'T00:00').getTime(), e = new Date(__day(2) + 'T00:00').getTime(); __B.calEvents = async (a, b) => [...(await __cal0.call(__B, a, b)), ...(s < b && e > a ? [{ id: 'u9fc', title: 'Conference', server: true, isMeeting: true, isOrganizer: false, response: 'NoResponseReceived', organizer: 'Maya Lindqvist', allDay: true, start: s, end: e }] : [])]; __key('2'); return __until(() => __S.screen === 'calendar').then(() => __press('refresh-calendar'))`,
    '[data-ev="u9fc"]',
    600,
  ],
  ['when view open', `__click('[data-ev="u9fc"]')`, '.evview', 300],
  [
    'when view says',
    `const t = document.querySelector('.evview .evline span').textContent; __B.calEvents = __cal0; __key('Escape'); if (!/ – .+ · all day$/.test(t) || /\\d[:.]\\d\\d/.test(t)) throw new Error('when: ' + t)`,
  ],
  // a calendar load that fails is not asked again at once (it was, some 45 times a second, while the screen settled
  // after each answer); a refresh asks again
  [
    'cal fail once',
    `window.__cf0 = __B.calEvents; window.__cfn = 0; __B.calEvents = async () => { __cfn++; await new Promise((r) => setTimeout(r, 20)); throw new Error('boom'); }; __press('refresh-calendar'); return new Promise((r) => setTimeout(r, 1000)).then(() => { const n = __cfn, e = __note(); if (n !== 1 || e !== 'calendar no load. retry') { __B.calEvents = __cf0; throw new Error('loads: ' + n + ', ' + e); } })`,
  ],
  [
    'cal fail refresh',
    `__press('refresh-calendar'); return new Promise((r) => setTimeout(r, 300)).then(() => { const n = __cfn; __B.calEvents = __cf0; if (n !== 2) throw new Error('refresh loads: ' + n); __press('refresh-calendar'); return __until(() => !__note() && !__S.cal.loading.size && __S.cal.days.size > 0); })`,
  ],
  // a week that failed still says so when you come back to it within the minute, after another week loaded; a minute on,
  // a change asks it again, and retry asks at once
  [
    'cal fail week',
    `window.__cfOff = true; __B.calEvents = async (f, t) => { __cfn++; if (__cfOff) throw new Error('offline'); return __cf0.call(__B, f, t); }; __press('refresh-calendar'); return __until(() => __note() === 'calendar no load. retry')`,
  ],
  [
    'cal fail other week',
    `__cfOff = false; __key('='); return __until(() => !__S.cal.loading.size && !__note()).catch(() => { throw new Error('next week: ' + __note()); })`,
  ],
  [
    'cal fail back',
    `const n = __cfn; __key('-'); return new Promise((r) => setTimeout(r, 300)).then(() => { if (__note() !== 'calendar no load. retry' || __cfn !== n) throw new Error('back: ' + __note() + ', ' + (__cfn - n) + ' loads'); })`,
  ],
  [
    'cal fail minute',
    `const n0 = Date.now; Date.now = () => n0() + 61e3; __key('j'); return __until(() => !__note() && !__S.cal.loading.size).catch(() => { throw new Error('a minute on: ' + __note()); }).finally(() => { Date.now = n0; })`,
  ],
  [
    'cal fail retry',
    `__cfOff = true; __press('refresh-calendar'); return __until(() => __note() === 'calendar no load. retry').then(() => { __cfOff = false; __click('[data-a="cal-retry"]'); return __until(() => !__note() && !__S.cal.loading.size && __S.cal.days.size > 0); }).finally(() => { __B.calEvents = __cf0; })`,
  ],
  // an invitation over days says its last day too, in the short way
  [
    'when invite',
    `window.__l0 = __B.list; window.__t0 = __B.thread; const s = new Date(__day(3) + 'T00:00').getTime(), e = new Date(__day(6) + 'T00:00').getTime(); window.__last = new Date(e - 1).getDate(); const T = { id: 'u9fw', uid: 9901, uids: [9901], folder: 'inbox', subject: 'Invitation: Writing retreat', from: { name: 'Department Calendar', address: 'calendar@example.edu' }, to: [], date: Date.now(), unread: false, starred: false, list: false, count: 1, snippet: 'Three days away.', size: 1 }; __B.list = async (v, ...r) => (v === 'inbox' ? [T, ...(await __l0.call(__B, v, ...r))] : __l0.call(__B, v, ...r)); __B.thread = async (t, o) => (t.id === 'u9fw' ? [{ ...T, id: 'u9fw.0', text: 'Three days away.', html: null, attachments: [], messageId: '<u9fw@x>', invite: { method: 'REQUEST', uid: 'u9f-retreat', title: 'Writing retreat', start: s, end: e, allDay: true, organizer: { name: 'Department Calendar', email: 'calendar@example.edu' }, attendees: [] } }] : __t0.call(__B, t, o)); __key('1'); return __until(() => __S.screen === 'list').then(() => __press('refresh')).then(() => __until(() => [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Writing retreat')))).then((r) => r.click())`,
    '.invite .inv-when',
    600,
  ],
  [
    'when invite says',
    `const t = document.querySelector('.invite .inv-when').textContent; __B.list = __l0; __B.thread = __t0; if (!/ – .+ · all day$/.test(t) || !t.split(' – ')[1].includes(String(__last)) || /day\\b/.test(t.replace('all day', ''))) throw new Error('when: ' + t)`,
  ],
  // AH1: an event opened again while its change is unanswered shows the times just saved, and saving it again sends
  // them, never the times before. Today's week first: the invitation before left the day 3 days on, next week from a
  // Friday
  [
    'saving hold',
    `document.activeElement?.blur(); window.__upd0 = __B.calUpdate; window.__held = []; window.__sent = []; __B.calUpdate = (...a) => (__sent.push(a[1]), new Promise((r) => __held.push(() => r(__upd0.apply(__B, a))))); __key('2'); return __until(() => __S.screen === 'calendar').then(() => { __press('today'); return __until(() => [...document.querySelectorAll('.cal-ev')].some((c) => c.textContent.includes('Lunch with Jun'))); }).then(() => __ev_click('Lunch with Jun'))`,
    '[data-e="when"]',
    300,
  ],
  [
    'saving save',
    `__type('[data-e="when"]', 'today 15-16'); __key('Enter', { ctrlKey: true }); return __until(() => !__S.eventForm && __sent.length === 1).then(() => __ev_click('Lunch with Jun'))`,
    '[data-e="when"]',
    300,
  ],
  [
    'saving reopened',
    `const t = document.querySelector('.evparsed').textContent; if (!/15[:.]00/.test(t) || /12[:.]15/.test(t)) throw new Error('opened as ' + t); __type('[data-e="title"]', 'Lunch with Jun'); __key('Enter', { ctrlKey: true }); return __until(() => !__S.eventForm && __sent.length === 2).then(() => { if (new Date(__sent[1].start).getHours() !== 15) throw new Error('sent again: ' + new Date(__sent[1].start)); })`,
  ],
  [
    'saving answered',
    `__held.forEach((f) => f()); __B.calUpdate = __upd0; return __until(() => __S.cal.days.size && !__S.cal.loading.size && [...document.querySelectorAll('.cal-ev')].some((c) => c.textContent.includes('Lunch with Jun') && /15[:.]00/.test(c.textContent)), 2000)`,
  ],
  // AK14: a week's load asked before a save's answer, and landing after it, is dropped: the week shows the times just
  // saved, not the ones the load found before
  [
    'saving late open',
    `window.__ev0 = __B.calEvents; window.__evHeld = []; window.__evOpen = false; __B.calEvents = (...a) => { const p = __ev0.apply(__B, a); return __evOpen ? p : new Promise((r) => __evHeld.push(() => r(p))); }; window.__held = []; window.__answered = false; __B.calUpdate = (...a) => new Promise((r) => __held.push(() => r(__upd0.apply(__B, a).finally(() => (__answered = true))))); __ev_click('Lunch with Jun')`,
    '[data-e="when"]',
    300,
  ],
  [
    'saving late save',
    `__type('[data-e="when"]', 'in 7 days 15-16'); __key('Enter', { ctrlKey: true }); return __until(() => !__S.eventForm && __held.length === 1 && __evHeld.length > 0)`,
  ],
  [
    'saving late lands',
    `__evOpen = true; __held.forEach((f) => f()); return __until(() => __answered).then(() => new Promise((r) => setTimeout(r, 100))).then(() => { __evHeld.forEach((f) => f()); __B.calEvents = __ev0; __B.calUpdate = __upd0; return __until(() => __S.cal.days.size && !__S.cal.loading.size && [...document.querySelectorAll('.cal-ev')].some((c) => c.textContent.includes('Lunch with Jun') && /15[:.]00/.test(c.textContent)), 2000); })`,
  ],
  ['saving late back', `__press('today'); return __until(() => document.querySelector('.wk-dh.today'))`],
  // C12: mail on one date of a series is on every date, and in Edit Series, kept by the series: it stays when dude
  // moves the series (each date's id changes). Mail kept on single dates before goes onto the series once
  [
    'smail make',
    `document.activeElement?.blur(); const i = [...document.querySelectorAll('.wk-dh')].findIndex((h) => h.classList.contains('today')), s = new Date(__day(-Math.max(0, i)) + 'T09:00').getTime(); return __B.calCreate({ title: 'Mail series', start: s, end: s + 3600e3, guests: [], repeat: { every: 'day', interval: 1, count: 3 } }).then((r) => { window.__sid = r.id; return __press('refresh-calendar'); }).then(() => __until(() => ${MAILSER}.length === 3))`,
  ],
  ['smail open', `${MAILSER}[0].click()`, '[data-e="title"]', 300],
  ['smail picker', `return __cmd('Attach Mail to Event')`, '.cmd input', 200],
  ['smail pick', `window.__subj = __S.threads[0].subject; __key('Enter')`, '.evform .tb-mail', 300],
  // AK11: the window says the mail is on every date, and so does ✕
  [
    'smail every',
    `if (__toast() !== 'mail on every date.') throw new Error('toast: ' + __toast()); const t = document.querySelector('.evform [data-rmmail]')?.title; if (t !== 'Remove from every date') throw new Error('✕ title: ' + t)`,
  ],
  ['smail other', `document.activeElement.blur(); __key('Escape'); ${MAILSER}[1].click()`, '.evform .tb-mail', 300],
  [
    'smail on all',
    `const row = document.querySelector('.evform .tb-mail span')?.textContent; document.activeElement.blur(); __key('Escape'); if (row !== __subj) throw new Error('row: ' + row); if (${MAILSER}.some((c) => !c.querySelector('[aria-label="has mail"]'))) throw new Error('a date with no mark'); if (Object.keys(JSON.parse(localStorage.getItem('dude:eventMails'))).some((k) => k.startsWith(__sid + '_'))) throw new Error('kept by date')`,
  ],
  ...editSeries('smail series', `${MAILSER}[2]`),
  [
    'smail series row',
    `const row = document.querySelector('.evform .tb-mail span')?.textContent; if (row !== __subj) throw new Error('Edit Series row: ' + row); window.__ids = ${MAILSER}.map((c) => c.dataset.ev).join(); __type('[data-e="when"]', __val('[data-e="when"]').replace('9.00-10.00', '11.00-12.00')); __key('Enter', { ctrlKey: true }); return __until(() => ${MAILSER}.length === 3 && ${MAILSER}.every((c) => /11[:.]00/.test(c.textContent)))`,
  ],
  [
    'smail moved',
    `if (${MAILSER}.map((c) => c.dataset.ev).join() === __ids) throw new Error('ids the same: the move proves nothing'); if (${MAILSER}.some((c) => !c.querySelector('[aria-label="has mail"]'))) throw new Error('mail lost on the move')`,
  ],
  [
    'smail old',
    `const all = JSON.parse(localStorage.getItem('dude:eventMails')), m = all[__sid][0], ids = ${MAILSER}.map((c) => c.dataset.ev); all[ids[1]] = [{ ...m, id: 'INBOX:9901', uids: [9901], subject: 'Old date mail', mids: ['<old@x>'] }, m]; all[__sid + '_1'] = [{ ...m, id: 'Archive:77', mids: ['<old@x>'] }]; localStorage.setItem('dude:eventMails', JSON.stringify(all)); __press('refresh-calendar'); return __until(() => { const a = JSON.parse(localStorage.getItem('dude:eventMails')); return Object.keys(a).every((k) => !k.startsWith(__sid + '_')) && a[__sid]; }).then(() => { const l = JSON.parse(localStorage.getItem('dude:eventMails'))[__sid].map((x) => x.subject); if (l.join() !== [m.subject, 'Old date mail'].join()) throw new Error('series mail: ' + l); ${MAILSER}[0].click(); })`,
    '.evform .tb-mail',
    300,
  ],
  [
    'smail old row',
    `const n = document.querySelectorAll('.evform .tb-mail').length; document.activeElement.blur(); __key('Escape'); if (n !== 2) throw new Error(n + ' mails on the date')`,
  ],
  // AK12: ✕ takes a series' mail off every date for good: a date's key from before that still holds it doesn't bring it
  // back when the dates load again
  ['smail rm open', `${MAILSER}[0].click()`, '.evform .tb-mail', 300],
  [
    'smail rm',
    `const all = JSON.parse(localStorage.getItem('dude:eventMails')), m = all[__sid].find((x) => x.subject === __subj), ids = ${MAILSER}.map((c) => c.dataset.ev); all[ids[2]] = [m]; localStorage.setItem('dude:eventMails', JSON.stringify(all)); const b = [...document.querySelectorAll('.evform .tb-mail')].find((r) => r.querySelector('span').textContent === __subj)?.querySelector('[data-rmmail]'); if (!b) throw new Error('no ✕ on it'); b.click(); document.activeElement?.blur(); __key('Escape'); __press('refresh-calendar'); return __until(() => __S.cal.days.size && !__S.cal.loading.size && ${MAILSER}.length === 3).then(() => ${MAILSER}[0].click())`,
    '.evform .tb-mail',
    300,
  ],
  [
    'smail rm gone',
    `const l = [...document.querySelectorAll('.evform .tb-mail span')].map((x) => x.textContent); document.activeElement.blur(); __key('Escape'); if (l.includes(__subj)) throw new Error('back on the date: ' + l)`,
  ],
  // AK15: a series' new title on its way keeps every date on the week, under that title
  ...editSeries('series title', `${MAILSER}[1]`),
  [
    'series title save',
    `window.__us0 = __B.calUpdateSeries; window.__held = []; __B.calUpdateSeries = (...a) => new Promise((r) => __held.push(() => r(__us0.apply(__B, a)))); __type('[data-e="title"]', 'Mail series 2'); __key('Enter', { ctrlKey: true }); return __until(() => !__S.eventForm && __held.length === 1).then(() => { const n = ${MAILSER}.filter((c) => c.textContent.includes('Mail series 2')).length; __held.forEach((f) => f()); __B.calUpdateSeries = __us0; if (n !== 3) throw new Error(n + ' dates on the week while it is on its way'); })`,
  ],
  [
    'series title done',
    `return __until(() => !__S.cal.loading.size && ${MAILSER}.length === 3 && ${MAILSER}.every((c) => c.textContent.includes('Mail series 2')))`,
  ],
  // AK16: mail held on a new event stays when it is saved as a series: on every date
  ['nser new', `document.activeElement?.blur(); __key('b')`, '[data-e="title"]', 300],
  [
    'nser attach',
    `__type('[data-e="title"]', 'Mail new series'); __type('[data-e="when"]', 'every day 8.00 2 times'); document.activeElement.blur(); __key('M', { ctrlKey: true, shiftKey: true })`,
    '.cmd input',
    200,
  ],
  ['nser pick', `window.__subj2 = __S.threads[0].subject; __key('Enter')`, '.evform .tb-mail', 300],
  [
    'nser save',
    `document.activeElement.blur(); __key('Enter', { ctrlKey: true }); return __until(() => !__S.cal.loading.size && [...document.querySelectorAll('.cal-ev')].some((c) => c.textContent.includes('Mail new series')))`,
  ],
  [
    'nser mark',
    `const l = [...document.querySelectorAll('.cal-ev')].filter((c) => c.textContent.includes('Mail new series')); if (l.some((c) => !c.querySelector('[aria-label="has mail"]'))) throw new Error('a date with no mark'); if (__toast() !== 'series in calendar. 2 times.') throw new Error('toast: ' + __toast()); l[0].click()`,
    '.evform .tb-mail',
    300,
  ],
  [
    'nser row',
    `const r = document.querySelector('.evform .tb-mail span')?.textContent; document.activeElement.blur(); __key('Escape'); if (r !== __subj2) throw new Error('row: ' + r)`,
  ],
  // AM7: a new series whose key wasn't read back (Outlook's UID lookup dropped) keeps no mail, and says so
  [
    'nser lost',
    `document.activeElement?.blur(); __key('b'); return __until(() => document.querySelector('[data-e="title"]')).then(() => { window.__mk = __B.calCreate; __B.calCreate = async (ev) => ({ id: (await __mk.call(__B, ev)).id }); __type('[data-e="title"]', 'Mail lost series'); __type('[data-e="when"]', 'every day 9.00 2 times'); document.activeElement.blur(); __key('M', { ctrlKey: true, shiftKey: true }); return __until(() => document.querySelector('.cmd input')); }).then(() => { __key('Enter'); return __until(() => document.querySelector('.evform .tb-mail')); }).then(() => { document.activeElement.blur(); __key('Enter', { ctrlKey: true }); return __until(() => __toast() === 'series in calendar. 2 times. mail not kept. attach again.'); }).finally(() => { __B.calCreate = __mk; })`,
  ],
  // AK13: a todo's mail kept from another account is not opened here, where its uid names some other mail: said so
  [
    'acct todo',
    `document.activeElement?.blur(); const t = __S.threads[0], l = JSON.parse(localStorage.getItem('dude:todos')) || []; l.push({ id: 'acct', title: 'acct', day: null, mails: [{ id: t.id, folder: t.folder, uids: t.uids, subject: t.subject, from: t.from, to: [], date: 0, unread: false, starred: false, list: false, count: 1, snippet: '', size: 0, acct: 'other@example.edu' }] }); localStorage.setItem('dude:todos', JSON.stringify(l)); __key('3')`,
    '[data-todo-id="acct"]',
    400,
  ],
  [
    'acct open',
    `__click('[data-todo-id="acct"] .ml'); return new Promise((r) => setTimeout(r, 300)).then(() => { if (__S.screen !== 'board' || __toast() !== 'mail in other@example.edu. sign in there to open.') throw new Error(__S.screen + ': ' + __toast()); })`,
  ],
  // AM4, AM5: a todo's mail opens only if the conversation at its place holds its Message-ID, whatever the case of the
  // account it was kept from (or an alias of it); one kept before refs said whose, now another mail's place, doesn't
  [
    'acct refs',
    `document.activeElement?.blur(); __key('Escape'); window.__thA = __B.thread; __B.thread = async (t, o) => (await __thA.call(__B, t, o)).map((m, i) => ({ ...m, messageId: m.messageId || '<acct' + i + '@x>' })); const me = __S.account.email; return __B.list('all').then((l) => { const at = (i) => (i < l.length ? __B.thread(l[i], { peek: true }).then((ms) => [l[i], ms], () => at(i + 1)) : Promise.reject(new Error('no thread opens'))); return at(0); }).then(([t, ms]) => { const mid = ms.find((m) => m.messageId)?.messageId, l = (JSON.parse(localStorage.getItem('dude:todos')) || []).filter((x) => !x.id.startsWith('acct')); l.push({ id: 'acct-case', title: 'acct case', day: null, mails: [{ id: t.id, folder: t.folder, uids: t.uids, subject: t.subject, from: t.from, to: [], date: 0, unread: false, starred: false, list: false, count: 1, snippet: '', size: 0, mids: [mid], acct: me.toUpperCase() }] }, { id: 'acct-alias', title: 'acct alias', day: null, mails: [{ id: t.id, folder: t.folder, uids: t.uids, subject: t.subject, from: t.from, to: [], date: 0, unread: false, starred: false, list: false, count: 1, snippet: '', size: 0, mids: [mid], acct: 'alias@example.edu' }] }, { id: 'acct-stale', title: 'acct stale', day: null, mails: [{ id: t.id, folder: t.folder, uids: t.uids, subject: t.subject, from: t.from, to: [], date: 0, unread: false, starred: false, list: false, count: 1, snippet: '', size: 0, mids: ['<gone@x>'] }] }); localStorage.setItem('dude:todos', JSON.stringify(l)); __key('1'); return __until(() => __S.screen !== 'board', 3000).then(() => __key('3')); })`, // 1 goes back where the board was opened from
    '[data-todo-id="acct-stale"]',
    400,
  ],
  [
    'acct stale',
    `__click('[data-todo-id="acct-stale"] .ml'); return new Promise((r) => setTimeout(r, 300)).then(() => { if (__S.screen !== 'board' || __toast() !== 'mail not here.') throw new Error(__S.screen + ': ' + __toast()); })`,
  ],
  [
    'acct case',
    `__click('[data-todo-id="acct-case"] .ml'); return __until(() => __S.screen === 'thread' && __S.msgs.length > 0).catch(() => { throw new Error(__S.screen + ': ' + __toast()); }).then(() => __key('Escape'))`,
    '[data-todo-id="acct-alias"]',
    300,
  ],
  [
    'acct alias',
    `__click('[data-todo-id="acct-alias"] .ml'); return __until(() => __S.screen === 'thread' && __S.msgs.length > 0).catch(() => { throw new Error(__S.screen + ': ' + __toast()); }).then(() => __key('Escape')).finally(() => { __B.thread = __thA; })`,
    '[data-todo-id="acct-alias"]',
    300,
  ],
  // AM1: the open mail's from row shows the sender's real address beside the name, whole however long the name, so no
  // name passes for another address; a right-to-left name can't turn the address round. Its stub gives each mail
  // another Message-ID: a conversation opened before shows the stub's, not its copy
  [
    'from addr',
    `document.activeElement?.blur(); __key('Escape'); window.__th = __B.thread; __B.thread = async (t, o) => (await __th.call(__B, t, o)).map((m) => ({ ...m, messageId: m.messageId + '-am1', from: { name: 'PayPal <service@paypal\\ua4f8com> ' + 'x'.repeat(300), address: 'evil@attacker.example' } })); __key('1'); return __until(() => __S.screen !== 'board', 3000).then(() => { if (__S.screen === 'thread') __key('Escape'); return __until(() => __S.screen === 'list' && !!document.querySelector('.row'), 3000); }).then(() => { const at = (i) => (i < __S.threads.length ? __th.call(__B, __S.threads[i], { peek: true }).then(() => i, () => at(i + 1)) : Promise.reject(new Error('no thread opens'))); return at(0); }).then((i) => { document.querySelector('.row[data-i="' + i + '"]').click(); return __until(() => document.querySelector('.msg.open .people .addr')?.textContent === 'evil@attacker.example', 3000).catch(() => { throw new Error('header: ' + document.querySelector('.msg.open .msg-h')?.textContent.slice(0, 80) + ' (' + __S.screen + ', row ' + i + ')'); }); }).then(() => { const h = document.querySelector('.msg.open .people .inv-row'), a = h.querySelector('.addr'), n = h.querySelector('.who'), r = h.getBoundingClientRect(); if (h.querySelector('.inv-q').textContent !== 'from' || !n.textContent.startsWith('PayPal <service@paypal') || !a || a.textContent !== 'evil@attacker.example' || a.getClientRects().length !== 1 || a.getBoundingClientRect().right > r.right || a.getBoundingClientRect().left < r.left) throw new Error('from row: ' + h.textContent.slice(0, 80)); if (document.querySelector('.msg.open .msg-h .addr')) throw new Error('address in the header line'); if (getComputedStyle(n).unicodeBidi !== 'isolate' || getComputedStyle(a).unicodeBidi !== 'isolate') throw new Error('name not isolated'); }).finally(() => { __B.thread = __th; })`,
  ],
  ['from addr back', `document.activeElement?.blur(); __key('Escape')`, '.row', 300],
  // AO16: a name that is the address, quoted or in other case, shows once
  [
    'from name addr',
    `window.__th = __B.thread; __B.thread = async (t, o) => (await __th.call(__B, t, o)).map((m) => ({ ...m, messageId: m.messageId + '-ao16', from: { name: '"NoReply@X.com"', address: 'noreply@x.com' } })); const at = (i) => (i < __S.threads.length ? __th.call(__B, __S.threads[i], { peek: true }).then(() => i, () => at(i + 1)) : Promise.reject(new Error('no thread opens'))); return at(0).then((i) => { document.querySelector('.row[data-i="' + i + '"]').click(); return __until(() => __S.msgs.some((m) => m.messageId?.endsWith('-ao16')) && !!document.querySelector('.msg.open .people .who'), 3000); }).then(() => { const h = document.querySelector('.msg.open .people'); if (h.querySelector('.addr') || h.querySelector('.who').textContent !== '"NoReply@X.com"') throw new Error('from row: ' + h.textContent.slice(0, 80)); }).finally(() => { __B.thread = __th; })`,
  ],
  ['from name addr back', `document.activeElement?.blur(); __key('Escape')`, '.row', 300],
  // a name padded with blank-looking glyphs, or 2000 letters long, keeps to one line: the from row shows the real
  // address on its 2nd line, whole, and the header line keeps its date, at 1400 and 600 px; a huge name in To still
  // folds to 2 lines. Measured once a frame has drawn it (the fold fits in its ResizeObserver) and the open's animation
  // is done (mid-way its translate puts the address a hair past 20 px): a timer raced both
  [
    'pad braille',
    `window.__pad = (tag, name, to) => { window.__th = __B.thread; __B.thread = async (t, o) => (await __th.call(__B, t, o)).map((m) => ({ ...m, messageId: m.messageId + tag, from: { name, address: 'evil@attacker.example' }, to: to || m.to })); const at = (i) => (i < __S.threads.length ? __th.call(__B, __S.threads[i], { peek: true }).then(() => i, () => at(i + 1)) : Promise.reject(new Error('no thread opens'))); return at(0).then((i) => { document.querySelector('.row[data-i="' + i + '"]').click(); return __until(() => __S.msgs.some((m) => m.messageId?.endsWith(tag)) && !!document.querySelector('.msg.open .people .addr'), 3000); }).then(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))).then(() => Promise.all(document.getAnimations().filter((x) => x.effect?.getComputedTiming().endTime !== Infinity).map((x) => x.finished.catch(() => {})))).then(() => { const f = document.querySelector('.msg.open .people .inv-row'), r = f.getBoundingClientRect(), a = f.querySelector('.addr'), ar = a.getBoundingClientRect(), h = document.querySelector('.msg.open .msg-h'), dt = h.querySelector('.dt').getBoundingClientRect(), hr = h.getBoundingClientRect(); if (a.textContent !== 'evil@attacker.example' || a.getClientRects().length !== 1 || ar.top - r.top > 20 || ar.bottom > r.bottom || ar.left < r.left || ar.right > r.right || ar.bottom > innerHeight) throw new Error('address at ' + Math.round(ar.top - r.top) + ' px in a ' + Math.round(r.height) + ' px row, ' + a.getClientRects().length + ' boxes, ' + Math.round(ar.left - r.left) + ' px from its left, ' + Math.round(r.right - ar.right) + ' from its right, ' + Math.round(r.bottom - ar.bottom) + ' from its bottom, ' + Math.round(innerHeight - ar.bottom) + ' from the window bottom'); if (f.querySelector('.who').title !== name + ' <evil@attacker.example>') throw new Error('no whole name on hover'); if (hr.height > 26 || dt.right > hr.right || h.querySelector('.nm').getClientRects().length !== 1) throw new Error('header line ' + Math.round(hr.height) + ' px'); const tall = [...document.querySelectorAll('.msg.open .people .inv-a')].filter((x) => x.getBoundingClientRect().height > 41); if (tall.length) throw new Error('row ' + Math.round(tall[0].getBoundingClientRect().height) + ' px'); }).finally(() => { __B.thread = __th; }); }; return __pad('-braille', 'service@paypal.com' + '\\u2800'.repeat(4000))`,
  ],
  ['pad braille back', `document.activeElement?.blur(); __key('Escape')`, '.row', 300],
  ['pad hangul', `resize:600; return __pad('-hangul', 'service@paypal.com' + '\\u3164'.repeat(4000))`],
  ['pad hangul back', `resize:1400; document.activeElement?.blur(); __key('Escape')`, '.row', 300],
  [
    'pad long',
    `return __pad('-long', 'PayPal ' + 'word '.repeat(400), Array.from({ length: 21 }, (_, k) => ({ name: k ? 'Person ' + k : 'x'.repeat(2000), address: 'p' + k + '@x.fi' }))).then(() => { if (!document.querySelector('.msg.open [data-more="to"]')) throw new Error('to: no +N more.'); })`,
  ],
  ['pad long back', `document.activeElement?.blur(); __key('Escape')`, '.row', 300],
  // a sender with no name shows its address as the name, whole, never cut: a long fake one can't hide its domain
  [
    'bare addr',
    `window.__bare = 'service.paypal.com.secure-login.account-verification@attacker.example'; window.__th = __B.thread; __B.thread = async (t, o) => (await __th.call(__B, t, o)).map((m) => ({ ...m, messageId: m.messageId + '-bare', from: { name: '', address: __bare } })); window.__chk = () => { const f = document.querySelector('.msg.open .people .inv-row'), w = f.querySelector('.who'), r = f.getBoundingClientRect(); if (w.textContent !== __bare || w.title !== __bare || w.scrollWidth > w.clientWidth) throw new Error('cut: ' + w.scrollWidth + '/' + w.clientWidth); for (const q of w.getClientRects()) if (q.left < r.left - 1 || q.right > r.right + 1) throw new Error('off the row'); if (!document.elementFromPoint(w.getBoundingClientRect().right - 2, w.getBoundingClientRect().bottom - 2)) throw new Error('off screen'); }; const at = (i) => (i < __S.threads.length ? __th.call(__B, __S.threads[i], { peek: true }).then(() => i, () => at(i + 1)) : Promise.reject(new Error('no thread opens'))); return at(0).then((i) => { document.querySelector('.row[data-i="' + i + '"]').click(); return __until(() => __S.msgs.some((m) => m.messageId?.endsWith('-bare')) && !!document.querySelector('.msg.open .people .who'), 3000); }).then(() => __chk())`,
  ],
  ['bare addr 320', `resize:320; return new Promise((r) => setTimeout(r, 300)).then(() => __chk())`],
  ['bare addr back', `resize:1400; __B.thread = __th; document.activeElement?.blur(); __key('Escape')`, '.row', 300],
  // under the header line, from, to and cc as an invitation's rows: each name, its address on hover. The department's
  // 90 fold to 2 lines and +N more., again at another width; a click on it shows them all
  [
    'people open',
    `document.activeElement?.blur(); __key('Escape'); __key('g'); __key('a'); return __until(() => __S.view === 'all' && !__S.loading && [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Grant report')), 3000).then((r) => r.click())`,
    '.msg.open .people [data-more="to"]',
    3000,
  ],
  [
    'people rows',
    `const rows = [...document.querySelectorAll('.msg.open .people .inv-row')], q = rows.map((r) => r.querySelector('.inv-q').textContent).join(' '), f = rows[0], h = document.querySelector('.msg.open .msg-h'), cc = rows[2]; if (q !== 'from to cc') throw new Error('rows: ' + q); if (f.querySelector('.who').textContent !== 'Tom Becker' || f.querySelector('.addr')?.textContent !== 'tbecker@example.edu') throw new Error('from: ' + f.textContent); if (h.querySelector('.nm').textContent !== 'Tom Becker' || h.querySelector('.addr') || h.textContent.includes(' to ')) throw new Error('header: ' + h.textContent); const ccs = [...cc.querySelectorAll('.who')].map((w) => w.textContent + '|' + w.title).join(', '); if (cc.querySelector('.inv-a').textContent !== 'Maya Lindqvist, Priya Nair, Ana Costa' || ccs !== 'Maya Lindqvist|Maya Lindqvist <maya.lindqvist@example.edu>, Priya Nair|Priya Nair <priya@labmail.example>, Ana Costa|Ana Costa <ana.costa@example.com>' || cc.querySelector('.more')) throw new Error('cc: ' + ccs); if (document.querySelectorAll('.msg.open .people .inv-row')[1].querySelector('.inv-a').querySelector('.who').title !== 'Aino Korhonen <aino.korhonen@example.edu>') throw new Error('no name and address on hover')`,
    undefined,
    0,
  ],
  [
    'people fold',
    `window.__n1 = (() => { const a = document.querySelectorAll('.msg.open .people .inv-row')[1].querySelector('.inv-a'), b = a.querySelector('.more'), n = a.querySelectorAll('.who').length; return b && a.getBoundingClientRect().height > 30 && a.getBoundingClientRect().height <= 41 && b.textContent === '+' + (90 - n) + ' more.' && b.getAttribute('aria-label') === 'show ' + (90 - n) + ' more people' && n > 1 && n; })(); if (!__n1) throw new Error('to: ' + document.querySelectorAll('.msg.open .people .inv-row')[1].querySelector('.inv-a').textContent.slice(0, 120) + ' ' + document.querySelectorAll('.msg.open .people .inv-row')[1].querySelector('.inv-a').getBoundingClientRect().height + ' px')`,
    undefined,
    0,
  ],
  [
    'people narrow',
    `resize:600; return __until(() => { const n = (() => { const a = document.querySelectorAll('.msg.open .people .inv-row')[1].querySelector('.inv-a'), b = a.querySelector('.more'), n = a.querySelectorAll('.who').length; return b && a.getBoundingClientRect().height > 30 && a.getBoundingClientRect().height <= 41 && b.textContent === '+' + (90 - n) + ' more.' && n > 1 && n; })(); return n && n < __n1; }).catch(() => { throw new Error('to: ' + document.querySelectorAll('.msg.open .people .inv-row')[1].querySelector('.inv-a').textContent.slice(0, 120) + ' ' + document.querySelectorAll('.msg.open .people .inv-row')[1].querySelector('.inv-a').getBoundingClientRect().height + ' px'); })`,
  ],
  [
    'people wide',
    `resize:1400; return __until(() => (() => { const a = document.querySelectorAll('.msg.open .people .inv-row')[1].querySelector('.inv-a'), b = a.querySelector('.more'), n = a.querySelectorAll('.who').length; return b && a.getBoundingClientRect().height > 30 && a.getBoundingClientRect().height <= 41 && b.textContent === '+' + (90 - n) + ' more.' && n > 1 && n; })() === __n1)`,
  ],
  // a click on +N more.: all 90, and no reply all; no name splits across lines, and no line starts with its comma
  [
    'people more',
    `window.__lone = () => { const a = document.querySelectorAll('.msg.open .people .inv-row')[1].querySelector('.inv-a'), out = [], t = document.createTreeWalker(a, NodeFilter.SHOW_TEXT); for (let n = t.nextNode(); n; n = t.nextNode()) { if (n.data[0] !== ',') continue; const w = [...a.querySelectorAll('.who')].filter((x) => x.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING).pop(), r = document.createRange(); r.setStart(n, 0); r.setEnd(n, 1); if (Math.abs(r.getClientRects()[0].top - w.getBoundingClientRect().top) > 8) out.push(w.textContent); } return out; }; document.querySelector('.msg.open [data-more="to"]').click(); return __until(() => !document.querySelector('.msg.open [data-more]') && document.querySelectorAll('.msg.open .people .inv-row')[1].querySelector('.inv-a').querySelectorAll('.who').length === 90).then(() => { if (__S.composer) throw new Error('the click wrote a reply'); const ws = [...document.querySelectorAll('.msg.open .people .inv-row')[1].querySelector('.inv-a').querySelectorAll('.who')], split = ws.filter((w) => w.getClientRects().length !== 1).map((w) => w.textContent), lone = __lone(); if (split.length || lone.length) throw new Error('split: ' + split + '; comma alone before: ' + lone); if (!document.querySelectorAll('.msg.open .people .inv-row')[1].querySelector('.inv-a').textContent.includes('Aino Korhonen, Aino Nieminen') || !document.querySelectorAll('.msg.open .people .inv-row')[1].querySelector('.inv-a').textContent.includes(', Me, ')) throw new Error('to: ' + document.querySelectorAll('.msg.open .people .inv-row')[1].querySelector('.inv-a').textContent.slice(0, 80)); })`,
  ],
  // no line starts with a comma, at the widths where a name just fits at the end of a line
  [
    'people comma 830',
    `resize:830; return new Promise((r) => setTimeout(r, 300)).then(() => { const l = __lone(); if (l.length) throw new Error('comma starts a line after: ' + l); })`,
  ],
  [
    'people comma 1225',
    `resize:1225; return new Promise((r) => setTimeout(r, 300)).then(() => { const l = __lone(); if (l.length) throw new Error('comma starts a line after: ' + l); })`,
  ],
  ['people comma back', `resize:1400`, '.msg.open .people', 300],
  // the fold isn't kept: the mail opened again folds its to row
  [
    'people again',
    `document.activeElement?.blur(); __key('Escape'); return __until(() => [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Grant report'))).then((r) => r.click())`,
    '.msg.open [data-more="to"]',
    3000,
  ],
  // Show All People shows every row of the focused mail whole, and is offered only while one is folded
  [
    'people palette',
    `return __cmd('Show All People').then(() => __until(() => !document.querySelector('.msg.open [data-more]') && document.querySelectorAll('.msg.open .people .inv-row')[1].querySelectorAll('.who').length === 90)).then(() => { __key('k', { ctrlKey: true }); return __until(() => document.querySelector('.cmd input')); }).then(() => { __type('.cmd input', 'show all'); return new Promise((r) => setTimeout(r, 100)); }).then(() => { const offered = [...document.querySelectorAll('.cmd li .t')].some((t) => t.textContent === 'Show All People'); __key('Escape'); if (offered) throw new Error('offered with nothing folded'); })`,
  ],
  // no cc row with no Cc; a Bcc shows only on a mail you sent
  [
    'people no cc',
    `document.activeElement?.blur(); __key('Escape'); window.__th = __B.thread; __B.thread = async (t, o) => (await __th.call(__B, t, o)).map((m) => ({ ...m, messageId: m.messageId + '-bcc', from: { name: 'Jun Park', address: 'jun.park@example.org' }, to: [{ name: 'You', address: 'you@example.edu' }], cc: [], bcc: [{ name: 'Spy', address: 'spy@x.fi' }] })); const at = (i) => (i < __S.threads.length ? __th.call(__B, __S.threads[i], { peek: true }).then(() => i, () => at(i + 1)) : Promise.reject(new Error('no thread opens'))); return __until(() => __S.screen === 'list').then(() => at(0)).then((i) => { document.querySelector('.row[data-i="' + i + '"]').click(); return __until(() => __S.msgs.some((m) => m.messageId?.endsWith('-bcc')) && !!document.querySelector('.msg.open .people'), 3000); }).then(() => { const q = [...document.querySelectorAll('.msg.open .people .inv-row')].map((r) => r.querySelector('.inv-q').textContent).join(' '); if (q !== 'from to') throw new Error('rows: ' + q); }).finally(() => { __B.thread = __th; })`,
  ],
  [
    'people bcc',
    `document.activeElement?.blur(); __key('Escape'); __key('g'); __key('t'); return __until(() => __S.view === 'sent' && !__S.loading && __S.threads.findIndex((t) => t.subject === 'Re: Poster layout' && t.snippet.startsWith('Here is the first poster draft.')) >= 0 && !!document.querySelector('.row'), 3000).then(() => { const i = __S.threads.findIndex((t) => t.subject === 'Re: Poster layout' && t.snippet.startsWith('Here is the first poster draft.')); document.querySelector('.row[data-i="' + i + '"]').click(); return __until(() => [...document.querySelectorAll('.msg.open .people .inv-row')].length === 3, 3000); }).then(() => { const rows = [...document.querySelectorAll('.msg.open .people .inv-row')], q = rows.map((r) => r.querySelector('.inv-q').textContent + ' ' + r.querySelector('.inv-a').textContent).join(' | '); if (q !== 'from Me you@example.edu | to Omar Haddad | bcc Maya Lindqvist') throw new Error('rows: ' + q); if (document.querySelector('.msg.open .msg-h .nm').textContent !== 'Me') throw new Error('header: not Me'); })`,
  ],
  ['people back', `document.activeElement?.blur(); __key('Escape'); __key('g'); __key('i')`, '.row', 500],
  // Enter after a click on rsvp yes and a key is still reply all: the button the mouse left focused (which a key
  // makes :focus-visible) doesn't take it, so no second answer goes to the organizer
  [
    'rsvp enter open',
    `[...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Invitation: Research seminar')).click()`,
    '.msg.open [data-rsvp$=":yes"]',
    1000,
  ],
  [
    'rsvp enter click',
    `window.__rsv = __demo.rsvp; window.__rsn = 0; __demo.rsvp = async (...a) => { __rsn++; return __rsv.apply(__demo, a); }; const b = document.querySelector('.msg.open [data-rsvp$=":yes"]'); b.click(); b.focus(); return __until(() => __rsn === 1, 2000)`,
  ],
  ['rsvp enter key', 'real:F2', undefined, 50],
  [
    'rsvp enter focus',
    `const b = document.activeElement; if (!b?.matches('[data-rsvp$=":yes"]:focus-visible')) throw new Error('focus on ' + b?.outerHTML.slice(0, 60))`,
    undefined,
    0,
  ],
  ['rsvp enter key 2', 'real:Enter', undefined, 100],
  [
    'rsvp enter',
    `return __until(() => __S.composer || __rsn > 1, 2000).then(() => { if (__rsn !== 1) throw new Error('Enter sent rsvp ' + __rsn + ' times'); if (!__S.composer) throw new Error('no reply all'); }).finally(() => { __demo.rsvp = __rsv; })`,
  ],
  ['rsvp enter back', `document.activeElement?.blur(); __key('Escape'); __key('Escape')`, '.row', 500],
  // an invitation's who row is a people row: whole names, Me, 2 lines and +N more., which a click opens
  [
    'invite who',
    `window.__th = __B.thread; __B.thread = async (t, o) => (await __th.call(__B, t, o)).map((m) => (m.invite ? { ...m, uid: m.uid + 2e6, invite: { ...m.invite, attendees: [...m.invite.attendees, ...Array.from({ length: 60 }, (_, k) => ({ email: 'guest' + k + '@x.fi', name: 'Guest Number ' + k, status: '' }))] } } : m)); [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Invitation: Research seminar')).click(); return __until(() => __S.msgs.some((m) => m.invite?.attendees?.length === 63) && document.querySelector('.invite [data-more="who"]'), 3000).then(() => { const a = document.querySelector('.invite [data-more="who"]').parentElement, n = a.querySelectorAll('.who').length, h = a.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(a).lineHeight), b = a.querySelector('.more'); if (a.previousElementSibling.textContent !== 'who' || !a.textContent.startsWith('Department Calendar, Maya Lindqvist, Lena Virtanen, Me, Guest Number 0') || h < 1.5 || h > 2.1 || b.textContent !== '+' + (64 - n) + ' more.' || [...a.querySelectorAll('.who')].some((w) => w.getClientRects().length !== 1)) throw new Error('who: ' + a.textContent.slice(0, 120) + ' ' + h + ' lines'); b.click(); return __until(() => a.querySelectorAll('.who').length === 64 && !a.querySelector('.more')); }).finally(() => { __B.thread = __th; })`,
  ],
  ['invite who back', `document.activeElement?.blur(); __key('Escape')`, '.row', 500],
  // AK20: the picker offers no mail the event has already, under another id: a Message-ID in common
  [
    'mids list',
    `document.activeElement?.blur(); window.__l1 = __B.list; __B.list = async (...a) => (await __l1.apply(__B, a)).map((t, i) => (i < 2 ? { ...t, mids: ['<ak20@x>'] } : t)); __key('1'); return __until(() => __S.screen === 'list' || __S.screen === 'thread').then(() => { if (__S.screen === 'thread') __key('Escape'); return __until(() => __S.screen === 'list'); }).then(() => __press('refresh')).then(() => __until(() => !!__S.threads[1]?.mids))`,
  ],
  [
    'mids new',
    `window.__subj1 = __S.threads[1].subject; __key('2'); return __until(() => __S.screen === 'calendar').then(() => __key('b'))`,
    '[data-e="title"]',
    300,
  ],
  [
    'mids picker',
    `__type('[data-e="title"]', 'Mids'); document.activeElement.blur(); return __cmd('Attach Mail to Event')`,
    '.cmd input',
    200,
  ],
  ['mids pick', `__key('Enter')`, '.evform .tb-mail', 300],
  ['mids again', `document.activeElement?.blur(); return __cmd('Attach Mail to Event')`, '.cmd input', 200],
  [
    'mids offered',
    `const l = [...document.querySelectorAll('.cmd li .t')].map((x) => x.textContent); __key('Escape'); __B.list = __l1; if (!l.length || l.includes(__subj1)) throw new Error('offered: ' + l.slice(0, 3))`,
  ],
  [
    'mids close',
    `document.activeElement?.blur(); __key('Escape'); if (document.querySelector('.evform')) throw new Error('form open')`,
    undefined,
    200,
  ],
  // AL4: a quote the worker gives up on goes as its text: the reply keeps its formatting, and the quote its fold. Last:
  // a later reply in this conversation would quote the crafted mail again, and wait out the worker's 1 s
  [
    'slow quote list',
    `document.activeElement?.blur(); __key('Escape'); __key('1'); return __until(() => __S.screen === 'list' && !!document.querySelector('.row'))`,
  ],
  ['slow quote conv', `document.querySelector('.row').click()`, '.msg', 500],
  ['slow quote reply', `document.activeElement?.blur(); __key('r')`, '[data-c="text"]', 300],
  ['slow quote open', `__click('.composer .dots')`, '[data-c="quote"]', 200],
  // AP5: a long quote whose HTML job ran out once (a slow moment) is asked again at the next save, which carries it
  // coloured, not as its text
  [
    'quote miss',
    `const P = Worker.prototype.postMessage, D = __demo, wait = (ms) => new Promise((r) => setTimeout(r, ms)); let missed = 0; const html = []; Worker.prototype.postMessage = function (m) { if ((m?.ask?.html?.length || 0) > 5000 && !missed++) return; return P.call(this, m); }; D.saveDraft = async (m) => (html.push(m.html), { uid: null }); __type('[data-c="quote"]', 'On x wrote:\\n> ' + 'Plain words here. '.repeat(400)); __type('[data-c="text"]', 'a'); return wait(2500).then(() => { __type('[data-c="text"]', 'ab'); return __until(() => html.length >= 2, 5000).catch(() => {}); }).then(() => { const h = html.at(-1) || ''; if (!missed || html.length < 2 || !h.includes('gmail_quote') || h.includes('white-space:pre-wrap')) throw new Error(missed + ' missed, ' + html.length + ' saves, last ' + JSON.stringify(h.slice(-200))); }).finally(() => { Worker.prototype.postMessage = P; delete D.saveDraft; })`,
  ],
  // the quote box's own looks give up first (a send right away would wait behind them, the text's too)
  [
    'slow quote fill',
    `__type('[data-c="quote"]', 'On x wrote:\\n> \`\`\`js\\n> ' + '(*'.repeat(40000) + '\\n> \`\`\`'); return new Promise((r) => setTimeout(r, 1500))`,
  ],
  // AO5: the quote's HTML job runs twice at most (AP5: one that ran out is asked again once), not at each draft save:
  // there it held up the boxes' looks a second each time
  [
    'slow quote saves',
    `const P = Worker.prototype.postMessage, D = __demo, wait = (ms) => new Promise((r) => setTimeout(r, ms)); window.__qAsks = 0; window.__qSaves = 0; Worker.prototype.postMessage = function (m) { if ((m?.ask?.html?.length || 0) > 50000) __qAsks++; return P.call(this, m); }; D.saveDraft = async () => (__qSaves++, { uid: null }); __type('[data-c="text"]', 'a'); return wait(2500).then(() => { __type('[data-c="text"]', 'ab'); return wait(2500); }).then(() => { __type('[data-c="text"]', 'abc'); return wait(2500); }).then(() => { if (__qSaves < 3 || __qAsks > 2) throw new Error(__qSaves + ' saves asked ' + __qAsks + ' times'); }).finally(() => { Worker.prototype.postMessage = P; delete D.saveDraft; })`,
  ],
  [
    'slow quote send',
    `__type('[data-c="text"]', 'see **this**'); const set = localStorage.getItem('dude:settings'); localStorage.setItem('dude:settings', JSON.stringify({ ...JSON.parse(set), undoSeconds: 0 })); const was = window.__lastSent; __run('send'); localStorage.setItem('dude:settings', set); return __until(() => window.__lastSent !== was, 3000).then(() => { const h = window.__lastSent.html; if (!h.includes('<b>this</b>') || !h.includes('<div class="gmail_quote"><div style="white-space:pre-wrap">On x wrote:')) throw new Error('html ' + JSON.stringify(h.slice(0, 300))); })`,
  ],
  // ---------- chapter: ai and notes
  START('ai', true),
  // in one window, these steps ran with the system's focus, which people's 'rsvp enter key' gave it (till 'notes view
  // reload'). An offscreen window keeps its focus when another takes it, so people's real: keys don't take it away
  ['ai focus', 'real:', undefined, 0],
  // SEC-05: where the system blocks Chromium's sandbox (an AppImage on Ubuntu 23.10 and later), dude says so once, and
  // settings says so while it lasts. Last: the line stays in settings after
  [
    'sandbox off',
    `document.activeElement?.blur(); __key('Escape'); localStorage.removeItem('dude:sandboxSaid'); __B.sandboxed = async () => false; __key(',', { ctrlKey: true }); return __until(() => [...document.querySelectorAll('.settings h2')].some((h) => h.textContent === 'sandbox')).then(() => { if (__toast() !== 'no sandbox: this system blocks it for an AppImage. see settings.') throw new Error('toast: ' + __toast()); })`,
  ],
  [
    'sandbox once',
    `const said = () => [...document.querySelectorAll('#toast > div')].filter((t) => t.textContent.startsWith('no sandbox')).length, was = said(); __key('Escape'); __key(',', { ctrlKey: true }); return new Promise((r) => setTimeout(r, 300)).then(() => { if (said() > was) throw new Error('said again'); })`,
  ],
  // LLM phase 2: settings' ai section, against stubs of main's ai calls (the demo has none; desktop/ai.ts has its own
  // tests against fakes). ai: Test is a command, never a palette row
  [
    'ai hidden',
    `if (!__commands().some((c) => c.id === 'ai-test')) throw new Error('no ai-test'); __key('Escape'); __key('k', { ctrlKey: true }); return __until(() => document.querySelector('.cmd input')).then(() => { __type('.cmd input', 'ai: test'); const t = [...document.querySelectorAll('.cmd li .t')].map((x) => x.textContent); __key('Escape'); if (t.includes('ai: Test')) throw new Error('in the palette'); })`,
  ],
  // main's fake checks the key as desktop/ai.ts does on /key and /credits (ai.test.ts pins each answer): none (null),
  // sk-bad a 401, sk-cap a key with its own limit, sk-403, sk-429 and sk-500 not checked, sk-off no network (no list
  // either), any other works with no limit (used $1.20, the account __aiLeft).
  // OpenRouter lists 33 models: three named ones and 30 fillers, more than the list shows at once
  [
    'ai off',
    `window.__ai = []; window.__aiSet = { key: false, kept: null, claude: true }; window.__aiK = ''; window.__aiLeft = 7.5; window.__aiKeys = { 'sk-bad': { ok: false }, 'sk-cap': { ok: true, keyLeft: 3, used: 7, left: null }, 'sk-403': { ok: null, why: 'Forbidden.' }, 'sk-429': { ok: null, why: 'Rate limit exceeded.' }, 'sk-500': { ok: null, why: 'http 500.' }, 'sk-off': { ok: null, why: 'no answer. offline?' } }; window.__aiHints = () => [...document.querySelectorAll('.settings .hint')].map((p) => p.textContent); window.__aiCheck = () => document.querySelector('[data-a="ai-key-check"]')?.textContent ?? null; window.__aiRows = () => [...document.querySelectorAll('#sugg-aimodel .sg b')].map((b) => b.textContent); window.__aiPicked = () => document.querySelector('#sugg-aimodel .sg[aria-selected="true"] b')?.textContent ?? null; const rec = (k, f) => { __B[k] = (...a) => (__ai.push([k, ...a]), f(...a)); }; rec('aiSetup', async () => __aiSet); rec('aiKey', async (k) => ((__aiK = k), (__aiSet = { ...__aiSet, key: !!k, kept: k ? 'keyring' : null }))); rec('aiModels', async (p) => (await window.__aiHold, p === 'claude' ? { models: ['sonnet', 'opus', 'haiku', 'fable'].map((id) => ({ id, name: id })), key: null } : { models: [{ id: 'x/big', name: 'X: Big', price: { input: 3, output: 15 } }, { id: 'x/mini', name: 'X: Mini', price: { input: 0.15, output: 0.6 } }, { id: 'y/mini-pro', name: 'Y: Mini Pro', price: { input: 1, output: 4 } }, ...Array.from({ length: 30 }, (_, i) => ({ id: 'z/m' + i, name: 'Z: M' + i, price: { input: 0, output: 0 } }))].filter((m) => __aiK !== 'sk-off' && !(window.__aiGone && m.id === 'x/mini')), key: !__aiK ? null : (__aiKeys[__aiK] ?? { ok: true, keyLeft: null, used: 1.2, left: __aiLeft }), ...(__aiK === 'sk-off' ? { listError: 'openrouter: no answer. offline?' } : {}) })); rec('ai', async () => ({ json: { answer: 'hello dude.' }, usage: { input: 1200, output: 80, cost: 0.004, ms: 900 } })); rec('aiStop', async () => {}); __key(',', { ctrlKey: true }); const sec = () => [...document.querySelectorAll('.settings h2')].find((h) => h.textContent === 'ai')?.parentElement; return __until(sec).then((h) => { if (h.querySelector('[data-ai="off"]')?.getAttribute('aria-pressed') !== 'true' || h.querySelector('[data-a="aikey"], [data-a="aimodel"], [data-a="ai-test"]') || !h.textContent.includes('off. nothing leaves dude.')) throw new Error('ai section: ' + h.textContent); })`,
  ],
  // OpenRouter, step 1: only the key; no model and no try before a key works
  [
    'ai openrouter',
    `__click('[data-ai="openrouter"]'); return __until(() => document.querySelector('[data-a="aikey"]') && __ai.some((c) => c[0] === 'aiModels' && c[1] === 'openrouter')).then(() => { const p = JSON.parse(localStorage.getItem('dude:settings')).aiProvider; if (p !== 'openrouter') throw new Error('stored ' + p); if (document.querySelector('[data-a="aimodel"], [data-a="ai-test"]')) throw new Error('model or try before a key'); if (__aiCheck() !== null) throw new Error('key line ' + __aiCheck()); if (!__aiHints().includes('Enter saves. dude never shows it again.')) throw new Error('hints ' + __aiHints().join(' | ')); })`,
  ],
  // a key checked on save: refused (a 401), marked bad, and the model stays hidden
  [
    'ai key bad',
    `__type('[data-a="aikey"]', 'sk-bad'); __key('Enter'); return __until(() => __aiCheck() === 'key no work.').then(() => { if (!document.querySelector('[data-a="ai-key-check"]').classList.contains('bad')) throw new Error('not marked bad'); if (document.querySelector('[data-a="aimodel"], [data-a="ai-test"]')) throw new Error('model or try with a bad key'); if (__val('[data-a="aikey"]') !== '') throw new Error('the field kept it'); })`,
  ],
  // step 2: a key that works shows the credits and the model dropdown (its ▾ at the field's right end), still no try.
  // The key goes to main once: not kept in the field, the settings or anywhere else in localStorage
  [
    'ai key',
    `__type('[data-a="aikey"]', 'sk-smoke-1'); __key('Enter'); return __until(() => __aiCheck() === 'key works. used $1.20. $7.50 left.' && document.querySelector('[data-a="aimodel"]')).then(() => { if (!__aiHints().includes('key kept in keyring.')) throw new Error('hints ' + __aiHints().join(' | ')); const k = __ai.filter((c) => c[0] === 'aiKey').at(-1); if (k?.[1] !== 'sk-smoke-1') throw new Error('aiKey got ' + k?.[1]); if (__val('[data-a="aikey"]') !== '') throw new Error('the field kept it'); for (let i = 0; i < localStorage.length; i++) { if (/sk-smoke-1|sk-bad/.test(localStorage.getItem(localStorage.key(i)))) throw new Error('in localStorage: ' + localStorage.key(i)); } const ph = document.querySelector('[data-a="aikey"]').placeholder; if (ph !== 'key set. paste new one to change.') throw new Error('placeholder ' + ph); const f = document.querySelector('[data-a="aimodel"]'), r = f.getBoundingClientRect(), v = document.querySelector('.aimodel-v svg')?.getBoundingClientRect(); if (f.placeholder !== 'pick model. type to search.') throw new Error('model placeholder ' + f.placeholder); if (!v || v.width < 8 || v.left < r.left + r.width / 2 || v.right > r.right || v.top < r.top || v.bottom > r.bottom) throw new Error('no ▾ in the field'); if (document.querySelector('[data-a="ai-test"]')) throw new Error('try before a model'); })`,
  ],
  // the dropdown: every model on focus, priced per 1M; ↓ ↑ move, Enter takes; then try shows
  [
    'ai model list',
    `__focus('[data-a="aimodel"]'); return __until(() => __aiRows().length === 33).then(() => { if (__aiRows().slice(0, 3).join() !== 'X: Big,X: Mini,Y: Mini Pro') throw new Error('rows ' + __aiRows().slice(0, 3)); const price = document.querySelector('#sugg-aimodel .sg span').textContent; if (price !== '$3.00 in, $15.00 out per 1M') throw new Error('price ' + price); if (__aiPicked() !== null) throw new Error('picked ' + __aiPicked()); for (const k of ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowUp']) __key(k); return __until(() => __aiPicked() === 'X: Mini'); }).then(() => { __key('Enter'); return __until(() => !document.querySelector('#sugg-aimodel') && document.querySelector('[data-a="ai-test"]')); }).then(() => { const m = JSON.parse(localStorage.getItem('dude:settings')).aiModels?.openrouter; if (m !== 'x/mini' || __val('[data-a="aimodel"]') !== 'x/mini') throw new Error('stored ' + m + ', field ' + __val('[data-a="aimodel"]')); if (!__aiHints().includes('this model: $0.15 in, $0.60 out per 1M tokens.')) throw new Error('hints ' + __aiHints().join(' | ')); })`,
  ],
  // shut, ↓ or a click opens it again on the picked one; Esc shuts it and the cursor stays; the picked row stays in view,
  // in the list and in the window
  [
    'ai model reopen',
    `const f = document.querySelector('[data-a="aimodel"]'); if (document.activeElement !== f) throw new Error('focus left the field'); __key('ArrowDown'); return __until(() => __aiRows().length === 33 && __aiPicked() === 'X: Mini').then(() => { __key('Escape'); return __until(() => !document.querySelector('#sugg-aimodel')); }).then(() => { if (document.activeElement !== f) throw new Error('Esc left the field'); __click('[data-a="aimodel"]'); return __until(() => __aiPicked() === 'X: Mini'); }).then(() => { __key('ArrowUp'); __key('ArrowUp'); return __until(() => { const b = document.querySelector('#sugg-aimodel'), br = b.getBoundingClientRect(), r = b.querySelector('.sg[aria-selected="true"]').getBoundingClientRect(); return __aiPicked() === 'Z: M29' && b.scrollTop > 0 && r.top >= br.top - 1 && r.bottom <= br.bottom + 1 && r.top >= 0 && r.bottom <= innerHeight + 1; }); }).then(() => { __key('Escape'); return __until(() => !document.querySelector('#sugg-aimodel')); }).then(() => { if (__val('[data-a="aimodel"]') !== 'x/mini') throw new Error('field ' + __val('[data-a="aimodel"]')); })`,
  ],
  // typing filters by id and by name, the first picked; Enter takes it
  [
    'ai model filter',
    `__type('[data-a="aimodel"]', 'y/'); return __until(() => __aiRows().join() === 'Y: Mini Pro').then(() => { __type('[data-a="aimodel"]', 'mini'); return __until(() => __aiRows().join() === 'X: Mini,Y: Mini Pro' && __aiPicked() === 'X: Mini'); }).then(() => { __key('Enter'); return __until(() => !document.querySelector('#sugg-aimodel')); }).then(() => { const m = JSON.parse(localStorage.getItem('dude:settings')).aiModels?.openrouter; if (m !== 'x/mini' || __val('[data-a="aimodel"]') !== 'x/mini') throw new Error('stored ' + m + ', field ' + __val('[data-a="aimodel"]')); })`,
  ],
  // typing only filters: Esc, or leaving, keeps the stored model and shows it again; ↓ Enter stores a row; a name not
  // listed is refused
  [
    'ai openrouter typing',
    `const st = () => JSON.parse(localStorage.getItem('dude:settings')).aiModels.openrouter, f = '[data-a="aimodel"]'; if (st() !== 'x/mini') throw new Error('stored ' + st()); __focus(f); __type(f, 'y/'); return __until(() => __aiRows().join() === 'Y: Mini Pro').then(() => { if (st() !== 'x/mini') throw new Error('stored ' + st()); __key('Escape'); return __until(() => !document.querySelector('#sugg-aimodel') && __val(f) === 'x/mini'); }).then(() => { __type(f, 'y/'); return __until(() => __aiRows().length === 1); }).then(() => { __focus('[data-ai="openrouter"]'); if (__val(f) !== 'x/mini' || st() !== 'x/mini') throw new Error('field ' + __val(f) + ', stored ' + st()); __focus(f); __type(f, 'mini'); return __until(() => __aiPicked() === 'X: Mini'); }).then(() => { __key('ArrowDown'); __key('Enter'); return __until(() => st() === 'y/mini-pro' && __val(f) === 'y/mini-pro'); }).then(() => { __type(f, 'nope'); return __until(() => !document.querySelector('#sugg-aimodel')); }).then(() => { if (__aiHints().includes('Enter keeps a model not listed.')) throw new Error('hint under openrouter'); __key('Enter'); return __until(() => __val(f) === 'y/mini-pro'); }).then(() => { if (st() !== 'y/mini-pro') throw new Error('stored ' + st()); __type(f, 'x/mini'); return __until(() => __aiPicked() === 'X: Mini'); }).then(() => { __key('Enter'); return __until(() => st() === 'x/mini'); })`,
  ],
  [
    'ai try',
    `document.activeElement?.blur(); __click('[data-a="ai-test"]'); return __until(() => __toast() === 'ai says: hello dude.').then(() => { const r = __ai.find((c) => c[0] === 'ai')?.[1]; if (r?.provider !== 'openrouter' || r.model !== 'x/mini' || r.schema?.required?.[0] !== 'answer' || r.turns?.length !== 1) throw new Error('asked ' + JSON.stringify(r)); const h = [...document.querySelectorAll('.settings .hint')].map((p) => p.textContent).join(' | '); if (!h.includes('last run: 1.2k in, 80 out, $0.004.')) throw new Error('hint ' + h); })`,
  ],
  // Esc stops a run (main kills a running Claude Code), and stays on settings
  [
    'ai stop',
    `let stop; __B.ai = (...a) => (__ai.push(['ai', ...a]), new Promise((ok, no) => { stop = () => no(new Error('ai stopped.')); })); __B.aiStop = async () => { __ai.push(['aiStop']); stop(); }; __click('[data-a="ai-test"]'); return __until(() => document.querySelector('[data-a="ai-test"]').textContent === 'stop' && [...document.querySelectorAll('.settings .hint')].some((p) => p.textContent === 'ai thinking. Esc stops.')).then(() => { __key('Escape'); return __until(() => __toast() === 'ai stopped.' && document.querySelector('[data-a="ai-test"]')?.textContent === 'try'); }).then(() => { if (!__ai.some((c) => c[0] === 'aiStop')) throw new Error('no aiStop'); if (__S.screen !== 'settings') throw new Error('left settings: ' + __S.screen); })`,
  ],
  // settings opening again with the key set checks it again (the fake now says $4.20); while it checks, the model and
  // try stay, so nothing jumps
  [
    'ai key again',
    `document.activeElement?.blur(); __aiLeft = 4.2; const n = __ai.filter((c) => c[0] === 'aiModels').length; let go; window.__aiHold = new Promise((r) => { go = r; }); __key('Escape'); return __until(() => __S.screen !== 'settings').then(() => { __key(',', { ctrlKey: true }); return __until(() => __aiCheck() === 'checking key.'); }).then(() => { const gone = !document.querySelector('[data-a="aimodel"]') || !document.querySelector('[data-a="ai-test"]'); window.__aiHold = null; go(); if (gone) throw new Error('model or try gone while checking'); return __until(() => __aiCheck() === 'key works. used $1.20. $4.20 left.' && __ai.filter((c) => c[0] === 'aiModels').length > n); }).then(() => { if (!document.querySelector('[data-a="aimodel"]') || !document.querySelector('[data-a="ai-test"]')) throw new Error('model or try gone'); })`,
  ],
  // a key with its own limit says what it may still spend; the account's credits, refused it, are not said
  [
    'ai key limit',
    `__type('[data-a="aikey"]', 'sk-cap'); __key('Enter'); return __until(() => __aiCheck() === 'key works. $3.00 left on this key.').then(() => { if (!document.querySelector('[data-a="aimodel"]') || !document.querySelector('[data-a="ai-test"]')) throw new Error('model or try gone'); })`,
  ],
  // the stored model no longer listed: it still shows, and a line says to pick another
  [
    'ai model gone',
    `window.__aiGone = true; __type('[data-a="aikey"]', 'sk-cap'); __key('Enter'); const said = (t) => __aiHints().some((h) => h.includes(t)); return __until(() => said('model gone. pick another.')).then(() => { window.__aiGone = false; if (__val('[data-a="aimodel"]') !== 'x/mini') throw new Error('field ' + __val('[data-a="aimodel"]')); __type('[data-a="aikey"]', 'sk-cap'); __key('Enter'); return __until(() => said('this model: $0.15 in, $0.60 out per 1M tokens.') && !said('model gone')); })`,
  ],
  // only a 401 is a bad key: a 403, a 429 or a 500 leaves it not checked (not marked bad), and the model and try stay
  [
    'ai key not checked',
    `const one = (key, line) => () => { __type('[data-a="aikey"]', key); __key('Enter'); return __until(() => __aiCheck() === line).then(() => { if (document.querySelector('[data-a="ai-key-check"]').classList.contains('bad')) throw new Error(key + ' marked bad'); if (!document.querySelector('[data-a="aimodel"]') || !document.querySelector('[data-a="ai-test"]')) throw new Error(key + ': model or try gone'); }); }; return Promise.resolve().then(one('sk-403', 'key not checked: Forbidden.')).then(one('sk-429', 'key not checked: Rate limit exceeded.')).then(one('sk-500', 'key not checked: http 500.'))`,
  ],
  // no network: the key not checked, no model list (a toast says why), the model picked and try stay
  [
    'ai key offline',
    `__type('[data-a="aikey"]', 'sk-off'); __key('Enter'); return __until(() => __aiCheck() === 'key not checked: no answer. offline?' && __toast() === 'no model list: openrouter: no answer. offline?').then(() => { if (__val('[data-a="aimodel"]') !== 'x/mini' || !document.querySelector('[data-a="ai-test"]')) throw new Error('model or try gone: ' + __val('[data-a="aimodel"]')); })`,
  ],
  // a remove clears the key's line, and the model and try go with it at once (not when the check after it answers)
  [
    'ai key remove',
    `let go; window.__aiHold = new Promise((r) => { go = r; }); __click('[data-a="ai-key-remove"]'); return __until(() => !document.querySelector('[data-a="ai-key-remove"]')).then(() => { const shown = !!document.querySelector('[data-a="aimodel"]'); window.__aiHold = null; go(); if (shown) throw new Error('model shown with the key removed'); return __until(() => !document.querySelector('[data-a="aimodel"]') && __aiCheck() === null); }).then(() => { if (document.querySelector('[data-a="ai-test"]')) throw new Error('try with no key'); if (__ai.filter((c) => c[0] === 'aiKey').at(-1)?.[1] !== '') throw new Error('not removed'); const ph = document.querySelector('[data-a="aikey"]').placeholder; if (ph !== 'openrouter key') throw new Error('placeholder ' + ph); })`,
  ],
  // Claude Code not found: it says so, with no model and no try (they could only fail)
  [
    'ai claude missing',
    `document.activeElement?.blur(); __aiSet = { ...__aiSet, claude: false }; const n = () => __ai.filter((c) => c[0] === 'aiSetup').length, was = n(); __key('Escape'); return __until(() => __S.screen !== 'settings').then(() => { __key(',', { ctrlKey: true }); return __until(() => n() > was && document.querySelector('[data-ai="claude"]')); }).then(() => { __click('[data-ai="claude"]'); return __until(() => __aiHints().includes('claude not found. install claude code first.')); }).then(() => { if (document.querySelector('[data-a="aimodel"], [data-a="ai-test"]')) throw new Error('model or try with no claude'); __aiSet = { ...__aiSet, claude: true }; __click('[data-ai="openrouter"]'); const was2 = n(); __key('Escape'); return __until(() => __S.screen !== 'settings').then(() => { __key(',', { ctrlKey: true }); return __until(() => n() > was2 && !!document.querySelector('[data-a="aikey"]')); }); })`,
  ],
  // Claude Code: no key step; the same dropdown with its default first (shown by name, and picked, while none is set),
  // and try at once
  [
    'ai claude',
    `__click('[data-ai="claude"]'); return __until(() => __val('[data-a="aimodel"]') === 'default (claude code picks)' && __aiHints().includes('runs claude code here. no tools, no mcp, no settings.') && document.querySelector('[data-a="ai-test"]')).then(() => { if (__aiHints().some((h) => h.includes('last run'))) throw new Error('openrouter last run shown under claude code'); if (document.querySelector('[data-a="aikey"]') || __aiCheck() !== null) throw new Error('a key step'); if (!document.querySelector('.aimodel-v svg')) throw new Error('no ▾'); __focus('[data-a="aimodel"]'); return __until(() => __aiRows().join(' ') === 'default (claude code picks) sonnet opus haiku fable' && __aiPicked() === 'default (claude code picks)'); }).then(() => { __type('[data-a="aimodel"]', 'my-model'); return __until(() => !document.querySelector('#sugg-aimodel') && __aiHints().includes('Enter keeps a model not listed.')); }).then(() => { if (JSON.parse(localStorage.getItem('dude:settings')).aiModels?.claude) throw new Error('stored before Enter'); __key('Enter'); return __until(() => __val('[data-a="aimodel"]') === 'my-model' && !__aiHints().includes('Enter keeps a model not listed.')); }).then(() => { const s = JSON.parse(localStorage.getItem('dude:settings')); if (s.aiProvider !== 'claude' || s.aiModels?.claude !== 'my-model' || s.aiModels?.openrouter !== 'x/mini') throw new Error('stored ' + JSON.stringify(s)); })`,
  ],
  // a typed name shows every row on ↓, none picked; taking default stores '' (Claude Code picks) and shows its name;
  // text typed after that name is no model name (it has spaces): not stored, and leaving shows the default again
  [
    'ai claude default',
    `__key('ArrowDown'); return __until(() => __aiRows().length === 5 && __aiPicked() === null).then(() => { __key('ArrowDown'); __key('Enter'); return __until(() => !document.querySelector('#sugg-aimodel') && JSON.parse(localStorage.getItem('dude:settings')).aiModels?.claude === ''); }).then(() => { if (__val('[data-a="aimodel"]') !== 'default (claude code picks)') throw new Error('field ' + __val('[data-a="aimodel"]')); __type('[data-a="aimodel"]', 'default (claude code picks)o'); __focus('[data-ai="claude"]'); const m = JSON.parse(localStorage.getItem('dude:settings')).aiModels?.claude; if (m !== '' || __val('[data-a="aimodel"]') !== 'default (claude code picks)') throw new Error('typed after the default: stored ' + m + ', field ' + __val('[data-a="aimodel"]')); if (!document.querySelector('[data-a="ai-test"]')) throw new Error('no try'); })`,
  ],
  // typing only filters: Esc, or leaving, keeps the stored model and shows it again; ↓ Enter stores a row
  [
    'ai claude typing',
    `const st = () => JSON.parse(localStorage.getItem('dude:settings')).aiModels, f = '[data-a="aimodel"]', want = (c) => { if (st().claude !== c || st().openrouter !== 'x/mini') throw new Error('stored ' + JSON.stringify(st())); }, dflt = 'default (claude code picks)'; want(''); __focus(f); __type(f, 'op'); return __until(() => __aiRows().join() === 'opus').then(() => { want(''); __key('Escape'); return __until(() => !document.querySelector('#sugg-aimodel') && __val(f) === dflt); }).then(() => { want(''); __type(f, 'ha'); return __until(() => __aiRows().join() === 'haiku'); }).then(() => { __focus('[data-ai="claude"]'); if (__val(f) !== dflt) throw new Error('field ' + __val(f)); want(''); __focus(f); __type(f, 'son'); return __until(() => __aiPicked() === 'sonnet'); }).then(() => { __key('Enter'); return __until(() => st().claude === 'sonnet' && __val(f) === 'sonnet'); }).then(() => { __type(f, 'k'); return __until(() => __aiRows().join() === dflt + ',haiku'); }).then(() => { __key('ArrowDown'); __key('Enter'); return __until(() => st().claude === 'haiku'); }).then(() => { __type(f, 'my-model'); return __until(() => !document.querySelector('#sugg-aimodel') && __aiHints().includes('Enter keeps a model not listed.')); }).then(() => { want('haiku'); __key('Enter'); return __until(() => st().claude === 'my-model' && __val(f) === 'my-model' && !__aiHints().includes('Enter keeps a model not listed.')); }).then(() => { __type(f, 'my model'); return __until(() => !document.querySelector('#sugg-aimodel')); }).then(() => { if (__aiHints().includes('Enter keeps a model not listed.')) throw new Error('hint for a name with a space'); __key('Enter'); return __until(() => __val(f) === 'my-model'); }).then(() => { want('my-model'); __type(f, 'default'); return __until(() => __aiPicked() === dflt); }).then(() => { __key('Enter'); return __until(() => st().claude === '' && __val(f) === dflt); }).then(() => { want(''); })`,
  ],
  // AX1: float dust left on a key reads $0.00, not 1e-11
  [
    'ai key dust',
    `__click('[data-ai="openrouter"]'); __aiKeys['sk-dust'] = { ok: true, keyLeft: 1e-11, used: 9.99, left: null }; return __until(() => document.querySelector('[data-a="aikey"]')).then(() => { __type('[data-a="aikey"]', 'sk-dust'); __key('Enter'); return __until(() => __aiCheck() === 'key works. $0.00 left on this key.'); })`,
  ],
  // AX3: OpenRouter, a name not listed says so
  [
    'ai openrouter not listed',
    `const f = '[data-a="aimodel"]'; __focus(f); __type(f, 'nope'); return __until(() => !document.querySelector('#sugg-aimodel') && __aiHints().includes('not listed. pick a row.')).then(() => { __key('Enter'); return __until(() => !__aiHints().includes('not listed. pick a row.') && __val(f) === 'x/mini'); })`,
  ],
  // AX2 and AX4: Claude Code. A click puts the caret in the shown default; typing then replaces it (insertText, as the
  // keyboard does, not a set value). A name main refuses (a leading -) is not kept on Enter and has no hint
  [
    'ai claude click',
    `__click('[data-ai="claude"]'); const f = document.querySelector('[data-a="aimodel"]'); return __until(() => document.querySelector('[data-a="aimodel"]') && __val('[data-a="aimodel"]') === 'default (claude code picks)').then(() => { __focus('[data-a="aimodel"]'); const g = document.querySelector('[data-a="aimodel"]'); g.setSelectionRange(3, 3); g.click(); document.execCommand('insertText', false, 'op'); return __until(() => __aiRows().join() === 'opus'); }).then(() => { if (__val('[data-a="aimodel"]') !== 'op') throw new Error('field ' + __val('[data-a="aimodel"]')); document.execCommand('selectAll'); document.execCommand('insertText', false, '-x'); return __until(() => !document.querySelector('#sugg-aimodel')); }).then(() => { if (__aiHints().includes('Enter keeps a model not listed.')) throw new Error('hint for -x'); __key('Enter'); return __until(() => __val('[data-a="aimodel"]') === 'default (claude code picks)'); }).then(() => { if (JSON.parse(localStorage.getItem('dude:settings')).aiModels?.claude !== '') throw new Error('stored ' + JSON.stringify(JSON.parse(localStorage.getItem('dude:settings')).aiModels)); })`,
  ],
  [
    'ai off again',
    `__click('[data-ai="off"]'); return __until(() => !document.querySelector('[data-a="aimodel"]') && [...document.querySelectorAll('.settings .hint')].some((p) => p.textContent === 'off. nothing leaves dude.')).then(() => { if (JSON.parse(localStorage.getItem('dude:settings')).aiProvider) throw new Error('still on'); for (const k of ['aiSetup', 'aiKey', 'aiModels', 'ai', 'aiStop']) delete __B[k]; })`,
  ],

  // ---------- notes (notes.ts): the demo's folder in memory, another app played by __notes.outside ----------
  [
    'notes view first 4',
    `__key('4'); return __until(() => __S.screen === 'notes' && document.querySelector('.nt-pick')?.textContent.includes('pick a folder for notes.'))`,
    undefined,
    0,
  ],
  [
    'notes view home',
    `__click('[data-a="notes-home"]'); const rows = () => [...document.querySelectorAll('.nt-row')].map((r) => ({ true: '▾', false: '▸' }[r.getAttribute('aria-expanded')] ?? '') + r.textContent).join('|'); return __until(() => rows() === '▾ideas|Later|▾people|Maya|▾work|Plan Q1|Weekly|Welcome|▸trash').catch(() => { throw new Error('rows: ' + rows()); }).then(() => { if (document.querySelector('.nt-note')?.textContent !== 'no note open. C makes one.') throw new Error('a note open'); if (document.querySelector('.nt-dir')?.textContent !== '~/Notes') throw new Error('dir: ' + document.querySelector('.nt-dir')?.textContent); })`,
    undefined,
    0,
  ],
  [
    'notes view open',
    `__click('[data-note="work/Plan Q1.md"]'); return __until(() => document.querySelector('.nt-h h1')?.textContent === 'Plan Q1' && __val('.nt-body .cm-content')?.startsWith('# Plan Q1')).then(() => { if (document.querySelector('.nt-body .cm-content').getAttribute('contenteditable') !== 'false') throw new Error('editable while reading'); const from = [...document.querySelectorAll('.nt-back')].map((b) => b.textContent).join(' '); if (from !== 'Maya Weekly Welcome') throw new Error('linked from: ' + from); if (document.querySelector('.nt-said').textContent !== 'saved.') throw new Error('said: ' + document.querySelector('.nt-said').textContent); })`,
    undefined,
    0,
  ],
  [
    'notes view edit',
    `__key('Enter'); const c = () => document.querySelector('.nt-body .cm-content'); return __until(() => c().getAttribute('contenteditable') === 'true' && document.activeElement === c()).then(() => { const v = __ed(c()).view; if (v.state.selection.main.head !== v.state.doc.length) throw new Error('caret at ' + v.state.selection.main.head); })`,
    undefined,
    0,
  ],
  // it saves a moment after typing stops, not at each key
  [
    'notes view type',
    `__typeAt('.nt-body .cm-content', 'more.'); if (__S.notes.files['work/Plan Q1.md'].endsWith('more.')) throw new Error('saved at once'); if (document.querySelector('.nt-said').textContent) throw new Error('said saved while typing'); return __until(() => __S.notes.files['work/Plan Q1.md'].endsWith('kickoff\\nmore.') && document.querySelector('.nt-said').textContent === 'saved.', 1500).then(() => __notes.open()).then((f) => { if (!f.files.find((x) => x.path === 'work/Plan Q1.md').text.endsWith('more.')) throw new Error('not in the folder'); })`,
    undefined,
    0,
  ],
  // Esc: reading again, saved at once
  [
    'notes view esc',
    `__typeAt('.nt-body .cm-content', ' x'); __key('Escape'); return __until(() => __S.notes.files['work/Plan Q1.md'].endsWith('more. x'), 300).then(() => { if (document.querySelector('.nt-body .cm-content').getAttribute('contenteditable') !== 'false' || __S.notes.edit) throw new Error('still editing'); })`,
    undefined,
    0,
  ],
  // another app's change shows in a note holding nothing not saved
  [
    'notes view outside clean',
    `__notes.outside.put('work/Plan Q1.md', 'from another app.\\n'); return __until(() => __val('.nt-body .cm-content') === 'from another app.\\n' && __S.notes.files['work/Plan Q1.md'] === 'from another app.\\n')`,
    undefined,
    0,
  ],
  // both changed: dude's stays in the note, theirs beside it, at once (not after the typing's wait)
  [
    'notes view outside dirty',
    `__key('Enter'); __typeAt('.nt-body .cm-content', 'mine.'); __notes.outside.put('work/Plan Q1.md', 'theirs.\\n'); return __until(() => __S.notes.files['work/Plan Q1 (other copy).md'] === 'theirs.\\n' && __S.notes.files['work/Plan Q1.md'] === 'from another app.\\nmine.' && __toast() === 'Plan Q1 changed elsewhere too. other copy kept.', 300).then(() => { if (__val('.nt-body .cm-content') !== 'from another app.\\nmine.') throw new Error('box: ' + __val('.nt-body .cm-content')); if (!document.querySelector('[data-note="work/Plan Q1 (other copy).md"]')) throw new Error('no other copy listed'); })`,
    undefined,
    0,
  ],
  // renamed or moved elsewhere: the open note follows, and its text not saved goes there
  [
    'notes view outside move',
    `__typeAt('.nt-body .cm-content', ' moved?'); __notes.outside.move('work/Plan Q1.md', 'ideas/Plan Q1.md'); return __until(() => __S.notes.open === 'ideas/Plan Q1.md' && __S.notes.files['ideas/Plan Q1.md'] === 'from another app.\\nmine. moved?' && !('work/Plan Q1.md' in __S.notes.files) && !__S.notes.gone, 1500).then(() => { if (document.activeElement !== document.querySelector('.nt-body .cm-content')) throw new Error('lost the caret'); })`,
    undefined,
    0,
  ],
  // removed elsewhere: on screen still; its text not saved kept as (kept), and typing brings it back
  [
    'notes view outside drop',
    `__typeAt('.nt-body .cm-content', ' gone?'); __notes.outside.drop('ideas/Plan Q1.md'); return __until(() => document.querySelector('.nt-said.warn')?.textContent === 'gone elsewhere. type to keep it.' && !('ideas/Plan Q1.md' in __S.notes.files)).then(() => { if (document.querySelector('[data-a="trash-note"]')) throw new Error('trash offered for a note gone'); }).then(() => __until(() => __S.notes.files['ideas/Plan Q1 (kept).md'] === 'from another app.\\nmine. moved? gone?', 4000)).then(() => { if ('ideas/Plan Q1.md' in __S.notes.files) throw new Error('written back'); __typeAt('.nt-body .cm-content', '!'); return __until(() => __S.notes.files['ideas/Plan Q1.md'] === 'from another app.\\nmine. moved? gone?!' && !__S.notes.gone, 1500); })`,
    undefined,
    0,
  ],
  // the quit: pagehide saves the text not saved yet, synchronously (the last step: the page goes)
  [
    'notes view quit',
    `const real = __notes.saveNow.bind(__notes); __notes.saveNow = (...a) => { localStorage.setItem('smoke:quit', JSON.stringify(a)); return real(...a); }; return __until(() => !__S.notes.dirty, 1500).then(() => __typeAt('.nt-body .cm-content', ' bye'))`,
    undefined,
    0,
  ],
  ['notes view reload', 'location.reload()', undefined, 300],
  [
    'notes view quit saved',
    `const a = JSON.parse(localStorage.getItem('smoke:quit')); if (JSON.stringify(a) !== JSON.stringify(['ideas/Plan Q1.md', 'from another app.\\nmine. moved? gone?! bye', 'from another app.\\nmine. moved? gone?!'])) throw new Error('saveNow: ' + JSON.stringify(a))`,
    undefined,
    0,
  ],
  // ---------- chapter: notes keys
  ['notes keys start', MONDAY, undefined, 0],
  // ---------- notes keys (noteacts.ts): a fresh demo folder (the reload dropped the one above) ----------
  [
    'notes view again',
    `return ${DEMO_IN}.then(() => __until(() => __S.screen === 'list' && document.querySelector('.row'))).then(() => { __key('4'); return __until(() => document.querySelector('[data-a="notes-home"]')); }).then((b) => { const e = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }); document.body.dispatchEvent(e); if (e.defaultPrevented) throw new Error('Tab kept from the buttons'); b.click(); return __until(() => __S.notes?.dir === '~/Notes' && document.querySelectorAll('.nt-row').length === 9); })`,
    undefined,
    0,
  ],
  // J K step through the list, reading
  [
    'notes view j k',
    `const at = (want) => { if (__S.notes.open !== want) throw new Error('at ' + __S.notes.open + ', not ' + want); }; __key('j'); at('ideas/Later.md'); __key('j'); at('people/Maya.md'); __key('k'); at('ideas/Later.md'); if (__S.notes.edit) throw new Error('editing')`,
    undefined,
    0,
  ],
  // ← → fold the open note's folder, kept
  [
    'notes view fold',
    `const rows = () => [...document.querySelectorAll('.nt-row')].map((r) => ({ true: '▾', false: '▸' }[r.getAttribute('aria-expanded')] ?? '') + r.textContent).join('|'); __key('ArrowLeft'); return __until(() => rows() === '▸ideas|▾people|Maya|▾work|Plan Q1|Weekly|Welcome|▸trash').catch(() => { throw new Error('rows: ' + rows()); }).then(() => { if (!JSON.parse(localStorage.getItem('dude:notes:folded')).includes('ideas')) throw new Error('fold not kept'); __key('ArrowRight'); return __until(() => rows().startsWith('▾ideas|Later|')); })`,
    undefined,
    0,
  ],
  // ↓ ↑ scroll the note
  [
    'notes view scroll',
    `__notes.outside.put('Long.md', Array.from({ length: 200 }, (_, i) => 'line ' + i).join('\\n')); return __until(() => document.querySelector('[data-note="Long.md"]')).then((r) => { r.click(); return __until(() => __val('.nt-body .cm-content')?.startsWith('line 0')); }).then(() => { const b = document.querySelector('.nt-body'); __key('ArrowDown'); return __until(() => b.scrollTop > 0).then(() => { __key('ArrowUp'); return __until(() => b.scrollTop === 0); }); })`,
    undefined,
    0,
  ],
  // Tab and Shift Tab pick a link; Enter follows it
  [
    'notes view links',
    `__click('[data-note="Welcome.md"]'); const on = () => document.querySelector('.nt-body .cm-wl-on')?.textContent; return __until(() => __S.notes.open === 'Welcome.md' && document.querySelectorAll('.nt-body .cm-wl').length === 2).then(() => { __key('Tab'); return __until(() => on() === '[[Plan Q1]]'); }).then(() => { __key('Tab'); return __until(() => on() === '[[Maya]]'); }).then(() => { __key('Tab', { shiftKey: true }); return __until(() => on() === '[[Plan Q1]]'); }).then(() => { __key('Enter'); return __until(() => __S.notes.open === 'work/Plan Q1.md' && !__S.notes.edit && __S.notes.pick === -1 && !document.querySelector('.cm-wl-on')); })`,
    undefined,
    0,
  ],
  // Alt ← and Alt → through the notes followed
  [
    'notes view history',
    `__key('ArrowLeft', { altKey: true }); if (__S.notes.open !== 'Welcome.md') throw new Error('back: ' + __S.notes.open); __key('ArrowRight', { altKey: true }); if (__S.notes.open !== 'work/Plan Q1.md') throw new Error('forward: ' + __S.notes.open)`,
    undefined,
    0,
  ],
  // Tab goes on past the note's links to the notes linked from; Enter opens one
  [
    'notes view linked from',
    `__key('Tab'); __key('Tab'); __key('Tab'); return __until(() => document.querySelector('.nt-back.on')?.textContent === 'Weekly').then(() => { __key('Enter'); return __until(() => __S.notes.open === 'work/Weekly.md'); })`,
    undefined,
    0,
  ],
  // editing, Alt Enter follows the link at the caret
  [
    'notes view alt enter',
    `__key('Enter'); const c = () => document.querySelector('.nt-body .cm-content'); return __until(() => document.activeElement === c()).then(() => { __ed(c()).view.dispatch({ selection: { anchor: 11 } }); __key('Enter', { altKey: true }); return __until(() => __S.notes.open === 'people/Maya.md' && !__S.notes.edit); })`,
    undefined,
    0,
  ],
  // reading, a click on a link follows it (a path and a label: work/Plan Q1|the plan)
  [
    'notes view click link',
    `const c = document.querySelector('.nt-body .cm-content'), v = __ed(c).view, r = v.coordsAtPos(v.state.doc.toString().indexOf('[[work') + 4); c.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: r.left + 1, clientY: (r.top + r.bottom) / 2 })); return __until(() => __S.notes.open === 'work/Plan Q1.md' && !__S.notes.edit)`,
    undefined,
    0,
  ],
  // reading, a click elsewhere edits there
  [
    'notes view click edit',
    `const c = document.querySelector('.nt-body .cm-content'), v = __ed(c).view, r = v.coordsAtPos(3); c.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: r.left + 1, clientY: (r.top + r.bottom) / 2 })); return __until(() => __S.notes.edit && document.activeElement === c).then(() => { if (v.state.selection.main.head !== 3) throw new Error('caret at ' + v.state.selection.main.head); })`,
    undefined,
    0,
  ],
  // Mod Enter ticks the box on the caret's line, and unticks it; nothing else changes
  [
    'notes view tick',
    `const c = document.querySelector('.nt-body .cm-content'), v = __ed(c).view, d = v.state.doc, was = d.toString(); v.dispatch({ selection: { anchor: d.line(d.lines - 1).to } }); __key('Enter', { ctrlKey: true }); if (__val('.nt-body .cm-content') !== was.replace('- [ ] book', '- [x] book')) throw new Error('ticked: ' + JSON.stringify(__val('.nt-body .cm-content'))); __key('Enter', { ctrlKey: true }); if (__val('.nt-body .cm-content') !== was) throw new Error('unticked: ' + JSON.stringify(__val('.nt-body .cm-content'))); __key('Escape'); return __until(() => !__S.notes.edit && !__S.notes.dirty)`,
    undefined,
    0,
  ],
  // C asks the title in place: a name files can't take, or one taken, is said; a good one makes the note, editing
  [
    'notes view new',
    `const say = () => document.querySelector('.nt-ask-say.err')?.textContent; __key('c'); return __until(() => document.activeElement?.dataset.n === 'ask').then(() => { const hint = document.querySelector('.nt-ask-say')?.textContent; if (hint !== 'in work.') throw new Error('new note says ' + hint); __type('[data-n="ask"]', 'a:b'); __key('Enter'); return __until(() => say()?.startsWith('no / ')); }).then(() => { __type('[data-n="ask"]', 'weekly'); __key('Enter'); return __until(() => say() === 'name taken.'); }).then(() => { __type('[data-n="ask"]', 'Ideas list'); __key('Enter'); return __until(() => __S.notes.open === 'work/Ideas list.md' && __S.notes.files['work/Ideas list.md'] === '' && __S.notes.edit && document.activeElement === document.querySelector('.nt-body .cm-content')); })`,
    undefined,
    0,
  ],
  // Esc on the title asked lets it go
  [
    'notes view new esc',
    `__key('Escape'); __key('c'); return __until(() => document.activeElement?.dataset.n === 'ask').then(() => { __key('Escape'); return __until(() => !__S.notes.ask && __S.notes.open === 'work/Ideas list.md' && document.querySelector('.nt-h h1')?.textContent === 'Ideas list'); })`,
    undefined,
    0,
  ],
  // the title asked, focus gone from its field (a click on the page, Tab to the list): Esc still lets it go, and the
  // notes stay reachable (a click on one opens it and the title asked goes)
  [
    'notes view ask esc click away',
    `__key('c'); return __until(() => document.activeElement?.dataset.n === 'ask').then(() => { document.activeElement.blur(); __key('Escape'); return __until(() => !__S.notes.ask && !document.querySelector('.nt-ask')); })`,
    undefined,
    0,
  ],
  [
    'notes view ask esc tab',
    `__key('c'); return __until(() => document.activeElement?.dataset.n === 'ask').then(() => { document.querySelector('[data-note="work/Weekly.md"]').focus(); __key('Escape'); return __until(() => !__S.notes.ask && !document.querySelector('.nt-ask')); })`,
    undefined,
    0,
  ],
  [
    'notes view ask click note',
    `__key('c'); return __until(() => document.activeElement?.dataset.n === 'ask').then(() => { __click('[data-note="work/Weekly.md"]'); return __until(() => __S.notes.open === 'work/Weekly.md' && !__S.notes.ask && !document.querySelector('.nt-ask') && document.querySelector('.nt-h h1')?.textContent === 'Weekly'); })`,
    undefined,
    0,
  ],
  [
    'notes view rename esc click away',
    `__key('F2'); return __until(() => document.activeElement?.dataset.n === 'ask').then(() => { document.activeElement.blur(); __key('Escape'); return __until(() => !__S.notes.ask && !document.querySelector('.nt-ask') && __S.notes.open === 'work/Weekly.md'); })`,
    undefined,
    0,
  ],
  // F2 renames: the links to it follow; Z puts back the name and the links
  [
    'notes view rename',
    `__click('[data-note="people/Maya.md"]'); __key('F2'); return __until(() => document.activeElement?.dataset.n === 'ask' && document.activeElement.value === 'Maya').then(() => { const hint = document.querySelector('.nt-ask-say')?.textContent; if (hint !== 'links follow.') throw new Error('rename says ' + hint); __type('[data-n="ask"]', 'Maya Lee'); __key('Enter'); return __until(() => __S.notes.open === 'people/Maya Lee.md' && __toast() === 'renamed. 3 notes relinked. Z undo'); }).then(() => { const f = __S.notes.files; for (const p of ['Welcome.md', 'work/Plan Q1.md', 'work/Weekly.md']) if (!f[p].includes('[[Maya Lee]]') || f[p].includes('[[Maya]]')) throw new Error(p + ': ' + f[p]); __key('z'); return __until(() => __S.notes.open === 'people/Maya.md' && __S.notes.files['Welcome.md'].includes('[[Maya]]') && __S.notes.files['work/Weekly.md'] === 'talk to [[Maya]] about [[Plan Q1]].\\n' && !('people/Maya Lee.md' in __S.notes.files)); })`,
    undefined,
    0,
  ],
  // V moves the note to a folder picked; Z moves it back
  [
    'notes view move',
    `__key('v'); return __until(() => document.querySelector('.cmd input')).then(() => { __type('.cmd input', 'work'); return __until(() => document.querySelector('.cmd li .t')?.textContent === 'work'); }).then(() => { __key('Enter'); return __until(() => __S.notes.open === 'work/Maya.md' && __toast() === 'moved to work. Z undo'); }).then(() => { __key('z'); return __until(() => __S.notes.open === 'people/Maya.md' && !('work/Maya.md' in __S.notes.files)); })`,
    undefined,
    0,
  ],
  // V to a folder not there makes it
  [
    'notes view move new folder',
    `__key('v'); return __until(() => document.querySelector('.cmd input')).then(() => { __type('.cmd input', 'archive'); return __until(() => document.querySelector('.cmd li .t')?.textContent === 'New Folder: archive'); }).then(() => { __key('Enter'); return __until(() => __S.notes.open === 'archive/Maya.md' && document.querySelector('[data-dir="archive"]')); }).then(() => { __key('z'); return __until(() => __S.notes.open === 'people/Maya.md'); })`,
    undefined,
    0,
  ],
  // # puts it in the trash, the next note opens; Z brings it back
  [
    'notes view trash',
    `__key('#'); return __until(() => __S.notes.files['.trash/Maya.md'] !== undefined && !('people/Maya.md' in __S.notes.files) && __S.notes.open === 'work/Ideas list.md' && __toast() === 'trashed. Z undo').then(() => { __key('z'); return __until(() => __S.notes.open === 'people/Maya.md' && !('.trash/Maya.md' in __S.notes.files)); })`,
    undefined,
    0,
  ],
  // a note in the trash reads, never edits; V moves it out
  [
    'notes view trash read only',
    `__click('[data-dir=".trash"]'); return __until(() => document.querySelector('[data-note=".trash/Old.md"]')).then((r) => { r.click(); return __until(() => document.querySelector('.nt-said')?.textContent === 'in trash. read only. V moves out.'); }).then(() => { __key('Enter'); if (__S.notes.edit) throw new Error('edits in the trash'); __key('v'); return __until(() => document.querySelector('.cmd input')); }).then(() => { __type('.cmd input', 'ideas'); return __until(() => document.querySelector('.cmd li .t')?.textContent === 'ideas'); }).then(() => { __key('Enter'); return __until(() => __S.notes.open === 'ideas/Old.md' && document.querySelector('.nt-said')?.textContent === 'saved.'); })`,
    undefined,
    0,
  ],
  // / searches every note: hits best first, ↓ picks, Enter opens at the hit, Esc back to the list
  [
    'notes view search',
    `__key('/'); return __until(() => document.activeElement?.dataset.n === 'find').then(() => { const q = document.querySelector('.nt-find .nt-quiet'); if (q) throw new Error('empty search says ' + q.textContent); __type('[data-n="find"]', 'budget'); const hits = () => [...document.querySelectorAll('.nt-hit b')].map((b) => b.textContent).join('|'); return __until(() => hits() === 'Maya|Plan Q1').catch(() => { throw new Error('hits: ' + hits()); }); }).then(() => { const m = [...document.querySelectorAll('.nt-hit mark')].map((x) => x.textContent).join(' '); if (m !== 'budget budget budget') throw new Error('marked: ' + m); }).then(() => { __key('ArrowDown'); __key('Enter'); return __until(() => __S.notes.open === 'work/Plan Q1.md'); }).then(() => { __key('Escape'); return __until(() => !__S.notes.find && document.querySelector('[data-note="work/Plan Q1.md"]')); }).then(() => { __key('Enter'); const v = __ed(document.querySelector('.nt-body .cm-content')).view; return __until(() => __S.notes.edit && v.state.selection.main.head === v.state.doc.toString().indexOf('budget')); }).then(() => __key('Escape'))`,
    undefined,
    0,
  ],
  // Mod O, from mail: the notes by name; a name not there makes it in this folder
  [
    'notes view open note',
    `__key('1'); return __until(() => __S.screen === 'list').then(() => { __key('o', { ctrlKey: true }); return __until(() => __S.screen === 'notes' && document.querySelector('.cmd input')); }).then(() => { __type('.cmd input', 'weekly'); return __until(() => document.querySelector('.cmd li .t')?.textContent === 'Weekly'); }).then(() => { __key('Enter'); return __until(() => __S.notes.open === 'work/Weekly.md'); }).then(() => { __key('o', { ctrlKey: true }); return __until(() => document.querySelector('.cmd input')); }).then(() => { __type('.cmd input', 'Brand new'); return __until(() => document.querySelector('.cmd li .t')?.textContent === 'New Note: Brand new'); }).then(() => { __key('Enter'); return __until(() => __S.notes.open === 'work/Brand new.md' && __S.notes.edit); })`,
    undefined,
    0,
  ],
  // [[ brings notes by name under the caret; Enter writes the link
  [
    'notes view suggest',
    `__typeAt('.nt-body .cm-content', 'see [[pla'); return __until(() => [...document.querySelectorAll('.nt-sg .sg b')].map((b) => b.textContent).join('|') === 'Plan Q1').then(() => { __key('Enter'); return __until(() => __val('.nt-body .cm-content') === 'see [[Plan Q1]]' && !__S.sugg); }).then(() => { const v = __ed(document.querySelector('.nt-body .cm-content')).view; if (v.state.selection.main.head !== v.state.doc.length) throw new Error('caret at ' + v.state.selection.main.head); })`,
    undefined,
    0,
  ],
  // a link to a note not made yet makes it, here; one with a folder is refused
  [
    'notes view unmade link',
    `__typeAt('.nt-body .cm-content', ' [[Someday Soon]] [[nowhere/X]]'); __key('Escape'); __key('Tab'); __key('Tab'); __key('Enter'); return __until(() => __S.notes.open === 'work/Someday Soon.md' && __S.notes.edit).then(() => { __key('Escape'); __key('ArrowLeft', { altKey: true }); if (__S.notes.open !== 'work/Brand new.md') throw new Error('back: ' + __S.notes.open); __key('Tab', { shiftKey: true }); __key('Enter'); return __until(() => __toast() === 'no note there. only a name makes one.' && __S.notes.open === 'work/Brand new.md' && !('nowhere/X.md' in __S.notes.files)); })`,
    undefined,
    0,
  ],
  // New Folder from the palette
  [
    'notes view new folder',
    `__key('k', { ctrlKey: true }); return __until(() => document.querySelector('.cmd input')).then(() => { __type('.cmd input', 'new folder'); return __until(() => document.querySelector('.cmd li .t')?.textContent === 'New Folder'); }).then(() => { __key('Enter'); return __until(() => document.querySelector('.cmd input') && !document.querySelector('.cmd li')); }).then(() => { __type('.cmd input', 'projects'); return __until(() => document.querySelector('.cmd li .t')?.textContent === 'New Folder: projects'); }).then(() => { __key('Enter'); return __until(() => document.querySelector('[data-dir="projects"]') && __toast() === 'folder made.'); })`,
    undefined,
    0,
  ],
  // the list's folder button opens the same New Folder page
  [
    'notes view new folder button',
    `__click('[data-a="new-folder"]'); return __until(() => document.querySelector('.cmd input') && !document.querySelector('.cmd li') && document.querySelector('.cmd')?.textContent.includes('new folder')).then(() => { __key('Escape'); return __until(() => !document.querySelector('.cmd input')); })`,
    undefined,
    0,
  ],
  // a note too big reads as too big, never edits
  [
    'notes view big',
    `__notes.outside.put('Big.md', null); return __until(() => document.querySelector('[data-note="Big.md"]')).then((r) => { r.click(); return __until(() => document.querySelector('.nt-big')?.textContent === 'too big. open in another app.'); }).then(() => { __key('Enter'); if (__S.notes.edit) throw new Error('edits a big note'); })`,
    undefined,
    0,
  ],
  // in the box, Tab stays in it
  [
    'notes view tab in box',
    `__click('[data-note="Welcome.md"]'); __key('Enter'); const c = () => document.querySelector('.nt-body .cm-content'); return __until(() => document.activeElement === c()).then(() => { const e = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }); c().dispatchEvent(e); if (!e.defaultPrevented) throw new Error('Tab left the box'); if (!__S.notes.edit || document.activeElement !== c()) throw new Error('not editing'); __key('Escape'); })`,
    undefined,
    0,
  ],
  // Settings: the notes folder, and a button to pick another
  [
    'notes view settings',
    `__key(',', { ctrlKey: true }); return __until(() => document.querySelector('[data-a="notes-dir"]')?.textContent === '~/Notes').then(() => { __click('[data-a="settings-notes-pick"]'); return __until(() => __S.screen === 'notes' && __S.notes.dir === '~/Notes' && !!document.querySelector('.nt-row')); })`,
    undefined,
    0,
  ],
  // a link picked with Tab: Enter follows it, even after a mouse click on a folder button (which keeps no focus)
  [
    'notes view enter link over button',
    `__click('[data-note="Welcome.md"]'); for (let i = 0; i < 2; i++) { const b = document.querySelector('[data-dir="work"]'), d = new MouseEvent('mousedown', { bubbles: true, cancelable: true }); b.dispatchEvent(d); if (!d.defaultPrevented) b.focus(); b.click(); } __key('Tab'); return __until(() => document.querySelector('.nt-body .cm-wl-on')).then(() => { __key('Enter'); return __until(() => __S.notes.open === 'work/Plan Q1.md'); }).then(() => { if (__S.notes.folded.includes('work')) throw new Error('folded the folder'); })`,
    undefined,
    0,
  ],
  // trashed elsewhere while typed in: never followed into the trash (no save goes there); gone, and its text not
  // saved kept as (kept) when the note is left before 3 s
  [
    'notes view outside trash',
    `document.activeElement?.blur(); __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')).then(() => { __typeAt('.nt-body .cm-content', ' TRASHED'); __notes.outside.move('work/Plan Q1.md', '.trash/Plan Q1.md'); return __until(() => document.querySelector('.nt-said.warn')?.textContent === 'gone elsewhere. type to keep it.' && __S.notes.open === 'work/Plan Q1.md'); }).then(() => { __key('Escape'); __key('j'); return __until(() => __S.notes.open !== 'work/Plan Q1.md' && __S.notes.files['work/Plan Q1 (kept).md']?.endsWith('kickoff\\n TRASHED'), 500); }).then(() => { if (__toast().startsWith('save fail')) throw new Error(__toast()); if ('work/Plan Q1.md' in __S.notes.files) throw new Error('written back'); })`,
    undefined,
    0,
  ],
  // a note written with \r\n (main hands it over with \n, as the box holds it): a search hit opens at the word, Tab
  // picks its link
  [
    'notes view crlf',
    `const lines = Array.from({ length: 40 }, (_, i) => 'line ' + i); __notes.outside.put('Crlf.md', lines.join('\\r\\n') + '\\r\\nsee [[Later]] zebraword\\r\\n'); return __until(() => document.querySelector('[data-note="Crlf.md"]')).then(() => { __key('/'); return __until(() => document.activeElement?.dataset.n === 'find'); }).then(() => { __type('[data-n="find"]', 'zebraword'); return __until(() => document.querySelector('.nt-hit')); }).then(() => { __key('Enter'); return __until(() => __S.notes.open === 'Crlf.md'); }).then(() => { __key('Escape'); __key('Enter'); const v = __ed(document.querySelector('.nt-body .cm-content')).view; return __until(() => __S.notes.edit && v.state.selection.main.head === v.state.doc.toString().indexOf('zebraword')); }).then(() => { __key('Escape'); __key('Tab'); return __until(() => document.querySelector('.nt-body .cm-wl-on')?.textContent === '[[Later]]'); }).then(() => { __key('Escape'); })`,
    undefined,
    0,
  ],
  // a rename relinks it, and Z puts the link back right in its box
  [
    'notes view crlf undo',
    `const was = __val('.nt-body .cm-content'); __click('[data-note="ideas/Later.md"]'); __key('F2'); return __until(() => document.activeElement?.dataset.n === 'ask').then(() => { __type('[data-n="ask"]', 'Later Two'); __key('Enter'); return __until(() => __S.notes.open === 'ideas/Later Two.md' && __S.notes.files['Crlf.md'].includes('[[Later Two]] zebraword')); }).then(() => { __click('[data-note="Crlf.md"]'); return __until(() => __S.notes.open === 'Crlf.md'); }).then(() => { __key('z'); return __until(() => __S.notes.files['Crlf.md'] === was && __val('.nt-body .cm-content') === was && 'ideas/Later.md' in __S.notes.files, 2000); })`,
    undefined,
    0,
  ],
  // a link to an image or a pdf (Obsidian's attachments) is no note: said, and none made for it
  [
    'notes view attachment',
    `__notes.outside.put('Img.md', 'pic ![[photo.png]] and [[report.pdf]]\\n'); return __until(() => document.querySelector('[data-note="Img.md"]')).then((r) => { r.click(); return __until(() => __S.notes.open === 'Img.md'); }).then(() => { __key('Tab'); __key('Enter'); return __until(() => __toast() === 'not a note. open in another app.'); }).then(() => { __key('Tab'); __key('Enter'); if (__S.notes.open !== 'Img.md' || Object.keys(__S.notes.files).some((p) => /png|pdf/.test(p))) throw new Error('made ' + __S.notes.open); })`,
    undefined,
    0,
  ],
  // a save the folder refuses (a full disk): said once, its text held and tried again, never dropped on leave
  [
    'notes view save fail',
    `__click('[data-note="work/Weekly.md"]'); __key('Enter'); const real = __notes.write; return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')).then(() => { __notes.write = async () => { throw new Error('ENOSPC'); }; __typeAt('.nt-body .cm-content', 'FULL1'); __key('Escape'); return __until(() => __toast() === 'save fail: disk full. trying again.'); }).then(() => { __key('j'); return __until(() => __S.notes.open !== 'work/Weekly.md'); }).then(() => { __key('k'); return __until(() => __S.notes.open === 'work/Weekly.md' && __val('.nt-body .cm-content').endsWith('FULL1')); }).then(() => { __notes.write = real; return __until(() => __S.notes.files['work/Weekly.md']?.endsWith('FULL1') && !__S.notes.dirty, 3000); }).then(() => __notes.open()).then((f) => { if (!f.files.find((x) => x.path === 'work/Weekly.md').text.endsWith('FULL1')) throw new Error('not in the folder'); })`,
    undefined,
    0,
  ],
  // the quit with the folder refusing every write: the text waits in dude, and the next start keeps it as (kept)
  [
    'notes view quit fail',
    `__click('[data-note="work/Weekly.md"]'); __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')).then(() => { __notes.saveNow = () => 'ENOSPC'; __typeAt('.nt-body .cm-content', ' QUIT2'); })`,
    undefined,
    0,
  ],
  ['notes view quit fail reload', 'location.reload()', undefined, 300],
  [
    'notes view quit fail kept',
    `return ${DEMO_IN}.then(() => __until(() => __S.screen === 'list' && document.querySelector('.row'))).then(() => { __key('4'); return __until(() => document.querySelector('[data-a="notes-home"]')); }).then((b) => { b.click(); return __until(() => __S.notes?.files['work/Weekly (kept).md']?.endsWith('FULL1 QUIT2') && __toast() === 'text not saved last time kept in Weekly (kept).', 2000); }).then(() => { if (localStorage.getItem('dude:notes:unsaved')) throw new Error('still held'); })`,
    undefined,
    0,
  ],
  // the next start: 4 opens the note open last; one only read, Enter edits it at its end
  [
    'notes view 4 opens the last',
    `if (__S.notes.open !== 'work/Weekly.md') throw new Error('open: ' + __S.notes.open); if (__val('.nt-body .cm-content') !== __S.notes.files['work/Weekly.md']) throw new Error('box: ' + __val('.nt-body .cm-content')); __key('j'); __key('k'); __key('Enter'); const v = __ed(document.querySelector('.nt-body .cm-content')).view; return __until(() => __S.notes.edit && v.state.selection.main.head === v.state.doc.length).catch(() => { throw new Error('a note only read: Enter puts the caret at ' + v.state.selection.main.head); }).then(() => __key('Escape'))`,
    undefined,
    0,
  ],
  // a mouse click on a button there (trash, a folder) leaves it no focus: Enter then edits the note, not the button
  [
    'notes view click trash then enter',
    `const press = (b) => { const d = new MouseEvent('mousedown', { bubbles: true, cancelable: true }); b.dispatchEvent(d); if (!d.defaultPrevented) b.focus(); b.click(); }; __click('[data-note="work/Plan Q1.md"]'); return __until(() => __S.notes.open === 'work/Plan Q1.md').then(() => { press(document.querySelector('[data-a="trash-note"]')); return __until(() => '.trash/Plan Q1.md' in __S.notes.files && __S.notes.open === 'work/Weekly.md', 2000); }).then(() => { const next = __S.notes.open; __enter(); return __until(() => __S.notes.edit && __S.notes.open === next).then(() => { __key('Escape'); press(document.querySelector('[data-dir="work"]')); __enter(); return __until(() => __S.notes.edit); }); }).then(() => { if (Object.keys(__S.notes.files).filter((p) => p.startsWith('.trash/')).length !== 2) throw new Error('trashed more'); __key('Escape'); __click('[data-dir="work"]'); __key('z'); return __until(() => 'work/Plan Q1.md' in __S.notes.files); })`,
    undefined,
    0,
  ],
  // V moves a note out of the trash; Z puts it back in the trash
  [
    'notes view untrash undo',
    `if (!document.querySelector('[data-note=".trash/Old.md"]')) __click('[data-dir=".trash"]'); return __until(() => document.querySelector('[data-note=".trash/Old.md"]')).then((r) => { r.click(); __key('v'); return __until(() => document.querySelector('.cmd input')); }).then(() => { __type('.cmd input', 'ideas'); return __until(() => document.querySelector('.cmd li .t')?.textContent === 'ideas'); }).then(() => { __key('Enter'); return __until(() => __S.notes.open === 'ideas/Old.md' && __toast() === 'moved to ideas. Z undo'); }).then(() => { __key('z'); return __until(() => __S.notes.open === '.trash/Old.md' && !('ideas/Old.md' in __S.notes.files) && __toast() === 'undone.'); })`,
    undefined,
    0,
  ],
  // Pick Notes Folder with text not saved, the dialog closed with none: the text saved, and typing on is no conflict
  [
    'notes view pick cancel',
    `const real = __notes.pick; __click('[data-note="work/Weekly.md"]'); __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')).then(() => { __typeAt('.nt-body .cm-content', ' AAA'); __notes.pick = async () => null; return __cmd('Pick Notes Folder'); }).then(() => __until(() => __S.notes.files['work/Weekly.md'].endsWith(' AAA'))).then(() => { __notes.pick = real; __key('Escape'); __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')); }).then(() => { __typeAt('.nt-body .cm-content', ' CCC'); __key('Escape'); return __until(() => __S.notes.files['work/Weekly.md'].endsWith(' AAA CCC') && !__S.notes.dirty); }).then(() => { const c = Object.keys(__S.notes.files).filter((p) => p.includes('other copy')); if (c.length) throw new Error('copies: ' + c); })`,
    undefined,
    0,
  ],
  // a note renamed elsewhere while its save was on its way follows (that save's text goes with it); a note made at the
  // old name later, removed elsewhere before its save, still has its text kept
  [
    'notes view followed once',
    `const real = __notes.write, kept = () => Object.entries(__S.notes.files).filter(([p, t]) => t?.includes('LOST?')).map(([p]) => p); __notes.write = async (...a) => { await new Promise((ok) => setTimeout(ok, 300)); return real(...a); }; __click('[data-note="work/Weekly.md"]'); __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')).then(() => { __typeAt('.nt-body .cm-content', ' F1'); __key('Escape'); __notes.outside.move('work/Weekly.md', 'work/Weekly Moved.md'); return __until(() => __S.notes.open === 'work/Weekly Moved.md' && __S.notes.files['work/Weekly Moved.md']?.endsWith(' F1') && !__S.notes.dirty, 2000); }).then(() => { __notes.outside.put('work/Weekly.md', 'made again.\\n'); return __until(() => document.querySelector('[data-note="work/Weekly.md"]')); }).then((r) => { r.click(); __key('Enter'); return __until(() => __S.notes.open === 'work/Weekly.md' && document.activeElement === document.querySelector('.nt-body .cm-content')); }).then(() => { __typeAt('.nt-body .cm-content', 'LOST?'); __key('Escape'); __key('k'); __notes.outside.drop('work/Weekly.md'); return __until(() => kept().length, 2000).catch(() => { throw new Error('text dropped'); }); }).then(() => { __notes.write = real; })`,
    undefined,
    0,
  ],
  // a link picked with Tab is let go when editing starts: Enter after editing edits again, follows nothing
  [
    'notes view pick then edit',
    `__click('[data-note="Welcome.md"]'); return __until(() => __S.notes.open === 'Welcome.md').then(() => { __key('Tab'); return __until(() => document.querySelector('.nt-body .cm-wl-on')); }).then(() => { const c = document.querySelector('.nt-body .cm-content'), v = __ed(c).view, r = v.coordsAtPos(3); c.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: r.left + 1, clientY: (r.top + r.bottom) / 2 })); return __until(() => __S.notes.edit); }).then(() => { __key('Escape'); __key('Enter'); return __until(() => __S.notes.edit && __S.notes.open === 'Welcome.md'); }).then(() => __key('Escape'))`,
    undefined,
    0,
  ],
  // Z undoes what was done on the screen it's pressed on: on the notes a note's rename, move or trash only; elsewhere
  // never a note's
  [
    'notes view z here only',
    `let id, done; const card = () => document.querySelector('.tb-card[data-todo-id="' + id + '"]'); __key('3'); return __until(() => __S.screen === 'board' && document.querySelector('.tb-card')).then(() => { if (!document.querySelector('.tb-card.sel[data-todo-id]')) __key('j'); return __until(() => document.querySelector('.tb-card.sel[data-todo-id]')); }).then((c) => { id = c.dataset.todoId; done = c.classList.contains('done'); __key('e'); return __until(() => card()?.classList.contains('done') !== done); }).then(() => { __key('4'); return __until(() => __S.screen === 'notes'); }).then(() => { __key('z'); return __until(() => __toast() === 'nothing undo.'); }).then(() => { __key('3'); return __until(() => __S.screen === 'board' && card()?.classList.contains('done') !== done); }).then(() => { __key('z'); return __until(() => card()?.classList.contains('done') === done); })`,
    undefined,
    0,
  ],
  [
    'notes view z not elsewhere',
    `__key('4'); return __until(() => __S.screen === 'notes').then(() => { __click('[data-note="Welcome.md"]'); __key('F2'); return __until(() => document.activeElement?.dataset.n === 'ask'); }).then(() => { __type('[data-n="ask"]', 'Welcome Two'); __key('Enter'); return __until(() => __S.notes.open === 'Welcome Two.md'); }).then(() => { __key('3'); return __until(() => __S.screen === 'board'); }).then(() => { __key('z'); return __until(() => __toast() === 'nothing undo.'); }).then(() => { if (!('Welcome Two.md' in __S.notes.files)) throw new Error('a note undone from the board'); __key('4'); return __until(() => __S.screen === 'notes'); }).then(() => { __key('z'); return __until(() => __S.notes.open === 'Welcome.md' && !('Welcome Two.md' in __S.notes.files)); })`,
    undefined,
    0,
  ],
  // a note that isn't UTF-8 reads, never edits (a save would lose its bytes), and says so
  [
    'notes view not utf-8',
    `__notes.outside.put('Latin.md', 'caf\\uFFFD\\n', 'NOT_UTF8'); return __until(() => document.querySelector('[data-note="Latin.md"]')).then((r) => { r.click(); return __until(() => __S.notes.open === 'Latin.md' && document.querySelector('.nt-said')?.textContent === 'not utf-8. read only.'); }).then(() => { __key('Enter'); const c = document.querySelector('.nt-body .cm-content'), v = __ed(c).view, r = v.coordsAtPos(1); c.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: r.left + 1, clientY: (r.top + r.bottom) / 2 })); if (__S.notes.edit || c.getAttribute('contenteditable') !== 'false') throw new Error('edits a note not utf-8'); })`,
    undefined,
    0,
  ],
  // a note's file marked read only: read only here too, and says so
  [
    'notes view read only file',
    `__notes.outside.put('Locked.md', 'keep me.\\n', 'READ_ONLY'); return __until(() => document.querySelector('[data-note="Locked.md"]')).then((r) => { r.click(); return __until(() => __S.notes.open === 'Locked.md' && document.querySelector('.nt-said')?.textContent === 'read only.'); }).then(() => { __key('Enter'); if (__S.notes.edit) throw new Error('edits a read-only note'); })`,
    undefined,
    0,
  ],
  // a note that starts with its own title as a heading shows it once: the header's title is for a screen reader then
  [
    'notes view heading title',
    `const shown = () => { const h = document.querySelector('.nt-h h1'); return h && getComputedStyle(h).position !== 'absolute'; }; __click('[data-note="work/Plan Q1.md"]'); return __until(() => __S.notes.open === 'work/Plan Q1.md' && document.querySelector('.nt-h h1')?.textContent === 'Plan Q1' && !shown()).then(() => { __click('[data-note="people/Maya.md"]'); return __until(() => __S.notes.open === 'people/Maya.md' && shown()); })`,
    undefined,
    0,
  ],
  // a save that takes a while says so (after 300 ms), then saved.
  [
    'notes view saving',
    `const real = __notes.write, said = () => document.querySelector('.nt-said')?.textContent; __notes.write = async (...a) => { await new Promise((ok) => setTimeout(ok, 700)); return real(...a); }; __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')).then(() => { __typeAt('.nt-body .cm-content', ' slow'); __key('Escape'); if (said() === 'saving.') throw new Error('saving. at once'); return __until(() => said() === 'saving.', 600); }).then(() => __until(() => said() === 'saved.' && __S.notes.files['people/Maya.md'].endsWith(' slow'), 1500)).finally(() => { __notes.write = real; })`,
    undefined,
    0,
  ],
  // the list's notes are buttons Tab reaches: Tab past a note's last link goes on to them (the browser's), Tab among
  // them stays the browser's, J and K take the focus along, Enter opens the one focused
  [
    'notes view rows by tab',
    `const tab = (o = {}) => { const e = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true, ...o }); (document.activeElement || document.body).dispatchEvent(e); return e.defaultPrevented; }; __click('[data-note="Welcome.md"]'); return __until(() => __S.notes.open === 'Welcome.md').then(() => { const r = document.querySelector('[data-note="Welcome.md"]'); if (r.tagName !== 'BUTTON' || r.getAttribute('aria-current') !== 'true') throw new Error('row: ' + r.outerHTML.slice(0, 120)); document.activeElement?.blur(); if (!tab() || !tab()) throw new Error('links not stepped'); if (tab() || __S.notes.pick !== -1) throw new Error('Tab kept past the last link'); if (!tab({ shiftKey: true }) || __S.notes.pick !== 1) throw new Error('Shift Tab back to the last link'); __key('Escape'); r.focus(); if (tab()) throw new Error('Tab kept on a row'); __key('k'); return __until(() => __S.notes.open !== 'Welcome.md' && document.activeElement?.dataset.note === __S.notes.open); }).then(() => { __key('j'); return __until(() => __S.notes.open === 'Welcome.md' && document.activeElement?.dataset.note === 'Welcome.md'); }).then(() => { document.querySelector('[data-note="work/Plan Q1.md"]').focus(); __enter(); return __until(() => __S.notes.open === 'work/Plan Q1.md' && !__S.notes.edit); }).then(() => document.activeElement?.blur())`,
    undefined,
    0,
  ],
  // a note left while typed in (no Esc, before the typing's wait): saved at once
  [
    'notes view save on leave',
    `__click('[data-note="people/Maya.md"]'); __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')).then(() => { __typeAt('.nt-body .cm-content', ' LEFT'); __click('[data-note="work/Plan Q1.md"]'); return __until(() => __S.notes.files['people/Maya.md'].endsWith(' LEFT'), 300); }).then(() => { if (__S.notes.open !== 'work/Plan Q1.md' || __S.notes.dirty) throw new Error('open ' + __S.notes.open); })`,
    undefined,
    0,
  ],
  // reading, a click on a note it's linked from opens that one
  [
    'notes view click linked from',
    `return __until(() => document.querySelector('.nt-back[data-from="people/Maya.md"]')).then((b) => { b.click(); return __until(() => __S.notes.open === 'people/Maya.md' && !__S.notes.edit); })`,
    undefined,
    0,
  ],
  // a web link: Tab picks it, Enter opens it in the browser; the note stays
  [
    'notes view web link',
    `const was = window.open, got = []; window.open = (...a) => { got.push(a[0]); return null; }; __key('Tab'); __key('Tab'); return __until(() => document.querySelector('.nt-body .cm-wl-on, .nt-body .cm-content')).then(() => { __key('Enter'); window.open = was; if (got.join() !== 'https://example.org/budget') throw new Error('opened ' + got.join()); if (__S.notes.open !== 'people/Maya.md') throw new Error('left for ' + __S.notes.open); __key('Escape'); })`,
    undefined,
    0,
  ],
  // [[Name#Heading]] reaches the note
  [
    'notes view heading link',
    `__notes.outside.put('Heads.md', 'see [[Plan Q1#Goals]].\\n'); return __until(() => document.querySelector('[data-note="Heads.md"]')).then((r) => { r.click(); __key('Tab'); __key('Enter'); return __until(() => __S.notes.open === 'work/Plan Q1.md'); })`,
    undefined,
    0,
  ],
  // two notes with one name: a rename puts right only the links that reached the one renamed
  [
    'notes view rename same name',
    `__notes.outside.put('a/Same.md', 'first.\\n'); __notes.outside.put('b/Same.md', 'second.\\n'); __notes.outside.put('Two.md', 'x [[a/Same]] y [[b/Same]] z [[Same]]\\n'); return __until(() => document.querySelector('[data-note="a/Same.md"]') && document.querySelector('[data-note="Two.md"]')).then(() => { __click('[data-note="a/Same.md"]'); __key('F2'); return __until(() => document.activeElement?.dataset.n === 'ask'); }).then(() => { __type('[data-n="ask"]', 'Same Two'); __key('Enter'); return __until(() => __S.notes.open === 'a/Same Two.md' && __S.notes.files['Two.md'] === 'x [[Same Two]] y [[b/Same]] z [[Same Two]]\\n').catch(() => { throw new Error('Two: ' + __S.notes.files['Two.md']); }); })`,
    undefined,
    0,
  ],
  // another app's rename seen as a remove, then a new note with its text within 3 s: the open note follows
  [
    'notes view outside rename in two',
    `__click('[data-note="b/Same.md"]'); return __until(() => __S.notes.open === 'b/Same.md').then(() => { __notes.outside.drop('b/Same.md'); return __until(() => __S.notes.gone); }).then(() => { __notes.outside.put('b/Same again.md', 'second.\\n'); return __until(() => __S.notes.open === 'b/Same again.md' && !__S.notes.gone); }).then(() => { if (Object.keys(__S.notes.files).some((p) => p.includes('(kept)') && p.startsWith('b/'))) throw new Error('kept a copy'); })`,
    undefined,
    0,
  ],
  // the palette's note commands, typed while the note holds text not saved
  [
    'notes view palette rename dirty',
    `__key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')).then(() => { __typeAt('.nt-body .cm-content', 'RENAME1'); return __cmd('Rename Note'); }).then(() => __until(() => document.activeElement?.dataset.n === 'ask')).then(() => { __type('[data-n="ask"]', 'Same Three'); __key('Enter'); return __until(() => __S.notes.open === 'b/Same Three.md' && __S.notes.files['b/Same Three.md']?.endsWith('RENAME1') && !__S.notes.dirty, 2000); }).then(() => { if (Object.keys(__S.notes.files).some((p) => /copy|kept/.test(p) && p.startsWith('b/'))) throw new Error('a copy made'); })`,
    undefined,
    0,
  ],
  [
    'notes view palette move',
    `return __cmd('Move Note').then(() => __until(() => document.querySelector('.cmd input'))).then(() => { __type('.cmd input', 'ideas'); return __until(() => document.querySelector('.cmd li .t')?.textContent === 'ideas'); }).then(() => { __key('Enter'); return __until(() => __S.notes.open === 'ideas/Same Three.md'); })`,
    undefined,
    0,
  ],
  [
    'notes view palette trash',
    `return __cmd('Trash Note').then(() => __until(() => '.trash/Same Three.md' in __S.notes.files && __toast() === 'trashed. Z undo')).then(() => { __key('z'); return __until(() => __S.notes.open === 'ideas/Same Three.md'); })`,
    undefined,
    0,
  ],
  [
    'notes view palette search',
    `return __cmd('Search Notes').then(() => __until(() => document.activeElement?.dataset.n === 'find')).then(() => { __type('[data-n="find"]', 'RENAME1'); return __until(() => document.querySelector('.nt-hit b')?.textContent === 'Same Three'); }).then(() => { __key('Escape'); return __until(() => !__S.notes.find); })`,
    undefined,
    0,
  ],
  [
    'notes view palette open note',
    `return __cmd('Open Note').then(() => __until(() => document.querySelector('.cmd input') && document.querySelector('.cmd li'))).then(() => { __type('.cmd input', 'maya'); return __until(() => document.querySelector('.cmd li .t')?.textContent === 'Maya'); }).then(() => { __key('Enter'); return __until(() => __S.notes.open === 'people/Maya.md'); })`,
    undefined,
    0,
  ],
  // a note removed elsewhere while typed in, and its (kept) refused too (a full disk): the text is held in dude, never
  // dropped, and kept at the next start
  [
    'notes view keep fail',
    `const real = __notes.create, held = () => JSON.parse(localStorage.getItem('dude:notes:unsaved') ?? '[]'); __notes.outside.put('Keep.md', 'keep.\\n'); return __until(() => document.querySelector('[data-note="Keep.md"]')).then((r) => { r.click(); __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')); }).then(() => { __typeAt('.nt-body .cm-content', 'KEEPFAIL'); __notes.create = async () => { throw new Error('ENOSPC'); }; __notes.outside.drop('Keep.md'); return __until(() => __toast().startsWith('keep fail: disk full'), 5000); }).then(() => { __key('Escape'); __key('k'); if (!held().some((h) => h.path === 'Keep.md' && h.text.endsWith('KEEPFAIL'))) throw new Error('not held: ' + JSON.stringify(held())); localStorage.removeItem('dude:notes:unsaved'); }).finally(() => { __notes.create = real; __click('[data-note="people/Maya.md"]'); })`,
    undefined,
    0,
  ],
  // another folder picked (the dialog closed with none) while a left note's retry is on its way, nothing behind it:
  // that text is saved by the switch, not dropped with the retry's answer
  [
    'notes view switch flying fail',
    `const real = __notes.write, rp = __notes.pick; let calls = 0, done = 0; __notes.write = async () => { calls++; await new Promise((ok) => setTimeout(ok, 800)); done++; throw new Error('ENOSPC'); }; __notes.pick = async () => null; __click('[data-note="people/Maya.md"]'); __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')).then(() => { __typeAt('.nt-body .cm-content', 'SWFLY'); __key('Escape'); __key('k'); return __until(() => calls === 2, 5000); }).then(() => __cmd('Pick Notes Folder')).then(() => __notes.open()).then((f) => { if (!f.files.find((x) => x.path === 'people/Maya.md').text.endsWith('SWFLY')) throw new Error('dropped'); return __until(() => done === calls, 2000); }).finally(() => { __notes.write = real; __notes.pick = rp; __click('[data-note="people/Maya.md"]'); })`,
    undefined,
    0,
  ],
  // a row or button the keyboard reached keeps no Enter: Enter on the open note's row edits, Esc lets a button go, the
  // trash button pressed by Enter trashes one note only, and J after a tab on the side bar leaves Enter the note's
  [
    'notes view tab enter',
    `const row = (p) => document.querySelector('[data-note="' + p + '"]'); __notes.outside.put('Tab A.md', 'a.\\n'); __notes.outside.put('Tab B.md', 'b.\\n'); return __until(() => row('Tab A.md') && row('Tab B.md')).then(() => { __click('[data-note="people/Maya.md"]'); row('Tab A.md').focus(); __enter(); return __until(() => __S.notes.open === 'Tab A.md' && !__S.notes.edit); }).then(() => { __enter(); return __until(() => __S.notes.edit && document.activeElement === document.querySelector('.nt-body .cm-content')).catch(() => { throw new Error('Enter on the open row: no edit'); }); }).then(() => { __key('Escape'); row('Tab A.md').focus(); __key('Escape'); if (document.activeElement === row('Tab A.md')) throw new Error('Esc kept the row'); document.querySelector('[data-a="trash-note"]').focus(); __enter(); return __until(() => '.trash/Tab A.md' in __S.notes.files && __S.notes.open !== 'Tab A.md', 2000); }).then(() => { const next = __S.notes.open; __enter(); return __until(() => __S.notes.edit && __S.notes.open === next).catch(() => { throw new Error('trashed next: ' + Object.keys(__S.notes.files).filter((p) => p.startsWith('.trash/Tab'))); }); }).then(() => { __key('Escape'); __key('z'); return __until(() => 'Tab A.md' in __S.notes.files); }).then(() => { __click('[data-note="Tab A.md"]'); const b = document.querySelector('[data-a="trash-note"]'); b.focus(); b.click(); return __until(() => '.trash/Tab A.md' in __S.notes.files && __S.notes.open !== 'Tab A.md', 2000); }).then(() => { const next = __S.notes.open; __enter(); return __until(() => __S.notes.edit && __S.notes.open === next).catch(() => { throw new Error('Space on trash, then Enter: trashed next'); }); }).then(() => { __key('Escape'); __key('z'); return __until(() => 'Tab A.md' in __S.notes.files); }).then(() => { document.querySelector('[data-a="go-mail"]').focus(); __key('j'); __enter(); return __until(() => __S.notes.edit).catch(() => { throw new Error('screen ' + __S.screen); }); }).then(() => { __key('Escape'); if (__S.screen !== 'notes') __key('4'); return __until(() => __S.screen === 'notes'); }).then(() => __click('[data-note="people/Maya.md"]'))`,
    undefined,
    0,
  ],
  // the open note made read only by another app while typed in: editing ends, and its text not saved is kept beside at
  // once, never retried
  [
    'notes view lock while edit',
    `const toasts = () => [...document.querySelectorAll('#toast > div')].map((t) => t.textContent); __notes.outside.put('Lock2.md', 'mine.\\n'); return __until(() => document.querySelector('[data-note="Lock2.md"]')).then((r) => { r.click(); __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')); }).then(() => { __typeAt('.nt-body .cm-content', 'LOCK2'); __notes.outside.put('Lock2.md', 'mine.\\n', 'READ_ONLY'); return __until(() => !__S.notes.edit && Object.entries(__S.notes.files).some(([p, t]) => p.startsWith('Lock2 (kept)') && t?.endsWith('LOCK2')), 2000).catch(() => { throw new Error('edit ' + __S.notes.edit + ', toasts ' + toasts()); }); }).then(() => { if (toasts().includes('save fail: read only. trying again.')) throw new Error('retried: ' + toasts()); if (document.querySelector('.nt-said')?.textContent !== 'read only.') throw new Error('said ' + document.querySelector('.nt-said')?.textContent); __click('[data-note="people/Maya.md"]'); })`,
    undefined,
    0,
  ],
  // while the open note's saves fail, its header says so and why, till one lands
  [
    'notes view not saved',
    `const real = __notes.write, said = () => document.querySelector('.nt-said.warn')?.textContent ?? document.querySelector('.nt-said')?.textContent; __notes.write = async () => { throw new Error('ENOSPC'); }; __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')).then(() => { __typeAt('.nt-body .cm-content', ' NS1'); __key('Escape'); return __until(() => said() === 'not saved. disk full.').catch(() => { throw new Error('said ' + said()); }); }).then(() => { __notes.write = real; return __until(() => said() === 'saved.' && !document.querySelector('.nt-said.warn') && __S.notes.files['people/Maya.md'].endsWith(' NS1'), 3000); }).finally(() => { __notes.write = real; })`,
    undefined,
    0,
  ],
  // text held for another folder (it was unplugged, another picked) waits for that one, and says so; its own is kept
  [
    'notes view held for its folder',
    `localStorage.setItem('dude:notes:unsaved', JSON.stringify([{ path: 'Held.md', text: 'HELD1', dir: '~/Other' }, { path: 'Here.md', text: 'HERE1', dir: '~/Notes' }])); return __cmd('Pick Notes Folder').then(() => __until(() => __S.notes?.files['Here (kept).md'] === 'HERE1' && __toast() === 'text not saved last time waits for ~/Other.', 2000).catch(() => { throw new Error('toast ' + __toast() + ', kept ' + Object.keys(__S.notes.files).filter((p) => /kept/.test(p))); })).then(() => { if (Object.keys(__S.notes.files).some((p) => p.startsWith('Held'))) throw new Error('kept in the wrong folder'); const h = JSON.parse(localStorage.getItem('dude:notes:unsaved')); if (h?.length !== 1 || h[0].dir !== '~/Other') throw new Error('held ' + JSON.stringify(h)); localStorage.removeItem('dude:notes:unsaved'); __click('[data-note="people/Maya.md"]'); })`,
    undefined,
    0,
  ],
  // held text that can't be kept (a name too long) stays held, and the text held after it is kept still; said once
  [
    'notes view held after one not kept',
    `const rc = __notes.create, n = () => [...document.querySelectorAll('#toast > div')].filter((t) => t.textContent === 'keep fail: name too long.').length; __notes.create = async (p, t) => { if (t === 'BAD1') throw new Error('ENAMETOOLONG'); return rc(p, t); }; localStorage.setItem('dude:notes:unsaved', JSON.stringify([{ path: 'Bad.md', text: 'BAD1', dir: '~/Notes' }, { path: 'Bad2.md', text: 'BAD1', dir: '~/Notes' }, { path: 'Good.md', text: 'GOOD1', dir: '~/Notes' }])); return __cmd('Pick Notes Folder').then(() => __until(() => __S.notes?.files['Good (kept).md'] === 'GOOD1', 2000).catch(() => { throw new Error('blocked: ' + localStorage.getItem('dude:notes:unsaved')); })).then(() => { const h = JSON.parse(localStorage.getItem('dude:notes:unsaved')); if (h?.map((x) => x.path).join() !== 'Bad.md,Bad2.md') throw new Error('held ' + JSON.stringify(h)); if (n() !== 1) throw new Error('keep fail said ' + n()); localStorage.removeItem('dude:notes:unsaved'); }).finally(() => { __notes.create = rc; __click('[data-note="people/Maya.md"]'); })`,
    undefined,
    0,
  ],
  // the open note gone, then back at its own path (a folder that couldn't be read for a moment): it's itself again
  [
    'notes view gone back',
    `const t = __S.notes.files['people/Maya.md'], said = () => document.querySelector('.nt-said')?.textContent; __click('[data-note="people/Maya.md"]'); __notes.outside.drop('people/Maya.md'); return __until(() => __S.notes.gone).then(() => { __notes.outside.put('people/Maya.md', t); return __until(() => !__S.notes.gone && __S.notes.open === 'people/Maya.md' && said() === 'saved.', 2000).catch(() => { throw new Error('said ' + said()); }); })`,
    undefined,
    0,
  ],
  // another note's save landing leaves the open note's own not saved. sign: it still isn't saved
  [
    'notes view not saved kept',
    `const real = __notes.write, said = () => document.querySelector('.nt-said.warn')?.textContent, edit = () => { __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')); }; let full = true, big = false; __notes.outside.put('Nsk A.md', 'a.\\n'); __notes.outside.put('Nsk B.md', 'b.\\n'); __notes.write = async (p, t, b) => { if (full || (p === 'Nsk A.md' && !big)) throw new Error('ENOSPC'); if (t.includes('NSK2')) { big = true; throw new Error('TOO_BIG'); } return real(p, t, b); }; return __until(() => document.querySelector('[data-note="Nsk B.md"]')).then(() => { __click('[data-note="Nsk A.md"]'); return edit(); }).then(() => { __typeAt('.nt-body .cm-content', 'NSK1'); __key('Escape'); return __until(() => said() === 'not saved. disk full.'); }).then(() => { __click('[data-note="Nsk B.md"]'); return edit(); }).then(() => { __typeAt('.nt-body .cm-content', 'NSK2'); full = false; return __until(() => __S.notes.files['Nsk A.md'].endsWith('NSK1'), 6000); }).then(() => { if (said() !== 'not saved. too big. open in another app.') throw new Error('said ' + document.querySelector('.nt-said')?.textContent); const v = __ed(document.querySelector('.nt-body .cm-content')).view, n = v.state.doc.length; v.dispatch({ changes: { from: n - 4, to: n }, userEvent: 'delete' }); __key('Escape'); return __until(() => !__S.notes.dirty && !said(), 3000); }).finally(() => { __notes.write = real; __click('[data-note="people/Maya.md"]'); })`,
    undefined,
    0,
  ],
  // a save that never goes (a bad name) with its (kept) refused too says held, never kept beside
  [
    'notes view held not kept said',
    `const rw = __notes.write, rc = __notes.create, toasts = () => [...document.querySelectorAll('#toast > div')].map((t) => t.textContent); __notes.outside.put('Six.md', 'six.\\n'); return __until(() => document.querySelector('[data-note="Six.md"]')).then((r) => { r.click(); __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')); }).then(() => { __notes.write = async () => { throw new Error('BAD_PATH'); }; __notes.create = async () => { throw new Error('ENOSPC'); }; __typeAt('.nt-body .cm-content', 'SIX'); __key('Escape'); return __until(() => (localStorage.getItem('dude:notes:unsaved') ?? '').includes('SIX'), 3000); }).then(() => __until(() => toasts().includes('save fail: bad name. held till next start.'), 1000).catch(() => { throw new Error('toasts ' + toasts()); })).then(() => { if (toasts().includes('save fail: bad name. text kept beside.')) throw new Error('said kept: ' + toasts()); localStorage.removeItem('dude:notes:unsaved'); }).finally(() => { __notes.write = rw; __notes.create = rc; __click('[data-note="people/Maya.md"]'); })`,
    undefined,
    0,
  ],
  // the open note renamed by another app while its save is on its way, then the quit's save (a switch here): its text
  // is saved once, at its new name, and no (kept) is made at the old one
  [
    'notes view quit after follow',
    `const rw = __notes.write, rs = __notes.saveNow, rp = __notes.pick, calls = []; let done = false; __notes.outside.put('Ny7.md', 'ny7.\\n'); return __until(() => document.querySelector('[data-note="Ny7.md"]')).then((r) => { r.click(); __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')); }).then(() => { __notes.write = async (...a) => { await new Promise((ok) => setTimeout(ok, 800)); try { return await rw(...a); } finally { done = true; } }; __notes.saveNow = (...a) => { calls.push(a[0]); return rs(...a); }; __notes.pick = async () => null; __typeAt('.nt-body .cm-content', 'NY7'); __key('Escape'); __notes.outside.move('Ny7.md', 'Ny7 Moved.md'); return __until(() => __S.notes.open === 'Ny7 Moved.md'); }).then(() => __cmd('Pick Notes Folder')).then(() => { if (calls.some((p) => p.startsWith('Ny7 (kept)')) || !calls.includes('Ny7 Moved.md')) throw new Error('quit saved ' + calls); return __until(() => done, 3000); }).then(() => { if (Object.keys(__S.notes.files).some((p) => p.startsWith('Ny7 (kept)'))) throw new Error('kept made'); }).finally(() => { __notes.write = rw; __notes.saveNow = rs; __notes.pick = rp; __click('[data-note="people/Maya.md"]'); })`,
    undefined,
    0,
  ],
  // the open note moved by another app while its save is on its way, then that save fails and is tried again (a full
  // disk): its text is saved once, at the new name, and no (kept) is made at the old one
  [
    'notes view moved then retry',
    `const rw = __notes.write, mine = () => Object.keys(__S.notes.files).filter((p) => p.startsWith('Mvr')).join(); let n = 0; __notes.outside.put('Mvr.md', 'mvr.\\n'); return __until(() => document.querySelector('[data-note="Mvr.md"]')).then((r) => { r.click(); __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')); }).then(() => { __notes.write = async (...a) => { if (++n === 1) { await new Promise((ok) => setTimeout(ok, 300)); throw new Error('ENOSPC'); } return rw(...a); }; __typeAt('.nt-body .cm-content', 'MVR'); __key('Escape'); return __until(() => n === 1); }).then(() => { __notes.outside.move('Mvr.md', 'Mvr Moved.md'); return __until(() => __S.notes.open === 'Mvr Moved.md'); }).then(() => __until(() => n === 2 && __S.notes.files['Mvr Moved.md']?.endsWith('MVR') && !__S.notes.failed, 5000).catch(() => { throw new Error('writes ' + n + ', notes ' + mine()); })).then(() => __until(() => n > 2 || mine() !== 'Mvr Moved.md', 1000).then(() => { throw new Error('writes ' + n + ', notes ' + mine()); }, () => {})).finally(() => { __notes.write = rw; __click('[data-note="people/Maya.md"]'); })`,
    undefined,
    0,
  ],
  // a save with the folder not there says so (not a pick); after a folder switch the next failure is said again
  [
    'notes view folder not there',
    `let first; const real = __notes.write, rp = __notes.pick, said = () => document.querySelector('.nt-said.warn')?.textContent, n = () => [...document.querySelectorAll('#toast > div')].find((t) => t.textContent === 'save fail: folder not here. trying again.'), edit = () => { __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')); }; __notes.write = async () => { throw new Error('NO_FOLDER'); }; return edit().then(() => { __typeAt('.nt-body .cm-content', ' NF1'); __key('Escape'); return __until(() => said() === 'not saved. folder not here.' && n()).catch(() => { throw new Error('said ' + said() + ', toast ' + __toast()); }); }).then(() => { first = n(); __notes.pick = async () => null; return __cmd('Pick Notes Folder'); }).then(edit).then(() => { __typeAt('.nt-body .cm-content', ' NF2'); __key('Escape'); return __until(() => n() && n() !== first, 2000).catch(() => { throw new Error('not said after the switch'); }); }).then(() => { __notes.write = real; return __until(() => !__S.notes.dirty && __S.notes.files['people/Maya.md'].endsWith(' NF1 NF2'), 3000); }).finally(() => { __notes.write = real; __notes.pick = rp; })`,
    undefined,
    0,
  ],
  // a note whose file starts with a BOM before its own `# Title` shows the title once too
  [
    'notes view bom heading',
    `const shown = () => { const h = document.querySelector('.nt-h h1'); return h && getComputedStyle(h).position !== 'absolute'; }; __notes.outside.put('Bom.md', '\\uFEFF# Bom\\nx\\n'); return __until(() => document.querySelector('[data-note="Bom.md"]')).then((r) => { r.click(); return __until(() => __S.notes.open === 'Bom.md' && document.querySelector('.nt-h h1')?.textContent === 'Bom' && !shown()).catch(() => { throw new Error('title shown twice'); }); }).then(() => __click('[data-note="people/Maya.md"]'))`,
    undefined,
    0,
  ],
  // a note typed past the size a save takes: said till it saves, and it saves once cut down (no retry meanwhile)
  [
    'notes view too big said',
    `const real = __notes.write, said = () => document.querySelector('.nt-said.warn')?.textContent; __notes.write = async (p, t, b) => { if (t.includes('BIG2')) throw new Error('TOO_BIG'); return real(p, t, b); }; __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')).then(() => { __typeAt('.nt-body .cm-content', ' BIG2'); __key('Escape'); return __until(() => said() === 'not saved. too big. open in another app.').catch(() => { throw new Error('said ' + document.querySelector('.nt-said')?.textContent); }); }).then(() => { __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')); }).then(() => { const v = __ed(document.querySelector('.nt-body .cm-content')).view, n = v.state.doc.length; v.dispatch({ changes: { from: n - 5, to: n }, userEvent: 'delete' }); __key('Escape'); return __until(() => !said() && !__S.notes.dirty && document.querySelector('.nt-said')?.textContent === 'saved.', 2000); }).finally(() => { __notes.write = real; })`,
    undefined,
    0,
  ],
  // Rename Note from the palette while typing: editing ends (its text saved), so the keys after it read, as shown
  [
    'notes view palette rename ends edit',
    `const c = () => document.querySelector('.nt-body .cm-content'), check = (w) => { if (__S.notes.edit || c().getAttribute('contenteditable') !== 'false') throw new Error(w + ': still editing'); }; __click('[data-note="people/Maya.md"]'); __key('Enter'); return __until(() => document.activeElement === c()).then(() => { __typeAt('.nt-body .cm-content', ' RNE'); return __cmd('Rename Note'); }).then(() => __until(() => document.activeElement?.dataset.n === 'ask')).then(() => { check('asked'); __key('Escape'); return __until(() => !__S.notes.ask); }).then(() => { check('Esc'); if (!__S.notes.files['people/Maya.md'].endsWith(' RNE')) throw new Error('not saved'); __key('Enter'); return __until(() => document.activeElement === c()); }).then(() => __cmd('Rename Note')).then(() => __until(() => document.activeElement?.dataset.n === 'ask')).then(() => { __type('[data-n="ask"]', 'Maya Two'); __key('Enter'); return __until(() => __S.notes.open === 'people/Maya Two.md'); }).then(() => { check('Enter'); __key('F2'); return __until(() => document.activeElement?.dataset.n === 'ask'); }).then(() => { __type('[data-n="ask"]', 'Maya'); __key('Enter'); return __until(() => __S.notes.open === 'people/Maya.md'); })`,
    undefined,
    0,
  ],
  // Z after another folder is picked: never the old folder's rename, moved in the new one
  [
    'notes view z after switch',
    `__notes.outside.put('Zs.md', 'zs.\\n'); return __until(() => document.querySelector('[data-note="Zs.md"]')).then((r) => { r.click(); __key('F2'); return __until(() => document.activeElement?.dataset.n === 'ask'); }).then(() => { __type('[data-n="ask"]', 'Zs Two'); __key('Enter'); return __until(() => __S.notes.open === 'Zs Two.md' && __toast() === 'renamed. Z undo'); }).then(() => __cmd('Pick Notes Folder')).then(() => __until(() => __S.notes.dir === '~/Notes' && document.querySelector('[data-note="Zs Two.md"]'))).then(() => { __key('z'); return __until(() => __toast() === 'nothing undo.', 1000).catch(() => { throw new Error('toast ' + __toast()); }); }).then(() => { if (!('Zs Two.md' in __S.notes.files) || 'Zs.md' in __S.notes.files) throw new Error('undone in the new folder'); __click('[data-note="people/Maya.md"]'); })`,
    undefined,
    0,
  ],
  // Create Event from the palette on the notes: the event form, on the week (the notes have no side pane for it)
  [
    'notes view create event',
    `const was = __S.notes.open; return __cmd('Create Event').then(() => __until(() => __S.screen === 'calendar' && document.querySelector('[data-e="title"]'), 1000).catch(() => { throw new Error('screen ' + __S.screen + ', form ' + !!__S.eventForm + ', title field ' + !!document.querySelector('[data-e="title"]')); })).then(() => { __key('Escape'); return __until(() => !__S.eventForm); }).then(() => { __key('4'); return __until(() => __S.screen === 'notes' && __S.notes.open === was); })`,
    undefined,
    0,
  ],
  // the search's field left (a click elsewhere): / takes it again, and Esc closes the search
  [
    'notes view search left',
    `const inFind = () => document.activeElement?.dataset.n === 'find'; __key('/'); return __until(inFind).then(() => { __type('[data-n="find"]', 'maya'); document.activeElement.blur(); __key('/'); return __until(inFind, 1000).catch(() => { throw new Error('/ left the field: ' + document.activeElement?.tagName); }); }).then(() => { if (__val('[data-n="find"]') !== 'maya') throw new Error('words lost'); document.activeElement.blur(); __key('Escape'); return __until(() => !__S.notes.find && !!document.querySelector('.nt-row'), 1000).catch(() => { throw new Error('Esc left the search open'); }); })`,
    undefined,
    0,
  ],
  // the quit while a save of the note fails on its way, newer text typed: saved from the folder's text as it is, never
  // an (other copy) of dude's own older text (the quit's save runs at a folder switch here)
  [
    'notes view quit flying fail',
    `const rw = __notes.write, rp = __notes.pick; let done = false; __notes.outside.put('Qff.md', 'qff.\\n'); return __until(() => document.querySelector('[data-note="Qff.md"]')).then((r) => { r.click(); __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')); }).then(() => { __notes.write = async () => { await new Promise((ok) => setTimeout(ok, 600)); done = true; throw new Error('ENOSPC'); }; __notes.pick = async () => null; __typeAt('.nt-body .cm-content', 'QF1'); __key('Escape'); __key('Enter'); __typeAt('.nt-body .cm-content', 'QF2'); return __cmd('Pick Notes Folder'); }).then(() => __notes.open()).then((f) => { const t = f.files.find((x) => x.path === 'Qff.md')?.text, copies = f.files.filter((x) => x.path.startsWith('Qff (')).map((x) => x.path); if (t !== 'qff.\\nQF1QF2' || copies.length) throw new Error('saved ' + JSON.stringify(t) + ', copies ' + copies); return __until(() => done, 2000); }).finally(() => { __notes.write = rw; __notes.pick = rp; __click('[data-note="people/Maya.md"]'); })`,
    undefined,
    0,
  ],
  // Z of a rename puts the links back in the open note even when its box is gone a moment (C asks a title over it)
  [
    'notes view undo relinks open note',
    `__notes.outside.put('Rl A.md', 'see [[Rl B]].\\n'); __notes.outside.put('Rl B.md', 'b.\\n'); return __until(() => document.querySelector('[data-note="Rl B.md"]')).then((r) => { r.click(); __key('F2'); return __until(() => document.activeElement?.dataset.n === 'ask'); }).then(() => { __type('[data-n="ask"]', 'Rl C'); __key('Enter'); return __until(() => __S.notes.open === 'Rl C.md' && __S.notes.files['Rl A.md'] === 'see [[Rl C]].\\n' && __toast().startsWith('renamed. 1 note relinked.')); }).then(() => { __click('[data-note="Rl A.md"]'); return __until(() => __S.notes.open === 'Rl A.md' && __val('.nt-body .cm-content') === 'see [[Rl C]].\\n'); }).then(() => { __key('z'); __key('c'); return __until(() => 'Rl B.md' in __S.notes.files && __toast() === 'undone.'); }).then(() => { __key('Escape'); return __until(() => __val('.nt-body .cm-content') === 'see [[Rl B]].\\n' && __S.notes.files['Rl A.md'] === 'see [[Rl B]].\\n', 2000).catch(() => { throw new Error('box ' + JSON.stringify(__val('.nt-body .cm-content')) + ', saved ' + JSON.stringify(__S.notes.files['Rl A.md'])); }); }).then(() => __click('[data-note="people/Maya.md"]'))`,
    undefined,
    0,
  ],
  // titles in one order everywhere: the list, linked from, Mod O and the [[ suggestions (numbers as numbers, any case)
  [
    'notes view one order',
    `const want = 'Ord 2,ord 3,Ord 10'; for (const p of ['Ord 10', 'ord 3', 'Ord 2']) __notes.outside.put('ord/' + p + '.md', 'to [[Ord Target]].\\n'); __notes.outside.put('Ord Target.md', 'x.\\n'); return __until(() => document.querySelector('[data-note="ord/Ord 10.md"]') && document.querySelector('[data-note="Ord Target.md"]')).then(() => { const list = [...document.querySelectorAll('.nt-row')].map((r) => r.textContent).filter((t) => /^ord \\d/i.test(t)).join(); if (list !== want) throw new Error('list ' + list); __click('[data-note="Ord Target.md"]'); return __until(() => document.querySelector('.nt-back')); }).then(() => { const from = [...document.querySelectorAll('.nt-back')].map((b) => b.textContent).join(); if (from !== want) throw new Error('linked from ' + from); __key('o', { ctrlKey: true }); return __until(() => document.querySelector('.cmd input')); }).then(() => { __type('.cmd input', 'ord '); return __until(() => document.querySelectorAll('.cmd li').length >= 3); }).then(() => { const rows = [...document.querySelectorAll('.cmd li .t')].map((t) => t.textContent).filter((t) => /^ord \\d/i.test(t)).join(); __key('Escape'); if (rows !== want) throw new Error('Mod O ' + rows); __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')); }).then(() => { __typeAt('.nt-body .cm-content', '[[Ord '); return __until(() => __S.sugg?.items.length >= 3); }).then(() => { const s = __S.sugg.items.map((i) => i.label).filter((t) => /^ord \\d/i.test(t)).join(); __key('Escape'); __key('Escape'); if (s !== want) throw new Error('[[ ' + s); }).finally(() => __click('[data-note="people/Maya.md"]'))`,
    undefined,
    0,
  ],
  // another app's text in the open note lets go of the link Tab picked: Enter then never follows another link
  [
    'notes view outside drops pick',
    `__notes.outside.put('Pk.md', 'go [[Welcome]] or [[Later]].\\n'); return __until(() => document.querySelector('[data-note="Pk.md"]')).then((r) => { r.click(); return __until(() => __S.notes.open === 'Pk.md'); }).then(() => { __key('Tab'); __key('Tab'); return __until(() => document.querySelector('.nt-body .cm-wl-on')?.textContent === '[[Later]]'); }).then(() => { __notes.outside.put('Pk.md', 'go [[Later]].\\n'); return __until(() => __val('.nt-body .cm-content') === 'go [[Later]].\\n'); }).then(() => { if (__S.notes.pick !== -1 || document.querySelector('.nt-body .cm-wl-on')) throw new Error('pick ' + __S.notes.pick + ' kept: ' + document.querySelector('.nt-body .cm-wl-on')?.textContent); __click('[data-note="people/Maya.md"]'); })`,
    undefined,
    0,
  ],
  // the quit with a save on its way and newer text typed: saved from the text that save leaves (the last steps here)
  [
    'notes view quit flying',
    `const real = __notes.write, rs = __notes.saveNow; __notes.write = async (...a) => { const r = await real(...a); await new Promise((ok) => setTimeout(ok, 3000)); return r; }; __notes.saveNow = (...a) => { localStorage.setItem('smoke:quit2', JSON.stringify(a)); return rs(...a); }; __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')).then(() => { __typeAt('.nt-body .cm-content', 'Q1'); __key('Escape'); __key('Enter'); __typeAt('.nt-body .cm-content', 'Q2'); })`,
    undefined,
    0,
  ],
  ['notes view quit flying reload', 'location.reload()', undefined, 300],
  [
    'notes view quit flying saved',
    `const a = JSON.parse(localStorage.getItem('smoke:quit2')); if (a?.[0] !== 'people/Maya.md' || !a[1].includes('Q1Q2') || !a[2]?.includes('Q1') || a[2].includes('Q2')) throw new Error('saveNow: ' + JSON.stringify(a))`,
    undefined,
    0,
  ],
  // Settings → ai's effort: a dropdown as the model's, kept for each provider. Letters, then Enter or Tab, pick it;
  // default sends none; a level the provider does not take (xhigh on OpenRouter) shows default and sends none; a model
  // that can't think gets none, and one whose provider answers too short says so. Last: they reload
  [
    'effort pick',
    `return ${DEMO_IN}.then(() => __until(() => document.querySelector('.row'))).then(() => { ${EFFORT_AI}; __key(',', { ctrlKey: true }); return __until(() => document.querySelector('[data-ai="claude"]')); }).then(() => { __click('[data-ai="claude"]'); return __until(() => __val('[data-a="aieffort"]') === 'default'); }).then(() => { const f = document.querySelector('[data-a="aieffort"]'); if (f.getAttribute('role') !== 'combobox' || f.getAttribute('aria-label') !== 'Effort' || f.getAttribute('aria-describedby') !== 'ai-effort-hint ai-effort-bad' || document.getElementById('ai-effort-hint')?.textContent !== 'effort: how hard model thinks. more costs more.' || f.title !== 'Pick Effort (Enter)' || f.getAttribute('spellcheck') !== 'false' || document.querySelector('[data-a="aimodel"]').getAttribute('spellcheck') !== 'false') throw new Error('field: ' + f.outerHTML); __focus('[data-a="aieffort"]'); return __until(() => __efRows() === 'default,low,medium,high,xhigh,max' && __efPicked() === 'default' && f.getAttribute('aria-expanded') === 'true'); }).then(() => { __type('[data-a="aieffort"]', 'x'); return __until(() => __efRows() === 'xhigh' && __efPicked() === 'xhigh'); }).then(() => { __key('Enter'); return __until(() => !document.querySelector('#sugg-aieffort') && __efSet().aiEfforts?.claude === 'xhigh' && __val('[data-a="aieffort"]') === 'xhigh'); }).then(() => { __type('[data-a="aieffort"]', 'ma'); return __until(() => __efPicked() === 'max'); }).then(() => { __key('Tab'); return __until(() => __efSet().aiEfforts?.claude === 'max' && __val('[data-a="aieffort"]') === 'max'); }).then(() => __efAsk()).then((r) => { if (r.effort !== 'max' || r.provider !== 'claude') throw new Error('asked ' + JSON.stringify(r)); __focus('[data-a="aieffort"]'); __type('[data-a="aieffort"]', 'd'); return __until(() => __efPicked() === 'default'); }).then(() => { __key('Enter'); return __until(() => __val('[data-a="aieffort"]') === 'default' && !__efSet().aiEfforts?.claude); }).then(() => __efAsk()).then((r) => { if ('effort' in r) throw new Error('default sent ' + r.effort); __focus('[data-a="aieffort"]'); __type('[data-a="aieffort"]', 'zz'); return __until(() => !document.querySelector('#sugg-aieffort')); }).then(() => { __key('Enter'); return __until(() => __val('[data-a="aieffort"]') === 'default' && document.activeElement?.dataset.a === 'aieffort'); }).then(() => { __key('Escape'); __type('[data-a="aieffort"]', 'x'); return __until(() => __efPicked() === 'xhigh'); }).then(() => { __key('Enter'); return __until(() => __efSet().aiEfforts?.claude === 'xhigh'); }).then(() => { const f = document.querySelector('[data-a="aieffort"]'); let sc = f.parentElement; while (sc && !(sc.scrollHeight > sc.clientHeight && /auto|scroll/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement; sc.scrollTop += f.getBoundingClientRect().bottom - (innerHeight - 20); if (f.getBoundingClientRect().bottom < innerHeight - 30) throw new Error('field not low: ' + f.getBoundingClientRect().bottom + ' of ' + innerHeight); __key('ArrowDown'); return __until(() => { const r = document.querySelector('#sugg-aieffort')?.getBoundingClientRect(); return __efRows().split(',').length === 6 && __efPicked() === 'xhigh' && r.top >= 0 && r.bottom <= innerHeight + 1; }); }).then(() => { __key('Escape'); return __until(() => !document.querySelector('#sugg-aieffort') && __val('[data-a="aieffort"]') === 'xhigh'); }).then(() => { const s = __efSet(); s.aiModels = { ...s.aiModels, openrouter: 'x/think' }; s.aiEfforts = { ...s.aiEfforts, openrouter: 'xhigh' }; localStorage.setItem('dude:settings', JSON.stringify(s)); })`,
    undefined,
    0,
  ],
  ['effort reload', 'location.reload()', undefined, 0],
  [
    'effort kept',
    `return ${DEMO_IN}.then(() => __until(() => document.querySelector('.row'))).then(() => { ${EFFORT_AI}; __key(',', { ctrlKey: true }); return __until(() => __val('[data-a="aieffort"]') === 'xhigh'); }).then(() => { if (__efSet().aiProvider !== 'claude') throw new Error('provider ' + __efSet().aiProvider); return __efAsk(); }).then((r) => { if (r.effort !== 'xhigh') throw new Error('asked ' + JSON.stringify(r)); })`,
    undefined,
    0,
  ],
  [
    'effort switch',
    `const NT = 'model no think. effort not sent.', pickModel = (id) => { __focus('[data-a="aimodel"]'); __type('[data-a="aimodel"]', id); return __until(() => document.querySelector('#sugg-aimodel .sg[aria-selected="true"]')).then(() => __key('Enter')); }; __click('[data-ai="openrouter"]'); return __until(() => __val('[data-a="aieffort"]') === 'default' && __val('[data-a="aimodel"]') === 'x/think' && document.querySelector('[data-a="ai-test"]')).then(() => { if (__efBad() !== null) throw new Error('hint at default: ' + __efBad()); if (__efSet().aiEfforts?.openrouter !== 'xhigh' || __efSet().aiEfforts?.claude !== 'xhigh') throw new Error('stored ' + JSON.stringify(__efSet().aiEfforts)); return __efAsk(); }).then((r) => { if (r.provider !== 'openrouter' || 'effort' in r) throw new Error('asked ' + JSON.stringify(r)); return pickModel('x/plain'); }).then(() => __until(() => __val('[data-a="aimodel"]') === 'x/plain')).then(() => { if (__efBad() !== null) throw new Error('no think at default: ' + __efBad()); return __efAsk(); }).then((r) => { if ('effort' in r) throw new Error('asked ' + JSON.stringify(r)); __focus('[data-a="aieffort"]'); return __until(() => __efRows() === 'default,low,medium,high' && __efPicked() === 'default'); }).then(() => { __type('[data-a="aieffort"]', 'h'); return __until(() => __efPicked() === 'high'); }).then(() => { __key('Enter'); return __until(() => __efSet().aiEfforts?.openrouter === 'high' && __val('[data-a="aieffort"]') === 'high' && __efBad() === NT); }).then(() => { const b = document.getElementById('ai-effort-bad'); if (b.getAttribute('role') !== 'status' || !document.querySelector('[data-a="aieffort"]').getAttribute('aria-describedby').split(' ').includes(b.id)) throw new Error('not told: ' + b.outerHTML); return __efAsk(); }).then((r) => { if ('effort' in r) throw new Error('no think, sent ' + r.effort); return pickModel('x/think'); }).then(() => __until(() => __val('[data-a="aimodel"]') === 'x/think' && __efBad() === 'model too short for high. pick lower.')).then(() => __efAsk()).then((r) => { if (r.effort !== 'high') throw new Error('asked ' + JSON.stringify(r)); __focus('[data-a="aieffort"]'); __type('[data-a="aieffort"]', 'm'); return __until(() => __efPicked() === 'medium'); }).then(() => { __key('Enter'); return __until(() => __efSet().aiEfforts?.openrouter === 'medium' && __efBad() === null); }).then(() => __efAsk()).then((r) => { if (r.effort !== 'medium') throw new Error('asked ' + JSON.stringify(r)); return pickModel('x/plain'); }).then(() => __until(() => __val('[data-a="aimodel"]') === 'x/plain' && __efBad() === NT)).then(() => { __click('[data-ai="claude"]'); return __until(() => __val('[data-a="aieffort"]') === 'xhigh' && __efBad() === null); }).then(() => { __click('[data-ai="off"]'); return __until(() => !document.querySelector('[data-a="aieffort"]')); }).then(() => { for (const k of ['aiSetup', 'aiModels', 'ai', 'aiStop']) delete __B[k]; localStorage.setItem('dude:settings', JSON.stringify({ ...__efSet(), aiProvider: 'openrouter' })); })`,
    undefined,
    0,
  ],
  ['effort reload 2', 'location.reload()', undefined, 0],
  // an ai: command before settings opened (no model list yet) sends no effort to a model kept as one that can't think
  [
    'effort cold',
    `return ${DEMO_IN}.then(() => __until(() => document.querySelector('.row'))).then(() => { ${EFFORT_AI}; __press('ai-test'); return __until(() => __ef.some((c) => c[0] === 'ai')); }).then(() => { const r = __ef.find((c) => c[0] === 'ai')[1]; if (r.model !== 'x/plain' || 'effort' in r || __ef.some((c) => c[0] === 'aiModels')) throw new Error('cold: ' + JSON.stringify(__ef)); __key(',', { ctrlKey: true }); return __until(() => __val('[data-a="aieffort"]') === 'medium' && __efBad() === 'model no think. effort not sent.'); }).then(() => { __click('[data-ai="off"]'); return __until(() => !document.querySelector('[data-a="aieffort"]')); }).then(() => { for (const k of ['aiSetup', 'aiModels', 'ai', 'aiStop']) delete __B[k]; })`,
    undefined,
    0,
  ],
  // ---------- chapter: ai plans
  START('ai plans', true),
  // ai: what an ai: command sends is what the window shows (spec "What the LLM sees"): the list's rows in the window
  // (not one scrolled out of the list's box, above or below), the open thread with its files, the shown week, the
  // board's columns. A read gets a collapsed message's text and a file's text
  [
    'ai context list',
    `document.activeElement?.blur(); __key('Escape'); __key('1'); return __until(() => __S.screen === 'list' && document.querySelectorAll('.row').length, 2000).then(() => { const l = document.querySelector('.list'), rows = [...document.querySelectorAll('.row')], subj = (r) => r.querySelector('.subj').textContent; const meets = (r) => { const b = l.getBoundingClientRect(), x = r.getBoundingClientRect(); return x.bottom > Math.max(0, b.top) && x.top < Math.min(innerHeight, b.bottom); }; const check = (out) => { const c = __aiContext(), on = rows.filter(meets); if (c.view !== on.length + ' rows' || c.ids.length !== on.length || !c.ids.every((i) => /^c\\d+$/.test(i))) throw new Error('view ' + c.view + ', ids ' + c.ids + ', rows on screen ' + on.length); const gone = rows.find((r) => out(r.getBoundingClientRect()) && !on.some((o) => subj(o) === subj(r))); if (!gone) throw new Error('no row out of the window, ' + rows.length + ' rows'); if (c.text.includes(subj(gone))) throw new Error('sent a row out of the window: ' + subj(gone)); return c; }; l.style.maxHeight = '200px'; l.scrollTop = 0; const c = check((x) => x.top >= l.getBoundingClientRect().bottom); for (const id of ['compose', 'create-event']) if (!c.offers.includes(id)) throw new Error('not offered ' + id); if (c.offers.includes('change-text')) throw new Error('offered change-text'); if (!/^now: \\d{4}-\\d\\d-\\d\\d [a-z]{3} \\d\\d:\\d\\d, zone \\S+\\nme: /.test(c.text)) throw new Error('head ' + c.text.slice(0, 120)); l.scrollTop = l.scrollHeight; check((x) => x.bottom <= l.getBoundingClientRect().top); l.scrollTop = 0; l.style.maxHeight = ''; })`,
    undefined,
    0,
  ],
  [
    'ai context thread',
    `[...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Poster layout')).click(); return __until(() => __S.screen === 'thread' && __S.msgs.length >= 3 && document.querySelector('.msg'), 2000).then(() => { const c = __aiContext(); if (c.view !== 'this thread' || !c.ids.includes('c1') || !c.ids.some((i) => /^m\\d+$/.test(i)) || !c.ids.includes('a1') || !c.text.includes('poster-final.pdf')) throw new Error(c.view + ': ' + c.ids); const shown = __S.msgs.filter((m, i) => __S.expanded.has(i)).map((m) => m.text).join('\\n'), i = __S.msgs.findIndex((m, i) => !m.draft && !__S.expanded.has(i) && !shown.includes(m.text)); if (i < 0) throw new Error('no collapsed message'); if (c.text.includes(__S.msgs[i].text)) throw new Error('sent a collapsed message'); for (const id of ['reply', 'trash', 'create-todo']) if (!c.offers.includes(id)) throw new Error('not offered ' + id); const q = __S.msgs.findIndex((m, i) => __S.expanded.has(i) && !__S.quotes.has(i) && m.text.includes(' wrote:')); if (q < 0) throw new Error('no folded quote'); if (c.text.includes(__S.msgs[q].text.slice(__S.msgs[q].text.indexOf('On ')))) throw new Error('sent a folded quote'); if (!c.text.includes('Final PDF attached.')) throw new Error('open message not sent'); const m = 'm' + (i + 1), was = __B.attachmentData; __B.attachmentData = async () => ({ name: 'poster.txt', type: 'text/plain', data: btoa('poster words') }); return Promise.all([c.read(m), c.read('a1'), c.read('m' + (q + 1))]).finally(() => { __B.attachmentData = was; }).then(([t, a, f]) => { if (t !== __S.msgs[i].text || a !== 'poster words' || f !== __S.msgs[q].text) throw new Error('read ' + JSON.stringify([t, a, f])); return c.read('a1'); }).then((a) => { if (a !== 'no text in it.') throw new Error('demo pdf read ' + a); }); })`,
    undefined,
    0,
  ],
  // today + 7 is in the next week whatever day the week starts on and whatever day today is
  [
    'ai context calendar',
    `return Promise.resolve(__run('create-event', { title: 'Ai next week', start: __day(7) })).then(() => { __key('2'); return __until(() => __S.screen === 'calendar' && document.querySelector('.wk'), 2000); }).then(() => { __press('today'); __press('next-week'); return __until(() => [...__S.cal.days.values()].some((d) => (d.list || []).some((x) => x.title === 'Ai next week')), 2000).catch(() => { throw new Error('next week not loaded'); }); }).then(() => { __press('today'); return __until(() => !document.querySelector('.wk [data-ev]') || ![...document.querySelectorAll('.wk [data-ev]')].some((e) => e.textContent.includes('Ai next week'))); }).then(() => { const c = __aiContext(), drawn = [...new Set([...document.querySelectorAll('.wk [data-ev]')].map((e) => e.dataset.ev))]; if (c.view !== 'this week' || !c.ids.length || !c.ids.every((i) => /^e\\d+$/.test(i)) || c.ids.length !== drawn.length) throw new Error(c.view + ': ' + c.ids + ', drawn ' + drawn.length); const t = [...document.querySelectorAll('.wk [data-ev]')].map((e) => e.querySelector('b')?.textContent ?? e.title).find((x) => !c.text.includes(x)); if (t !== undefined) throw new Error('not sent: ' + t); if (c.text.includes('Ai next week')) throw new Error('sent next week'); })`,
    undefined,
    0,
  ],
  [
    'ai context board',
    `return Promise.resolve(__run('create-todo', { title: 'Ai board todo', notes: 'ai todo notes' })).then(() => { __key('3'); __press('today'); return __until(() => __S.screen === 'board'); }).then(() => { document.querySelector('.tb-filter.on')?.click(); return __until(() => [...document.querySelectorAll('.tb-card .t')].some((t) => t.textContent === 'Ai board todo'), 2000); }).then(() => { [...document.querySelectorAll('.tb-card .t')].find((t) => t.textContent === 'Ai board todo').scrollIntoView({ block: 'nearest' }); const c = __aiContext(), t = c.ids.find((i) => /^t\\d+$/.test(i)); if (c.view !== 'the board' || !t) throw new Error(c.view + ': ' + c.ids); const missing = [...document.querySelectorAll('.tb-col')].filter((col) => { const r = col.getBoundingClientRect(); return r.right > 0 && r.left < innerWidth; }).flatMap((col) => { const b = col.querySelector('.tb-stack').getBoundingClientRect(); return [...col.querySelectorAll('.tb-card:not(.draft) .t')].filter((x) => { const r = x.getBoundingClientRect(); return r.bottom > b.top && r.top < b.bottom; }).map((x) => x.textContent); }).filter((x) => !c.text.includes(x)); if (missing.length || !c.text.includes('Ai board todo')) throw new Error('not sent: ' + missing); if (c.text.includes('ai todo notes')) throw new Error('sent notes up front'); const k = 't' + (c.text.split('\\n').filter((l) => /^t\\d+  /.test(l)).findIndex((l) => l.includes('Ai board todo')) + 1); return c.read(k).then((r) => { if (!r.includes('ai todo notes')) throw new Error('read ' + r); }); })`,
    undefined,
    0,
  ],
  // a column's cards scrolled out of its stack are not sent either
  [
    'ai context board column',
    `return Promise.all(['Ai col a', 'Ai col b', 'Ai col c'].map((title) => __run('create-todo', { title }))).then(() => __until(() => [...document.querySelectorAll('.tb-col.today .tb-card .t')].filter((t) => t.textContent.startsWith('Ai col')).length === 3, 2000)).then(() => { const st = document.querySelector('.tb-col.today .tb-stack'); st.style.maxHeight = '70px'; st.scrollTop = 0; try { const b = st.getBoundingClientRect(), out = [...st.querySelectorAll('.tb-card .t')].find((t) => t.getBoundingClientRect().top >= b.bottom), c = __aiContext(); if (!out) throw new Error('no card out of the column'); if (c.text.includes(out.textContent)) throw new Error('sent a card scrolled out: ' + out.textContent); const top = [...st.querySelectorAll('.tb-card .t, .tb-ev b')].find((t) => t.getBoundingClientRect().bottom > b.top); if (!top || !c.text.includes(top.textContent)) throw new Error('not sent: ' + top?.textContent); } finally { st.style.maxHeight = ''; } })`,
    undefined,
    0,
  ],
  // Sent's rows say who they went to, as the row shows
  [
    'ai context sent',
    `__key('1'); __key('g'); __key('t'); return __until(() => __S.screen === 'list' && __S.view === 'sent' && !__S.loading && document.querySelector('.row'), 2000).then(() => { const c = __aiContext(), l = c.text.split('\\n').find((x) => /^c\\d+  /.test(x)); if (!l || !l.includes('  to: ')) throw new Error('row ' + l); __key('g'); __key('i'); })`,
    undefined,
    0,
  ],
  // a message read is cut as a file is: its quoted history can be long
  [
    'ai context long message',
    `const was = __B.thread; __B.thread = async (...a) => (await was(...a)).map((m, i) => (i ? m : { ...m, text: 'long ' + 'w'.repeat(30000) })); const row = () => [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Lunch on Friday')); return __until(() => __S.screen === 'list' && __S.view === 'inbox' && !__S.loading && row(), 2000).then(() => { row().click(); return __until(() => __S.screen === 'thread' && __S.msgs[0]?.text.startsWith('long '), 2000); }).finally(() => { __B.thread = was; }).then(() => __aiContext().read('m1')).then((r) => { if (r.length > 20010 || !r.endsWith('[cut]')) throw new Error('read ' + r.length); document.activeElement?.blur(); __key('Escape'); __key('1'); return __until(() => __S.screen === 'list' && __S.view === 'inbox' && !__S.loading && !!document.querySelector('.row'), 2000); })`,
    undefined,
    0,
  ],
  // the ai: commands: hidden with no provider; a plan shows, is accepted, revised or rejected, and runs step by step.
  // __B.ai is a stub: each run takes the next of __aiReplies
  [
    'ai hidden off',
    `return __until(() => __S.screen === 'list' && __S.view === 'inbox' && !__S.loading && document.querySelector('.row'), 2000).then(() => { window.__aiOn = (on) => { const s = JSON.parse(localStorage.getItem('dude:settings') || '{}'); if (on) s.aiProvider = 'claude'; else delete s.aiProvider; localStorage.setItem('dude:settings', JSON.stringify(s)); }; __aiOn(false); window.__ai = []; window.__aiReplies = []; window.__aiPlan = (steps, answer = '') => ({ read: [], answer, steps: steps.map(([command, inputs]) => ({ command, inputs: JSON.stringify(inputs), note: '' })) }); window.__aiStub = () => { __B.ai = async (req) => (__ai.push(req), { json: __aiReplies.shift(), usage: { input: 1, output: 1, cost: null, ms: 1 } }); __B.aiStop = async () => { __ai.push('stop'); }; }; __aiStub(); window.__aiThread = (c) => { const el = document.querySelectorAll('.row[data-i]')[Number(c.slice(1)) - 1], s = el.querySelector('.subj').textContent, l = __S.threads.filter((t) => t.subject === s); if (l.length !== 1) throw new Error(c + ' not one mail: ' + s); return l[0].id; }; window.__aiT = (id) => __S.threads.find((t) => t.id === id); window.__aiStart = (q) => { __press('ai-ask'); return __until(() => document.activeElement?.matches('.ai input[placeholder="ask what?"]')).then(() => { __type('.ai input', q); __key('Enter'); }); }; window.__aiText = (c) => document.querySelector('.ai .' + c)?.textContent ?? null; __key('k', { ctrlKey: true }); return __until(() => document.querySelector('.cmd input')); }).then(() => { __type('.cmd input', 'ai:'); return __until(() => __S.overlay?.q === 'ai:'); }).then(() => { if ([...document.querySelectorAll('.cmd li .t')].some((t) => t.textContent.startsWith('ai: '))) throw new Error('ai row with ai off'); __key('Escape'); __aiOn(true); })`,
    undefined,
    0,
  ],
  // the ready ai: commands: each shows only where it makes sense, and asks the provider with its own short prompt
  [
    'ai where',
    `window.__aiRows = () => { __key('k', { ctrlKey: true }); return __until(() => document.querySelector('.cmd input')).then(() => { __type('.cmd input', 'ai:'); return __until(() => __S.overlay?.q === 'ai:'); }).then(() => { const t = [...document.querySelectorAll('.cmd li .t')].map((x) => x.textContent).filter((x) => x.startsWith('ai: ')).sort().join(); __key('Escape'); return t; }); }; return __until(() => __S.screen === 'list' && !__S.overlay && document.querySelector('.row'), 2000).then(() => __aiRows()).then((t) => { if (t !== 'ai: Ask') throw new Error('inbox: ' + t); [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Poster layout')).click(); return __until(() => __S.screen === 'thread' && !!document.querySelector('.msg'), 2000); }).then(() => __aiRows()).then((t) => { if (t !== 'ai: Ask,ai: Draft Reply,ai: Event From Mail,ai: Summarize,ai: Todo From Mail') throw new Error('thread: ' + t); return __run('reply', { text: 'teh plan' }); }).then(() => __until(() => document.querySelector('[data-c="text"]'))).then(() => __aiRows()).then((t) => { if (!t.includes('ai: Fix Typos')) throw new Error('writing: ' + t); })`,
    undefined,
    0,
  ],
  [
    'ai fix typos',
    `__ai.length = 0; __aiReplies.push(__aiPlan([['change-text', { text: 'the plan' }]])); return __cmd('ai: Fix Typos').then(() => __until(() => document.querySelectorAll('.ai li').length === 1)).then(() => { const s = document.querySelector('.ai li .s').textContent; if (!s.includes('teh → the')) throw new Error('step ' + s); if (!/typos/i.test(__ai[0].turns[0].text)) throw new Error('asked ' + __ai[0].turns[0].text); if (/\\nsend(-later|-and-mark-done)? \\(/.test(__ai[0].system)) throw new Error('send offered to Fix Typos'); __key('Enter'); return __until(() => !document.querySelector('.ai') && __val('[data-c="text"]').startsWith('the plan')); })`,
    undefined,
    0,
  ],
  // with a draft open: send is offered only when the typed line says send, Draft Reply's too; and a Change Text step
  // after another step, whose base is not known, shows all its text
  [
    'ai send only when said',
    `const sends = (r) => /\\nsend(-later|-and-mark-done)? \\(/.test(r.system); __ai.length = 0; __aiReplies.push({ read: [], answer: 'ok.', steps: [] }); return __cmd('ai: Draft Reply').then(() => __until(() => document.activeElement?.matches('.ai input[placeholder="reply says what?"]'))).then(() => { __type('.ai input', 'yes, tuesday'); __key('Enter'); return __until(() => __aiText('ai-a') === 'ok.'); }).then(() => { if (!__S.composer || sends(__ai[0])) throw new Error('send offered to Draft Reply, no send typed'); __key('Escape'); return __until(() => !document.querySelector('.ai')); }).then(() => { __ai.length = 0; __aiReplies.push(__aiPlan([['reply', { text: 'yes.' }], ['change-text', { text: 'the plan, and a line never shown' }], ['send', {}]])); return __aiStart('fix it and send it'); }).then(() => __until(() => document.querySelectorAll('.ai li').length === 3)).then(() => { if (!sends(__ai[0])) throw new Error('send not offered'); const s = document.querySelectorAll('.ai li .s')[1].textContent; if (s !== 'Change Text · "the plan, and a line never shown"') throw new Error('step 2 ' + s); __key('Escape'); return __until(() => !document.querySelector('.ai')); })`,
    undefined,
    0,
  ],
  // a long plan: PageDown and PageUp scroll it from the field, and a reply's line breaks show
  [
    'ai plan scrolls',
    `__ai.length = 0; __aiReplies.push(__aiPlan([['reply', { text: 'first para.\\n\\n' + 'a long line of the reply. '.repeat(400) }]])); const ol = () => document.getElementById('ai-steps'); return __aiStart('reply long').then(() => __until(() => document.querySelector('.ai li'))).then(() => { const s = document.querySelector('.ai li .s'); if (getComputedStyle(s).whiteSpace !== 'pre-wrap') throw new Error('white-space ' + getComputedStyle(s).whiteSpace); if (ol().scrollHeight <= ol().clientHeight) throw new Error('plan not long'); __key('PageDown'); return __until(() => ol().scrollTop > 0); }).then(() => { if (!document.activeElement?.matches('.ai input')) throw new Error('focus ' + document.activeElement?.outerHTML); __key('PageUp'); return __until(() => ol().scrollTop === 0); }).then(() => { __key('Escape'); return __until(() => !document.querySelector('.ai')); })`,
    undefined,
    0,
  ],
  [
    'ai event from mail',
    `__ai.length = 0; __aiReplies.push({ read: ['a1'], answer: '', steps: [] }, __aiPlan([['create-event', { title: 'Poster', start: __day(2) + 'T10:00' }]])); return __cmd('ai: Event From Mail').then(() => __until(() => document.querySelectorAll('.ai li').length === 1)).then(() => { const t = __ai[1]?.turns.at(-1).text; if (!t?.includes('[a1]\\nno text in it.')) throw new Error('read ' + t); if (!/event/i.test(__ai[0].turns[0].text)) throw new Error('asked ' + __ai[0].turns[0].text); __key('Enter'); return __until(() => __toast() === 'event in calendar.', 2000); })`,
    undefined,
    0,
  ],
  // with no send said, an event with guests is not made: its form opens filled, and only the user's save sends invites.
  // A step that would mail someone its plan did not show stops
  [
    'ai event guests no send',
    `const mk = __B.calCreate, inv = __B.invite, sent = []; __B.calCreate = async (ev) => (sent.push(ev), mk(ev)); __B.invite = inv && (async (ev) => (sent.push(ev), inv(ev))); __ai.length = 0; __aiReplies.push(__aiPlan([['create-event', { title: 'Poster review', start: __day(2) + 'T10:00', end: __day(2) + 'T11:00', guests: ['ann@x.fi', 'bob@y.fi'], notes: 'bring the pdf' }]])); return __cmd('ai: Event From Mail').then(() => __until(() => document.querySelectorAll('.ai li').length === 1)).then(() => { const t = document.querySelector('.ai li .s').textContent; if (!t.endsWith(' · opens form filled. no invites till you save.') || document.querySelector('.ai li.marked')) throw new Error('step ' + t); if (!__ai[0].system.includes('did not say send') || /\\n(send|rsvp)[-a-z]* \\(/.test(__ai[0].system)) throw new Error('offered a send'); __key('Enter'); return __until(() => !document.querySelector('.ai') && __S.eventForm?.kind === 'new' && __toast() === 'event ready. check it. Ctrl+Enter saves, sends invites.', 2000); }).then(() => { const f = __S.eventForm; if (f.title !== 'Poster review' || f.guests !== 'ann@x.fi, bob@y.fi' || f.notes !== 'bring the pdf' || !/10\\.00-11\\.00$/.test(f.when) || __val('[data-e="title"]') !== 'Poster review') throw new Error('form ' + JSON.stringify(f)); return __until(() => document.activeElement?.dataset.e === 'title', 1000).catch(() => { throw new Error('focus ' + document.activeElement?.outerHTML.slice(0, 120)); }).then(() => new Promise((r) => setTimeout(r, 200))); }).then(() => { __B.calCreate = mk; __B.invite = inv; if (sent.length) throw new Error('sent ' + JSON.stringify(sent)); __key('Escape'); return __until(() => !__S.eventForm); }).then(() => { let e = ''; try { __run('create-event', { title: 'Not shown', start: __day(3) + 'T10:00', guests: ['ann@x.fi', 'eve@z.fi'] }, true, ['ann@x.fi']); } catch (x) { e = x.message; } if (e !== 'would mail eve@z.fi, not in plan. stopped.') throw new Error('unshown guest: ' + e); })`,
    undefined,
    0,
  ],
  // with no send said only one step a plan opens a form: a second would take the first's place
  [
    'ai two forms no send',
    `__ai.length = 0; const p = __aiPlan([['create-event', { title: 'Form one', start: __day(2) + 'T10:00', guests: ['ann@x.fi'] }], ['create-event', { title: 'Form two', start: __day(2) + 'T12:00', guests: ['bob@y.fi'] }]]); __aiReplies.push(p, p); return __cmd('ai: Event From Mail').then(() => __until(() => __aiText('ai-msg') === 'ai: no plan. step 2: one event form at a time. say "ok, send it", or ask again.')).then(() => { if (!__ai[1].turns.at(-1).text.includes('one form a plan') || __S.eventForm) throw new Error('told ' + __ai[1].turns.at(-1).text); __key('Escape'); return __until(() => !document.querySelector('.ai')); })`,
    undefined,
    0,
  ],
  // a send after Instant Intro names the intro's people: the last mail's reply all, its sender in Bcc
  [
    'ai intro send',
    `__ai.length = 0; __aiReplies.push(__aiPlan([['instant-intro', { target: 'c1' }], ['send', {}]])); return __aiStart('intro them and send it').then(() => __until(() => document.querySelectorAll('.ai li').length === 2)).then(() => { const t = document.querySelectorAll('.ai li .s')[1].textContent, m = __S.msgs.filter((x) => !x.draft).at(-1); if (!/^Send · sends mail to [^ ,]+@[^ ,]+(, [^ ,]+@[^ ,]+)*\\.$/.test(t) || !t.includes(m.from.address)) throw new Error('step ' + t); __key('Escape'); return __until(() => !document.querySelector('.ai')); })`,
    undefined,
    0,
  ],
  // a file's read: the worker's start is not in its 3 s (ready at 2.5 s, text 1 s later: kept), and a read that takes
  // over 3 s is killed with no text. A stand-in Worker, for the time only
  [
    'ai file worker',
    `const Real = window.Worker, t = (q, slow) => { window.Worker = class { constructor() { this.up = Date.now() + (slow ? 0 : 2500); setTimeout(() => this.onmessage?.({ data: 'ready' }), this.up - Date.now()); } postMessage() { /* as a real one: what came before its start is read after it */ if (!slow) setTimeout(() => this.onmessage?.({ data: 'from worker' }), Math.max(0, this.up - Date.now()) + 1000); } terminate() {} }; __ai.length = 0; __aiReplies.push({ read: ['a1'], answer: '', steps: [] }, __aiPlan([], 'ok.')); const t0 = Date.now(); return __aiStart(q).then(() => __until(() => __aiText('ai-a') === 'ok.', 6000)).then(() => { __key('Escape'); return __until(() => !document.querySelector('.ai')).then(() => ({ read: __ai[1]?.turns.at(-1).text, ms: Date.now() - t0 })); }); }; return t('read a1', false).then((r) => { if (!r.read?.includes('[a1]\\nfrom worker')) throw new Error('slow start: ' + r.read); return t('read a1 again', true); }).then((r) => { if (!r.read?.includes('[a1]\\nno text in it.') || r.ms < 2900) throw new Error('not killed: ' + r.read + ' ' + r.ms); }).finally(() => { window.Worker = Real; })`,
    undefined,
    0,
  ],
  [
    'ai todo from mail',
    `__ai.length = 0; __aiReplies.push(__aiPlan([['create-todo', { title: 'Ai print poster', day: __day(1), mail: 'c1' }]])); return __cmd('ai: Todo From Mail').then(() => __until(() => document.querySelectorAll('.ai li').length === 1)).then(() => { if (!/todo/i.test(__ai[0].turns[0].text)) throw new Error('asked ' + __ai[0].turns[0].text); __key('Enter'); return __until(() => (JSON.parse(localStorage.getItem('dude:todos') || '[]')).some((t) => t.title === 'Ai print poster'), 2000); }).then(() => { const t = JSON.parse(localStorage.getItem('dude:todos')).find((t) => t.title === 'Ai print poster'); if (t.day !== __day(1) || t.mails.length !== 1 || !t.mails[0].subject.includes('Poster layout')) throw new Error('todo ' + JSON.stringify(t).slice(0, 300)); })`,
    undefined,
    0,
  ],
  [
    'ai summarize',
    `__ai.length = 0; __aiReplies.push({ read: [], answer: 'they want the poster.', steps: [] }); return __cmd('ai: Summarize').then(() => __until(() => __aiText('ai-a') === 'they want the poster.')).then(() => { if (document.querySelector('.ai li')) throw new Error('a step'); if (!__ai[0].turns.at(-1).text.startsWith('Summarize')) throw new Error('asked ' + __ai[0].turns.at(-1).text); __key('Escape'); return __until(() => !document.querySelector('.ai')); })`,
    undefined,
    0,
  ],
  // only with SMOKE_AI_REQUESTS=FILE: each ready command's first request on the demo's poster thread, written to FILE
  // for scripts/ai-rate.mjs (no step runs without it)
  ...(process.env.SMOKE_AI_REQUESTS
    ? [
        [
          'ai capture',
          `window.__aiReqs = []; __B.ai = () => new Promise(() => {}); const cap = async (id, line) => { __aiReqs.push(await __aiCapture(id, line)); }; return (async () => { await cap('ai-ask', 'what should I do today?'); await cap('ai-ask', 'thank omar for the final poster and send it'); await cap('ai-ask', "draft a thanks to omar for the poster, don't send it"); await cap('ai-summarize'); await cap('ai-event-from-mail'); await cap('ai-todo-from-mail'); await cap('ai-draft-reply', 'yes, tuesday works'); await cap('ai-draft-reply', 'yes, tuesday works. send it.'); await cap('ai-draft-reply', "yes, tuesday works. don't send it yet."); await cap('ai-draft-reply', "thanks! I'll send the printed copies on tuesday"); if (!__S.composer) { __press('reply'); await __until(() => document.querySelector('[data-c="text"]')); } __type('[data-c="text"]', 'teh poster is redy, see you tomorow.'); await __until(() => __val('[data-c="text"]').startsWith('teh poster')); await cap('ai-fix-typos'); __aiStub(); })()`,
          undefined,
          0,
        ] as [string, string, string?, number?],
      ]
    : []),
  // send only for Draft Reply, and only when the line says send; a reply step shows the reply already written that
  // its text goes above, since a send after sends both
  [
    'ai draft reply send',
    `const sends = (r) => /\\nsend \\(Send\\)/.test(r.system), again = __aiPlan([['reply', { text: 'x' }], ['send', {}]]); return Promise.resolve(__run('discard-draft')).then(() => __until(() => !__S.composer)).then(() => { __ai.length = 0; __aiReplies.push(again, again); return __cmd('ai: Draft Reply'); }).then(() => __until(() => document.activeElement?.matches('.ai input[placeholder="reply says what?"]'))).then(() => { __type('.ai input', 'yes, tuesday'); __key('Enter'); return __until(() => __aiText('ai-msg')?.startsWith('ai: no plan.')); }).then(() => { if (sends(__ai[0]) || !__aiText('ai-msg').includes('“send”')) throw new Error('send offered: ' + __aiText('ai-msg')); __key('Escape'); return __until(() => !document.querySelector('.ai')); }).then(() => { __ai.length = 0; __aiReplies.push({ read: [], answer: 'ok.', steps: [] }); return __aiStart('send it'); }).then(() => __until(() => __aiText('ai-a') === 'ok.')).then(() => { if (sends(__ai[0])) throw new Error('send offered to ai: Ask'); __key('Escape'); return __until(() => !document.querySelector('.ai')); }).then(() => __run('reply', { text: 'old words.' })).then(() => __until(() => __S.composer?.text.startsWith('old words.'))).then(() => { __ai.length = 0; __aiReplies.push(__aiPlan([['reply', { text: 'new words.' }], ['send', {}]])); return __cmd('ai: Draft Reply'); }).then(() => __until(() => document.activeElement?.matches('.ai input[placeholder="reply says what?"]'))).then(() => { __type('.ai input', 'ok, send it'); __key('Enter'); return __until(() => document.querySelectorAll('.ai li').length === 2); }).then(() => { const s = document.querySelector('.ai li .s').textContent; if (!s.startsWith('Reply · "new words." · above draft: "old words.')) throw new Error('step ' + s); if (!sends(__ai[0])) throw new Error('send not offered'); __key('Escape'); return __until(() => !document.querySelector('.ai')); })`,
    undefined,
    0,
  ],
  // no composer open: a reply step makes one, and send is offered for the step after it
  [
    'ai draft reply',
    `return Promise.resolve(__run('discard-draft')).then(() => __until(() => !__S.composer)).then(() => { __ai.length = 0; __aiReplies.push(__aiPlan([['reply', { text: window.__aiLong = 'yes, tuesday works. ' + 'the room is booked from nine, bring the poster and the stand, and tell jun the plan. '.repeat(3) }], ['send', {}]])); return __cmd('ai: Draft Reply'); }).then(() => __until(() => document.activeElement?.matches('.ai input[placeholder="reply says what?"][aria-label="reply says what?"]'))).then(() => { __type('.ai input', 'yes, tuesday. send it'); __key('Enter'); return __until(() => document.querySelectorAll('.ai li').length === 2); }).then(() => { if (!__aiText('ai-foot').startsWith('Ctrl+Enter accepts') || !/^Send · sends mail to [^ ]+@[^ ]+.$/.test(document.querySelector('.ai li.marked .s')?.textContent)) throw new Error('foot ' + __aiText('ai-foot') + ', send step ' + document.querySelector('.ai li.marked .s')?.textContent); const r = document.querySelector('.ai li .s').textContent; if (r !== 'Reply · "' + __aiLong + '"') throw new Error('reply step ' + r); if (!/\\nsend \\(Send\\)/.test(__ai[0].system)) throw new Error('send not offered'); if (!__ai[0].turns[0].text.endsWith('yes, tuesday. send it')) throw new Error('asked ' + __ai[0].turns[0].text); __key('Escape'); return __until(() => !document.querySelector('.ai')); }).then(() => { if (__S.composer) throw new Error('composer opened'); __ai.length = 0; document.activeElement?.blur(); __key('Escape'); __key('1'); return __until(() => __S.screen === 'list' && __S.view === 'inbox' && !__S.loading && !!document.querySelector('.row'), 2000); })`,
    undefined,
    0,
  ],
  [
    'ai ask answer',
    `__aiReplies.push({ read: [], answer: 'not much.', steps: [] }); return __cmd('ai: Ask').then(() => __until(() => document.activeElement?.matches('.ai input[placeholder="ask what?"]'))).then(() => { const d = document.querySelector('.ai'); if (d.getAttribute('role') !== 'dialog' || d.getAttribute('aria-label') !== 'ai: Ask' || __aiText('ai-foot') !== 'Enter asks · Esc closes') throw new Error('ask: ' + d.outerHTML); __type('.ai input', 'what is up?'); __key('Enter'); return __until(() => __aiText('ai-a') === 'not much.'); }).then(() => { const r = __ai[0]; if (!r.turns[0].text.endsWith('what is up?') || !r.system.includes('c1')) throw new Error('asked ' + JSON.stringify(r).slice(0, 300)); if (__aiText('ai-foot') !== 'Enter or Esc closes' || document.querySelector('.ai li')) throw new Error('foot ' + __aiText('ai-foot')); __key('Enter'); return __until(() => !document.querySelector('.ai')); })`,
    undefined,
    0,
  ],
  [
    'ai read',
    `__ai.length = 0; __aiReplies.push({ read: ['c1'], answer: '', steps: [] }, __aiPlan([], 'read it.')); return __aiStart('what is c1?').then(() => __until(() => __aiText('ai-a') === 'read it.')).then(() => { const t = __ai[1]?.turns.at(-1).text; if (!t?.startsWith('read:') || !t.includes('[c1]\\nnothing more. all of it is above.')) throw new Error('read ' + t); if (!/^sent: \\d+ rows, 1 mail$/.test(__aiText('ai-sent'))) throw new Error(__aiText('ai-sent')); __key('Escape'); return __until(() => !document.querySelector('.ai')); })`,
    undefined,
    0,
  ],
  [
    'ai plan accept',
    `__ai.length = 0; const a = __aiThread('c1'), b = __aiThread('c2'); return Promise.resolve(__run('star', { target: a, starred: false })).then(() => __run('mark-read', { target: b, read: true })).then(() => __until(() => !__aiT(a).starred && !__aiT(b).unread)).then(() => { __aiReplies.push(__aiPlan([['star', { target: 'c1', starred: true }], ['mark-read', { target: 'c2', read: false }]], 'two steps.')); return __aiStart('star the first'); }).then(() => __until(() => document.querySelectorAll('.ai li').length === 2)).then(() => { if (document.querySelector('.ai li.marked')) throw new Error('marked'); if (__aiText('ai-foot') !== 'Enter accepts · type to revise · Esc rejects') throw new Error('foot ' + __aiText('ai-foot')); if (!document.activeElement?.matches('.ai input[placeholder="revise"]')) throw new Error('focus ' + document.activeElement?.outerHTML); __key('Enter'); return __until(() => !document.querySelector('.ai') && __aiT(a).starred && __aiT(b).unread); })`,
    undefined,
    0,
  ],
  [
    'ai revise',
    `__ai.length = 0; __aiReplies.push(__aiPlan([['star', { target: 'c1', starred: false }], ['star', { target: 'c2', starred: false }]]), __aiPlan([['star', { target: 'c1', starred: false }]], 'just one.')); return __aiStart('unstar both').then(() => __until(() => document.querySelectorAll('.ai li').length === 2)).then(() => { __type('.ai input', 'only the first'); __key('Enter'); return __until(() => __aiText('ai-a') === 'just one.' && document.querySelectorAll('.ai li').length === 1 && document.activeElement?.matches('.ai input')); }).then(() => { const ts = __ai.at(-1).turns; if (ts.at(-1).text !== 'Revise the plan: only the first' || ts.at(-2).role !== 'assistant' || !ts.at(-2).text.includes('"steps"')) throw new Error('turns ' + JSON.stringify(ts.slice(-2))); if (__val('.ai input') !== '') throw new Error('field kept ' + __val('.ai input')); __key('Escape'); return __until(() => !document.querySelector('.ai')); })`,
    undefined,
    0,
  ],
  [
    'ai risky',
    `const a = __aiThread('c1'); __aiReplies.push(__aiPlan([['trash', { target: 'c1' }]])); return __aiStart('bin it').then(() => __until(() => document.querySelector('.ai li.marked'))).then(() => { if (!__aiText('ai-foot').startsWith('Ctrl+Enter accepts')) throw new Error('foot ' + __aiText('ai-foot')); __key('Enter'); if (!document.querySelector('.ai li') || !__aiT(a)) throw new Error('ran on Enter'); return __until(() => __toast() === 'plan sends or deletes. Ctrl+Enter accepts.'); }).then(() => { __key('Enter', { ctrlKey: true }); return __until(() => !document.querySelector('.ai') && !__aiT(a) && !document.querySelector('.row.leaving'), 3000); }).then(() => { __aiReplies.push(__aiPlan([['create-event', { title: 'Ai risky ev', start: __day(1) + 'T10:00', guests: ['a@x.fi'] }]])); return __aiStart('invite and send'); }).then(() => __until(() => document.querySelector('.ai li.marked'))).then(() => { const t = document.querySelector('.ai li .s').textContent; if (!t.endsWith(' · sends invites to a@x.fi.') || !__ai.at(-1).system.includes('The user said send')) throw new Error('step ' + t); __key('Enter'); if (!document.querySelector('.ai li') || [...__S.cal.days.values()].some((d) => (d.list || []).some((x) => x.title === 'Ai risky ev'))) throw new Error('ran on Enter'); __key('Escape'); return __until(() => !document.querySelector('.ai')); })`,
    undefined,
    0,
  ],
  [
    'ai step fails',
    `const a = __aiThread('c1'), c = __aiThread('c3'); return Promise.resolve(__run('star', { target: a, starred: false })).then(() => __until(() => !__aiT(a).starred)).then(() => { const was = __aiT(c).starred; __aiReplies.push(__aiPlan([['star', { target: 'c1', starred: true }], ['move', { target: 'c2', folder: 'Nope' }], ['star', { target: 'c3', starred: !was }]])); return __aiStart('three').then(() => __until(() => document.querySelectorAll('.ai li').length === 3)).then(() => { __key('Enter'); return __until(() => __toast() === 'step 2 stopped: no folder “Nope”.', 2000); }).then(() => { if (!__aiT(a).starred || __aiT(c).starred !== was) throw new Error('ran ' + __aiT(a).starred + ' ' + __aiT(c).starred); }); })`,
    undefined,
    0,
  ],
  [
    'ai no plan',
    `__aiReplies.push(__aiPlan([['nope', {}]]), __aiPlan([['nope', {}]])); return __aiStart('x').then(() => __until(() => __aiText('ai-msg') === 'ai: no plan. step 1: no command “nope” here.')).then(() => { if (document.querySelector('.ai li')) throw new Error('a step'); if (__aiText('ai-foot') !== 'Enter or Esc closes') throw new Error('foot ' + __aiText('ai-foot')); __key('Enter'); return __until(() => !document.querySelector('.ai')); })`,
    undefined,
    0,
  ],
  [
    'ai stale',
    `__ai.length = 0; let go; __B.ai = (req) => (__ai.push(req), new Promise((ok) => { go = () => ok({ json: __aiPlan([['star', { target: 'c1', starred: false }]]), usage: { input: 1, output: 1, cost: null, ms: 1 } }); })); return __aiStart('slow').then(() => __until(() => __aiText('ai-msg') === 'ai thinking. Esc stops.')).then(() => { __key('Escape'); return __until(() => !document.querySelector('.ai')); }).then(() => { if (!__ai.includes('stop')) throw new Error('no aiStop'); __press('ai-ask'); return __until(() => document.querySelector('.ai input[placeholder="ask what?"]')); }).then(() => { go(); return new Promise((r) => setTimeout(r, 20)); /* the late answer's handlers: microtasks, all run by now */ }).then(() => { if (document.querySelector('.ai li') || !document.querySelector('.ai input[placeholder="ask what?"]')) throw new Error('late plan landed'); __key('Escape'); __aiStub(); return __until(() => !document.querySelector('.ai')); })`,
    undefined,
    0,
  ],
  // whatever takes a thinking run's place stops it: Ctrl+K, and Ctrl+, (settings, the overlay gone) (Task 5 review V1, V6)
  [
    'ai palette stops',
    `__ai.length = 0; __B.ai = (req) => (__ai.push(req), new Promise(() => {})); return __aiStart('slow').then(() => __until(() => __aiText('ai-msg') === 'ai thinking. Esc stops.')).then(() => { __key('k', { ctrlKey: true }); return __until(() => document.querySelector('.cmd input') && !document.querySelector('.ai')); }).then(() => { if (!__ai.includes('stop')) throw new Error('no aiStop'); __key('Escape'); return __until(() => !__S.overlay); })`,
    undefined,
    0,
  ],
  [
    'ai settings stops',
    `__ai.length = 0; return __aiStart('slow').then(() => __until(() => __aiText('ai-msg') === 'ai thinking. Esc stops.')).then(() => { __key(',', { ctrlKey: true }); return __until(() => __S.screen === 'settings'); }).then(() => __until(() => !__S.overlay && !document.querySelector('.ai'), 1000)).then(() => { if (!__ai.includes('stop')) throw new Error('no aiStop'); __aiStub(); __key('Escape'); return __until(() => __S.screen === 'list' && !!document.querySelector('.row'), 2000); })`,
    undefined,
    0,
  ],
  // a step whose command toasts its own failure (told) is said once, in the step's toast (V2)
  [
    'ai step told once',
    `const act = __B.act; __B.act = async () => { throw new Error('server down.'); }; __aiReplies.push(__aiPlan([['star', { target: 'c1', starred: true }]])); return __aiStart('star').then(() => __until(() => document.querySelectorAll('.ai li').length === 1)).then(() => { __key('Enter'); return __until(() => __toast() === 'step 1 stopped: no work: server down.', 2000); }).then(() => { __B.act = act; const t = [...document.querySelectorAll('#toast > div')].map((d) => d.textContent); if (t.includes('no work: server down.')) throw new Error('twice: ' + t.join(' | ')); return __until(() => !__S.loading, 2000); })`,
    undefined,
    0,
  ],
  // a screen reader hears the plan with the field it lands on (V3); an IME's Enter picks its word, nothing is asked (V5)
  [
    'ai plan described',
    `__ai.length = 0; __aiReplies.push(__aiPlan([['star', { target: 'c1', starred: false }]], 'one.')); __press('ai-ask'); return __until(() => document.activeElement?.matches('.ai input[placeholder="ask what?"]')).then(() => { __type('.ai input', 'x'); __key('Enter', { isComposing: true }); if (__ai.length || !document.querySelector('.ai input[placeholder="ask what?"]')) throw new Error('asked on an IME Enter'); __key('Enter'); return __until(() => document.querySelectorAll('.ai li').length === 1); }).then(() => { const ids = (document.querySelector('.ai input').getAttribute('aria-describedby') || '').split(' '), a = document.querySelector('.ai-a'), ol = document.querySelector('.ai ol'); if (!a.id || !ol.id || !ids.includes(a.id) || !ids.includes(ol.id)) throw new Error('described by ' + ids); __key('Escape'); return __until(() => !document.querySelector('.ai')); })`,
    undefined,
    0,
  ],
  // an RSVP to a mail's invite names who gets it: an invite with no organizer email is refused, not sent to 'the
  // organizer'
  [
    'ai rsvp mail no organizer send',
    `const th = __B.thread; __B.thread = async (t, o) => (await th.call(__B, t, o)).map((m) => (m.invite ? { ...m, uid: m.uid + 3e6, invite: { ...m.invite, organizer: { name: 'Department Calendar', email: '' } } } : m)); __ai.length = 0; return __until(() => [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Invitation: Research seminar')), 2000).then((r) => { r.click(); return __until(() => __S.screen === 'thread' && __S.msgs.length === 1 && __S.msgs[0].invite?.organizer.email === '', 2000); }).then(() => { __aiReplies.push(__aiPlan([['rsvp-yes', { target: __aiContext().ids.find((i) => /^m\\d+$/.test(i)) }]])); return __aiStart('say yes and send it'); }).then(() => __until(() => __aiText('ai-msg') === 'ai: no plan. step 1: organizer no load. try again.', 2000).catch(() => { throw new Error('plan ' + (__aiText('ai-msg') ?? document.querySelector('.ai li .s')?.textContent)); })).then(() => { __key('Escape'); return __until(() => !document.querySelector('.ai')); }).then(() => { __key('Escape'); return __until(() => __S.screen === 'list' && !!document.querySelector('.row'), 2000); }).finally(() => { __B.thread = th; })`,
    undefined,
    0,
  ],
  // only with SMOKE_AI_REQUESTS=FILE: ai: Event From Mail's first request on the seminar invitation, a mail with a day,
  // a time and a place
  ...(process.env.SMOKE_AI_REQUESTS
    ? [
        [
          'ai capture seminar',
          `__B.ai = () => new Promise(() => {}); return __until(() => [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Invitation: Research seminar')), 2000).then((r) => { r.click(); return __until(() => __S.screen === 'thread' && __S.msgs[0]?.invite, 2000); }).then(async () => { __aiReqs.push(await __aiCapture('ai-event-from-mail')); __aiStub(); __key('Escape'); return __until(() => __S.screen === 'list' && !!document.querySelector('.row'), 2000); })`,
          undefined,
          0,
        ] as [string, string, string?, number?],
      ]
    : []),
  // a meeting of yours, its guests as the calendar tells them (calDetail): ann and bob. Its ai: id on the week
  [
    'ai meeting',
    `window.__meetAtt = [{ name: 'Ann', email: 'ann@x.fi', status: 'ACCEPTED' }, { name: '', email: 'bob@y.fi', status: 'NEEDS-ACTION' }]; window.__meetE = () => __aiContext().text.split('\\n').find((l) => l.includes('Ai meet'))?.split(/\\s+/)[0]; __key('2'); return __until(() => __S.screen === 'calendar' && document.querySelector('.wk'), 2000).then(() => { __press('today'); return __until(() => /^\\d{4}-\\d\\d-\\d\\d (mon|tue|wed|thu|fri)/m.test(__aiContext().text)); }).then(() => { window.__meetDay = /^(\\d{4}-\\d\\d-\\d\\d) (mon|tue|wed|thu|fri)/m.exec(__aiContext().text)[1]; return __run('create-event', { title: 'Ai meet', start: __meetDay + 'T15:00', end: __meetDay + 'T16:00', guests: ['ann@x.fi'] }); }).then(() => __until(() => __evId('Ai meet') && __meetE(), 2000).catch(() => { throw new Error('meet ' + __evId('Ai meet') + ' ' + __aiContext().text); })).then(() => { window.__meetId = __evId('Ai meet'); const cd = __B.calDetail; window.__details = 0; __B.calDetail = async (id) => { const d = await cd(id); if (id !== __meetId) return d; __details++; return d && { ...d, attendees: [...__meetAtt] }; }; })`,
    undefined,
    0,
  ],
  // with no send said, a change to a meeting opens its form, the changes typed in; only the user's save sends updates
  [
    'ai edit meeting no send',
    `__ai.length = 0; const n = __calWrites.length; __aiReplies.push(__aiPlan([['edit-event', { target: __meetE(), title: 'Ai meet moved', start: __meetDay + 'T17:00', end: __meetDay + 'T18:00' }]])); return __aiStart('move ai meet to 17').then(() => __until(() => document.querySelectorAll('.ai li').length === 1)).then(() => { const t = document.querySelector('.ai li .s').textContent; if (!t.endsWith(' · opens form filled. no updates till you save.') || document.querySelector('.ai li.marked')) throw new Error('step ' + t); __key('Enter'); return __until(() => !document.querySelector('.ai') && __S.eventForm?.id === __meetId && __toast() === 'event ready. check it. Ctrl+Enter saves, sends updates.', 2000); }).then(() => __until(() => __S.eventForm?.loaded && document.activeElement?.dataset.e === 'title', 2000).catch(() => { throw new Error('form ' + JSON.stringify(__S.eventForm) + ' focus ' + document.activeElement?.outerHTML.slice(0, 120)); })).then(() => { const f = __S.eventForm; if (f.title !== 'Ai meet moved' || !/17\\.00-18\\.00$/.test(f.when) || f.guests !== 'ann@x.fi, bob@y.fi' || __val('[data-e="title"]') !== 'Ai meet moved' || __calWrites.length !== n) throw new Error('form ' + JSON.stringify(f) + ' writes ' + __calWrites.slice(n)); __key('Enter', { ctrlKey: true }); return __until(() => !__S.eventForm && __calWrites.slice(n).join() === 'calUpdate' && __evId('Ai meet moved') === __meetId, 2000); })`,
    undefined,
    0,
  ],
  // the same for a series: Edit Series' form opens, the changes typed in
  [
    'ai edit series no send',
    `__ai.length = 0; const e = () => __aiContext().text.split('\\n').find((l) => l.includes('Ai weekly'))?.split(/\\s+/)[0]; return Promise.resolve(__run('create-event', { title: 'Ai weekly', start: __meetDay + 'T08:00', end: __meetDay + 'T08:30', guests: ['ann@x.fi'], repeat: { every: 'week', count: 3 } })).then(() => __until(() => e(), 2000)).then(() => { __aiReplies.push(__aiPlan([['edit-series', { target: e(), title: 'Ai weekly two' }]])); return __aiStart('rename the weekly'); }).then(() => __until(() => document.querySelector('.ai li .s')?.textContent.endsWith(' · opens form filled. no updates till you save.'))).then(() => { const w = __calWrites.length; __key('Enter'); return __until(() => !document.querySelector('.ai') && __S.eventForm?.kind === 'series' && __S.eventForm.title === 'Ai weekly two' && __toast() === 'event ready. check it. Ctrl+Enter saves, sends updates.', 2000).then(() => { if (__calWrites.length !== w) throw new Error('wrote ' + __calWrites.slice(w)); }); }).then(() => { __key('Escape'); return __until(() => !__S.eventForm); })`,
    undefined,
    0,
  ],
  // a rule every … can't say is refused before any form opens: none is left open behind the error
  [
    'ai edit series yearly no send',
    `__ai.length = 0; window.__weekE = () => __aiContext().text.split('\\n').find((l) => l.includes('Ai weekly'))?.split(/\\s+/)[0]; __aiReplies.push(__aiPlan([['edit-series', { target: __weekE(), repeat: { every: 'year' } }]])); return __aiStart('make the weekly yearly').then(() => __until(() => document.querySelector('.ai li .s')?.textContent.endsWith(' · opens form filled. no updates till you save.'))).then(() => { const w = __calWrites.length; __key('Enter'); return __until(() => !document.querySelector('.ai') && __toast() === 'step 1 stopped: form no say this repeat. say "ok, send it", or type it in form.', 2000).then(() => { if (__S.eventForm || __calWrites.length !== w) throw new Error('form ' + JSON.stringify(__S.eventForm) + ' writes ' + __calWrites.slice(w)); }); })`,
    undefined,
    0,
  ],
  // a date shorter than its series: every … can't be shown in the series' form, so the step is refused, not dropped
  [
    'ai edit series long no send',
    `__ai.length = 0; const cs = __B.calSeries; __B.calSeries = async (id) => { const d = await cs.call(__B, id); return d && { ...d, end: d.end + 2 * 864e5 }; }; __aiReplies.push(__aiPlan([['edit-series', { target: __weekE(), repeat: { every: 'day' } }]])); return __aiStart('make the weekly daily').then(() => __until(() => document.querySelector('.ai li .s')?.textContent.endsWith(' · opens form filled. no updates till you save.'))).then(() => { __key('Enter'); return __until(() => !document.querySelector('.ai') && __toast() === 'step 1 stopped: form no say this repeat. say "ok, send it", or type it in form.', 2000); }).then(() => { if (!__S.eventForm) throw new Error('no form left open'); __key('Escape'); return __until(() => !__S.eventForm); }).finally(() => { __B.calSeries = cs; })`,
    undefined,
    0,
  ],
  // a date and its series each name their own guests: the date's from calDetail, the series' from calSeries
  [
    'ai series guests send',
    `__ai.length = 0; const cd = __B.calDetail, cs = __B.calSeries, one = (email) => [{ name: '', email, status: 'ACCEPTED' }]; __B.calDetail = async (id) => { const d = await cd(id); return d && id.includes('_') ? { ...d, attendees: one('ann@x.fi') } : d; }; __B.calSeries = async (id) => { const d = await cs(id); return d && { ...d, attendees: one('bob@y.fi') }; }; __aiReplies.push(__aiPlan([['edit-event', { target: __weekE(), where: 'Room 7' }], ['edit-series', { target: __weekE(), where: 'Room 7' }]])); const t = () => [...document.querySelectorAll('.ai li .s')].map((x) => x.textContent); return __aiStart('room 7 and send').then(() => __until(() => t().length === 2)).then(() => { if (!t()[0].endsWith(' · sends updates to ann@x.fi.') || !t()[1].endsWith(' · sends updates to bob@y.fi.')) throw new Error('steps ' + t().join(' | ')); __key('Escape'); return __until(() => !document.querySelector('.ai')); }).finally(() => { __B.calDetail = cd; __B.calSeries = cs; })`,
    undefined,
    0,
  ],
  // an RSVP names who gets it: an event whose organizer neither the server nor the list knows is refused
  [
    'ai rsvp no organizer send',
    `__ai.length = 0; __aiReplies.push(__aiPlan([['rsvp-event-yes', { target: __weekE() }]])); return __aiStart('say yes and send it').then(() => __until(() => __aiText('ai-msg') === 'ai: no plan. step 1: organizer no load. try again.', 2000).catch(() => { throw new Error('plan ' + (__aiText('ai-msg') ?? document.querySelector('.ai li .s')?.textContent)); })).then(() => { __key('Escape'); return __until(() => !document.querySelector('.ai')); })`,
    undefined,
    0,
  ],
  // with no send said a meeting is not deleted, and the user reads why in their words, not the model's
  [
    'ai delete meeting no send',
    `__ai.length = 0; const p = __aiPlan([['delete-event', { target: __meetE() }]]); __aiReplies.push(p, p); return __aiStart('cancel ai meet').then(() => __until(() => __aiText('ai-msg') === 'ai: no plan. step 1: Delete Event sends cancellations. say "ok, send it" to do it.')).then(() => { if (!__ai[1].turns.at(-1).text.includes('leave it out')) throw new Error('told ' + __ai[1].turns.at(-1).text); __key('Escape'); return __until(() => !document.querySelector('.ai')); }).then(() => { __aiReplies.push(__aiPlan([['delete-event', { target: __meetE() }]])); return __aiStart('delete it and send cancellations'); }).then(() => __until(() => document.querySelector('.ai li.marked .s')?.textContent.endsWith(' · sends cancellations to ann@x.fi, bob@y.fi.'), 2000).catch(() => { throw new Error('step ' + (__aiText('ai-msg') ?? document.querySelector('.ai li .s')?.textContent)); })).then(() => { __key('Escape'); return __until(() => !document.querySelector('.ai')); })`,
    undefined,
    0,
  ],
  // with send said, a change to a meeting names its guests as the calendar has them, and stops if they changed since
  [
    'ai edit meeting send',
    `__ai.length = 0; const n = __calWrites.length, d0 = __details; __aiReplies.push(__aiPlan([['edit-event', { target: __meetE(), where: 'Room 2' }]])); return __aiStart('room 2 and send').then(() => __until(() => document.querySelector('.ai li.marked'))).then(() => { const t = document.querySelector('.ai li .s').textContent; if (!t.endsWith(' · sends updates to ann@x.fi, bob@y.fi.') || __details === d0) throw new Error('step ' + t); __meetAtt.push({ name: 'Eve', email: 'eve@z.fi', status: 'NEEDS-ACTION' }); __key('Enter', { ctrlKey: true }); return __until(() => __toast() === 'step 1 stopped: would mail eve@z.fi, not in plan. stopped.', 2000); }).then(() => { __meetAtt.pop(); if (__calWrites.length !== n) throw new Error('wrote ' + __calWrites.slice(n)); })`,
    undefined,
    0,
  ],
  // send said in a revision counts; one that says don't send takes it back
  [
    'ai revise send',
    `__ai.length = 0; const p = __aiPlan([['edit-event', { target: __meetE(), where: 'Room 3' }]]), sys = () => __ai.at(-1).system, step = () => document.querySelector('.ai li .s')?.textContent ?? ''; __aiReplies.push(p, p, p); return __aiStart('room 3').then(() => __until(() => step().endsWith(' · opens form filled. no updates till you save.'))).then(() => { if (!sys().includes('did not say send')) throw new Error('send on'); __type('.ai input', 'ok, send it'); __key('Enter'); return __until(() => __ai.length === 2 && step().endsWith(' · sends updates to ann@x.fi, bob@y.fi.') && document.querySelector('.ai li.marked')); }).then(() => { if (!sys().includes('The user said send')) throw new Error('send not said'); __type('.ai input', "actually don't send"); __key('Enter'); return __until(() => __ai.length === 3 && step().endsWith(' · opens form filled. no updates till you save.') && !document.querySelector('.ai li.marked')); }).then(() => { if (!sys().includes('did not say send')) throw new Error('send kept'); __key('Escape'); return __until(() => !document.querySelector('.ai')); })`,
    undefined,
    0,
  ],
  // who an event mails is loaded fresh each run: guests told in an earlier one (none, here) never let a change through
  // with no send said
  [
    'ai stale guests no send',
    `__ai.length = 0; const n = __calWrites.length, keep = __meetAtt.splice(0), step = () => document.querySelector('.ai li .s')?.textContent ?? ''; __aiReplies.push(__aiPlan([['edit-event', { target: __meetE(), where: 'Room 4' }]])); return __aiStart('room 4 and send').then(() => __until(() => document.querySelectorAll('.ai li').length === 1 && __ai.length === 1)).then(() => { if (step().includes(' · sends ')) throw new Error('step ' + step()); __meetAtt.push(...keep); __key('Escape'); return __until(() => !document.querySelector('.ai')); }).then(() => { __aiReplies.push(__aiPlan([['edit-event', { target: __meetE(), where: 'Room 4' }]])); return __aiStart('room 4'); }).then(() => __until(() => document.querySelectorAll('.ai li').length === 1).then(() => { if (!step().endsWith(' · opens form filled. no updates till you save.')) throw new Error('step ' + step()); __key('Escape'); return __until(() => !document.querySelector('.ai')); })).then(() => { if (__calWrites.length !== n) throw new Error('wrote ' + __calWrites.slice(n)); })`,
    undefined,
    0,
  ],
  // an open todo with nothing changed takes no harm: a prepared event takes its place; one with typing in it stays
  [
    'ai todo open no send',
    `__ai.length = 0; const plan = () => __aiPlan([['create-event', { title: 'Ai todo meet', start: __day(0) + 'T13:00', guests: ['ann@x.fi'] }]]), card = () => document.querySelector('.tb-card[data-todo-id="' + window.__heldTd + '"]'), go = () => { __aiReplies.push(plan()); return __aiStart('meet ann about it').then(() => __until(() => document.querySelectorAll('.ai li').length === 1)).then(() => { __key('Enter'); }); }; return Promise.resolve(__run('create-todo', { title: 'Ai held todo', day: __day(0) })).then(() => { window.__heldTd = JSON.parse(localStorage.getItem('dude:todos')).find((t) => t.title === 'Ai held todo').id; __key('3'); return __until(() => __S.screen === 'board' && card(), 2000); }).then(() => { card().click(); return __until(() => __S.todoForm?.id === __heldTd); }).then(go).then(() => __until(() => __S.eventForm?.kind === 'new' && !__S.todoForm && __toast() === 'event ready. check it. Ctrl+Enter saves, sends invites.', 2000)).then(() => { __key('Escape'); return __until(() => !__S.eventForm); }).then(() => { __key('3'); return __until(() => __S.screen === 'board' && card(), 2000).catch(() => { throw new Error('no card on ' + __S.screen); }); }).then(() => { card().click(); return __until(() => __S.todoForm?.id === __heldTd); }).then(() => { __type('[data-todo="title"]', 'Ai held todo, typed'); return __until(() => __S.todoForm.title === 'Ai held todo, typed'); }).then(go).then(() => __until(() => __toast() === 'step 1 stopped: form open, not saved. save or close it first.', 2000)).then(() => { if (__S.eventForm || __S.todoForm?.title !== 'Ai held todo, typed') throw new Error('form ' + JSON.stringify(__S.eventForm ?? __S.todoForm)); __S.todoForm && document.querySelector('[data-todo="title"]').focus(); __key('Escape'); return __until(() => !__S.todoForm); })`,
    undefined,
    0,
  ],
  [
    'ai provider error',
    `__B.ai = async (req) => { __ai.push(req); throw new Error('need model. pick one in settings.'); }; return __aiStart('x').then(() => __until(() => __aiText('ai-msg') === 'ai: no plan. need model. pick one in settings.')).then(() => { __key('Escape'); return __until(() => !document.querySelector('.ai')); }).then(() => { delete __B.ai; delete __B.aiStop; __aiOn(false); })`,
    undefined,
    0,
  ],
  // ---------- chapter: notes sync
  // settings' sync (sync.ts): main's calls played by stubs on the demo's notes, its pushes by __syCb
  START('notes sync'),
  [
    'notes sync demo',
    `__key(',', { ctrlKey: true }); return __until(() => [...document.querySelectorAll('.settings .hint')].some((p) => p.textContent === 'no sync in demo.')).then(() => { if (document.querySelector('[data-sync]')) throw new Error('sync in the demo'); })`,
  ],
  [
    'notes sync stubs',
    `window.__sy = []; window.__syBase = { on: false, url: '', user: '', pass: false, kept: 'keyring', state: 'off', said: null, last: null, skipped: [], trash: 0, unread: null }; window.__syS = { ...__syBase }; __notes.syncStatus = () => new Promise((ok) => setTimeout(() => ok(__syS))); /* read when answered, as main does: a push sent before comes before */ __notes.syncSet = async (u, us, p) => { __sy.push(['syncSet', u, us, p]); return (__syS = { ...__syS, on: true, url: u, user: us, pass: true, kept: 'keyring', state: 'idle', said: null }); }; __notes.syncNow = async () => { __sy.push(['syncNow']); return __syS; }; __notes.syncOff = async (f) => { __sy.push(['syncOff', f]); return (__syS = f ? { ...__syBase } : { ...__syS, on: false, state: 'off' }); }; __notes.onSync = (cb) => { window.__syCb = (e) => { __syS = e.status; cb(e); }; }; window.__syLine = () => document.querySelector('[data-a="sync-status"]'); window.__toasted = []; new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => n.nodeType === 1 && __toasted.push(n.textContent)))).observe(document.getElementById('toast'), { childList: true }); document.activeElement?.blur(); __key('Escape'); return __until(() => __S.screen !== 'settings').then(() => { __key(',', { ctrlKey: true }); return __until(() => document.querySelector('[data-sync="on"]') && window.__syCb).then(() => {}); })`,
  ],
  [
    'notes sync on',
    `if (document.querySelector('[data-a="sync-url"]')) throw new Error('fields while off'); __click('[data-sync="on"]'); return __until(() => ['sync-url', 'sync-user', 'sync-pass'].every((a) => document.querySelector('[data-a="' + a + '"]'))).then(() => { if (__sy.length) throw new Error('called ' + JSON.stringify(__sy)); if (document.querySelector('[data-a="sync-now"]')) throw new Error('sync now before a connect'); __named(); })`,
  ],
  [
    'notes sync need server',
    `__click('[data-sync="on"]'); document.querySelector('[data-a="sync-user"]').focus(); __key('Enter'); return __until(() => __toast() === 'need server folder.').then(() => { if (document.activeElement !== document.querySelector('[data-a="sync-url"]')) throw new Error('focus on ' + document.activeElement?.outerHTML.slice(0, 60)); if (__sy.length) throw new Error('called ' + JSON.stringify(__sy)); if (document.querySelector('[data-sync="on"]').getAttribute('aria-pressed') !== 'true') throw new Error('on not kept'); })`,
  ],
  [
    'notes sync connect',
    `__type('[data-a="sync-url"]', 'https://nas.example/notes/'); __type('[data-a="sync-user"]', 'me'); __type('[data-a="sync-pass"]', 'pw'); __key('Enter'); return __until(() => __sy.length === 1 && document.querySelector('[data-a="sync-now"]')).then(() => { const p = document.querySelector('[data-a="sync-pass"]'); if (JSON.stringify(__sy[0]) !== JSON.stringify(['syncSet', 'https://nas.example/notes/', 'me', 'pw'])) throw new Error('sent ' + JSON.stringify(__sy[0])); if (p.value) throw new Error('password kept in the field'); if (p.placeholder !== 'password set. paste new one to change.') throw new Error('placeholder ' + p.placeholder); for (const a of ['sync-now', 'sync-remove']) { const r = document.querySelector('[data-a="' + a + '"]').getBoundingClientRect(); if (r.width < 24 || r.height < 24) throw new Error('small ' + a + ' ' + r.width + '×' + r.height); } })`,
  ],
  [
    'notes sync on again',
    `__click('[data-sync="on"]'); return new Promise((ok) => setTimeout(ok, 200)).then(() => { if (__sy.length !== 1) throw new Error('called ' + JSON.stringify(__sy)); })`,
  ],
  // Ctrl+K opens the palette from Settings, from a field too; Esc closes it and Settings stays
  [
    'notes sync palette',
    `document.querySelector('[data-a="sync-user"]').focus(); __key('k', { ctrlKey: true }); return __until(() => document.querySelector('.cmd input') && __S.overlay?.kind === 'cmd').then(() => { __key('Escape'); return __until(() => !__S.overlay); }).then(() => { if (__S.screen !== 'settings') throw new Error('left settings'); document.activeElement?.blur(); __key('k', { ctrlKey: true }); return __until(() => __S.overlay?.kind === 'cmd'); }).then(() => { __key('Escape'); return __until(() => !__S.overlay && __S.screen === 'settings'); })`,
  ],
  [
    'notes sync line',
    `const t = new Date().setHours(14, 2, 0, 0), at = new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).toLowerCase(); __syCb({ status: { ...__syS, state: 'idle', last: t }, first: { up: 2, down: 3, copies: 0 } }); return __until(() => __syLine()?.textContent === 'synced ' + at + '.' && __toast() === 'synced. 2 up. 3 down.').then(() => { if (__syLine().classList.contains('bad')) throw new Error('bad'); if (__syLine().hasAttribute('role')) throw new Error('a routine line spoken'); })`,
  ],
  [
    'notes sync stopped',
    `const n = () => __toasted.filter((x) => x === 'wrong password. sync stopped.').length; __syCb({ status: { ...__syS, state: 'stopped', said: 'WRONG_PASSWORD' } }); return __until(() => __syLine()?.textContent === 'wrong password. sync stopped.' && __syLine().classList.contains('bad') && __syLine().getAttribute('role') === 'status' && n() === 1).then(() => { __syCb({ status: { ...__syS } }); return new Promise((ok) => setTimeout(ok, 200)); }).then(() => { if (n() !== 1) throw new Error(n() + ' toasts'); })`,
  ],
  [
    'notes sync now',
    `__click('[data-a="sync-now"]'); return __until(() => JSON.stringify(__sy.at(-1)) === JSON.stringify(['syncSet', 'https://nas.example/notes/', 'me', ''])).then(() => { document.activeElement?.blur(); __key('Escape'); return __until(() => __S.screen !== 'settings'); }).then(() => __cmd('Sync Notes')).then(() => __until(() => __sy.filter((c) => c[0] === 'syncNow').length === 1))`,
  ],
  [
    'notes sync paused',
    `const w = 'sync paused: would trash 14 notes. run Sync Notes to go on.'; __key(',', { ctrlKey: true }); __syCb({ status: { ...__syS, state: 'paused', said: 'WOULD_TRASH', trash: 14 } }); return __until(() => __syLine()?.textContent === w && __syLine().classList.contains('bad') && __toasted.filter((x) => x === w).length === 1).then(() => { document.activeElement?.blur(); __key('Escape'); return __until(() => __S.screen !== 'settings'); }).then(() => __cmd('Sync Notes')).then(() => __until(() => __sy.filter((c) => c[0] === 'syncNow').length === 2))`,
  ],
  [
    'notes sync password only',
    `__key(',', { ctrlKey: true }); __syCb({ status: { ...__syBase, on: true, url: 'https://nas.example/notes/', user: 'me', pass: false, kept: null, state: 'stopped', said: 'NEED_PASSWORD' } }); return __until(() => __syLine()?.textContent === 'need password.').then(() => { const v = (a) => document.querySelector('[data-a="' + a + '"]'); if (v('sync-url').value !== 'https://nas.example/notes/' || v('sync-user').value !== 'me') throw new Error('fields ' + v('sync-url').value + ' ' + v('sync-user').value); if (v('sync-pass').value || v('sync-pass').placeholder !== 'password') throw new Error('password field ' + v('sync-pass').placeholder); if (![...document.querySelectorAll('.settings .hint')].some((p) => p.textContent === 'password kept until dude closes. pick how sign-in is kept.')) throw new Error('no vault line'); __type('[data-a="sync-pass"]', 'pw2'); __key('Enter'); return __until(() => JSON.stringify(__sy.at(-1)) === JSON.stringify(['syncSet', 'https://nas.example/notes/', 'me', 'pw2'])); })`,
  ],
  [
    'notes sync clash toast',
    `__syCb({ status: { ...__syS }, copies: ['work/Plan Q1.md'] }); return __until(() => __toast() === 'Plan Q1 changed elsewhere too. other copy kept.').then(() => { __syCb({ status: { ...__syS }, copies: ['a.md', 'b/c.md'] }); return __until(() => __toast() === '2 notes changed both places. other copies kept.'); })`,
  ],
  // a kept http URL off this computer is said in red; loopback and https say nothing
  [
    'notes sync http said',
    `const at = () => document.querySelector('[data-a="sync-http"]'), was = __syS; __syCb({ status: { ...was, url: 'http://192.168.1.10:3923/notes/' } }); return __until(() => at()?.textContent === 'http: password goes in clear. use https.' && at().classList.contains('bad')).then(() => { __syCb({ status: { ...was, url: 'http://127.0.0.1:3923/notes/' } }); return __until(() => !at()); }).then(() => { __syCb({ status: was }); return __until(() => !at()); })`,
  ],
  // a long folder or note name wraps inside the column, never runs out of it
  [
    'notes sync long names',
    `const long = 'a-very-long-folder-name-with-no-space-at-all-'.repeat(6); __syCb({ status: { ...__syS, state: 'waiting', said: 'NOTES_PARTIAL', unread: long, skipped: [long + '/x.md', 'a:b.md'] } }); return __until(() => __syLine()?.textContent === 'folder not readable: ' + long + '. sync waits.').then(() => { const col = document.querySelector('.settings').getBoundingClientRect(); for (const el of [__syLine(), document.querySelector('[data-a="sync-skipped"]')]) if (el.getBoundingClientRect().right > col.right + 1) throw new Error('runs out: ' + el.textContent.slice(0, 40)); if (document.querySelector('[data-a="sync-skipped"]').textContent !== 'not synced: ' + long + '/x.md, a:b.md. bad name, twin, over 5 MB, or server or disk said no.') throw new Error('skipped line'); })`,
  ],
  // off keeps the server: remove shows, sync now does not; on again checks the kept server with the kept password
  [
    'notes sync off',
    `__click('[data-sync="off"]'); return __until(() => JSON.stringify(__sy.at(-1)) === JSON.stringify(['syncOff', false]) && !document.querySelector('[data-a="sync-url"]')).then(() => { if (!document.querySelector('[data-a="sync-remove"]') || document.querySelector('[data-a="sync-now"]')) throw new Error('buttons while off'); const n = __sy.length; __click('[data-sync="off"]'); return new Promise((ok) => setTimeout(ok, 200)).then(() => { if (__sy.length !== n) throw new Error('off again called ' + JSON.stringify(__sy.at(-1))); __click('[data-sync="on"]'); return __until(() => JSON.stringify(__sy.at(-1)) === JSON.stringify(['syncSet', 'https://nas.example/notes/', 'me', '']) && !!document.querySelector('[data-a="sync-now"]')); }); })`,
  ],
  // removed is said only once main has removed it; focus goes to off, not to the page
  [
    'notes sync remove fails',
    `const w = 'server and password removed. no note touched.'; window.__syOff = __notes.syncOff; __notes.syncOff = async () => { throw new Error('disk full'); }; __click('[data-a="sync-remove"]'); return __until(() => __toast() === 'sync fail: disk full').then(() => { __notes.syncOff = __syOff; if (__toasted.includes(w)) throw new Error('removed said'); if (document.activeElement !== document.querySelector('[data-sync="off"]')) throw new Error('focus on ' + document.activeElement?.outerHTML.slice(0, 60)); if (!document.querySelector('[data-a="sync-url"]')) throw new Error('form gone'); })`,
  ],
  [
    'notes sync remove',
    `document.querySelector('[data-a="sync-remove"]').focus(); __click('[data-a="sync-remove"]'); return __until(() => JSON.stringify(__sy.at(-1)) === JSON.stringify(['syncOff', true]) && !document.querySelector('[data-a="sync-url"]') && !document.querySelector('[data-a="sync-remove"]') && document.querySelector('[data-sync="off"]').getAttribute('aria-pressed') === 'true' && __toast() === 'server and password removed. no note touched.').then(() => { if (document.activeElement !== document.querySelector('[data-sync="off"]')) throw new Error('focus on ' + document.activeElement?.outerHTML.slice(0, 60)); })`,
  ],
  [
    'notes sync named',
    `__named(); const bad = [...document.querySelectorAll('.settings .seg')].filter((g) => [...g.children].some((b) => !b.hasAttribute('aria-pressed')) || g.querySelectorAll('[aria-pressed="true"]').length !== 1 || g.querySelector('[aria-pressed="true"]') !== g.querySelector('.on')); if (bad.length) throw new Error('not pressed: ' + bad.map((g) => g.textContent).join(', '))`,
  ],
  // Note History (sync.ts): main's versions and restore played by stubs; a restore comes back beside, never over
  [
    'notes history stub',
    `const y = new Date().getFullYear(); window.__hv = [{ t: new Date(y, 11, 14, 14, 2, 37).getTime(), hash: 'h2', size: 2150, label: '14 Dec 14.02' }, { t: new Date(y, 11, 13, 9, 5, 12).getTime(), hash: 'h1', size: 812, label: '13 Dec 09.05' }]; __notes.noteHistory = async (p) => (__sy.push(['noteHistory', p]), __hv); __notes.restoreVersion = async (p, h) => (__sy.push(['restoreVersion', p, h]), __notes.create('work/Plan Q1 (14 Dec 14.02).md', 'old text.\\n')); window.__hrows = () => [...document.querySelectorAll('.cmd li')].map((l) => l.querySelector('.t').textContent + (l.querySelector('.when') ? ' ' + l.querySelector('.when').textContent : '')).join('|'); document.activeElement?.blur(); __key('Escape'); return __until(() => __S.screen !== 'settings').then(() => { __key('4'); return __until(() => document.querySelector('[data-note="work/Plan Q1.md"], [data-a="notes-home"]')); }).then((e) => { if (e.dataset.a !== 'notes-home') return; e.click(); return __until(() => document.querySelector('[data-note="work/Plan Q1.md"]')); }).then(() => { __click('[data-note="work/Plan Q1.md"]'); return __until(() => __S.notes.open === 'work/Plan Q1.md' && document.querySelector('.nt-h h1')?.textContent === 'Plan Q1'); })`,
  ],
  // newest first, the typed words filter by time, Esc closes
  [
    'notes history list',
    `return __cmd('Note History').then(() => __until(() => __hrows() === '14 Dec 14.02 14.02.37 · 2.1 KB|13 Dec 09.05 09.05.12 · 812 B')).then(() => { if (JSON.stringify(__sy.at(-1)) !== JSON.stringify(['noteHistory', 'work/Plan Q1.md'])) throw new Error('asked ' + JSON.stringify(__sy.at(-1))); if (document.querySelector('.cmd-h').textContent.trim() !== 'note history' || document.querySelector('.cmd input').placeholder !== 'pick one. it comes back beside.') throw new Error('head ' + document.querySelector('.cmd-h').textContent); if (document.activeElement !== document.querySelector('.cmd input')) throw new Error('focus on ' + document.activeElement?.outerHTML.slice(0, 60)); __type('.cmd input', '13 dec'); return __until(() => __hrows() === '13 Dec 09.05 09.05.12 · 812 B'); }).then(() => { __type('.cmd input', 'nope'); return __until(() => __hrows() === 'no version like that.'); }).then(() => { __key('Escape'); return __until(() => !__S.overlay && __S.notes.open === 'work/Plan Q1.md'); }).then(() => { if (__sy.some((c) => c[0] === 'restoreVersion')) throw new Error('restored on Esc'); })`,
  ],
  [
    'notes history restore',
    `return __cmd('Note History').then(() => __until(() => __hrows().startsWith('14 Dec 14.02'))).then(() => { __key('Enter'); return __until(() => JSON.stringify(__sy.at(-1)) === JSON.stringify(['restoreVersion', 'work/Plan Q1.md', 'h2']) && document.querySelector('[data-note="work/Plan Q1 (14 Dec 14.02).md"]') && __toast() === 'version back beside note.'); }).then(() => { if (__S.notes.open !== 'work/Plan Q1.md') throw new Error('open ' + __S.notes.open); if (__S.overlay) throw new Error('picker still up'); })`,
  ],
  // the same version again in one minute, with unsaved typing in the open note: a second note beside, the first and
  // the typing kept
  [
    'notes history twice',
    `__key('Enter'); const c = () => document.querySelector('.nt-body .cm-content'); return __until(() => c().getAttribute('contenteditable') === 'true').then(() => { __typeAt('.nt-body .cm-content', ' unsaved'); return __cmd('Note History'); }).then(() => __until(() => __hrows().startsWith('14 Dec 14.02'))).then(() => { __key('Enter'); return __until(() => document.querySelector('[data-note="work/Plan Q1 (14 Dec 14.02) 2.md"]') && __sy.filter((x) => x[0] === 'restoreVersion').length === 2); }).then(() => { if (__S.notes.files['work/Plan Q1 (14 Dec 14.02).md'] !== 'old text.\\n') throw new Error('first restore changed'); if (__S.notes.open !== 'work/Plan Q1.md') throw new Error('open ' + __S.notes.open); if (!__val('.nt-body .cm-content').endsWith(' unsaved')) throw new Error('typing lost: ' + __val('.nt-body .cm-content').slice(-30)); return __until(() => __S.notes.files['work/Plan Q1.md'].endsWith(' unsaved'), 2000); }).then(() => { __key('Escape'); return __until(() => !__S.notes.edit); })`,
  ],
  // the open note renamed while the picker is up: Enter says so and asks main for nothing
  [
    'notes history renamed',
    `return __cmd('Note History').then(() => __until(() => __hrows().startsWith('14 Dec 14.02'))).then(() => { const r = __sy.length; __notes.outside.move('work/Plan Q1.md', 'work/Plan Q1b.md'); return __until(() => __S.notes.open === 'work/Plan Q1b.md').then(() => { __key('Enter'); return __until(() => __toast() === 'note renamed. open Note History again.'); }).then(() => { if (__sy.length !== r) throw new Error('main asked'); __notes.outside.move('work/Plan Q1b.md', 'work/Plan Q1.md'); return __until(() => __S.notes.open === 'work/Plan Q1.md'); }); })`,
  ],
  // the open note removed while the picker is up: Enter says it is gone, asks main for nothing; then it comes back
  [
    'notes history gone',
    `const t = __S.notes.files['work/Plan Q1.md']; return __cmd('Note History').then(() => __until(() => __hrows().startsWith('14 Dec 14.02'))).then(() => { const r = __sy.length; __notes.outside.drop('work/Plan Q1.md'); return __until(() => __S.notes.gone && !('work/Plan Q1.md' in __S.notes.files)).then(() => { __key('Enter'); return __until(() => __toast() === 'note gone. nothing restored.'); }).then(() => { if (__sy.length !== r) throw new Error('main asked'); __notes.outside.put('work/Plan Q1.md', t); return __until(() => !__S.notes.gone && __S.notes.open === 'work/Plan Q1.md' && __S.notes.files['work/Plan Q1.md'] === t); }); })`,
  ],
  [
    'notes history none',
    `__notes.noteHistory = async () => []; return __cmd('Note History').then(() => __until(() => __hrows() === 'no versions yet.')).then(() => { const n = Object.keys(__S.notes.files).length, r = __sy.length; __key('Enter'); return __until(() => !__S.overlay).then(() => new Promise((ok) => setTimeout(ok, 200))).then(() => { if (Object.keys(__S.notes.files).length !== n || __sy.length !== r) throw new Error('changed'); if (__S.notes.open !== 'work/Plan Q1.md') throw new Error('open ' + __S.notes.open); }); })`,
  ],
  [
    'notes history demo',
    `__notes.noteHistory = undefined; __key('k', { ctrlKey: true }); return __until(() => document.querySelector('.cmd input')).then(() => { __type('.cmd input', 'Note History'); return new Promise((ok) => setTimeout(ok, 200)); }).then(() => { if ([...document.querySelectorAll('.cmd li .t')].some((t) => t.textContent === 'Note History')) throw new Error('Note History in the demo'); __key('Escape'); return __until(() => !__S.overlay); })`,
  ],
  // ---------- chapter: notes links
  // dude links followed (dudelinks.ts): a line with one is put first in Welcome; __lk types it (edit: left editing, the
  // caret in it), __lkGo Tabs to it and presses Enter, __back is 4 again, onto Welcome. __toasted: every toast shown;
  // __mbm: the demo's mailByMid, for the stand-ins to call and to put back
  START('notes links'),
  // the folder's read failing: only that is said, not also that there's no folder
  [
    'links add read fail',
    `const said = [], o = __notes.open; new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => n.nodeType === 1 && said.push(n.textContent)))).observe(document.getElementById('toast'), { childList: true }); __notes.open = () => Promise.reject(new Error('folder gone')); return __cmd('Add to Note').then(() => __until(() => said.includes('notes fail: folder gone'))).then(() => new Promise((ok) => setTimeout(ok, 200))).then(() => { if (said.some((t) => t.startsWith('no notes folder'))) throw new Error('said ' + said); if (__S.notes || __S.overlay) throw new Error('notes ' + JSON.stringify(__S.notes?.dir) + ' ' + JSON.stringify(__S.overlay)); }).finally(() => { __notes.open = o; })`,
    undefined,
    0,
  ],
  // no folder picked yet (the demo's first 4 offers one): Add to Note says so, and the screen stays
  [
    'links no folder',
    `if (__S.notes) throw new Error('notes read already'); return __cmd('Add to Note').then(() => __until(() => __toast() === 'no notes folder. 4 picks one.').catch(() => { throw new Error('toast ' + __toast() + ' notes ' + JSON.stringify(__S.notes?.dir) + ' on ' + __S.screen + ' ' + JSON.stringify(__S.overlay)); })).then(() => { if (__S.screen !== 'list' || __S.overlay) throw new Error(__S.screen + ' ' + JSON.stringify(__S.overlay)); })`,
    undefined,
    0,
  ],
  [
    'links notes',
    `window.__mbm = __demo.mailByMid; window.__toasted = []; new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => n.nodeType === 1 && __toasted.push(n.textContent)))).observe(document.getElementById('toast'), { childList: true }); const body = () => document.querySelector('.nt-body .cm-content'); window.__back = () => { document.activeElement?.blur(); __key('4'); return __until(() => __S.screen === 'notes' && __S.notes?.open === 'Welcome.md'); }; window.__lk = (line, edit) => { __key('Enter'); return __until(() => __S.notes.edit && document.activeElement === body()).then(() => { __ed(body()).view.dispatch({ changes: { from: 0, insert: line + '\\n' }, selection: { anchor: 3 }, userEvent: 'input.type' }); if (!edit) __key('Escape'); return __until(() => edit || (!__S.notes.edit && document.activeElement !== body())); }); }; window.__lkGo = () => { __toasted = []; __key('Tab'); return __until(() => document.querySelector('.nt-body .cm-wl-on')?.textContent.includes('dude://')).then(() => __key('Enter')); }; __key('4'); return __until(() => document.querySelector('[data-a="notes-home"]')).then((b) => { b.click(); return __until(() => __S.notes?.dir === '~/Notes' && document.querySelector('[data-note="Welcome.md"]')); }).then(() => { __click('[data-note="Welcome.md"]'); return __until(() => __S.notes.open === 'Welcome.md'); })`,
    undefined,
    0,
  ],
  // a mail in no list read: main finds it (finding mail…); Esc goes back to the list
  [
    'links follow mail',
    `return __demo.search('Bucket quota').then((r) => __lk('[Bucket](dude://mail/' + r.threads[0].mids[0].slice(1, -1) + ')')).then(__lkGo).then(() => __until(() => __S.screen === 'thread' && __S.open?.subject === 'Bucket quota')).then(() => { if (!__toasted.includes('finding mail…')) throw new Error('toasts: ' + __toasted); __key('Escape'); return __until(() => __S.screen === 'list'); })`,
    undefined,
    0,
  ],
  // a mail in the list read opens from it: main isn't asked
  [
    'links follow mail list',
    `const t = __S.threads.find((x) => x.subject.startsWith('Room booking')); window.__mids = []; __B.mailByMid = (id) => (__mids.push(id), __mbm.call(__B, id)); return __back().then(() => __lk('[Room](dude://mail/' + t.mids[0].slice(1, -1) + ')')).then(__lkGo).then(() => __until(() => __S.screen === 'thread' && __S.open?.id === t.id)).then(() => { if (__mids.length || __toasted.includes('finding mail…')) throw new Error('asked main: ' + __mids + ' ' + __toasted); })`,
    undefined,
    0,
  ],
  [
    'links mail gone',
    `return __back().then(() => __lk('[Gone](dude://mail/nope@x)')).then(__lkGo).then(() => __until(() => __toast() === 'mail not here.')).then(() => { if (__S.screen !== 'notes') throw new Error('on ' + __S.screen); })`,
    undefined,
    0,
  ],
  // a slow answer, the notes left meanwhile: it never pulls the screen to the mail
  [
    'links slow mail',
    `__B.mailByMid = (id) => new Promise((ok) => setTimeout(() => ok(__mbm.call(__B, id)), 300)); return __demo.search('Bucket quota').then((r) => __lk('[Slow](dude://mail/' + r.threads[0].mids[0].slice(1, -1) + ')')).then(__lkGo).then(() => __until(() => __toasted.includes('finding mail…'))).then(() => { __key('1'); return new Promise((ok) => setTimeout(ok, 500)); }).then(() => { if (__S.screen === 'notes' || __S.open?.subject === 'Bucket quota') throw new Error('pulled to ' + __S.screen + ' ' + __S.open?.subject); __B.mailByMid = __mbm; })`,
    undefined,
    0,
  ],
  // editing, Alt Enter at the caret: the week on the event's day, its form open; Esc lets the form go
  [
    'links follow event',
    `return __back().then(() => __lk('[Lunch](dude://event/cl?day=' + __day(0) + ')', true)).then(() => { __key('Enter', { altKey: true }); return __until(() => __S.screen === 'calendar' && __S.eventForm?.title === 'Lunch with Jun'); }).then(() => { const d = new Date(__S.calDay); if (d.toDateString() !== new Date().toDateString()) throw new Error('day ' + d); if (__S.notes.edit) throw new Error('note still editing'); document.activeElement?.blur(); __key('Escape'); return __until(() => !__S.eventForm); })`,
    undefined,
    0,
  ],
  [
    'links event moved',
    `return __back().then(() => __lk('[Lunch](dude://event/cl?day=' + __day(21) + ')')).then(__lkGo).then(() => __until(() => __toast() === 'event not here now. moved or gone.')).then(() => { const d = new Date(__S.calDay), w = new Date(); w.setDate(w.getDate() + 21); if (__S.screen !== 'calendar' || d.toDateString() !== w.toDateString() || __S.eventForm) throw new Error(__S.screen + ' ' + d + ' ' + !!__S.eventForm); })`,
    undefined,
    0,
  ],
  // reading, a click: the board with the todo open (the board seeds the demo's todos first); one not here is said
  [
    'links follow todo',
    `const click = (s) => { const c = document.querySelector('.nt-body .cm-content'), v = __ed(c).view, r = v.coordsAtPos(v.state.doc.toString().indexOf(s) + 2); c.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: r.left + 1, clientY: (r.top + r.bottom) / 2 })); }; document.activeElement?.blur(); __key('3'); return __until(() => __S.screen === 'board').then(__back).then(() => __lk('[Todo](dude://todo/demo1)')).then(() => { click('[Todo]'); return __until(() => __S.screen === 'board' && __S.todoForm?.id === 'demo1'); }).then(() => { document.activeElement?.blur(); __key('Escape'); return __until(() => !__S.todoForm); }).then(__back).then(() => __lk('[None](dude://todo/nope)')).then(() => { click('[None]'); return __until(() => __toast() === 'todo not here. todos stay on one computer.'); }).then(() => { if (__S.screen !== 'notes') throw new Error('on ' + __S.screen); })`,
    undefined,
    0,
  ],
  // the side pane on the person, till J takes it on to the next mail's sender
  [
    'links follow person',
    `const em = () => document.querySelector('.contact .em')?.textContent, nm = () => document.querySelector('.contact .nm')?.textContent; return __lk('[@Pat](dude://person/sam.rivera@gmail.com)').then(__lkGo).then(() => __until(() => (__S.screen === 'list' || __S.screen === 'thread') && nm() === 'Pat' && em() === 'sam.rivera@gmail.com')).then(() => { document.activeElement?.blur(); __key('j'); return __until(() => nm() !== 'Pat' && em() && em() !== 'sam.rivera@gmail.com'); })`,
    undefined,
    0,
  ],
  // a dude link drawn as a link, its address dimmed
  [
    'links look',
    `return __back().then(() => { const l = [...document.querySelectorAll('.nt-body .cm-wl')].find((x) => x.textContent.includes('dude://person')), a = l?.querySelector('.cm-dude-addr'); if (!l || a?.textContent !== '](dude://person/sam.rivera@gmail.com)') throw new Error('link ' + l?.outerHTML); if (getComputedStyle(a).color === getComputedStyle(l).color) throw new Error('address not dimmed'); })`,
    undefined,
    0,
  ],
  // main's search failing: said, and the note stays
  [
    'links mail find fail',
    `__B.mailByMid = () => Promise.reject(new Error('boom')); return __back().then(() => __lk('[Fail](dude://mail/fail@x)')).then(__lkGo).then(() => __until(() => __toast()?.startsWith('mail find fail: '))).then(() => { __B.mailByMid = __mbm; if (__S.screen !== 'notes') throw new Error('on ' + __S.screen); })`,
    undefined,
    0,
  ],
  // nothing found, a folder past the inbox not answering: said so, not a plain miss
  [
    'links mail unsure',
    `__B.mailByMid = () => Promise.resolve('unsure'); return __back().then(() => __lk('[Unsure](dude://mail/unsure@x)')).then(__lkGo).then(() => __until(() => __toast() === 'mail not here. some folders no answer.')).then(() => { __B.mailByMid = __mbm; if (__S.screen !== 'notes') throw new Error('on ' + __S.screen); })`,
    undefined,
    0,
  ],
  // the person pinned is let go once J moves on: K back shows the mail's own sender, and the day pane is left as it was
  [
    'links person j k',
    `const nm = () => document.querySelector('.contact .nm')?.textContent; return __lk('[@Pat](dude://person/sam.rivera@gmail.com)').then(__lkGo).then(() => __until(() => nm() === 'Pat')).then(() => { document.activeElement?.blur(); __key('j'); return __until(() => nm() && nm() !== 'Pat'); }).then(() => { __key('k'); return __until(() => !__S.person && nm() && nm() !== 'Pat'); }).then(__back)`,
    undefined,
    0,
  ],
  // @ at a word's start: people, typing goes on; Enter writes the link
  [
    'links at',
    `const c = '.nt-body .cm-content', sg = () => (__S.sugg?.items || []).map((i) => i.label).join('|'), wait = (ms) => new Promise((ok) => setTimeout(ok, ms)); __key('Enter'); return __until(() => __S.notes.edit && document.activeElement === document.querySelector(c)).then(() => { __typeAt(c, ' @pa'); return __until(() => sg().split('|').includes('Jun Park')); }).then(() => { if (__S.sugg.items.length > 6) throw new Error('many ' + sg()); __typeAt(c, 'rk'); return __until(() => sg() === 'Jun Park'); }).then(() => { __key('Enter'); return __until(() => !__S.sugg && __val(c).includes(' [@Jun Park](dude://person/jun.park@example.org)')); })`,
    undefined,
    0,
  ],
  // a space after the name: the name is done, the list shuts, and Enter is a new line, never Jun's link
  [
    'links at space',
    `const c = '.nt-body .cm-content', sg = () => (__S.sugg?.items || []).map((i) => i.label).join('|'), n = () => __val(c).split('dude://person/jun.park').length, was = n(); __typeAt(c, ' ping @jun'); return __until(() => sg().split('|').includes('Jun Park')).then(() => { __typeAt(c, ' '); return __until(() => !__S.sugg); }).then(() => { __key('Enter'); return __until(() => __val(c).includes('ping @jun \\n')); }).then(() => { if (n() !== was || __S.sugg) throw new Error(JSON.stringify(__val(c).slice(-80))); })`,
    undefined,
    0,
  ],
  // an address, a name no one has and a bare @: no list, and Enter after the @ is a new line; Esc stops editing
  [
    'links at no',
    `const c = '.nt-body .cm-content', sg = () => (__S.sugg?.items || []).map((i) => i.label).join('|'), wait = (ms) => new Promise((ok) => setTimeout(ok, ms)); __typeAt(c, ' ann@aal'); return wait(150).then(() => { if (__S.sugg) throw new Error('address ' + sg()); __typeAt(c, ' @zzzz'); return wait(150); }).then(() => { if (__S.sugg) throw new Error('zzzz ' + sg()); __typeAt(c, ' @'); return wait(150); }).then(() => { if (__S.sugg) throw new Error('bare @ ' + sg()); const was = __val(c).split('dude://person/').length; __key('Enter'); return wait(100).then(() => { if (!__val(c).includes(' @\\n') || __val(c).split('dude://person/').length !== was) throw new Error(JSON.stringify(__val(c).slice(-80))); }); }).then(() => { __key('Escape'); return __until(() => !__S.notes.edit); })`,
    undefined,
    0,
  ],
  // Copy Link on the mail in the reader
  [
    'links copy',
    `navigator.clipboard.writeText = (t) => ((window.__clip = t), Promise.resolve()); return __demo.search('Bucket quota').then((r) => { window.__bq = r.threads[0].mids.map((m) => m.slice(1, -1)); return __lk('[Bucket](dude://mail/' + __bq[0] + ')'); }).then(__lkGo).then(() => __until(() => __S.screen === 'thread' && __S.open?.subject === 'Bucket quota' && __S.msgs.length)).then(() => __cmd('Copy Link')).then(() => __until(() => __toast() === 'link copied.')).then(() => { const m = /^\\[Bucket quota\\]\\(dude:\\/\\/mail\\/(.+)\\)$/.exec(__clip); if (!m || !__bq.includes(m[1])) throw new Error('copied ' + __clip); })`,
    undefined,
    0,
  ],
  // Add to Note on it: the line at Weekly's end, the reader still there
  [
    'links add',
    `const pick = (t) => __until(() => [...document.querySelectorAll('.cmd li')].find((l) => l.querySelector('.t')?.textContent === t)).then((r) => r.click()); window.__addTo = (q, row) => __cmd('Add to Note').then(() => __until(() => document.querySelector('.cmd input') && __S.overlay?.mode === 'addnote')).then(() => { __type('.cmd input', q); return pick(row); }); return __addTo('Weekly', 'Weekly').then(() => __until(() => __toast() === 'added to Weekly.')).then(() => { const t = __S.notes.files['work/Weekly.md']; if (t !== 'talk to [[Maya]] about [[Plan Q1]].\\n' + __clip.replace(/^/, '- ') + '\\n') throw new Error('Weekly ' + JSON.stringify(t)); if (__S.screen !== 'thread' || __S.open?.subject !== 'Bucket quota') throw new Error('on ' + __S.screen); })`,
    undefined,
    0,
  ],
  // the target open with typing not saved yet: both kept, in the note itself, no other copy
  [
    'links add open dirty',
    `const n = Object.keys(__S.notes.files).length; return __back().then(() => { __key('Enter'); return __until(() => __S.notes.edit); }).then(() => { __typeAt('.nt-body .cm-content', 'qqzz'); document.activeElement?.blur(); __key('1'); return __until(() => __S.screen === 'list' || __S.screen === 'thread'); }).then(() => __addTo('Welcome', 'Welcome')).then(() => __until(() => __toast() === 'added to Welcome.' && /qqzz[\\s\\S]*\\n- \\[[^\\n]*\\]\\(dude:\\/\\/mail\\/[^\\n]+\\)\\n$/.test(__S.notes.files['Welcome.md'] || ''), 3000)).then(() => { const k = Object.keys(__S.notes.files); if (k.length !== n || k.some((p) => p.includes('other copy'))) throw new Error('files ' + k); })`,
    undefined,
    0,
  ],
  // the target open on screen when the line lands (4 pressed while a slow save is answered): its editor takes it, the caret stays
  [
    'links add open editor',
    `const c = '.nt-body .cm-content', w = __notes.write, lines = (t) => t.split('- [Bucket quota](').length; let head, was; __notes.write = function (...a) { return new Promise((ok) => setTimeout(ok, 1500)).then(() => w.apply(this, a)); }; return __back().then(() => { __key('Enter'); return __until(() => __S.notes.edit); }).then(() => { __typeAt(c, 'ww'); was = lines(__val(c)); document.activeElement?.blur(); __key('1'); return __until(() => __S.screen === 'list' || __S.screen === 'thread'); }).then(() => { __toasted = []; return __addTo('Welcome', 'Welcome'); }).then(() => { __key('4'); return __until(() => __S.screen === 'notes' && document.querySelector(c)); }).then(() => { head = __ed(document.querySelector(c)).view.state.selection.main.head; if (__toasted.length) throw new Error('landed before the mount: ' + __toasted); return __until(() => __toasted.includes('added to Welcome.'), 3000); }).then(() => { const v = __ed(document.querySelector(c)).view, t = v.state.doc.toString(); if (!t.includes('ww') || lines(t) !== was + 1 || !/\\]\\(dude:\\/\\/mail\\/[^\\n]+\\)\\n$/.test(t)) throw new Error('editor ' + JSON.stringify(t.slice(-120))); if (v.state.selection.main.head !== head) throw new Error('caret ' + head + ' to ' + v.state.selection.main.head); return __until(() => __S.notes.files['Welcome.md'] === __val(c) && !__S.notes.dirty, 4000); }).finally(() => { __notes.write = w; })`,
    undefined,
    0,
  ],
  // an event's pane: a new note made with the line, its link carrying the day
  [
    'links add new',
    `document.activeElement?.blur(); __key('2'); return __until(() => __S.screen === 'calendar').then(() => { __key('t'); return __until(() => document.querySelector('.cal-ev') && [...document.querySelectorAll('.cal-ev')].some((c) => c.textContent.includes('Lunch with Jun'))); }).then(() => { __ev_click('Lunch with Jun'); return __until(() => __S.eventForm?.uid === 'cl'); }).then(() => __addTo('Lunch log', 'New Note: Lunch log')).then(() => __until(() => __toast() === 'added to Lunch log.')).then(() => { const t = __S.notes.files['Lunch log.md']; if (!/^- \\[Lunch with Jun\\]\\(dude:\\/\\/event\\/cl\\?day=\\d{4}-\\d{2}-\\d{2}\\)\\n$/.test(t || '')) throw new Error('Lunch log ' + JSON.stringify(t)); if (__S.screen !== 'calendar' || !__S.eventForm) throw new Error('left'); document.activeElement?.blur(); __key('Escape'); return __until(() => !__S.eventForm); })`,
    undefined,
    0,
  ],
  // an event just made, its iCalUID not here yet: said, no link
  [
    'links event no id',
    `document.activeElement?.blur(); __ev_click('Lunch with Jun'); return __until(() => __S.eventForm?.uid === 'cl').then(() => { __change(() => { __S.eventForm.uid = undefined; }); return __cmd('Copy Link'); }).then(() => __until(() => __toast() === 'event has no id yet. try again soon.')).then(() => { document.activeElement?.blur(); __key('Escape'); return __until(() => !__S.eventForm); })`,
    undefined,
    0,
  ],
  // the board's picked todo
  [
    'links add todo',
    `document.activeElement?.blur(); __key('3'); return __until(() => __S.screen === 'board' && document.querySelector('.tb')).then(() => __until(() => { if (__S.todoSel && __todo(__S.todoSel)) return true; __key('Tab'); return false; })).then(() => __addTo('Weekly', 'Weekly')).then(() => __until(() => __toast() === 'added to Weekly.' && (__S.notes.files['work/Weekly.md'] || '').endsWith('](dude://todo/' + __S.todoSel + ')\\n'))).then(() => { if (__S.screen !== 'board') throw new Error('on ' + __S.screen); })`,
    undefined,
    0,
  ],
  // Weekly's save failed and held: the line goes after its held text, the one save writes both, no other copy
  [
    'links add held',
    `const w = __notes.write, n = Object.keys(__S.notes.files).length; let fail = 1; __notes.write = function (...a) { return fail-- > 0 ? Promise.reject(new Error('disk gone')) : w.apply(this, a); }; document.activeElement?.blur(); __key('4'); return __until(() => __S.screen === 'notes').then(() => { __click('[data-note="work/Weekly.md"]'); return __until(() => __S.notes.open === 'work/Weekly.md'); }).then(() => { __key('Enter'); return __until(() => __S.notes.edit); }).then(() => { __typeAt('.nt-body .cm-content', 'hh'); document.activeElement?.blur(); __key('Escape'); __click('[data-note="Welcome.md"]'); return __until(() => __S.notes.open === 'Welcome.md' && __toast()?.startsWith('save fail: disk gone. trying again.')); }).then(() => { document.activeElement?.blur(); __key('3'); return __until(() => __S.screen === 'board'); }).then(() => __addTo('Weekly', 'Weekly')).then(() => __until(() => __toast() === 'added to Weekly. not saved yet. trying again.')).then(() => __until(() => { const t = __S.notes.files['work/Weekly.md'] || ''; return t.includes('hh') && t.endsWith('](dude://todo/' + __S.todoSel + ')\\n') && t.split('dude://todo/' + __S.todoSel).length === 3; }, 5000)).then(() => { const k = Object.keys(__S.notes.files); if (k.length !== n || k.some((p) => p.includes('other copy'))) throw new Error('files ' + k); }).finally(() => { __notes.write = w; })`,
    undefined,
    0,
  ],
  // in notes: Weekly links Bucket quota (links add), and Welcome does too (links copy). → goes in, Enter opens it for
  // reading, 1 comes back. __bqr: Weekly's Bucket link followed; __welcome: 4, onto Welcome
  [
    'links back mail',
    `const b = () => document.querySelector('.thread .in-notes [data-note="work/Weekly.md"]'); window.__welcome = () => { document.activeElement?.blur(); __key('4'); return __until(() => __S.screen === 'notes').then(() => { __click('[data-note="Welcome.md"]'); return __until(() => __S.notes.open === 'Welcome.md'); }); }; window.__bqr = () => { document.activeElement?.blur(); __key('4'); return __until(() => __S.screen === 'notes').then(() => { __click('[data-note="work/Weekly.md"]'); return __until(() => __S.notes.open === 'work/Weekly.md'); }).then(() => __until(() => { if (document.querySelector('.nt-body .cm-wl-on')?.textContent.includes('dude://mail')) return true; __key('Tab'); return false; })).then(() => { __key('Enter'); return __until(() => __S.screen === 'thread' && __S.open?.subject === 'Bucket quota' && __S.msgs.length); }); }; return __bqr().then(() => __until(b)).then(() => { if (b().closest('.in-notes').firstElementChild.textContent !== 'in notes:' || b().textContent !== 'Weekly') throw new Error(b().closest('.in-notes').outerHTML); __key('ArrowRight'); if (document.activeElement !== b()) throw new Error('focus on ' + document.activeElement?.outerHTML.slice(0, 120)); __key('Enter'); return __until(() => __S.screen === 'notes' && __S.notes.open === 'work/Weekly.md'); }).then(() => { if (__S.notes.edit) throw new Error('editing'); document.activeElement?.blur(); __key('1'); return __until(() => __S.screen === 'thread' && __S.open?.subject === 'Bucket quota' && !!b()); })`,
    undefined,
    0,
  ],
  [
    'links back click',
    `document.querySelector('.thread .in-notes [data-note="work/Weekly.md"]').click(); return __until(() => __S.screen === 'notes' && __S.notes.open === 'work/Weekly.md').then(() => { document.activeElement?.blur(); __key('1'); return __until(() => __S.screen === 'thread' && __S.open?.subject === 'Bucket quota'); })`,
    undefined,
    0,
  ],
  // at 1100 px the side pane is hidden: → J K walk the reader's notes alone, J at the last stays on it
  ['links back narrow', 'resize:1100', '.thread .in-notes', 400],
  [
    'links back narrow j',
    `const b = [...document.querySelectorAll('.thread .in-notes [data-note]')]; document.activeElement?.blur(); __key('ArrowRight'); if (document.activeElement !== b[0]) throw new Error('→ to ' + document.activeElement?.outerHTML.slice(0, 120)); for (const _ of b) __key('j'); if (document.activeElement !== b.at(-1)) throw new Error('J to ' + document.activeElement?.outerHTML.slice(0, 120)); __key('k'); if (b.length > 1 && document.activeElement !== b.at(-2)) throw new Error('K to ' + document.activeElement?.outerHTML.slice(0, 120)); __key('Escape');`,
  ],
  ['links back wide', 'resize:1400', '.thread .in-notes', 400],
  // the event's pane: its notes, a note renamed by another app follows
  [
    'links back event',
    `const n = (p) => document.querySelector('.evform .in-notes [data-note="' + p + '"]'); document.activeElement?.blur(); __key('2'); return __until(() => __S.screen === 'calendar' && [...document.querySelectorAll('.cal-ev')].some((c) => c.textContent.includes('Lunch with Jun'))).then(() => { __ev_click('Lunch with Jun'); return __until(() => __S.eventForm?.uid === 'cl' && n('Lunch log.md')); }).then((b) => { if (b.textContent !== 'Lunch log' || b.closest('.in-notes').firstElementChild.textContent !== 'in notes:') throw new Error(b.closest('.in-notes').outerHTML); __notes.outside.move('Lunch log.md', 'Lunch notes.md'); return __until(() => n('Lunch notes.md')?.textContent === 'Lunch notes' && !n('Lunch log.md')); }).then(() => { document.activeElement?.blur(); __key('Escape'); return __until(() => !__S.eventForm); })`,
    undefined,
    0,
  ],
  // a series: every date has its notes, by its iCalUID; the link's day is next year's
  [
    'links back series',
    `const ny = new Date(); ny.setFullYear(ny.getFullYear() + 1); const n = () => document.querySelector('.evform .in-notes [data-note="Welcome.md"]'); return __welcome().then(() => __lk('[Team](dude://event/ty?day=' + __day(Math.round((ny - new Date()) / 864e5)) + ')')).then(__lkGo).then(() => __until(() => __S.screen === 'calendar' && __S.eventForm?.uid === 'ty' && n(), 3000)).then(() => { if (new Date(__S.calDay).getFullYear() !== ny.getFullYear()) throw new Error('day ' + new Date(__S.calDay)); window.__ny = __S.eventForm.id; document.activeElement?.blur(); __key('Escape'); return __until(() => !__S.eventForm); }).then(() => { __key('t'); return __until(() => [...document.querySelectorAll('.cal-chip')].find((c) => c.textContent.includes('Team day'))); }).then((c) => { c.click(); return __until(() => __S.eventForm?.uid === 'ty' && __S.eventForm.id !== __ny && n()); }).then(() => { document.activeElement?.blur(); __key('Escape'); return __until(() => !__S.eventForm); })`,
    undefined,
    0,
  ],
  // the todo's pane: its note opens; the form stays as typed, hidden on the notes (no pane there), and Esc there leaves
  // it be. 3 shows it again, as after 4
  [
    'links back todo',
    `const id = /dude:\\/\\/todo\\/([^)]+)\\)/.exec(__S.notes.files['work/Weekly.md'])[1], hidden = () => __S.screen === 'notes' && __S.todoForm?.id === id && !document.querySelector('.todo-pane'); document.activeElement?.blur(); __key('3'); return __until(() => __S.screen === 'board' && document.querySelector('[data-todo-id="' + id + '"]')).then((c) => { c.click(); return __until(() => __S.todoForm?.id === id && document.querySelector('.todo-pane .in-notes [data-note="work/Weekly.md"]')); }).then((b) => { __type('[data-todo="title"]', 'Typed, not saved'); b.click(); return __until(() => hidden() && __S.notes.open === 'work/Weekly.md'); }).then(() => { __key('Escape'); __key('Enter', { ctrlKey: true }); return new Promise((ok) => setTimeout(ok, 150)); }).then(() => { if (!hidden()) throw new Error('form let go on the notes'); __key('3'); return __until(() => __S.screen === 'board' && __val('[data-todo="title"]') === 'Typed, not saved'); }).then(() => { document.activeElement?.blur(); __key('4'); return __until(hidden); }).then(() => { __key('3'); return __until(() => __S.screen === 'board' && __val('[data-todo="title"]') === 'Typed, not saved'); }).then(() => { document.activeElement?.blur(); __key('Escape'); return __until(() => !__S.todoForm); }).then(() => { document.activeElement?.blur(); __key('4'); return __until(() => __S.screen === 'notes'); })`,
    undefined,
    0,
  ],
  // a todo form typed in, hidden on the notes: a todo or event link says so and drops nothing; one to that todo shows it
  [
    'links todo unsaved',
    `const t = '[data-todo="title"]', kept = () => __S.todoForm?.id === 'demo1' && __S.todoForm.title === 'Typed, kept', no = () => __until(() => __toast() === 'form open, not saved. save or close it first.').then(() => { if (__S.screen !== 'notes' || !kept()) throw new Error(__S.screen + ' ' + JSON.stringify(__S.todoForm?.title)); return __back(); }); document.activeElement?.blur(); __key('3'); return __until(() => __S.screen === 'board' && document.querySelector('[data-todo-id="demo1"]')).then((c) => { c.click(); return __until(() => __S.todoForm?.id === 'demo1' && document.querySelector(t)); }).then(() => { __type(t, 'Typed, kept'); return __welcome(); }).then(() => __lk('[Two](dude://todo/demo2)')).then(__lkGo).then(no).then(() => __lk('[Lunch](dude://event/cl?day=' + __day(0) + ')')).then(__lkGo).then(no).then(() => __lk('[One](dude://todo/demo1)')).then(__lkGo).then(() => __until(() => __S.screen === 'board' && __val(t) === 'Typed, kept'))`,
    undefined,
    0,
  ],
  // a person link over that form says so too, as the other kinds do, and drops nothing. On the mail the form shows in
  // the pane, and D there keeps it as typed
  [
    'links person unsaved',
    `const kept = () => __S.todoForm?.id === 'demo1' && __S.todoForm.title === 'Typed, kept'; return __welcome().then(() => __lk('[@Pat](dude://person/sam.rivera@gmail.com)')).then(__lkGo).then(() => __until(() => __toast() === 'form open, not saved. save or close it first.')).then(() => { if (__S.screen !== 'notes' || __S.person || !kept()) throw new Error(__S.screen + ' ' + JSON.stringify(__S.todoForm?.title)); document.activeElement?.blur(); __key('1'); return __until(() => (__S.screen === 'list' || __S.screen === 'thread') && document.querySelector('.todo-pane')).catch(() => { throw new Error(__S.screen + ' ' + document.querySelector('.pane')?.className); }); }).then(() => { document.activeElement?.blur(); __key('d'); return new Promise((ok) => setTimeout(ok, 150)); }).then(() => { if (!kept() || __val('[data-todo="title"]') !== 'Typed, kept') throw new Error('D replaced the form: ' + JSON.stringify(__S.todoForm?.title)); __change(() => { __S.todoForm = null; }); })`,
    undefined,
    0,
  ],
  // an event form typed in: its in notes button says so, and the form stays
  [
    'links back event typed',
    `const n = () => document.querySelector('.evform .in-notes [data-note="Lunch notes.md"]'); document.activeElement?.blur(); __key('2'); return __until(() => __S.screen === 'calendar').then(() => { __key('t'); return __until(() => [...document.querySelectorAll('.cal-ev')].some((c) => c.textContent.includes('Lunch with Jun'))); }).then(() => { __ev_click('Lunch with Jun'); return __until(() => __S.eventForm?.uid === 'cl' && n()); }).then(() => { __type('[data-e="title"]', 'Lunch, typed'); n().click(); return __until(() => __toast() === 'form open, not saved. save or close it first.'); }).then(() => { if (__S.screen !== 'calendar' || __S.eventForm?.title !== 'Lunch, typed') throw new Error(__S.screen + ' ' + __S.eventForm?.title); __change(() => { __S.eventForm = null; }); })`,
    undefined,
    0,
  ],
  // at 1200 px or less there is no side pane: a person link searches their mail
  ['links person narrow size', 'resize:1100', undefined, 400],
  [
    'links person narrow',
    `return __welcome().then(() => __lk('[@Pat](dude://person/sam.rivera@gmail.com)')).then(__lkGo).then(() => __until(() => __S.view === 'search' && __S.search?.q === 'from:sam.rivera@gmail.com' && !__S.loading).catch(() => { throw new Error(__S.screen + ' ' + __S.view + ' ' + JSON.stringify(__S.search)); })).then(() => { if (__S.person) throw new Error('pinned'); document.activeElement?.blur(); __key('Escape'); return __until(() => !__S.search); }).then(() => { if (__S.screen === 'thread') __key('Escape'); return __until(() => __S.screen === 'list' && __S.view === 'inbox' && !__S.loading); })`,
    undefined,
    0,
  ],
  ['links person wide', 'resize:1400', undefined, 400],
  // an event kept here (ev and a number) not found: made on another computer
  [
    'links event here only',
    `return __welcome().then(() => __lk('[Mine](dude://event/ev1700000000000?day=' + __day(0) + ')')).then(__lkGo).then(() => __until(() => __toast() === 'event made on another computer. links to it work there only.'))`,
    undefined,
    0,
  ],
  // the person pane: Welcome links Jun Park (links at); → then J reach it, Enter opens it
  [
    'links back person',
    `const n = () => document.querySelector('.contact [data-note="Welcome.md"]'); document.activeElement?.blur(); __key('1'); return __until(() => __S.screen === 'list' || __S.screen === 'thread').then(() => { if (__S.screen === 'thread') __key('Escape'); return __until(() => __S.screen === 'list' && [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Lunch on Friday?'))); }).then((r) => { r.click(); return __until(() => __S.open?.from.address === 'jun.park@example.org' && n()); }).then(() => { if (n().closest('.sec').querySelector('.sec-h').textContent.trim() !== 'in notes' || n().textContent !== 'Welcome') throw new Error(n().closest('.sec').outerHTML); document.activeElement?.blur(); __key('ArrowRight'); if (!document.activeElement?.closest('.contact')) throw new Error('→ to ' + document.activeElement?.outerHTML.slice(0, 120)); return __until(() => { if (document.activeElement === n()) return true; __key('j'); return false; }); }).then(() => { __key('Enter'); return __until(() => __S.screen === 'notes' && __S.notes.open === 'Welcome.md'); })`,
    undefined,
    0,
  ],
  // Weekly in the trash: gone from the reader's in notes; Welcome stays
  [
    'links back trash',
    `const q = (p) => document.querySelector('.thread .in-notes [data-note="' + p + '"]'); return __bqr().then(() => __until(() => q('work/Weekly.md'))).then(() => { __key('4'); return __until(() => __S.screen === 'notes' && __S.notes.open === 'work/Weekly.md'); }).then(() => { __key('#'); return __until(() => !('work/Weekly.md' in __S.notes.files)); }).then(() => { __key('1'); return __until(() => __S.screen === 'thread' && __S.open?.subject === 'Bucket quota' && q('Welcome.md')); }).then(() => { if (q('work/Weekly.md') || document.querySelector('.thread .in-notes [data-note^=".trash/"]')) throw new Error(document.querySelector('.thread .in-notes').outerHTML); })`,
    undefined,
    0,
  ],
  // signed in, a folder there, 4 never pressed: the notes read 2 s on, and the reader has its in notes
  ['links back reload', 'location.reload()', undefined, 0],
  [
    'links back before 4',
    `return __until(() => window.__opened && document.querySelector('[data-a="start"]')).then(() => __notes.useHome()).then(() => __B.accounts()).then((a) => { __opened(a); return __until(() => __S.screen === 'list' && __S.threads.find((t) => t.subject.startsWith('Room booking'))); }).then((t) => { __notes.outside.put('Plans.md', '- [Room](dude://mail/' + t.mids[0].slice(1, -1) + ')\\n'); __notified(t.id); return __until(() => __S.screen === 'thread' && __S.open?.id === t.id && __S.msgs.length); }).then(() => __until(() => document.querySelector('.thread .in-notes [data-note="Plans.md"]'), 3000)).then(() => { if (__S.screen !== 'thread') throw new Error('on ' + __S.screen); })`,
    undefined,
    0,
  ],
  // the read at start failing: nothing said then (only logged); the 4 after reads again and says it
  ['links quiet reload', 'location.reload()', undefined, 0],
  [
    'links quiet start',
    `const said = []; new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => n.nodeType === 1 && said.push(n.textContent)))).observe(document.getElementById('toast'), { childList: true }); const o = __notes.open; return __until(() => window.__opened && document.querySelector('[data-a="start"]')).then(() => { __notes.open = () => Promise.reject(new Error('folder gone')); return __B.accounts(); }).then((a) => { __opened(a); return __until(() => __S.screen === 'list').then(() => new Promise((ok) => setTimeout(ok, 2600))); }).then(() => { if (said.some((t) => t.startsWith('notes fail'))) throw new Error('said at start: ' + said); document.activeElement?.blur(); __key('4'); return __until(() => __toast() === 'notes fail: folder gone'); }).finally(() => { __notes.open = o; })`,
    undefined,
    0,
  ],
];

const HELPERS = `
// what the page still has coming, which __quiet waits on: the timers set and not yet run or cleared (id: when due; an
// interval's next tick), the backend's answers and the looks worker's not yet come, and whether the DOM changed since
// the last look. Quiet sees nothing else: not a timer set before these helpers (the app's boot timers, on each reload
// too), __notes, FileReader, the clipboard, a frame's navigation, nor rAF chains of two hops or more with no DOM change
// between. A step that starts one of those and checks what it did in the next step sleeps its whole wait (sleep:)
window.__q = { timers: new Map(), calls: 0, jobs: 0, changed: false, late: null };
{
  const set = setTimeout, clear = clearTimeout, every = setInterval, clearIv = clearInterval, q = __q;
  q.set = set.bind(window); // __quiet's own waits, not counted
  q.clear = clear.bind(window);
  window.setTimeout = (f, ms = 0, ...a) => {
    const id = set(() => {
      q.timers.delete(id);
      if (q.late) q.late.timers++;
      f(...a);
    }, ms);
    q.timers.set(id, performance.now() + Math.max(0, Number(ms) || 0));
    return id;
  };
  window.setInterval = (f, ms = 0, ...a) => {
    const due = () => performance.now() + Math.max(0, Number(ms) || 0);
    const id = every(() => {
      q.timers.set(id, due()); // before f: f may clear it
      if (q.late) q.late.timers++;
      f(...a);
    }, ms);
    q.timers.set(id, due());
    return id;
  };
  window.clearTimeout = (id) => (q.timers.delete(id), clear(id));
  window.clearInterval = (id) => (q.timers.delete(id), clearIv(id));
  // each backend call, its answer awaited on the side: the promise the app gets is the backend's own
  for (const k of Object.keys(__B)) {
    const f = Object.getOwnPropertyDescriptor(__B, k)?.value;
    if (typeof f !== 'function') continue;
    __B[k] = function (...a) {
      const r = f.apply(this, a);
      if (typeof r?.then === 'function') {
        q.calls++;
        if (q.late) q.late.what.push('call ' + k);
        const done = () => q.calls--;
        r.then(done, done);
      }
      return r;
    };
  }
  // a worker answers each message once (looks-worker.ts), unless it is ended first
  const post = Worker.prototype.postMessage, end = Worker.prototype.terminate, asked = new WeakMap();
  Worker.prototype.postMessage = function (...a) {
    if (!asked.has(this)) {
      this.addEventListener('message', () => asked.get(this) > 0 && (asked.set(this, asked.get(this) - 1), q.jobs--));
    }
    asked.set(this, (asked.get(this) || 0) + 1);
    q.jobs++;
    return post.apply(this, a);
  };
  Worker.prototype.terminate = function () {
    q.jobs -= asked.get(this) || 0;
    asked.set(this, 0);
    return end.call(this);
  };
  // on only while __quiet waits: the steps' own js (some time themselves) runs without it
  q.dom = new MutationObserver((l) => {
    q.changed = true;
    if (q.late) {
      q.late.dom += l.length;
      for (const m of l.slice(0, Math.max(0, 3 - q.late.what.length))) {
        const e = m.target.nodeType === 1 ? m.target : m.target.parentElement;
        q.late.what.push(m.type + ' ' + e?.tagName + '.' + String(e?.className).slice(0, 40) + ' ' + (m.attributeName || ''));
      }
    }
  });
}
// what is still coming, if anything: a timer due by end, a backend or worker answer, a running animation or transition
// (one that ends changes classes and the store), a picture or a mail's frame still loading (it grows the frame)
window.__busy = (end) => {
  if (__q.calls > 0) return 'calls';
  if (__q.jobs > 0) return 'jobs';
  if ([...__q.timers.values()].some((due) => due <= end)) return 'timers';
  if (document.getAnimations().some((a) => a.playState === 'running' && a.effect?.getComputedTiming().endTime !== Infinity)) return 'animations';
  // a frame of another origin (a sandboxed one) has no document to look at
  const docs = [document, ...[...document.querySelectorAll('iframe')].map((f) => f.contentDocument).filter(Boolean)];
  if (docs.some((d) => d.readyState !== 'complete' || [...d.images].some((i) => !i.complete))) return 'loading';
  // a new mail frame shows a done about:blank until its srcdoc page comes
  if ([...document.querySelectorAll('iframe[srcdoc]')].some((f) => f.contentDocument?.URL === 'about:blank')) return 'loading';
  return '';
};
// a step's wait: until nothing is coming before the step's own wait runs out, the window is as wide as asked, and the
// DOM stayed as it was for two frames in a row; or until that wait runs out. 'audit' then waits the rest out and
// counts what came after all
window.__quiet = (ms, audit, width) =>
  new Promise((ok) => {
    const t0 = performance.now(), end = t0 + ms;
    let calm = 0,
      last = '',
      done = false;
    const finish = (r) => {
      done = true;
      __q.clear(stop);
      __q.dom.disconnect();
      ok(r);
    };
    // with no frames (a hidden page) look never runs: the ceiling still ends the wait
    const stop = __q.set(() => done || finish({ why: 'ceiling', at: performance.now() - t0, busy: last || 'no frames' }), ms + 50);
    __q.changed = false;
    __q.dom.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
    const look = () => {
      if (done) return;
      const now = performance.now(), busy = __busy(end) || (__q.changed && 'dom') || (width && innerWidth !== width && 'width');
      if (now >= end) return finish({ why: 'ceiling', at: now - t0, busy: busy || last });
      __q.changed = false;
      calm = busy ? 0 : calm + 1;
      last = busy || last;
      if (calm < 2) return requestAnimationFrame(look);
      if (!audit) return finish({ why: 'quiet', at: now - t0, busy: last });
      done = true;
      __q.clear(stop);
      const late = (__q.late = { dom: 0, timers: 0, what: [] });
      __q.set(() => {
        __q.late = null;
        finish({ why: 'quiet', at: now - t0, busy: last, late });
      }, end - now);
    };
    requestAnimationFrame(look);
  });
// the board's columns all show whole (no scroll), and the side pane is shown or hidden as asked (IM2, UR1)
window.__boardFits = (pane) => {
  const g = document.querySelector('.tb-cols'), r = g.getBoundingClientRect(), cols = [...g.querySelectorAll('.tb-col')];
  const out = cols.filter((c) => c.getBoundingClientRect().right > r.right + 1 || c.getBoundingClientRect().left < r.left - 1);
  const shown = getComputedStyle(document.querySelector('.pane.board-side')).display !== 'none';
  if (out.length || g.scrollWidth > g.clientWidth + 1 || shown !== pane) throw new Error(innerWidth + 'px: ' + out.length + ' of ' + cols.length + ' columns cut, scroll ' + g.scrollWidth + '/' + g.clientWidth + ', pane ' + shown);
};
window.__key = (key, o = {}) =>
  (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...o }));
// Enter as the browser does it: on a button, its click, unless the keydown was taken
window.__enter = () => {
  const el = document.activeElement || document.body;
  if (el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })) && el.tagName === 'BUTTON') el.click();
};
// a writing box (editor.ts) takes the text as one typed edit, as a user's typing reaches it
window.__type = (sel, value) => {
  const el = document.querySelector(sel);
  if (!el) throw new Error('no ' + sel);
  el.focus();
  const ed = window.__ed?.(el);
  if (ed) {
    ed.view.dispatch({ changes: { from: 0, to: ed.view.state.doc.length, insert: value }, userEvent: 'input.type' });
    return;
  }
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
};
// typed at a writing box's caret, as a key press puts it in (over a selection)
window.__typeAt = (sel, text) => {
  const el = document.querySelector(sel);
  if (!el) throw new Error('no ' + sel);
  el.focus();
  const v = __ed(el).view, r = v.state.selection.main;
  v.dispatch({ changes: { from: r.from, to: r.to, insert: text }, selection: { anchor: r.from + text.length }, userEvent: 'input.type' });
};
// a row's pills as their hover says them, and its text
window.__pills = (f) => [...document.querySelectorAll('[data-c="' + f + '"] .cm-pill')].map((p) => p.title);
// a window without the system's focus gets no focus events: send them as a focused one would
window.__focus = (sel) => {
  const el = document.querySelector(sel), was = document.activeElement;
  if (!el) throw new Error('no ' + sel);
  el.focus();
  if (!document.hasFocus() && was !== el) {
    was?.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: el }));
    el.dispatchEvent(new FocusEvent('focusin', { bubbles: true, relatedTarget: was }));
  }
};
window.__val = (sel) => {
  const el = document.querySelector(sel);
  const ed = window.__ed?.(el);
  return ed ? ed.text() : el?.value;
};
window.__click = (sel) => {
  const el = document.querySelector(sel);
  if (!el) throw new Error('no ' + sel);
  el.click();
};
// the theme's --brand as a computed colour
window.__brand = () => {
  const t = document.createElement('i');
  t.style.color = 'var(--brand)';
  document.body.append(t);
  const c = getComputedStyle(t).color;
  t.remove();
  return c;
};
// every key a tooltip or a key cap shows is a command's (or a plain key's): its title's own when it has one
window.__tips = () => {
  const rows = __keys(), bad = [];
  for (const el of document.querySelectorAll('button, [role="button"], [data-a]')) {
    for (const s of [el.title, el.getAttribute('aria-label')]) {
      const m = s && /^(.*) \\(([^()]+)\\)$/.exec(s);
      if (m && !rows.some((r) => r.k === m[2] && (r.t === m[1] || !rows.some((x) => x.t === m[1])))) bad.push(s);
    }
  }
  for (const k of document.querySelectorAll('.key')) {
    if (!k.closest('.keys') && !rows.some((r) => r.k.split('+').includes(k.textContent))) bad.push('cap ' + k.textContent);
  }
  if (bad.length) throw new Error('keys with no command: ' + [...new Set(bad)].join(', '));
};
// every field shown has a name a screen reader says, not only a placeholder that goes once it's filled (IM9)
window.__named = () => {
  const bad = [...document.querySelectorAll('input:not([type="hidden"]), textarea, [contenteditable="true"]')].filter(
    (el) => el.getClientRects().length && !el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby') && ![...(el.labels || [])].some((l) => l.textContent.trim()),
  );
  if (bad.length) throw new Error('fields with no name: ' + bad.map((el) => el.outerHTML.slice(0, 90)).join(', '));
};
// every button shown takes a click 24px across, the board's tick ring by its ::after (IM14)
window.__targets = () => {
  const bad = [...document.querySelectorAll('button')]
    .filter((b) => b.getClientRects().length && !b.classList.contains('tb-ring'))
    .map((b) => [b, b.getBoundingClientRect()])
    .filter(([, r]) => r.width < 24 || r.height < 24);
  if (bad.length) throw new Error('small targets: ' + bad.map(([b, r]) => (b.dataset.a || b.className || b.textContent.trim()) + ' ' + Math.round(r.width) + '×' + Math.round(r.height)).join(', '));
};
// an element's text against what is drawn under it, as WCAG counts contrast: its colour, then each background and
// opacity up the page, composited (a fading box fades its text and its fill alike)
window.__contrast = (el) => {
  const rgba = (s) => {
    const v = s.match(/[\\d.]+/g).map(Number), x = s.startsWith('color(') ? 255 : 1;
    return [v[0] * x, v[1] * x, v[2] * x, v[3] ?? 1];
  };
  const over = (a, b) => {
    const o = a[3] + b[3] * (1 - a[3]);
    return o ? [0, 1, 2].map((i) => (a[i] * a[3] + b[i] * b[3] * (1 - a[3])) / o).concat(o) : [0, 0, 0, 0];
  };
  let t = rgba(getComputedStyle(el).color), g = [0, 0, 0, 0];
  for (let e = el; e; e = e.parentElement) {
    const s = getComputedStyle(e), b = rgba(s.backgroundColor);
    t = over(t, b);
    g = over(g, b);
    t[3] *= Number(s.opacity);
    g[3] *= Number(s.opacity);
  }
  const lum = (c) => over(c, [255, 255, 255, 1]).slice(0, 3).map((v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const [hi, lo] = [lum(t), lum(g)].sort((a, b) => b - a);
  return (hi + 0.05) / (lo + 0.05);
};
// the finite animations running now, ended: a card still fading in measures fainter than it is
window.__settled = () => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity).map((a) => a.finished.catch(() => {})));
window.__toast = () => [...document.querySelectorAll('#toast > div')].at(-1)?.textContent ?? '';
// a step's wait: resolves with f()'s first true value, checked every 20 ms (a throw counts as not yet); fails after ms,
// 1 s so a failing step says so soon. A wait on a timer of its own (an undo, a slow stub) gives its own ms
// the calendar's note, as it reads (none: null)
window.__note = () => document.querySelector('.cal-note')?.textContent ?? null;
window.__until = (f, ms = 1000) =>
  new Promise((ok, no) => {
    const t0 = Date.now();
    const tick = () => {
      let v;
      try {
        v = f();
      } catch {}
      if (v) return ok(v);
      if (Date.now() - t0 > ms) return no(new Error('waited for ' + String(f).slice(6, 160)));
      setTimeout(tick, 20);
    };
    tick();
  });
// a command that must refuse with exactly this error, thrown or rejected
window.__fails = async (id, v, msg) => {
  try {
    await __run(id, v);
  } catch (e) {
    if (e.message === msg) return;
    throw new Error(id + ': ' + e.message);
  }
  throw new Error(id + ' ran');
};
// a palette command by its exact name, as a click on its row
window.__cmd = async (t) => {
  __key('k', { ctrlKey: true });
  await __until(() => document.querySelector('.cmd input'));
  __type('.cmd input', t);
  const row = () => [...document.querySelectorAll('.cmd li')].find((l) => l.querySelector('.t')?.textContent === t);
  await __until(row).catch(() => {
    throw new Error('no palette row ' + t);
  });
  row().click();
};
// the calendar writes asked of the backend: mail on an event must make none
window.__calWrites = [];
for (const k of ['calCreate', 'calUpdate', 'calUpdateSeries', 'calDelete', 'calDeleteSeries']) {
  const f = __B[k];
  if (f) __B[k] = (...a) => (__calWrites.push(k), f.apply(__B, a));
}
// a week block's click, by its title
window.__ev_click = (t) => [...document.querySelectorAll('.cal-ev')].find((c) => c.textContent.includes(t)).click();
// a local YYYY-MM-DD, n days from today
window.__day = (n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
};
// 'ev calls': the backend answered n saves and the form is closed. Answered, not only asked: a block opened before the
// answer holds what was just saved, but the next step's notes come from the server's details
window.__evSaved = (n) => !__S.eventForm && __evCalls.filter((c) => c[0] !== 'calRoomsFree').length === n && __evAnswered === n;
// the probe event's block, opened once the week shows it; true when its form has the notes the server keeps
window.__evOpen = () => {
  if (__S.eventForm) return __val('[data-e="notes"]') === 'n1';
  const b = [...document.querySelectorAll('.cal-ev')].find((c) => c.textContent.includes('Probe ev'));
  b?.click();
  return false;
};
// a loaded event's id by its title
window.__evId = (title) => [...__S.cal.days.values()].flatMap((d) => d.list || []).find((x) => x.title === title)?.id;
// a kept todo by its id
window.__todo = (id) => JSON.parse(localStorage.getItem('dude:todos')).find((t) => t.id === id);`;

// what a mail's frame refuses by design ('frame …' and 'images …' steps): the browser logs each refusal as an error
const REFUSED = /^(?:Loading the image|Framing) '(?:file:|https?:\/\/weeklybyte\.example\/)/;

// Without Solid's development build nothing would warn and this test would pass whatever happens.
const bundle = fs.readdirSync(path.join(dist, 'assets')).filter((f) => f.endsWith('.js'));
if (!bundle.some((f) => fs.readFileSync(path.join(dist, 'assets', f), 'utf8').includes('STORE_WRITE_OUTSIDE_SETTER'))) {
  console.error(`smoke: ${dist} is not a development build (node build.mjs <dir> --dev)`);
  process.exit(1);
}
const problems: string[] = [];
// per step: its chapter, its js and wait times, how it waited ('poll', 'quiet', 'ceiling', 'sleep') and what last kept
// it busy
const times: Record<string, unknown>[] = [];
// A chapter that doesn't end in this long is stuck: the longest takes about CHAPTER_S s, and this is 1.5 times that, so
// a CI runner a little slower than the dev machine, or one that runs fewer windows at once, still passes. A retried
// open alone waits 5 s. The old sleeps (SMOKE_SLEEP), and the audit that waits them out (SMOKE_AUDIT), take 1.4 times
// as long. A leak (an answer that never comes, a picture that never loads) holds every later wait to its ceiling, so
// the chapter drifts past this at a step that isn't the cause: the count of waits that ran to their ceiling and what
// kept them busy tell it
const STUCK = (process.env.SMOKE_SLEEP || process.env.SMOKE_AUDIT ? 1.4 : 1) * 1.5 * CHAPTER_S * 1e3;

process.env.ELECTRON_DISABLE_SECURITY_WARNINGS = 'true'; // about running unpackaged, not about the app

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
// SMOKE_SLEEP and SMOKE_AUDIT: any value turns them on, 0 too
const QUIET = !process.env.SMOKE_SLEEP,
  AUDIT = !!process.env.SMOKE_AUDIT;

// one chapter's steps, in a window of its own
async function chapter(title: string, steps: Step[]) {
  let step = 'load';
  const said = (what: string) => problems.push(`${title} › ${what}`);
  const stuck = setTimeout(() => {
    const capped = times.filter((t) => t.chapter === title && t.mode === 'ceiling');
    console.error(
      `smoke: ${title} stuck at "${step}" (${capped.length} of its waits ran to their ceiling, the last busy with: ${capped
        .slice(-5)
        .map((t) => t.busy)
        .join(', ')})`,
    );
    app.exit(1);
  }, STUCK);
  // a partition without "persist:" lives in memory: nothing is kept from the last run, nor shared with another chapter
  const w = new BrowserWindow({
    show: false,
    width: 1400,
    height: 900,
    webPreferences: { offscreen: true, partition: `smoke-${Date.now()}-${title}` },
  });
  w.webContents.on('console-message', (e) => {
    if ((e.level === 'warning' || e.level === 'error') && !REFUSED.test(e.message)) {
      said(`${step}: console ${e.level}: ${e.message.slice(0, 400)}`);
    }
  });
  // the demo's one remote image (an https URL the demo makes up) comes from here, not the network
  w.webContents.session.protocol.handle(
    'https',
    () =>
      new Response('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="32"/>', {
        headers: { 'content-type': 'image/svg+xml' },
      }),
  );
  w.webContents.on('render-process-gone', (_, d) => said(`${step}: page gone (${d.reason})`));
  // SMOKE_DAYS=n: the page's clock runs n days on (or back), to try another weekday; the app's calendar is week-shaped
  if (process.env.SMOKE_DAYS) {
    await w.loadURL('about:blank'); // the debugger needs a page, and its script runs only with Page on
    w.webContents.debugger.attach();
    await w.webContents.debugger.sendCommand('Page.enable');
    await w.webContents.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', {
      source: `{ const D = Date, o = ${Number(process.env.SMOKE_DAYS) * 864e5}; globalThis.Date = class extends D { constructor(...a) { super(...(a.length ? a : [D.now() + o])); } static now() { return D.now() + o; } }; }`,
    });
  }
  await w.loadFile(path.join(dist, 'index.html'));
  // a screen narrower than the window cuts it down (a headless sway's output), and under 1200px the mail's side pane
  // hides: the contact pane steps would fail for the screen, not the app
  const vw = await w.webContents.executeJavaScript('innerWidth');
  if (vw <= 1200) {
    console.error(`smoke: the window is ${vw}px wide, not 1400: the screen is too narrow. give it 1400x900.`);
    app.exit(1);
    return;
  }
  await w.webContents.executeJavaScript(`${HELPERS}; 0`); // 0: a value that can come back
  for (const s of steps) {
    const [name, line, expect, wait = 250] = s;
    step = name;
    // sleep:<js> sleeps its whole wait: what the js starts is not a thing quiet sees (see HELPERS)
    const sleepy = line.startsWith('sleep:'),
      js = sleepy ? line.slice(6) : line;
    const t0 = Date.now();
    if (js.startsWith('resize:')) {
      // a window of this width, for the steps after, before the step's js runs: the page gets the new size a moment
      // later, later still on a busy machine, and a step that polls for a selector already there wouldn't wait for it
      const width = Number.parseInt(js.slice(7), 10);
      w.setContentSize(width, 900);
      const end = Date.now() + 2000;
      let got = await w.webContents.executeJavaScript('innerWidth');
      while (got !== width && Date.now() < end) {
        await sleep(10);
        got = await w.webContents.executeJavaScript('innerWidth');
      }
      if (got !== width) {
        said(`${name}: window stayed ${got} px, not ${width}`);
      }
    }
    const there = () => w.webContents.executeJavaScript(`!!document.querySelector(${JSON.stringify(expect)})`);
    // a selector the step brings up ends the wait when it shows; one already on screen proves nothing
    const poll = expect && !(await there());
    const reload =
      js === 'location.reload()' ? new Promise<void>((r) => w.webContents.once('did-finish-load', () => r())) : null;
    try {
      if (js.startsWith('real:')) {
        // keys as a person types them (real:F2,Enter): the page's focus rules see them, as :focus-visible. real: alone
        // gives the window the system's focus, and with it native focus events, until a reload takes it away
        w.focusOnWebView(); // a page with no focus moves none
        for (const keyCode of js.slice(5).split(',').filter(Boolean)) {
          for (const type of (keyCode === 'Enter' ? ['keyDown', 'char', 'keyUp'] : ['keyDown', 'keyUp']) as (
            | 'keyDown'
            | 'char'
            | 'keyUp'
          )[]) {
            w.webContents.sendInputEvent({ type, keyCode });
          }
        }
      } else {
        await w.webContents.executeJavaScript(`(() => { ${js}; })()`);
      }
      if (reload !== null) {
        await reload;
        await w.webContents.executeJavaScript(`${HELPERS}; 0`); // a new page: the helpers again
      }
    } catch (e) {
      said(`${name}: ${(e as Error).message}`);
    }
    const t1 = Date.now();
    const end = Date.now() + wait;
    let why = poll ? 'poll' : 'sleep',
      busy: unknown,
      late: unknown;
    if (poll) {
      while (Date.now() < end && !(await there())) {
        await sleep(20);
      }
    } else if (QUIET && wait > 0 && !sleepy && !js.startsWith('real:') && reload === null) {
      // keys sent as input and a reload aren't the page's to know about: they keep their sleep
      const width = /^resize:(\d+)/.exec(js)?.[1] ?? 0;
      ({ why, busy, late } = await w.webContents.executeJavaScript(`__quiet(${wait}, ${AUDIT}, ${width})`));
    } else {
      await sleep(wait);
    }
    if (expect && !(await there())) {
      said(`${name}: no ${expect} on screen`);
    }
    times.push({
      chapter: title,
      name,
      exec: t1 - t0,
      wait: Date.now() - t1,
      mode: why,
      busy,
      late,
      expect: !!expect,
      ms: wait,
      explicit: s[3] !== undefined,
    });
  }
  // the ai chapter's window has the requests caught: write them before it goes
  if (process.env.SMOKE_AI_REQUESTS && (await w.webContents.executeJavaScript('!!window.__aiReqs'))) {
    fs.writeFileSync(
      process.env.SMOKE_AI_REQUESTS,
      await w.webContents.executeJavaScript('JSON.stringify(window.__aiReqs)'),
    );
  }
  clearTimeout(stuck);
  w.destroy();
}

// not awaited at the top: Electron holds back "ready" until the main script's top-level awaits are done
async function run() {
  const starts = CHAPTERS.map(([, first]) => STEPS.findIndex((s) => s[0] === first));
  const bad = CHAPTERS.filter(([, first], i) => starts[i] < 0 || STEPS.filter((s) => s[0] === first).length > 1);
  if (starts[0] !== 0 || bad.length || starts.some((s, i) => i > 0 && s <= starts[i - 1])) {
    throw new Error(`chapters must start at step 0, in order, each at a step name used once: ${bad.map((c) => c[1])}`);
  }
  const queue = CHAPTERS.map(([title], i) => [title, STEPS.slice(starts[i], starts[i + 1])] as const);
  // as many windows at once as the machine has cores
  const lanes = Math.min(queue.length, os.availableParallelism());
  await Promise.all(
    Array.from({ length: lanes }, async () => {
      for (let c = queue.shift(); c; c = queue.shift()) {
        await chapter(...c);
      }
    }),
  );
  if (process.env.SMOKE_TIMES) {
    fs.writeFileSync(process.env.SMOKE_TIMES, JSON.stringify(times));
  }
  console.log(
    problems.length
      ? `smoke: ${problems.length} problem(s)\n${problems.join('\n')}`
      : `smoke ok (${STEPS.length} steps in ${CHAPTERS.length} chapters)`,
  );
  app.exit(problems.length ? 1 : 0);
}

// a lane closes its window before it opens the next: with one lane that is every window, and the app must not quit
app.on('window-all-closed', () => {});
app
  .whenReady()
  .then(run)
  .catch((e) => {
    console.error('smoke:', e);
    app.exit(1);
  });
