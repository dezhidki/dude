// The smoke's copy chapter (smoke.ts CHAPTERS)
import {
  AWAY_0,
  DEMO_IN,
  DRAFTS,
  IN_DRAFTS,
  LISTED,
  OPEN_DRAFT,
  PICK,
  ROOM,
  SEND_NOW,
  START,
  type Step,
} from './lib.ts';

export const copy: Step[] = [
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
    `return __until(() => [...document.querySelectorAll('#toast > div')].some((d) => d.textContent === 'cannot read file: plan.pdf. copy in Drafts has it.')).then(() => { __type('[data-c="text"]', 'Mail N. Edited.'); return __until(() => [...__drafts.values()].find((m) => m.text.startsWith('Mail N. Edited.')), 5000); }).then(() => { if (__drafts.get(990)?.files?.length !== 1) throw new Error('the copy with the file went: ' + ${IN_DRAFTS}); ${AWAY_0}; return __until(() => __drafts.size === 1); }).then(() => { if (!__drafts.has(990)) throw new Error('Drafts: ' + ${IN_DRAFTS}); __drafts.clear(); })`,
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
    `return __until(() => __S.composer?.files?.length === 2 && !__S.composer.files[0].loading).then(() => { __click('[data-rmfile="1"]'); return __until(() => __bigGone, 2000); }).then(() => { const t = [...document.querySelectorAll('#toast > div')].map((d) => d.textContent); if (t.some((x) => x.startsWith('cannot read file'))) throw new Error('toasts: ' + t); __type('[data-c="text"]', 'Mail R2. Edited.'); return __until(() => [...__drafts.values()].find((m) => m.text.startsWith('Mail R2. Edited.')), 5000); }).then(() => { const d = [...__drafts.values()]; if (d.length !== 1 || d[0].files.map((f) => f.name).join() !== 'plan.pdf') throw new Error('Drafts: ' + ${IN_DRAFTS}); ${AWAY_0}; return __until(() => !__drafts.size); })`,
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
    `return __until(() => [...document.querySelectorAll('#toast > div')].map((d) => d.textContent).includes('cannot read file: big.bin. copy in Drafts has it.')).then(() => { document.activeElement?.blur(); __key('Escape'); return new Promise((r) => setTimeout(r, 2500)); }).then(() => { if ([...__drafts.keys()].join() !== '990') throw new Error('saved: ' + ${IN_DRAFTS}); ${OPEN_DRAFT('Mail V.')}; }).then(() => { document.activeElement?.blur(); __key('Escape'); return new Promise((r) => setTimeout(r, 2500)); }).then(() => { if ([...__drafts.keys()].join() !== '990') throw new Error('saved again: ' + ${IN_DRAFTS}); })`,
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
    `${PICK('late.txt')}; document.activeElement?.blur(); __key('Escape'); return __until(() => [...__drafts.values()].some((m) => m.files?.map((f) => f.name).join() === 'late.txt')).then(() => { if (__drafts.size !== 1) throw new Error('Drafts: ' + ${IN_DRAFTS}); __key('c'); const f = __S.composer?.files?.map((f) => f.name).join(); if (f !== 'late.txt') throw new Error('C gave files: ' + f); const read = FileReader.prototype.readAsDataURL; FileReader.prototype.readAsDataURL = function () { FileReader.prototype.readAsDataURL = read; setTimeout(() => this.onerror?.(new ProgressEvent('error'))); }; ${PICK('gone.txt')}; return __until(() => __toast() === 'cannot read file: gone.txt.'); }).then(() => { const f = __S.composer?.files?.map((f) => f.name).join(); if (f !== 'late.txt') throw new Error('files: ' + f); ${AWAY_0}; return __until(() => !__drafts.size); })`,
    '.row',
    0,
  ],
];
