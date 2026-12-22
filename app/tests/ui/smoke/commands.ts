// The smoke's commands chapter (smoke.ts CHAPTERS)
import { SEND_NOW, START, type Step } from './lib.ts';

export const commands: Step[] = [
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
    `__key('2'); return __until(() => [...document.querySelectorAll('.cal-ev')].some((c) => c.textContent.includes('Lunch with Jun'))).then(() => { [...document.querySelectorAll('.cal-ev')].find((c) => c.textContent.includes('Lunch with Jun')).click(); return __until(() => __val('[data-e="notes"]') === 'Bring the receipts.\\nAsk about the trip.'); }).then(() => { __type('[data-e="title"]', 'Lunch with Jun.'); __key('Enter', { ctrlKey: true }); return __until(() => [...document.querySelectorAll('.cal-ev')].some((c) => c.textContent.includes('Lunch with Jun.'))); }).then(() => __key('1'))`,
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
    `const D = __demo, a = D.act, x = __S.threads.find((t) => t.id !== __t.id && !/Invitation|Poster/.test(t.subject)); D.act = async () => { throw new Error('boom'); }; return __fails('mark-done', { target: x.id }, 'did not work: boom').then(() => __fails('move', { target: x.id, folder: 'projects' }, 'did not work: boom')).finally(() => { D.act = a; }).then(() => __until(() => !__S.loading && __S.threads.some((t) => t.id === x.id), 3000))`,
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
    `if (__toast() !== 'reminder removed.') throw new Error('toast: ' + __toast()); if (![...document.querySelectorAll('.row')].some((r) => r.textContent.includes(__t.subject))) throw new Error('not back'); return __fails('move', { target: __t.id, folder: 'Nope' }, 'no folder “Nope”.').then(() => __fails('label', { target: __t.id, label: 'Nope' }, 'label only on gmail.')).then(() => __run('move', { target: __t.id, folder: 'projects' }))`,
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
    `if (__val('[data-c="to"]') !== 'a@b.c' || !__val('[data-c="text"]').startsWith('See this.') || !document.querySelector('.cfile')) throw new Error('forward: ' + __val('[data-c="to"]')); return __fails('send-later', { at: __day(1) + 'T08:00' }, 'send later takes no files. send now.').then(() => __run('discard-draft'))`,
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
    `if (__toast() !== 'series in calendar. 2 times.') throw new Error('toast: ' + __toast()); const D = __demo, us = D.calUpdateSeries; D.calUpdateSeries = async () => { throw new Error('cannot skip or move a date of a series yet.'); }; return __until(() => __evId('Cmd year'), 3000).then((id) => __fails('edit-series', { target: id, title: 'Cmd year.' }, 'change fail: cannot skip or move a date of a series yet.')).then(() => __until(() => __evId('Cmd year'), 3000)).then((id) => { D.calUpdateSeries = async () => { throw new Error('series changed. skip or move fail: series has no 2027-05-04.'); }; return __fails('edit-series', { target: id, title: 'Cmd year.' }, 'series changed. skip or move fail: series has no 2027-05-04.'); }).finally(() => { D.calUpdateSeries = us; }).then(() => __until(() => __evId('Cmd year'), 3000)).then((id) => __run('delete-series', { target: id })).then(() => __run('create-event', { title: 'Cmd long', start: __day(1), end: __day(3), allDay: true, repeat: { every: 'week', count: 2 } }))`,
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
    `__key('r'); return __until(() => __toast() === 'cannot read file: contract.pdf. copy in Drafts has it.')`,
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
    `__key('r'); return __until(() => __toast() === 'cannot read file: scan.pdf. copy in Drafts has it.')`,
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
];
