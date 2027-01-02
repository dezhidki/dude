// The smoke's esc chapter (smoke.ts CHAPTERS)
import {
  AWAY_0,
  CLICK_PAST,
  CLICK_PAST_TOP,
  CMD_ROWS,
  caret,
  NOTES,
  ONE_FROM,
  PANE_SUBJ,
  PICK,
  pillsAre,
  REAL_AGAIN,
  START,
  STUBBED,
  type Step,
  T,
  toIs,
} from './lib.ts';

export const esc: Step[] = [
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
    `const D = __demo; window.__act0 = D.act; window.__mk0 = D.folderCreate; D.act = async () => { throw new Error('boom'); }; D.folderCreate = async (path) => ({ path, name: path }); document.activeElement?.blur(); __key('v'); __type('.cmd input', 'Losers'); return __until(() => document.querySelector('.cmd li')?.textContent.includes('New Folder: Losers')).then(() => { __key('Enter'); return __until(() => /boom/.test(__toast() || ''), 2000); }).then(() => new Promise((r) => setTimeout(r, 100))).then(() => { D.act = __act0; D.folderCreate = __mk0; if (__toast() !== 'did not work: boom') throw new Error('toast: ' + __toast()); })`,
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
    `__B.search = __srch; document.activeElement?.blur(); __key('Escape'); __key('g'); __key('e'); return __until(() => __S.view === 'done' && !__S.loading && [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Board games'))).then((r) => { r.click(); return __until(() => __S.open?.from.address === 'sam.rivera@gmail.com' && document.querySelector('.contact .none')?.textContent === 'no other mail from them.' && !document.querySelector('.contact [data-q="from"]')); }).then(() => { if (document.querySelector('.contact [data-q="domain"]')) throw new Error('gmail.com line'); __key('k', { ctrlKey: true }); __type('.cmd input', 'Mail From Sender'); return new Promise((r) => setTimeout(r, 50)); }).then(() => { const t = [...document.querySelectorAll('.cmd li .t')].map((x) => x.textContent); __key('Escape'); if (!t.includes('Mail From Sender') || t.includes('Mail From Sender Domain')) throw new Error('rows: ' + t); __key('Escape'); return __until(() => __S.screen === 'list' && [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Exercise set 4'))); }).then((r) => { r.click(); return __until(() => __S.open?.from.address === 'lena.virtanen@example.edu' && document.querySelector('.contact [data-q="from"]')); }).then(() => { if (document.querySelector('.contact [data-q="domain"]')) throw new Error('own domain line'); __key('Escape'); __key('g'); __key('i'); })`,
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
];
