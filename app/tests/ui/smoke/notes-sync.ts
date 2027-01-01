// The smoke's notes sync chapter (smoke.ts CHAPTERS)
import { START, type Step } from './lib.ts';

export const notesSync: Step[] = [
  // ---------- chapter: notes sync
  // settings' sync (sync.ts): main's calls played by stubs on the demo's notes, its pushes by __syCb
  START('notes sync'),
  [
    'notes sync demo',
    `__key(',', { ctrlKey: true }); return __until(() => [...document.querySelectorAll('.settings .hint')].some((p) => p.textContent === 'no webdav sync in demo.')).then(() => { if (document.querySelector('[data-sync]')) throw new Error('sync in the demo'); })`,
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
    `const w = 'sync paused: would trash 14 notes or pictures. run Sync Notes to go on.'; __key(',', { ctrlKey: true }); __syCb({ status: { ...__syS, state: 'paused', said: 'WOULD_TRASH', trash: 14 } }); return __until(() => __syLine()?.textContent === w && __syLine().classList.contains('bad') && __toasted.filter((x) => x === w).length === 1).then(() => { document.activeElement?.blur(); __key('Escape'); return __until(() => __S.screen !== 'settings'); }).then(() => __cmd('Sync Notes')).then(() => __until(() => __sy.filter((c) => c[0] === 'syncNow').length === 2))`,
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
    `const long = 'a-very-long-folder-name-with-no-space-at-all-'.repeat(6); __syCb({ status: { ...__syS, state: 'waiting', said: 'NOTES_PARTIAL', unread: long, skipped: [long + '/x.md', 'a:b.md'] } }); return __until(() => __syLine()?.textContent === 'folder not readable: ' + long + '. sync waits.').then(() => { const col = document.querySelector('.settings').getBoundingClientRect(); for (const el of [__syLine(), document.querySelector('[data-a="sync-skipped"]')]) if (el.getBoundingClientRect().right > col.right + 1) throw new Error('runs out: ' + el.textContent.slice(0, 40)); if (document.querySelector('[data-a="sync-skipped"]').textContent !== 'not synced: ' + long + '/x.md, a:b.md. bad name, name clash, too big (note 5 MB, picture 20 MB), or server or disk said no.') throw new Error('skipped line'); })`,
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
    `return __cmd('Note History').then(() => __until(() => __hrows() === '14 Dec 14.02 14.02.37 · 2.1 KB|13 Dec 09.05 09.05.12 · 812 B')).then(() => { if (JSON.stringify(__sy.at(-1)) !== JSON.stringify(['noteHistory', 'work/Plan Q1.md'])) throw new Error('asked ' + JSON.stringify(__sy.at(-1))); if (document.querySelector('.cmd-h').textContent.trim() !== 'note history' || document.querySelector('.cmd input').placeholder !== 'pick one. it comes back beside the note, never over it.') throw new Error('head ' + document.querySelector('.cmd-h').textContent); if (document.activeElement !== document.querySelector('.cmd input')) throw new Error('focus on ' + document.activeElement?.outerHTML.slice(0, 60)); __type('.cmd input', '13 dec'); return __until(() => __hrows() === '13 Dec 09.05 09.05.12 · 812 B'); }).then(() => { __type('.cmd input', 'nope'); return __until(() => __hrows() === 'no version like that.'); }).then(() => { __key('Escape'); return __until(() => !__S.overlay && __S.notes.open === 'work/Plan Q1.md'); }).then(() => { if (__sy.some((c) => c[0] === 'restoreVersion')) throw new Error('restored on Esc'); })`,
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
];
