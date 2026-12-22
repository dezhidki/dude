// The smoke's people chapter (smoke.ts CHAPTERS)
import { DEMO_IN, editSeries, MAILSER, START, type Step } from './lib.ts';

export const people: Step[] = [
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
    `const t = document.querySelector('.lock').textContent; __key('Escape'); if (!t.includes('then log out and in (or run both lines now), then restart dude. keyring asks its password at first use each login.')) throw new Error(t)`,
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
    `window.__cf0 = __B.calEvents; window.__cfn = 0; __B.calEvents = async () => { __cfn++; await new Promise((r) => setTimeout(r, 20)); throw new Error('boom'); }; __press('refresh-calendar'); return new Promise((r) => setTimeout(r, 1000)).then(() => { const n = __cfn, e = __note(); if (n !== 1 || e !== 'cannot load calendar. retry') { __B.calEvents = __cf0; throw new Error('loads: ' + n + ', ' + e); } })`,
  ],
  [
    'cal fail refresh',
    `__press('refresh-calendar'); return new Promise((r) => setTimeout(r, 300)).then(() => { const n = __cfn; __B.calEvents = __cf0; if (n !== 2) throw new Error('refresh loads: ' + n); __press('refresh-calendar'); return __until(() => !__note() && !__S.cal.loading.size && __S.cal.days.size > 0); })`,
  ],
  // a week that failed still says so when you come back to it within the minute, after another week loaded; a minute on,
  // a change asks it again, and retry asks at once
  [
    'cal fail week',
    `window.__cfOff = true; __B.calEvents = async (f, t) => { __cfn++; if (__cfOff) throw new Error('offline'); return __cf0.call(__B, f, t); }; __press('refresh-calendar'); return __until(() => __note() === 'cannot load calendar. retry')`,
  ],
  [
    'cal fail other week',
    `__cfOff = false; __key('='); return __until(() => !__S.cal.loading.size && !__note()).catch(() => { throw new Error('next week: ' + __note()); })`,
  ],
  [
    'cal fail back',
    `const n = __cfn; __key('-'); return new Promise((r) => setTimeout(r, 300)).then(() => { if (__note() !== 'cannot load calendar. retry' || __cfn !== n) throw new Error('back: ' + __note() + ', ' + (__cfn - n) + ' loads'); })`,
  ],
  [
    'cal fail minute',
    `const n0 = Date.now; Date.now = () => n0() + 61e3; __key('j'); return __until(() => !__note() && !__S.cal.loading.size).catch(() => { throw new Error('a minute on: ' + __note()); }).finally(() => { Date.now = n0; })`,
  ],
  [
    'cal fail retry',
    `__cfOff = true; __press('refresh-calendar'); return __until(() => __note() === 'cannot load calendar. retry').then(() => { __cfOff = false; __click('[data-a="cal-retry"]'); return __until(() => !__note() && !__S.cal.loading.size && __S.cal.days.size > 0); }).finally(() => { __B.calEvents = __cf0; })`,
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
    `const t = document.querySelector('.evparsed').textContent; if (!/15[:.]00|\\b3:00/.test(t) || /12[:.]15/.test(t)) throw new Error('opened as ' + t); __type('[data-e="title"]', 'Lunch with Jun'); __key('Enter', { ctrlKey: true }); return __until(() => !__S.eventForm && __sent.length === 2).then(() => { if (new Date(__sent[1].start).getHours() !== 15) throw new Error('sent again: ' + new Date(__sent[1].start)); })`,
  ],
  [
    'saving answered',
    `__held.forEach((f) => f()); __B.calUpdate = __upd0; return __until(() => __S.cal.days.size && !__S.cal.loading.size && [...document.querySelectorAll('.cal-ev')].some((c) => c.textContent.includes('Lunch with Jun') && /15[:.]00|\\b3:00/.test(c.textContent)), 2000)`,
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
    `__evOpen = true; __held.forEach((f) => f()); return __until(() => __answered).then(() => new Promise((r) => setTimeout(r, 100))).then(() => { __evHeld.forEach((f) => f()); __B.calEvents = __ev0; __B.calUpdate = __upd0; return __until(() => __S.cal.days.size && !__S.cal.loading.size && [...document.querySelectorAll('.cal-ev')].some((c) => c.textContent.includes('Lunch with Jun') && /15[:.]00|\\b3:00/.test(c.textContent)), 2000); })`,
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
];
