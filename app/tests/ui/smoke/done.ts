// The smoke's done chapter (smoke.ts CHAPTERS)
import { START, type Step } from './lib.ts';

export const done: Step[] = [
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
];
