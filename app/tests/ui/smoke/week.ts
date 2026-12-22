// The smoke's week chapter (smoke.ts CHAPTERS)
import { AWAY, editSeries, inView, SERIES, START, type Step, TEAM } from './lib.ts';

export const week: Step[] = [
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
    `if (__val('[data-e="notes"]') !== 'Bring the receipts.\\nAsk about the trip.') throw new Error('notes: ' + __val('[data-e="notes"]')); __key('Enter', { ctrlKey: true })`,
  ],
  [
    'notes kept reopen',
    `[...document.querySelectorAll('.cal-ev')].find((c) => c.textContent.includes('Lunch with Jun.')).click()`,
    '[data-e="notes"]',
    300,
  ],
  [
    'notes kept saved',
    `if (__val('[data-e="notes"]') !== 'Bring the receipts.\\nAsk about the trip.') throw new Error('saved notes: ' + __val('[data-e="notes"]')); __key('Escape')`,
  ],
  // the notes box: the demo's two lines show whole, Enter makes a new line, Ctrl+Enter saves it, Esc closes unsaved
  [
    'notes box open',
    `return __until(() => [...document.querySelectorAll('.cal-ev')].some((c) => c.textContent.includes('Lunch with Jun'))).then(() => { __ev_click('Lunch with Jun'); return __until(() => __S.eventForm?.loaded); }).then(() => { const t = document.querySelector('[data-e="notes"]'); if (t.tagName !== 'TEXTAREA') throw new Error(t.tagName); if (t.clientHeight < 40 || t.scrollHeight > t.clientHeight) throw new Error('two lines not shown: ' + t.clientHeight + '/' + t.scrollHeight); t.focus(); t.setSelectionRange(t.value.length, t.value.length); })`,
  ],
  ['notes box enter', 'real:Enter', undefined, 100],
  [
    'notes box typed',
    `document.execCommand('insertText', false, 'Pay back.'); if (__val('[data-e="notes"]') !== 'Bring the receipts.\\nAsk about the trip.\\nPay back.') throw new Error('box: ' + JSON.stringify(__val('[data-e="notes"]'))); if (!__S.eventForm.typed?.notes || __S.eventForm.notes !== __val('[data-e="notes"]')) throw new Error('form: ' + JSON.stringify(__S.eventForm.notes)); __key('Enter', { ctrlKey: true }); return __until(() => !__S.eventForm)`,
  ],
  [
    'notes box saved',
    `return __until(() => [...document.querySelectorAll('.cal-ev')].some((c) => c.textContent.includes('Lunch with Jun'))).then(() => { __ev_click('Lunch with Jun'); return __until(() => __S.eventForm?.loaded); }).then(() => { if (__val('[data-e="notes"]') !== 'Bring the receipts.\\nAsk about the trip.\\nPay back.') throw new Error('saved: ' + JSON.stringify(__val('[data-e="notes"]'))); __focus('[data-e="notes"]'); document.execCommand('insertText', false, ' zz'); __key('Escape'); if (__S.eventForm) throw new Error('Esc left the form open'); })`,
  ],
  [
    'notes box esc',
    `return __until(() => [...document.querySelectorAll('.cal-ev')].some((c) => c.textContent.includes('Lunch with Jun'))).then(() => { __ev_click('Lunch with Jun'); return __until(() => __S.eventForm?.loaded); }).then(() => { if (__val('[data-e="notes"]') !== 'Bring the receipts.\\nAsk about the trip.\\nPay back.') throw new Error('Esc saved: ' + JSON.stringify(__val('[data-e="notes"]'))); __type('[data-e="notes"]', 'Bring the receipts.\\nAsk about the trip.'); __key('Enter', { ctrlKey: true }); return __until(() => !__S.eventForm); })`,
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
    `window.__cd = __B.calDetail; __B.calDetail = () => Promise.reject(new Error('no net')); __click('[data-ev="cm"]'); return __until(() => __toast() === 'cannot load event details: no net').catch(() => { throw new Error('toast: ' + __toast()); }).finally(() => { __B.calDetail = __cd; })`,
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
];
