// The smoke's quit chapter (smoke.ts CHAPTERS)
import { AWAY_0, DEMO_IN, DRAFTS, LISTED, ROOM, SEND_0, SEND_60, START, type Step } from './lib.ts';

export const quit: Step[] = [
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
    `window.__w0 = __calWrites.length; __fill(); document.activeElement.blur(); __key('Enter', { ctrlKey: true }); return __until(() => /^event|^calendar refused/.test(__toast()), 3000).finally(() => __unfill()).then(() => { if (__toast() !== 'event in calendar. storage full: mail not on it.') throw new Error('toast: ' + __toast()); if (__calWrites.length !== __w0 + 1) throw new Error('writes: ' + __calWrites.slice(__w0)); })`,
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
];
