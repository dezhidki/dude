// The smoke's board chapter (smoke.ts CHAPTERS)
import { START, type Step } from './lib.ts';

export const board: Step[] = [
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
  // a todo form typed in: another card, Enter on it, B and d each say so and replace nothing; its own card shows it
  [
    'todo form guard',
    `const U = 'form open, not saved. save or close it first.', t = '[data-todo="title"]', said = [], ids = [...document.querySelectorAll('.tb-card[data-todo-id]')].map((c) => c.dataset.todoId), a = ids[0], b = ids.find((x) => x !== a), card = (id) => document.querySelector('.tb-card[data-todo-id="' + id + '"]'), kept = () => __S.todoForm?.id === a && __val(t) === 'Typed, kept' && !__S.eventForm; let n = 0; const no = (what) => __until(() => said.filter((s) => s === U).length === n + 1).then(() => { n++; if (!kept()) throw new Error(what + ' replaced the form: ' + JSON.stringify(__S.eventForm ?? __S.todoForm)); }); new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((x) => x.nodeType === 1 && said.push(x.textContent)))).observe(document.getElementById('toast'), { childList: true }); card(a).click(); return __until(() => __S.todoForm?.id === a && document.querySelector(t)).then(() => { __type(t, 'Typed, kept'); card(b).click(); return no('a card'); }).then(() => { document.activeElement?.blur(); __key('Enter'); return no('Enter'); }).then(() => { __key('B', { shiftKey: true }); return no('B'); }).then(() => { __key('d'); return no('d'); }).then(() => { card(a).click(); return new Promise((ok) => setTimeout(ok, 150)); }).then(() => { if (!kept() || said.filter((s) => s === U).length !== n) throw new Error('own card: ' + JSON.stringify(__S.todoForm) + ' ' + said); document.activeElement?.blur(); __key('Escape'); return __until(() => !__S.todoForm); })`,
    undefined,
    0,
  ],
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
    `const k = document.querySelector('.keys'), r = k.getBoundingClientRect(), off = [...k.querySelectorAll('h5')].filter((h) => h.getBoundingClientRect().left >= r.right - 1).map((h) => h.textContent); if (k.scrollWidth > k.clientWidth || off.length) throw new Error('off to the right: ' + off.join(', ')); if (document.activeElement !== k) throw new Error('focus on ' + document.activeElement?.tagName); if (!/auto|scroll/.test(getComputedStyle(k).overflowY)) throw new Error('no scroll'); k.scrollTop = 1e9; const end = [...k.querySelectorAll('section > div')].map((d) => d.getBoundingClientRect()).reduce((a, b) => (b.bottom > a.bottom ? b : a)), kr = k.getBoundingClientRect(); if (end.top < kr.top || end.bottom > Math.min(kr.bottom, innerHeight)) throw new Error('last line not reached: ' + Math.round(end.top) + ' in ' + Math.round(kr.top) + '-' + Math.round(kr.bottom)); k.scrollTop = 0; const bar = getComputedStyle(k).scrollbarColor; if (bar.startsWith('rgba(0, 0, 0, 0)') || bar.startsWith('transparent')) throw new Error('its bar hides, so nothing says more lies below: ' + bar)`,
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
    `for (let i = 0; i < 59; i++) __key('e'); for (let i = 0; i < 51; i++) __key('z'); if (!document.querySelector('#toast > div:last-child')?.textContent.includes('nothing to undo')) throw new Error('Z went back past 50 steps')`,
    undefined,
    300,
  ],
  // the same toast again replaces the one showing: no stack of copies (IM6)
  [
    'toast once',
    `__key('z'); __key('z'); const n = [...document.querySelectorAll('#toast > div')].filter((d) => d.textContent === 'nothing to undo.').length; if (n !== 1) throw new Error(n + ' toasts say nothing undo.')`,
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
];
