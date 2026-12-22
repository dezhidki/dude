// The smoke's resume chapter (smoke.ts CHAPTERS)
import {
  AWAY_0,
  DEMO_IN,
  DRAFTS,
  IN_DRAFTS,
  LISTED,
  OPEN_DRAFT,
  OTHER,
  ROOM,
  SEND_NOW,
  START,
  type Step,
  UNDO,
} from './lib.ts';

export const resume: Step[] = [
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
    `return __until(() => [...document.querySelectorAll('#toast > div')].some((d) => d.textContent === 'cannot read file: plan.pdf. copy in Drafts has it.')).then(() => { __key('D', { ctrlKey: true, shiftKey: true }); return new Promise((r) => setTimeout(r, 1500)); }).then(() => { __B.attachmentData = __ad; if ([...__drafts.keys()].join() !== '990') throw new Error('Drafts: ' + ${IN_DRAFTS}); __drafts.clear(); })`,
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
];
