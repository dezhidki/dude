// The smoke's notes keys chapter (smoke.ts CHAPTERS)
import { DEMO_IN, EFFORT_AI, MONDAY, type Step } from './lib.ts';

export const notesKeys: Step[] = [
  // ---------- chapter: notes keys
  ['notes keys start', MONDAY, undefined, 0],
  // ---------- notes keys (noteacts.ts): a fresh demo folder (the reload dropped the one above) ----------
  [
    'notes view again',
    `return ${DEMO_IN}.then(() => __until(() => __S.screen === 'list' && document.querySelector('.row'))).then(() => { __key('4'); return __until(() => document.querySelector('[data-a="notes-home"]')); }).then((b) => { const e = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }); document.body.dispatchEvent(e); if (e.defaultPrevented) throw new Error('Tab kept from the buttons'); b.click(); return __until(() => __S.notes?.dir === '~/Notes' && document.querySelectorAll('.nt-row').length === 9); })`,
    undefined,
    0,
  ],
  // J K step through the list, reading
  [
    'notes view j k',
    `const at = (want) => { if (__S.notes.open !== want) throw new Error('at ' + __S.notes.open + ', not ' + want); }; __key('j'); at('ideas/Later.md'); __key('j'); at('people/Maya.md'); __key('k'); at('ideas/Later.md'); if (__S.notes.edit) throw new Error('editing')`,
    undefined,
    0,
  ],
  // ← → fold the open note's folder, kept
  [
    'notes view fold',
    `const rows = () => [...document.querySelectorAll('.nt-row')].map((r) => ({ true: '▾', false: '▸' }[r.getAttribute('aria-expanded')] ?? '') + r.textContent).join('|'); __key('ArrowLeft'); return __until(() => rows() === '▸ideas|▾people|Maya|▾work|Plan Q1|Weekly|Welcome|▸trash').catch(() => { throw new Error('rows: ' + rows()); }).then(() => { if (!JSON.parse(localStorage.getItem('dude:notes:folded')).includes('ideas')) throw new Error('fold not kept'); __key('ArrowRight'); return __until(() => rows().startsWith('▾ideas|Later|')); })`,
    undefined,
    0,
  ],
  // ↓ ↑ scroll the note
  [
    'notes view scroll',
    `__notes.outside.put('Long.md', Array.from({ length: 200 }, (_, i) => 'line ' + i).join('\\n')); return __until(() => document.querySelector('[data-note="Long.md"]')).then((r) => { r.click(); return __until(() => __val('.nt-body .cm-content')?.startsWith('line 0')); }).then(() => { const b = document.querySelector('.nt-body'); __key('ArrowDown'); return __until(() => b.scrollTop > 0).then(() => { __key('ArrowUp'); return __until(() => b.scrollTop === 0); }); })`,
    undefined,
    0,
  ],
  // Tab and Shift Tab pick a link; Enter follows it
  [
    'notes view links',
    `__click('[data-note="Welcome.md"]'); const on = __picked; return __until(() => __S.notes.open === 'Welcome.md' && document.querySelectorAll('.nt-body .cm-wl').length === 2 && document.querySelector('.nt-body .cm-box')).then(() => { __key('Tab'); return __until(() => on() === '[[Plan Q1]]'); }).then(() => { __key('Tab'); return __until(() => on() === '- [ ]'); }).then(() => { __key('Tab'); return __until(() => on() === '[[Maya]]'); }).then(() => { __key('Tab', { shiftKey: true }); __key('Tab', { shiftKey: true }); return __until(() => on() === '[[Plan Q1]]'); }).then(() => { __key('Enter'); return __until(() => __S.notes.open === 'work/Plan Q1.md' && !__S.notes.edit && __S.notes.pick === -1 && !document.querySelector('.cm-wl-on')); })`,
    undefined,
    0,
  ],
  // Alt ← and Alt → through the notes followed
  [
    'notes view history',
    `__key('ArrowLeft', { altKey: true }); if (__S.notes.open !== 'Welcome.md') throw new Error('back: ' + __S.notes.open); __key('ArrowRight', { altKey: true }); if (__S.notes.open !== 'work/Plan Q1.md') throw new Error('forward: ' + __S.notes.open)`,
    undefined,
    0,
  ],
  // Tab goes on past the note's links to the notes linked from; Enter opens one
  [
    'notes view linked from',
    `return __until(() => document.querySelector('.nt-body .cm-box')).then(() => { for (let i = 0; i < 4; i++) __key('Tab'); return __until(() => document.querySelector('.nt-back.on')?.textContent === 'Weekly'); }).then(() => { __key('Enter'); return __until(() => __S.notes.open === 'work/Weekly.md'); })`,
    undefined,
    0,
  ],
  // editing, Alt Enter follows the link at the caret
  [
    'notes view alt enter',
    `__key('Enter'); const c = () => document.querySelector('.nt-body .cm-content'); return __until(() => document.activeElement === c()).then(() => { __ed(c()).view.dispatch({ selection: { anchor: 11 } }); __key('Enter', { altKey: true }); return __until(() => __S.notes.open === 'people/Maya.md' && !__S.notes.edit); })`,
    undefined,
    0,
  ],
  // reading, a click on a link follows it (a path and a label: work/Plan Q1|the plan)
  [
    'notes view click link',
    `const c = document.querySelector('.nt-body .cm-content'), v = __ed(c).view, r = v.coordsAtPos(v.state.doc.toString().indexOf('[[work') + 4); c.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: r.left + 1, clientY: (r.top + r.bottom) / 2 })); return __until(() => __S.notes.open === 'work/Plan Q1.md' && !__S.notes.edit)`,
    undefined,
    0,
  ],
  // reading, a click elsewhere edits there
  [
    'notes view click edit',
    `const c = document.querySelector('.nt-body .cm-content'), v = __ed(c).view, r = v.coordsAtPos(3); c.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: r.left + 1, clientY: (r.top + r.bottom) / 2 })); return __until(() => __S.notes.edit && document.activeElement === c).then(() => { if (v.state.selection.main.head !== 3) throw new Error('caret at ' + v.state.selection.main.head); })`,
    undefined,
    0,
  ],
  // Mod Enter ticks the box on the caret's line, and unticks it; nothing else changes
  [
    'notes view tick',
    `const c = document.querySelector('.nt-body .cm-content'), v = __ed(c).view, d = v.state.doc, was = d.toString(); v.dispatch({ selection: { anchor: d.line(d.lines - 1).to } }); __key('Enter', { ctrlKey: true }); if (__val('.nt-body .cm-content') !== was.replace('- [ ] book', '- [x] book')) throw new Error('ticked: ' + JSON.stringify(__val('.nt-body .cm-content'))); __key('Enter', { ctrlKey: true }); if (__val('.nt-body .cm-content') !== was) throw new Error('unticked: ' + JSON.stringify(__val('.nt-body .cm-content'))); __key('Escape'); return __until(() => !__S.notes.edit && !__S.notes.dirty)`,
    undefined,
    0,
  ],
  // ---------- a note's live view (livemarks.ts): its marks drawn as what they mean ----------
  // reading: no raw mark shows, headings have sizes, a list's words start in one column, and each checkbox has a name and 24 px to press
  [
    'notes live read',
    `window.__lv = () => __ed(document.querySelector('.nt-body .cm-content')).view; window.__drawn = (n) => document.querySelectorAll('.nt-body .cm-line')[n - 1].textContent; window.__boxes = () => [...document.querySelectorAll('.nt-body .cm-box input')]; __notes.outside.put('Live.md', '# Live\\n**bold** and *it*, ~~no~~ \`c\` see [[Maya]] or [[Plan Q1|plan]], [site](https://a.fi)\\n- [ ] one **b**\\n- [x] two\\n- dot\\n> said\\n> - [ ] three\\n'); return __until(() => document.querySelector('[data-note="Live.md"]')).then((r) => { r.click(); return __until(() => __boxes().length === 3); }).then(() => { const want = ['Live', 'bold and it, no c see Maya or plan, site', 'one b', 'two', '•dot', 'said', 'three'], got = want.map((_, i) => __drawn(i + 1)); if (got.join('|') !== want.join('|')) throw new Error('reads ' + got.join('|')); if (__boxes().map((b) => b.getAttribute('aria-label') + b.checked).join() !== 'one bfalse,twotrue,threefalse') throw new Error(__boxes().map((b) => b.outerHTML).join()); const r = __boxes()[0].parentElement.getBoundingClientRect(); if (r.width < 24 || r.height < 24) throw new Error('box ' + r.width + '×' + r.height); if (parseFloat(getComputedStyle(document.querySelector('.nt-body .md-h1')).fontSize) <= 20) throw new Error('heading small'); const xs = ['one', 'two', 'dot'].map((w) => Math.round(__lv().coordsAtPos(__lv().state.doc.toString().indexOf(w), 1).left)); if (new Set(xs).size > 1) throw new Error('list words start at ' + xs); })`,
    undefined,
    0,
  ],
  // a click ticks a box while reading: no edit starts, and it saves as typing does. In a list in a quote too
  [
    'notes live click',
    `__boxes()[2].click(); if (!__val('.nt-body .cm-content').includes('> - [x] three') || !__boxes()[2].checked || __S.notes.edit) throw new Error('not ticked: ' + __val('.nt-body .cm-content')); return __until(() => !__S.notes.dirty && __S.notes.files['Live.md'].includes('> - [x] three'), 3000).then(() => { if (__S.notes.edit) throw new Error('editing'); })`,
    undefined,
    0,
  ],
  // Tab picks links and boxes in order; Enter ticks the one picked, and it stays picked
  [
    'notes live tab',
    `const at = (w) => __until(() => __picked() === w).catch(() => { throw new Error('at ' + __picked() + ', not ' + w); }), next = (w) => () => { __key('Tab'); return at(w); }; return next('[[Maya]]')().then(next('[[Plan Q1|plan]]')).then(next('[site](https://a.fi)')).then(next('- [ ]')).then(() => { if (!document.querySelector('.cm-wl-on .cm-box')) throw new Error('box not outlined'); __key('Enter'); return at('- [x]'); }).then(() => { if (!__boxes()[0].checked || __S.notes.edit) throw new Error('not ticked'); __key('Enter'); return at('- [ ]'); }).then(next('- [x]')).then(() => __key('Escape'))`,
    undefined,
    0,
  ],
  // editing: only what the caret touches shows raw, and a pressed mouse holds it still till its button is up
  [
    'notes live edit',
    `const v = __lv(), line = (w) => { if (__drawn(2) !== w) throw new Error('line 2 ' + __drawn(2)); }, go = (s, o) => v.dispatch({ selection: { anchor: v.state.doc.toString().indexOf(s) + o } }), rest = ' and it, no c see Maya or plan, site'; __key('Enter'); return __until(() => __S.notes.edit).then(() => { go('bold', 2); line('**bold**' + rest); go(' and', 2); line('bold' + rest); go('site', 1); line('bold and it, no c see Maya or plan, [site](https://a.fi)'); go('one', 0); if (__drawn(3) !== 'one b') throw new Error('box raw at its words: ' + __drawn(3)); go('one', -1); if (__drawn(3) !== '- [ ] one b') throw new Error('box not raw: ' + __drawn(3)); go('Live', 2); if (__drawn(1) !== '# Live') throw new Error('heading ' + __drawn(1)); const c = v.contentDOM, r = v.coordsAtPos(v.state.doc.toString().indexOf('bold') + 2), m = (type, el) => el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, detail: 1, clientX: r.left, clientY: (r.top + r.bottom) / 2 })); m('mousedown', document.elementFromPoint(r.left, (r.top + r.bottom) / 2)); if (!v.state.sliceDoc(0, v.state.selection.main.head).endsWith('bo')) throw new Error('caret at ' + v.state.selection.main.head); line('bold' + rest); m('mouseup', document); line('**bold**' + rest); })`,
    undefined,
    0,
  ],
  // editing, a click on a box ticks it: the caret and the focus stay, and one undo takes it back
  [
    'notes live edit tick',
    `const v = __lv(), at = v.state.selection.main.head, was = __val('.nt-body .cm-content'); __boxes()[0].click(); if (__val('.nt-body .cm-content') !== was.replace('- [ ] one', '- [x] one') || v.state.selection.main.head !== at || document.activeElement !== v.contentDOM) throw new Error('tick: ' + v.state.selection.main.head + ' ' + __val('.nt-body .cm-content')); __key('z', { ctrlKey: !/Mac/.test(navigator.platform), metaKey: /Mac/.test(navigator.platform), keyCode: 90 }); if (__val('.nt-body .cm-content') !== was) throw new Error('undo: ' + __val('.nt-body .cm-content')); __key('Escape'); return __until(() => !__S.notes.edit && !__S.notes.dirty, 3000)`,
    undefined,
    0,
  ],
  // a click past a line's end edits there, though the link that ends the line has its address hidden; a note gone
  // elsewhere takes no tick
  [
    'notes live past end',
    `const v = __lv(), r = v.coordsAtPos(v.state.doc.toString().indexOf('site]') + 4, -1); window.__opened = 0; const was = window.open; window.open = () => (__opened++, null); document.elementFromPoint(r.right + 60, (r.top + r.bottom) / 2).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: r.right + 60, clientY: (r.top + r.bottom) / 2 })); return __until(() => __S.notes.edit).finally(() => { window.open = was; }).then(() => { if (__opened) throw new Error('link followed'); __key('Escape'); return __until(() => !__S.notes.edit && !__S.notes.dirty); }).then(() => { __notes.outside.drop('Live.md'); return __until(() => __S.notes.gone && __boxes().every((b) => b.disabled)); }).then(() => { __key('Tab'); __key('Tab'); __key('Tab'); __key('Tab'); return new Promise((ok) => setTimeout(ok, 50)); }).then(() => { if (document.querySelector('.cm-wl-on .cm-box')) throw new Error('a dead box picked'); __click('[data-note="work/Plan Q1.md"]'); return __until(() => __S.notes.open === 'work/Plan Q1.md' && !document.querySelector('[data-note="Live.md"]')); })`,
    undefined,
    0,
  ],
  // C asks the title in place: a name files can't take, or one taken, is said; a good one makes the note, editing
  [
    'notes view new',
    `const say = () => document.querySelector('.nt-ask-say.err')?.textContent; __key('c'); return __until(() => document.activeElement?.dataset.n === 'ask').then(() => { const hint = document.querySelector('.nt-ask-say')?.textContent; if (hint !== 'in work.') throw new Error('new note says ' + hint); __type('[data-n="ask"]', 'a:b'); __key('Enter'); return __until(() => say()?.startsWith('no / ')); }).then(() => { __type('[data-n="ask"]', 'weekly'); __key('Enter'); return __until(() => say() === 'name taken.'); }).then(() => { __type('[data-n="ask"]', 'Ideas list'); __key('Enter'); return __until(() => __S.notes.open === 'work/Ideas list.md' && __S.notes.files['work/Ideas list.md'] === '' && __S.notes.edit && document.activeElement === document.querySelector('.nt-body .cm-content')); })`,
    undefined,
    0,
  ],
  // Esc on the title asked lets it go
  [
    'notes view new esc',
    `__key('Escape'); __key('c'); return __until(() => document.activeElement?.dataset.n === 'ask').then(() => { __key('Escape'); return __until(() => !__S.notes.ask && __S.notes.open === 'work/Ideas list.md' && document.querySelector('.nt-h h1')?.textContent === 'Ideas list'); })`,
    undefined,
    0,
  ],
  // the title asked, focus gone from its field (a click on the page, Tab to the list): Esc still lets it go, and the
  // notes stay reachable (a click on one opens it and the title asked goes)
  [
    'notes view ask esc click away',
    `__key('c'); return __until(() => document.activeElement?.dataset.n === 'ask').then(() => { document.activeElement.blur(); __key('Escape'); return __until(() => !__S.notes.ask && !document.querySelector('.nt-ask')); })`,
    undefined,
    0,
  ],
  [
    'notes view ask esc tab',
    `__key('c'); return __until(() => document.activeElement?.dataset.n === 'ask').then(() => { document.querySelector('[data-note="work/Weekly.md"]').focus(); __key('Escape'); return __until(() => !__S.notes.ask && !document.querySelector('.nt-ask')); })`,
    undefined,
    0,
  ],
  [
    'notes view ask click note',
    `__key('c'); return __until(() => document.activeElement?.dataset.n === 'ask').then(() => { __click('[data-note="work/Weekly.md"]'); return __until(() => __S.notes.open === 'work/Weekly.md' && !__S.notes.ask && !document.querySelector('.nt-ask') && document.querySelector('.nt-h h1')?.textContent === 'Weekly'); })`,
    undefined,
    0,
  ],
  [
    'notes view rename esc click away',
    `__key('F2'); return __until(() => document.activeElement?.dataset.n === 'ask').then(() => { document.activeElement.blur(); __key('Escape'); return __until(() => !__S.notes.ask && !document.querySelector('.nt-ask') && __S.notes.open === 'work/Weekly.md'); })`,
    undefined,
    0,
  ],
  // F2 renames: the links to it follow; Z puts back the name and the links
  [
    'notes view rename',
    `__click('[data-note="people/Maya.md"]'); __key('F2'); return __until(() => document.activeElement?.dataset.n === 'ask' && document.activeElement.value === 'Maya').then(() => { const hint = document.querySelector('.nt-ask-say')?.textContent; if (hint !== 'links follow.') throw new Error('rename says ' + hint); __type('[data-n="ask"]', 'Maya Lee'); __key('Enter'); return __until(() => __S.notes.open === 'people/Maya Lee.md' && __toast() === 'renamed. 3 notes relinked. Z undo'); }).then(() => { const f = __S.notes.files; for (const p of ['Welcome.md', 'work/Plan Q1.md', 'work/Weekly.md']) if (!f[p].includes('[[Maya Lee]]') || f[p].includes('[[Maya]]')) throw new Error(p + ': ' + f[p]); __key('z'); return __until(() => __S.notes.open === 'people/Maya.md' && __S.notes.files['Welcome.md'].includes('[[Maya]]') && __S.notes.files['work/Weekly.md'] === 'talk to [[Maya]] about [[Plan Q1]].\\n' && !('people/Maya Lee.md' in __S.notes.files)); })`,
    undefined,
    0,
  ],
  // V moves the note to a folder picked; Z moves it back
  [
    'notes view move',
    `__key('v'); return __until(() => document.querySelector('.cmd input')).then(() => { __type('.cmd input', 'work'); return __until(() => document.querySelector('.cmd li .t')?.textContent === 'work'); }).then(() => { __key('Enter'); return __until(() => __S.notes.open === 'work/Maya.md' && __toast() === 'moved to work. Z undo'); }).then(() => { __key('z'); return __until(() => __S.notes.open === 'people/Maya.md' && !('work/Maya.md' in __S.notes.files)); })`,
    undefined,
    0,
  ],
  // V to a folder not there makes it
  [
    'notes view move new folder',
    `__key('v'); return __until(() => document.querySelector('.cmd input')).then(() => { __type('.cmd input', 'archive'); return __until(() => document.querySelector('.cmd li .t')?.textContent === 'New Folder: archive'); }).then(() => { __key('Enter'); return __until(() => __S.notes.open === 'archive/Maya.md' && document.querySelector('[data-dir="archive"]')); }).then(() => { __key('z'); return __until(() => __S.notes.open === 'people/Maya.md'); })`,
    undefined,
    0,
  ],
  // # puts it in the trash, the next note opens; Z brings it back
  [
    'notes view trash',
    `__key('#'); return __until(() => __S.notes.files['.trash/Maya.md'] !== undefined && !('people/Maya.md' in __S.notes.files) && __S.notes.open === 'work/Ideas list.md' && __toast() === 'trashed. Z undo').then(() => { __key('z'); return __until(() => __S.notes.open === 'people/Maya.md' && !('.trash/Maya.md' in __S.notes.files)); })`,
    undefined,
    0,
  ],
  // a note in the trash reads, never edits; V moves it out
  [
    'notes view trash read only',
    `__click('[data-dir=".trash"]'); return __until(() => document.querySelector('[data-note=".trash/Old.md"]')).then((r) => { r.click(); return __until(() => document.querySelector('.nt-said')?.textContent === 'in trash. read only. V moves out.'); }).then(() => { __key('Enter'); if (__S.notes.edit) throw new Error('edits in the trash'); __key('v'); return __until(() => document.querySelector('.cmd input')); }).then(() => { __type('.cmd input', 'ideas'); return __until(() => document.querySelector('.cmd li .t')?.textContent === 'ideas'); }).then(() => { __key('Enter'); return __until(() => __S.notes.open === 'ideas/Old.md' && document.querySelector('.nt-said')?.textContent === 'saved.'); })`,
    undefined,
    0,
  ],
  // / searches every note: hits best first, ↓ picks, Enter opens at the hit, Esc back to the list
  [
    'notes view search',
    `__key('/'); return __until(() => document.activeElement?.dataset.n === 'find').then(() => { const q = document.querySelector('.nt-find .nt-quiet'); if (q) throw new Error('empty search says ' + q.textContent); __type('[data-n="find"]', 'budget'); const hits = () => [...document.querySelectorAll('.nt-hit b')].map((b) => b.textContent).join('|'); return __until(() => hits() === 'Maya|Plan Q1').catch(() => { throw new Error('hits: ' + hits()); }); }).then(() => { const m = [...document.querySelectorAll('.nt-hit mark')].map((x) => x.textContent).join(' '); if (m !== 'budget budget budget') throw new Error('marked: ' + m); }).then(() => { __key('ArrowDown'); __key('Enter'); return __until(() => __S.notes.open === 'work/Plan Q1.md'); }).then(() => { __key('Escape'); return __until(() => !__S.notes.find && document.querySelector('[data-note="work/Plan Q1.md"]')); }).then(() => { __key('Enter'); const v = __ed(document.querySelector('.nt-body .cm-content')).view; return __until(() => __S.notes.edit && v.state.selection.main.head === v.state.doc.toString().indexOf('budget')); }).then(() => __key('Escape'))`,
    undefined,
    0,
  ],
  // Mod O, from mail: the notes by name; a name not there makes it in this folder
  [
    'notes view open note',
    `__key('1'); return __until(() => __S.screen === 'list').then(() => { __key('o', { ctrlKey: true }); return __until(() => __S.screen === 'notes' && document.querySelector('.cmd input')); }).then(() => { __type('.cmd input', 'weekly'); return __until(() => document.querySelector('.cmd li .t')?.textContent === 'Weekly'); }).then(() => { __key('Enter'); return __until(() => __S.notes.open === 'work/Weekly.md'); }).then(() => { __key('o', { ctrlKey: true }); return __until(() => document.querySelector('.cmd input')); }).then(() => { __type('.cmd input', 'Brand new'); return __until(() => document.querySelector('.cmd li .t')?.textContent === 'New Note: Brand new'); }).then(() => { __key('Enter'); return __until(() => __S.notes.open === 'work/Brand new.md' && __S.notes.edit); })`,
    undefined,
    0,
  ],
  // [[ brings notes by name under the caret; Enter writes the link
  [
    'notes view suggest',
    `__typeAt('.nt-body .cm-content', 'see [[pla'); return __until(() => [...document.querySelectorAll('.nt-sg .sg b')].map((b) => b.textContent).join('|') === 'Plan Q1').then(() => { __key('Enter'); return __until(() => __val('.nt-body .cm-content') === 'see [[Plan Q1]]' && !__S.sugg); }).then(() => { const v = __ed(document.querySelector('.nt-body .cm-content')).view; if (v.state.selection.main.head !== v.state.doc.length) throw new Error('caret at ' + v.state.selection.main.head); })`,
    undefined,
    0,
  ],
  // a link to a note not made yet makes it, here; one with a folder is refused
  [
    'notes view unmade link',
    `__typeAt('.nt-body .cm-content', ' [[Someday Soon]] [[nowhere/X]]'); __key('Escape'); __key('Tab'); __key('Tab'); __key('Enter'); return __until(() => __S.notes.open === 'work/Someday Soon.md' && __S.notes.edit).then(() => { __key('Escape'); __key('ArrowLeft', { altKey: true }); if (__S.notes.open !== 'work/Brand new.md') throw new Error('back: ' + __S.notes.open); __key('Tab', { shiftKey: true }); __key('Enter'); return __until(() => __toast() === 'no note there. only a name makes one.' && __S.notes.open === 'work/Brand new.md' && !('nowhere/X.md' in __S.notes.files)); })`,
    undefined,
    0,
  ],
  // New Folder from the palette
  [
    'notes view new folder',
    `__key('k', { ctrlKey: true }); return __until(() => document.querySelector('.cmd input')).then(() => { __type('.cmd input', 'new folder'); return __until(() => document.querySelector('.cmd li .t')?.textContent === 'New Folder'); }).then(() => { __key('Enter'); return __until(() => document.querySelector('.cmd input') && !document.querySelector('.cmd li')); }).then(() => { __type('.cmd input', 'projects'); return __until(() => document.querySelector('.cmd li .t')?.textContent === 'New Folder: projects'); }).then(() => { __key('Enter'); return __until(() => document.querySelector('[data-dir="projects"]') && __toast() === 'folder made.'); })`,
    undefined,
    0,
  ],
  // the list's folder button opens the same New Folder page
  [
    'notes view new folder button',
    `__click('[data-a="new-folder"]'); return __until(() => document.querySelector('.cmd input') && !document.querySelector('.cmd li') && document.querySelector('.cmd')?.textContent.includes('new folder')).then(() => { __key('Escape'); return __until(() => !document.querySelector('.cmd input')); })`,
    undefined,
    0,
  ],
  // a note too big reads as too big, never edits
  [
    'notes view big',
    `__notes.outside.put('Big.md', null); return __until(() => document.querySelector('[data-note="Big.md"]')).then((r) => { r.click(); return __until(() => document.querySelector('.nt-big')?.textContent === 'too big. open in another app.'); }).then(() => { __key('Enter'); if (__S.notes.edit) throw new Error('edits a big note'); })`,
    undefined,
    0,
  ],
  // in the box, Tab stays in it
  [
    'notes view tab in box',
    `__click('[data-note="Welcome.md"]'); __key('Enter'); const c = () => document.querySelector('.nt-body .cm-content'); return __until(() => document.activeElement === c()).then(() => { const e = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }); c().dispatchEvent(e); if (!e.defaultPrevented) throw new Error('Tab left the box'); if (!__S.notes.edit || document.activeElement !== c()) throw new Error('not editing'); __key('Escape'); })`,
    undefined,
    0,
  ],
  // Settings: the notes folder, and a button to pick another
  [
    'notes view settings',
    `__key(',', { ctrlKey: true }); return __until(() => document.querySelector('[data-a="notes-dir"]')?.textContent === '~/Notes').then(() => { __click('[data-a="settings-notes-pick"]'); return __until(() => __S.screen === 'notes' && __S.notes.dir === '~/Notes' && !!document.querySelector('.nt-row')); })`,
    undefined,
    0,
  ],
  // a link picked with Tab: Enter follows it, even after a mouse click on a folder button (which keeps no focus)
  [
    'notes view enter link over button',
    `__click('[data-note="Welcome.md"]'); for (let i = 0; i < 2; i++) { const b = document.querySelector('[data-dir="work"]'), d = new MouseEvent('mousedown', { bubbles: true, cancelable: true }); b.dispatchEvent(d); if (!d.defaultPrevented) b.focus(); b.click(); } __key('Tab'); return __until(() => document.querySelector('.nt-body .cm-wl-on')).then(() => { __key('Enter'); return __until(() => __S.notes.open === 'work/Plan Q1.md'); }).then(() => { if (__S.notes.folded.includes('work')) throw new Error('folded the folder'); })`,
    undefined,
    0,
  ],
  // trashed elsewhere while typed in: never followed into the trash (no save goes there); gone, and its text not
  // saved kept as (kept) when the note is left before 3 s
  [
    'notes view outside trash',
    `document.activeElement?.blur(); __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')).then(() => { __typeAt('.nt-body .cm-content', ' TRASHED'); __notes.outside.move('work/Plan Q1.md', '.trash/Plan Q1.md'); return __until(() => document.querySelector('.nt-said.warn')?.textContent === 'gone elsewhere. type to keep it.' && __S.notes.open === 'work/Plan Q1.md'); }).then(() => { __key('Escape'); __key('j'); return __until(() => __S.notes.open !== 'work/Plan Q1.md' && __S.notes.files['work/Plan Q1 (kept).md']?.endsWith('kickoff\\n TRASHED'), 500); }).then(() => { if (__toast().startsWith('save fail')) throw new Error(__toast()); if ('work/Plan Q1.md' in __S.notes.files) throw new Error('written back'); })`,
    undefined,
    0,
  ],
  // a note written with \r\n (main hands it over with \n, as the box holds it): a search hit opens at the word, Tab
  // picks its link
  [
    'notes view crlf',
    `const lines = Array.from({ length: 40 }, (_, i) => 'line ' + i); __notes.outside.put('Crlf.md', lines.join('\\r\\n') + '\\r\\nsee [[Later]] zebraword\\r\\n'); return __until(() => document.querySelector('[data-note="Crlf.md"]')).then(() => { __key('/'); return __until(() => document.activeElement?.dataset.n === 'find'); }).then(() => { __type('[data-n="find"]', 'zebraword'); return __until(() => document.querySelector('.nt-hit')); }).then(() => { __key('Enter'); return __until(() => __S.notes.open === 'Crlf.md'); }).then(() => { __key('Escape'); __key('Enter'); const v = __ed(document.querySelector('.nt-body .cm-content')).view; return __until(() => __S.notes.edit && v.state.selection.main.head === v.state.doc.toString().indexOf('zebraword')); }).then(() => { __key('Escape'); __key('Tab'); return __until(() => __picked() === '[[Later]]'); }).then(() => { __key('Escape'); })`,
    undefined,
    0,
  ],
  // a rename relinks it, and Z puts the link back right in its box
  [
    'notes view crlf undo',
    `const was = __val('.nt-body .cm-content'); __click('[data-note="ideas/Later.md"]'); __key('F2'); return __until(() => document.activeElement?.dataset.n === 'ask').then(() => { __type('[data-n="ask"]', 'Later Two'); __key('Enter'); return __until(() => __S.notes.open === 'ideas/Later Two.md' && __S.notes.files['Crlf.md'].includes('[[Later Two]] zebraword')); }).then(() => { __click('[data-note="Crlf.md"]'); return __until(() => __S.notes.open === 'Crlf.md'); }).then(() => { __key('z'); return __until(() => __S.notes.files['Crlf.md'] === was && __val('.nt-body .cm-content') === was && 'ideas/Later.md' in __S.notes.files, 2000); })`,
    undefined,
    0,
  ],
  // a link to an image or a pdf (Obsidian's attachments) is no note: said, and none made for it
  [
    'notes view attachment',
    `__notes.outside.put('Img.md', 'pic ![[photo.png]] and [[report.pdf]]\\n'); return __until(() => document.querySelector('[data-note="Img.md"]')).then((r) => { r.click(); return __until(() => __S.notes.open === 'Img.md'); }).then(() => { __key('Tab'); __key('Enter'); return __until(() => __toast() === 'not a note. open in another app.'); }).then(() => { __key('Tab'); __key('Enter'); if (__S.notes.open !== 'Img.md' || Object.keys(__S.notes.files).some((p) => /png|pdf/.test(p))) throw new Error('made ' + __S.notes.open); })`,
    undefined,
    0,
  ],
  // a save the folder refuses (a full disk): said once, its text held and tried again, never dropped on leave
  [
    'notes view save fail',
    `__click('[data-note="work/Weekly.md"]'); __key('Enter'); const real = __notes.write; return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')).then(() => { __notes.write = async () => { throw new Error('ENOSPC'); }; __typeAt('.nt-body .cm-content', 'FULL1'); __key('Escape'); return __until(() => __toast() === 'save fail: disk full. trying again.'); }).then(() => { __key('j'); return __until(() => __S.notes.open !== 'work/Weekly.md'); }).then(() => { __key('k'); return __until(() => __S.notes.open === 'work/Weekly.md' && __val('.nt-body .cm-content').endsWith('FULL1')); }).then(() => { __notes.write = real; return __until(() => __S.notes.files['work/Weekly.md']?.endsWith('FULL1') && !__S.notes.dirty, 3000); }).then(() => __notes.open()).then((f) => { if (!f.files.find((x) => x.path === 'work/Weekly.md').text.endsWith('FULL1')) throw new Error('not in the folder'); })`,
    undefined,
    0,
  ],
  // the quit with the folder refusing every write: the text waits in dude, and the next start keeps it as (kept)
  [
    'notes view quit fail',
    `__click('[data-note="work/Weekly.md"]'); __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')).then(() => { __notes.saveNow = () => 'ENOSPC'; __typeAt('.nt-body .cm-content', ' QUIT2'); })`,
    undefined,
    0,
  ],
  ['notes view quit fail reload', 'location.reload()', undefined, 300],
  [
    'notes view quit fail kept',
    `return ${DEMO_IN}.then(() => __until(() => __S.screen === 'list' && document.querySelector('.row'))).then(() => { __key('4'); return __until(() => document.querySelector('[data-a="notes-home"]')); }).then((b) => { b.click(); return __until(() => __S.notes?.files['work/Weekly (kept).md']?.endsWith('FULL1 QUIT2') && __toast() === 'text not saved last time kept in Weekly (kept).', 2000); }).then(() => { if (localStorage.getItem('dude:notes:unsaved')) throw new Error('still held'); })`,
    undefined,
    0,
  ],
  // the next start: 4 opens the note open last; one only read, Enter edits it at its end
  [
    'notes view 4 opens the last',
    `if (__S.notes.open !== 'work/Weekly.md') throw new Error('open: ' + __S.notes.open); if (__val('.nt-body .cm-content') !== __S.notes.files['work/Weekly.md']) throw new Error('box: ' + __val('.nt-body .cm-content')); __key('j'); __key('k'); __key('Enter'); const v = __ed(document.querySelector('.nt-body .cm-content')).view; return __until(() => __S.notes.edit && v.state.selection.main.head === v.state.doc.length).catch(() => { throw new Error('a note only read: Enter puts the caret at ' + v.state.selection.main.head); }).then(() => __key('Escape'))`,
    undefined,
    0,
  ],
  // a mouse click on a button there (trash, a folder) leaves it no focus: Enter then edits the note, not the button
  [
    'notes view click trash then enter',
    `const press = (b) => { const d = new MouseEvent('mousedown', { bubbles: true, cancelable: true }); b.dispatchEvent(d); if (!d.defaultPrevented) b.focus(); b.click(); }; __click('[data-note="work/Plan Q1.md"]'); return __until(() => __S.notes.open === 'work/Plan Q1.md').then(() => { press(document.querySelector('[data-a="trash-note"]')); return __until(() => '.trash/Plan Q1.md' in __S.notes.files && __S.notes.open === 'work/Weekly.md', 2000); }).then(() => { const next = __S.notes.open; __enter(); return __until(() => __S.notes.edit && __S.notes.open === next).then(() => { __key('Escape'); press(document.querySelector('[data-dir="work"]')); __enter(); return __until(() => __S.notes.edit); }); }).then(() => { if (Object.keys(__S.notes.files).filter((p) => p.startsWith('.trash/')).length !== 2) throw new Error('trashed more'); __key('Escape'); __click('[data-dir="work"]'); __key('z'); return __until(() => 'work/Plan Q1.md' in __S.notes.files); })`,
    undefined,
    0,
  ],
  // V moves a note out of the trash; Z puts it back in the trash
  [
    'notes view untrash undo',
    `if (!document.querySelector('[data-note=".trash/Old.md"]')) __click('[data-dir=".trash"]'); return __until(() => document.querySelector('[data-note=".trash/Old.md"]')).then((r) => { r.click(); __key('v'); return __until(() => document.querySelector('.cmd input')); }).then(() => { __type('.cmd input', 'ideas'); return __until(() => document.querySelector('.cmd li .t')?.textContent === 'ideas'); }).then(() => { __key('Enter'); return __until(() => __S.notes.open === 'ideas/Old.md' && __toast() === 'moved to ideas. Z undo'); }).then(() => { __key('z'); return __until(() => __S.notes.open === '.trash/Old.md' && !('ideas/Old.md' in __S.notes.files) && __toast() === 'undone.'); })`,
    undefined,
    0,
  ],
  // Pick Notes Folder with text not saved, the dialog closed with none: the text saved, and typing on is no conflict
  [
    'notes view pick cancel',
    `const real = __notes.pick; __click('[data-note="work/Weekly.md"]'); __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')).then(() => { __typeAt('.nt-body .cm-content', ' AAA'); __notes.pick = async () => null; return __cmd('Pick Notes Folder'); }).then(() => __until(() => __S.notes.files['work/Weekly.md'].endsWith(' AAA'))).then(() => { __notes.pick = real; __key('Escape'); __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')); }).then(() => { __typeAt('.nt-body .cm-content', ' CCC'); __key('Escape'); return __until(() => __S.notes.files['work/Weekly.md'].endsWith(' AAA CCC') && !__S.notes.dirty); }).then(() => { const c = Object.keys(__S.notes.files).filter((p) => p.includes('other copy')); if (c.length) throw new Error('copies: ' + c); })`,
    undefined,
    0,
  ],
  // a note renamed elsewhere while its save was on its way follows (that save's text goes with it); a note made at the
  // old name later, removed elsewhere before its save, still has its text kept
  [
    'notes view followed once',
    `const real = __notes.write, kept = () => Object.entries(__S.notes.files).filter(([p, t]) => t?.includes('LOST?')).map(([p]) => p); __notes.write = async (...a) => { await new Promise((ok) => setTimeout(ok, 300)); return real(...a); }; __click('[data-note="work/Weekly.md"]'); __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')).then(() => { __typeAt('.nt-body .cm-content', ' F1'); __key('Escape'); __notes.outside.move('work/Weekly.md', 'work/Weekly Moved.md'); return __until(() => __S.notes.open === 'work/Weekly Moved.md' && __S.notes.files['work/Weekly Moved.md']?.endsWith(' F1') && !__S.notes.dirty, 2000); }).then(() => { __notes.outside.put('work/Weekly.md', 'made again.\\n'); return __until(() => document.querySelector('[data-note="work/Weekly.md"]')); }).then((r) => { r.click(); __key('Enter'); return __until(() => __S.notes.open === 'work/Weekly.md' && document.activeElement === document.querySelector('.nt-body .cm-content')); }).then(() => { __typeAt('.nt-body .cm-content', 'LOST?'); __key('Escape'); __key('k'); __notes.outside.drop('work/Weekly.md'); return __until(() => kept().length, 2000).catch(() => { throw new Error('text dropped'); }); }).then(() => { __notes.write = real; })`,
    undefined,
    0,
  ],
  // a link picked with Tab is let go when editing starts: Enter after editing edits again, follows nothing
  [
    'notes view pick then edit',
    `__click('[data-note="Welcome.md"]'); return __until(() => __S.notes.open === 'Welcome.md').then(() => { __key('Tab'); return __until(() => document.querySelector('.nt-body .cm-wl-on')); }).then(() => { const c = document.querySelector('.nt-body .cm-content'), v = __ed(c).view, r = v.coordsAtPos(3); c.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: r.left + 1, clientY: (r.top + r.bottom) / 2 })); return __until(() => __S.notes.edit); }).then(() => { __key('Escape'); __key('Enter'); return __until(() => __S.notes.edit && __S.notes.open === 'Welcome.md'); }).then(() => __key('Escape'))`,
    undefined,
    0,
  ],
  // Z undoes what was done on the screen it's pressed on: on the notes a note's rename, move or trash only; elsewhere
  // never a note's
  [
    'notes view z here only',
    `let id, done; const card = () => document.querySelector('.tb-card[data-todo-id="' + id + '"]'); __key('3'); return __until(() => __S.screen === 'board' && document.querySelector('.tb-card')).then(() => { if (!document.querySelector('.tb-card.sel[data-todo-id]')) __key('j'); return __until(() => document.querySelector('.tb-card.sel[data-todo-id]')); }).then((c) => { id = c.dataset.todoId; done = c.classList.contains('done'); __key('e'); return __until(() => card()?.classList.contains('done') !== done); }).then(() => { __key('4'); return __until(() => __S.screen === 'notes'); }).then(() => { __key('z'); return __until(() => __toast() === 'nothing to undo.'); }).then(() => { __key('3'); return __until(() => __S.screen === 'board' && card()?.classList.contains('done') !== done); }).then(() => { __key('z'); return __until(() => card()?.classList.contains('done') === done); })`,
    undefined,
    0,
  ],
  [
    'notes view z not elsewhere',
    `__key('4'); return __until(() => __S.screen === 'notes').then(() => { __click('[data-note="Welcome.md"]'); __key('F2'); return __until(() => document.activeElement?.dataset.n === 'ask'); }).then(() => { __type('[data-n="ask"]', 'Welcome Two'); __key('Enter'); return __until(() => __S.notes.open === 'Welcome Two.md'); }).then(() => { __key('3'); return __until(() => __S.screen === 'board'); }).then(() => { __key('z'); return __until(() => __toast() === 'nothing to undo.'); }).then(() => { if (!('Welcome Two.md' in __S.notes.files)) throw new Error('a note undone from the board'); __key('4'); return __until(() => __S.screen === 'notes'); }).then(() => { __key('z'); return __until(() => __S.notes.open === 'Welcome.md' && !('Welcome Two.md' in __S.notes.files)); })`,
    undefined,
    0,
  ],
  // a note that isn't UTF-8 reads, never edits (a save would lose its bytes), and says so
  [
    'notes view not utf-8',
    `__notes.outside.put('Latin.md', 'caf\\uFFFD\\n', 'NOT_UTF8'); return __until(() => document.querySelector('[data-note="Latin.md"]')).then((r) => { r.click(); return __until(() => __S.notes.open === 'Latin.md' && document.querySelector('.nt-said')?.textContent === 'not utf-8. read only.'); }).then(() => { __key('Enter'); const c = document.querySelector('.nt-body .cm-content'), v = __ed(c).view, r = v.coordsAtPos(1); c.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: r.left + 1, clientY: (r.top + r.bottom) / 2 })); if (__S.notes.edit || c.getAttribute('contenteditable') !== 'false') throw new Error('edits a note not utf-8'); })`,
    undefined,
    0,
  ],
  // a note's file marked read only: read only here too, and says so
  [
    'notes view read only file',
    `__notes.outside.put('Locked.md', 'keep me.\\n', 'READ_ONLY'); return __until(() => document.querySelector('[data-note="Locked.md"]')).then((r) => { r.click(); return __until(() => __S.notes.open === 'Locked.md' && document.querySelector('.nt-said')?.textContent === 'read only.'); }).then(() => { __key('Enter'); if (__S.notes.edit) throw new Error('edits a read-only note'); })`,
    undefined,
    0,
  ],
  // a note that starts with its own title as a heading shows it once: the header's title is for a screen reader then
  [
    'notes view heading title',
    `const shown = () => { const h = document.querySelector('.nt-h h1'); return h && getComputedStyle(h).position !== 'absolute'; }; __click('[data-note="work/Plan Q1.md"]'); return __until(() => __S.notes.open === 'work/Plan Q1.md' && document.querySelector('.nt-h h1')?.textContent === 'Plan Q1' && !shown()).then(() => { __click('[data-note="people/Maya.md"]'); return __until(() => __S.notes.open === 'people/Maya.md' && shown()); })`,
    undefined,
    0,
  ],
  // a save that takes a while says so (after 300 ms), then saved.
  [
    'notes view saving',
    `const real = __notes.write, said = () => document.querySelector('.nt-said')?.textContent; __notes.write = async (...a) => { await new Promise((ok) => setTimeout(ok, 700)); return real(...a); }; __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')).then(() => { __typeAt('.nt-body .cm-content', ' slow'); __key('Escape'); if (said() === 'saving.') throw new Error('saving. at once'); return __until(() => said() === 'saving.', 600); }).then(() => __until(() => said() === 'saved.' && __S.notes.files['people/Maya.md'].endsWith(' slow'), 1500)).finally(() => { __notes.write = real; })`,
    undefined,
    0,
  ],
  // the list's notes are buttons Tab reaches: Tab past a note's last link goes on to them (the browser's), Tab among
  // them stays the browser's, J and K take the focus along, Enter opens the one focused
  [
    'notes view rows by tab',
    `const tab = (o = {}) => { const e = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true, ...o }); (document.activeElement || document.body).dispatchEvent(e); return e.defaultPrevented; }; __click('[data-note="Welcome.md"]'); return __until(() => __S.notes.open === 'Welcome.md').then(() => { const r = document.querySelector('[data-note="Welcome.md"]'); if (r.tagName !== 'BUTTON' || r.getAttribute('aria-current') !== 'true') throw new Error('row: ' + r.outerHTML.slice(0, 120)); document.activeElement?.blur(); if (!tab() || !tab()) throw new Error('links not stepped'); if (tab() || __S.notes.pick !== -1) throw new Error('Tab kept past the last link'); if (!tab({ shiftKey: true }) || __S.notes.pick !== 1) throw new Error('Shift Tab back to the last link'); __key('Escape'); r.focus(); if (tab()) throw new Error('Tab kept on a row'); __key('k'); return __until(() => __S.notes.open !== 'Welcome.md' && document.activeElement?.dataset.note === __S.notes.open); }).then(() => { __key('j'); return __until(() => __S.notes.open === 'Welcome.md' && document.activeElement?.dataset.note === 'Welcome.md'); }).then(() => { document.querySelector('[data-note="work/Plan Q1.md"]').focus(); __enter(); return __until(() => __S.notes.open === 'work/Plan Q1.md' && !__S.notes.edit); }).then(() => document.activeElement?.blur())`,
    undefined,
    0,
  ],
  // a note left while typed in (no Esc, before the typing's wait): saved at once
  [
    'notes view save on leave',
    `__click('[data-note="people/Maya.md"]'); __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')).then(() => { __typeAt('.nt-body .cm-content', ' LEFT'); __click('[data-note="work/Plan Q1.md"]'); return __until(() => __S.notes.files['people/Maya.md'].endsWith(' LEFT'), 300); }).then(() => { if (__S.notes.open !== 'work/Plan Q1.md' || __S.notes.dirty) throw new Error('open ' + __S.notes.open); })`,
    undefined,
    0,
  ],
  // reading, a click on a note it's linked from opens that one
  [
    'notes view click linked from',
    `return __until(() => document.querySelector('.nt-back[data-from="people/Maya.md"]')).then((b) => { b.click(); return __until(() => __S.notes.open === 'people/Maya.md' && !__S.notes.edit); })`,
    undefined,
    0,
  ],
  // a web link: Tab picks it, Enter opens it in the browser; the note stays
  [
    'notes view web link',
    `const was = window.open, got = []; window.open = (...a) => { got.push(a[0]); return null; }; __key('Tab'); __key('Tab'); return __until(() => document.querySelector('.nt-body .cm-wl-on, .nt-body .cm-content')).then(() => { __key('Enter'); window.open = was; if (got.join() !== 'https://example.org/budget') throw new Error('opened ' + got.join()); if (__S.notes.open !== 'people/Maya.md') throw new Error('left for ' + __S.notes.open); __key('Escape'); })`,
    undefined,
    0,
  ],
  // [[Name#Heading]] reaches the note
  [
    'notes view heading link',
    `__notes.outside.put('Heads.md', 'see [[Plan Q1#Goals]].\\n'); return __until(() => document.querySelector('[data-note="Heads.md"]')).then((r) => { r.click(); __key('Tab'); __key('Enter'); return __until(() => __S.notes.open === 'work/Plan Q1.md'); })`,
    undefined,
    0,
  ],
  // two notes with one name: a rename puts right only the links that reached the one renamed
  [
    'notes view rename same name',
    `__notes.outside.put('a/Same.md', 'first.\\n'); __notes.outside.put('b/Same.md', 'second.\\n'); __notes.outside.put('Two.md', 'x [[a/Same]] y [[b/Same]] z [[Same]]\\n'); return __until(() => document.querySelector('[data-note="a/Same.md"]') && document.querySelector('[data-note="Two.md"]')).then(() => { __click('[data-note="a/Same.md"]'); __key('F2'); return __until(() => document.activeElement?.dataset.n === 'ask'); }).then(() => { __type('[data-n="ask"]', 'Same Two'); __key('Enter'); return __until(() => __S.notes.open === 'a/Same Two.md' && __S.notes.files['Two.md'] === 'x [[Same Two]] y [[b/Same]] z [[Same Two]]\\n').catch(() => { throw new Error('Two: ' + __S.notes.files['Two.md']); }); })`,
    undefined,
    0,
  ],
  // another app's rename seen as a remove, then a new note with its text within 3 s: the open note follows
  [
    'notes view outside rename in two',
    `__click('[data-note="b/Same.md"]'); return __until(() => __S.notes.open === 'b/Same.md').then(() => { __notes.outside.drop('b/Same.md'); return __until(() => __S.notes.gone); }).then(() => { __notes.outside.put('b/Same again.md', 'second.\\n'); return __until(() => __S.notes.open === 'b/Same again.md' && !__S.notes.gone); }).then(() => { if (Object.keys(__S.notes.files).some((p) => p.includes('(kept)') && p.startsWith('b/'))) throw new Error('kept a copy'); })`,
    undefined,
    0,
  ],
  // the palette's note commands, typed while the note holds text not saved
  [
    'notes view palette rename dirty',
    `__key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')).then(() => { __typeAt('.nt-body .cm-content', 'RENAME1'); return __cmd('Rename Note'); }).then(() => __until(() => document.activeElement?.dataset.n === 'ask')).then(() => { __type('[data-n="ask"]', 'Same Three'); __key('Enter'); return __until(() => __S.notes.open === 'b/Same Three.md' && __S.notes.files['b/Same Three.md']?.endsWith('RENAME1') && !__S.notes.dirty, 2000); }).then(() => { if (Object.keys(__S.notes.files).some((p) => /copy|kept/.test(p) && p.startsWith('b/'))) throw new Error('a copy made'); })`,
    undefined,
    0,
  ],
  [
    'notes view palette move',
    `return __cmd('Move Note').then(() => __until(() => document.querySelector('.cmd input'))).then(() => { __type('.cmd input', 'ideas'); return __until(() => document.querySelector('.cmd li .t')?.textContent === 'ideas'); }).then(() => { __key('Enter'); return __until(() => __S.notes.open === 'ideas/Same Three.md'); })`,
    undefined,
    0,
  ],
  [
    'notes view palette trash',
    `return __cmd('Trash Note').then(() => __until(() => '.trash/Same Three.md' in __S.notes.files && __toast() === 'trashed. Z undo')).then(() => { __key('z'); return __until(() => __S.notes.open === 'ideas/Same Three.md'); })`,
    undefined,
    0,
  ],
  [
    'notes view palette search',
    `return __cmd('Search Notes').then(() => __until(() => document.activeElement?.dataset.n === 'find')).then(() => { __type('[data-n="find"]', 'RENAME1'); return __until(() => document.querySelector('.nt-hit b')?.textContent === 'Same Three'); }).then(() => { __key('Escape'); return __until(() => !__S.notes.find); })`,
    undefined,
    0,
  ],
  [
    'notes view palette open note',
    `return __cmd('Open Note').then(() => __until(() => document.querySelector('.cmd input') && document.querySelector('.cmd li'))).then(() => { __type('.cmd input', 'maya'); return __until(() => document.querySelector('.cmd li .t')?.textContent === 'Maya'); }).then(() => { __key('Enter'); return __until(() => __S.notes.open === 'people/Maya.md'); })`,
    undefined,
    0,
  ],
  // a note removed elsewhere while typed in, and its (kept) refused too (a full disk): the text is held in dude, never
  // dropped, and kept at the next start
  [
    'notes view keep fail',
    `const real = __notes.create, held = () => JSON.parse(localStorage.getItem('dude:notes:unsaved') ?? '[]'); __notes.outside.put('Keep.md', 'keep.\\n'); return __until(() => document.querySelector('[data-note="Keep.md"]')).then((r) => { r.click(); __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')); }).then(() => { __typeAt('.nt-body .cm-content', 'KEEPFAIL'); __notes.create = async () => { throw new Error('ENOSPC'); }; __notes.outside.drop('Keep.md'); return __until(() => __toast().startsWith('keep fail: disk full'), 5000); }).then(() => { __key('Escape'); __key('k'); if (!held().some((h) => h.path === 'Keep.md' && h.text.endsWith('KEEPFAIL'))) throw new Error('not held: ' + JSON.stringify(held())); localStorage.removeItem('dude:notes:unsaved'); }).finally(() => { __notes.create = real; __click('[data-note="people/Maya.md"]'); })`,
    undefined,
    0,
  ],
  // another folder picked (the dialog closed with none) while a left note's retry is on its way, nothing behind it:
  // that text is saved by the switch, not dropped with the retry's answer
  [
    'notes view switch flying fail',
    `const real = __notes.write, rp = __notes.pick; let calls = 0, done = 0; __notes.write = async () => { calls++; await new Promise((ok) => setTimeout(ok, 800)); done++; throw new Error('ENOSPC'); }; __notes.pick = async () => null; __click('[data-note="people/Maya.md"]'); __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')).then(() => { __typeAt('.nt-body .cm-content', 'SWFLY'); __key('Escape'); __key('k'); return __until(() => calls === 2, 5000); }).then(() => __cmd('Pick Notes Folder')).then(() => __notes.open()).then((f) => { if (!f.files.find((x) => x.path === 'people/Maya.md').text.endsWith('SWFLY')) throw new Error('dropped'); return __until(() => done === calls, 2000); }).finally(() => { __notes.write = real; __notes.pick = rp; __click('[data-note="people/Maya.md"]'); })`,
    undefined,
    0,
  ],
  // a row or button the keyboard reached keeps no Enter: Enter on the open note's row edits, Esc lets a button go, the
  // trash button pressed by Enter trashes one note only, and J after a tab on the side bar leaves Enter the note's
  [
    'notes view tab enter',
    `const row = (p) => document.querySelector('[data-note="' + p + '"]'); __notes.outside.put('Tab A.md', 'a.\\n'); __notes.outside.put('Tab B.md', 'b.\\n'); return __until(() => row('Tab A.md') && row('Tab B.md')).then(() => { __click('[data-note="people/Maya.md"]'); row('Tab A.md').focus(); __enter(); return __until(() => __S.notes.open === 'Tab A.md' && !__S.notes.edit); }).then(() => { __enter(); return __until(() => __S.notes.edit && document.activeElement === document.querySelector('.nt-body .cm-content')).catch(() => { throw new Error('Enter on the open row: no edit'); }); }).then(() => { __key('Escape'); row('Tab A.md').focus(); __key('Escape'); if (document.activeElement === row('Tab A.md')) throw new Error('Esc kept the row'); document.querySelector('[data-a="trash-note"]').focus(); __enter(); return __until(() => '.trash/Tab A.md' in __S.notes.files && __S.notes.open !== 'Tab A.md', 2000); }).then(() => { const next = __S.notes.open; __enter(); return __until(() => __S.notes.edit && __S.notes.open === next).catch(() => { throw new Error('trashed next: ' + Object.keys(__S.notes.files).filter((p) => p.startsWith('.trash/Tab'))); }); }).then(() => { __key('Escape'); __key('z'); return __until(() => 'Tab A.md' in __S.notes.files); }).then(() => { __click('[data-note="Tab A.md"]'); const b = document.querySelector('[data-a="trash-note"]'); b.focus(); b.click(); return __until(() => '.trash/Tab A.md' in __S.notes.files && __S.notes.open !== 'Tab A.md', 2000); }).then(() => { const next = __S.notes.open; __enter(); return __until(() => __S.notes.edit && __S.notes.open === next).catch(() => { throw new Error('Space on trash, then Enter: trashed next'); }); }).then(() => { __key('Escape'); __key('z'); return __until(() => 'Tab A.md' in __S.notes.files); }).then(() => { document.querySelector('[data-a="go-mail"]').focus(); __key('j'); __enter(); return __until(() => __S.notes.edit).catch(() => { throw new Error('screen ' + __S.screen); }); }).then(() => { __key('Escape'); if (__S.screen !== 'notes') __key('4'); return __until(() => __S.screen === 'notes'); }).then(() => __click('[data-note="people/Maya.md"]'))`,
    undefined,
    0,
  ],
  // the open note made read only by another app while typed in: editing ends, and its text not saved is kept beside at
  // once, never retried
  [
    'notes view lock while edit',
    `const toasts = () => [...document.querySelectorAll('#toast > div')].map((t) => t.textContent); __notes.outside.put('Lock2.md', 'mine.\\n'); return __until(() => document.querySelector('[data-note="Lock2.md"]')).then((r) => { r.click(); __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')); }).then(() => { __typeAt('.nt-body .cm-content', 'LOCK2'); __notes.outside.put('Lock2.md', 'mine.\\n', 'READ_ONLY'); return __until(() => !__S.notes.edit && Object.entries(__S.notes.files).some(([p, t]) => p.startsWith('Lock2 (kept)') && t?.endsWith('LOCK2')), 2000).catch(() => { throw new Error('edit ' + __S.notes.edit + ', toasts ' + toasts()); }); }).then(() => { if (toasts().includes('save fail: read only. trying again.')) throw new Error('retried: ' + toasts()); if (document.querySelector('.nt-said')?.textContent !== 'read only.') throw new Error('said ' + document.querySelector('.nt-said')?.textContent); __click('[data-note="people/Maya.md"]'); })`,
    undefined,
    0,
  ],
  // while the open note's saves fail, its header says so and why, till one lands
  [
    'notes view not saved',
    `const real = __notes.write, said = () => document.querySelector('.nt-said.warn')?.textContent ?? document.querySelector('.nt-said')?.textContent; __notes.write = async () => { throw new Error('ENOSPC'); }; __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')).then(() => { __typeAt('.nt-body .cm-content', ' NS1'); __key('Escape'); return __until(() => said() === 'not saved. disk full.').catch(() => { throw new Error('said ' + said()); }); }).then(() => { __notes.write = real; return __until(() => said() === 'saved.' && !document.querySelector('.nt-said.warn') && __S.notes.files['people/Maya.md'].endsWith(' NS1'), 3000); }).finally(() => { __notes.write = real; })`,
    undefined,
    0,
  ],
  // text held for another folder (it was unplugged, another picked) waits for that one, and says so; its own is kept
  [
    'notes view held for its folder',
    `localStorage.setItem('dude:notes:unsaved', JSON.stringify([{ path: 'Held.md', text: 'HELD1', dir: '~/Other' }, { path: 'Here.md', text: 'HERE1', dir: '~/Notes' }])); return __cmd('Pick Notes Folder').then(() => __until(() => __S.notes?.files['Here (kept).md'] === 'HERE1' && __toast() === 'text not saved last time waits for ~/Other.', 2000).catch(() => { throw new Error('toast ' + __toast() + ', kept ' + Object.keys(__S.notes.files).filter((p) => /kept/.test(p))); })).then(() => { if (Object.keys(__S.notes.files).some((p) => p.startsWith('Held'))) throw new Error('kept in the wrong folder'); const h = JSON.parse(localStorage.getItem('dude:notes:unsaved')); if (h?.length !== 1 || h[0].dir !== '~/Other') throw new Error('held ' + JSON.stringify(h)); localStorage.removeItem('dude:notes:unsaved'); __click('[data-note="people/Maya.md"]'); })`,
    undefined,
    0,
  ],
  // held text that can't be kept (a name too long) stays held, and the text held after it is kept still; said once
  [
    'notes view held after one not kept',
    `const rc = __notes.create, n = () => [...document.querySelectorAll('#toast > div')].filter((t) => t.textContent === 'keep fail: name too long.').length; __notes.create = async (p, t) => { if (t === 'BAD1') throw new Error('ENAMETOOLONG'); return rc(p, t); }; localStorage.setItem('dude:notes:unsaved', JSON.stringify([{ path: 'Bad.md', text: 'BAD1', dir: '~/Notes' }, { path: 'Bad2.md', text: 'BAD1', dir: '~/Notes' }, { path: 'Good.md', text: 'GOOD1', dir: '~/Notes' }])); return __cmd('Pick Notes Folder').then(() => __until(() => __S.notes?.files['Good (kept).md'] === 'GOOD1', 2000).catch(() => { throw new Error('blocked: ' + localStorage.getItem('dude:notes:unsaved')); })).then(() => { const h = JSON.parse(localStorage.getItem('dude:notes:unsaved')); if (h?.map((x) => x.path).join() !== 'Bad.md,Bad2.md') throw new Error('held ' + JSON.stringify(h)); if (n() !== 1) throw new Error('keep fail said ' + n()); localStorage.removeItem('dude:notes:unsaved'); }).finally(() => { __notes.create = rc; __click('[data-note="people/Maya.md"]'); })`,
    undefined,
    0,
  ],
  // the open note gone, then back at its own path (a folder that couldn't be read for a moment): it's itself again
  [
    'notes view gone back',
    `const t = __S.notes.files['people/Maya.md'], said = () => document.querySelector('.nt-said')?.textContent; __click('[data-note="people/Maya.md"]'); __notes.outside.drop('people/Maya.md'); return __until(() => __S.notes.gone).then(() => { __notes.outside.put('people/Maya.md', t); return __until(() => !__S.notes.gone && __S.notes.open === 'people/Maya.md' && said() === 'saved.', 2000).catch(() => { throw new Error('said ' + said()); }); })`,
    undefined,
    0,
  ],
  // another note's save landing leaves the open note's own not saved. sign: it still isn't saved
  [
    'notes view not saved kept',
    `const real = __notes.write, said = () => document.querySelector('.nt-said.warn')?.textContent, edit = () => { __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')); }; let full = true, big = false; __notes.outside.put('Nsk A.md', 'a.\\n'); __notes.outside.put('Nsk B.md', 'b.\\n'); __notes.write = async (p, t, b) => { if (full || (p === 'Nsk A.md' && !big)) throw new Error('ENOSPC'); if (t.includes('NSK2')) { big = true; throw new Error('TOO_BIG'); } return real(p, t, b); }; return __until(() => document.querySelector('[data-note="Nsk B.md"]')).then(() => { __click('[data-note="Nsk A.md"]'); return edit(); }).then(() => { __typeAt('.nt-body .cm-content', 'NSK1'); __key('Escape'); return __until(() => said() === 'not saved. disk full.'); }).then(() => { __click('[data-note="Nsk B.md"]'); return edit(); }).then(() => { __typeAt('.nt-body .cm-content', 'NSK2'); full = false; return __until(() => __S.notes.files['Nsk A.md'].endsWith('NSK1'), 6000); }).then(() => { if (said() !== 'not saved. too big. open in another app.') throw new Error('said ' + document.querySelector('.nt-said')?.textContent); const v = __ed(document.querySelector('.nt-body .cm-content')).view, n = v.state.doc.length; v.dispatch({ changes: { from: n - 4, to: n }, userEvent: 'delete' }); __key('Escape'); return __until(() => !__S.notes.dirty && !said(), 3000); }).finally(() => { __notes.write = real; __click('[data-note="people/Maya.md"]'); })`,
    undefined,
    0,
  ],
  // a save that never goes (a bad name) with its (kept) refused too says held, never kept beside
  [
    'notes view held not kept said',
    `const rw = __notes.write, rc = __notes.create, toasts = () => [...document.querySelectorAll('#toast > div')].map((t) => t.textContent); __notes.outside.put('Six.md', 'six.\\n'); return __until(() => document.querySelector('[data-note="Six.md"]')).then((r) => { r.click(); __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')); }).then(() => { __notes.write = async () => { throw new Error('BAD_PATH'); }; __notes.create = async () => { throw new Error('ENOSPC'); }; __typeAt('.nt-body .cm-content', 'SIX'); __key('Escape'); return __until(() => (localStorage.getItem('dude:notes:unsaved') ?? '').includes('SIX'), 3000); }).then(() => __until(() => toasts().includes('save fail: bad name. held till next start.'), 1000).catch(() => { throw new Error('toasts ' + toasts()); })).then(() => { if (toasts().includes('save fail: bad name. text kept beside.')) throw new Error('said kept: ' + toasts()); localStorage.removeItem('dude:notes:unsaved'); }).finally(() => { __notes.write = rw; __notes.create = rc; __click('[data-note="people/Maya.md"]'); })`,
    undefined,
    0,
  ],
  // the open note renamed by another app while its save is on its way, then the quit's save (a switch here): its text
  // is saved once, at its new name, and no (kept) is made at the old one
  [
    'notes view quit after follow',
    `const rw = __notes.write, rs = __notes.saveNow, rp = __notes.pick, calls = []; let done = false; __notes.outside.put('Ny7.md', 'ny7.\\n'); return __until(() => document.querySelector('[data-note="Ny7.md"]')).then((r) => { r.click(); __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')); }).then(() => { __notes.write = async (...a) => { await new Promise((ok) => setTimeout(ok, 800)); try { return await rw(...a); } finally { done = true; } }; __notes.saveNow = (...a) => { calls.push(a[0]); return rs(...a); }; __notes.pick = async () => null; __typeAt('.nt-body .cm-content', 'NY7'); __key('Escape'); __notes.outside.move('Ny7.md', 'Ny7 Moved.md'); return __until(() => __S.notes.open === 'Ny7 Moved.md'); }).then(() => __cmd('Pick Notes Folder')).then(() => { if (calls.some((p) => p.startsWith('Ny7 (kept)')) || !calls.includes('Ny7 Moved.md')) throw new Error('quit saved ' + calls); return __until(() => done, 3000); }).then(() => { if (Object.keys(__S.notes.files).some((p) => p.startsWith('Ny7 (kept)'))) throw new Error('kept made'); }).finally(() => { __notes.write = rw; __notes.saveNow = rs; __notes.pick = rp; __click('[data-note="people/Maya.md"]'); })`,
    undefined,
    0,
  ],
  // the open note moved by another app while its save is on its way, then that save fails and is tried again (a full
  // disk): its text is saved once, at the new name, and no (kept) is made at the old one
  [
    'notes view moved then retry',
    `const rw = __notes.write, mine = () => Object.keys(__S.notes.files).filter((p) => p.startsWith('Mvr')).join(); let n = 0; __notes.outside.put('Mvr.md', 'mvr.\\n'); return __until(() => document.querySelector('[data-note="Mvr.md"]')).then((r) => { r.click(); __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')); }).then(() => { __notes.write = async (...a) => { if (++n === 1) { await new Promise((ok) => setTimeout(ok, 300)); throw new Error('ENOSPC'); } return rw(...a); }; __typeAt('.nt-body .cm-content', 'MVR'); __key('Escape'); return __until(() => n === 1); }).then(() => { __notes.outside.move('Mvr.md', 'Mvr Moved.md'); return __until(() => __S.notes.open === 'Mvr Moved.md'); }).then(() => __until(() => n === 2 && __S.notes.files['Mvr Moved.md']?.endsWith('MVR') && !__S.notes.failed, 5000).catch(() => { throw new Error('writes ' + n + ', notes ' + mine()); })).then(() => __until(() => n > 2 || mine() !== 'Mvr Moved.md', 1000).then(() => { throw new Error('writes ' + n + ', notes ' + mine()); }, () => {})).finally(() => { __notes.write = rw; __click('[data-note="people/Maya.md"]'); })`,
    undefined,
    0,
  ],
  // a save with the folder not there says so (not a pick); after a folder switch the next failure is said again
  [
    'notes view folder not there',
    `let first; const real = __notes.write, rp = __notes.pick, said = () => document.querySelector('.nt-said.warn')?.textContent, n = () => [...document.querySelectorAll('#toast > div')].find((t) => t.textContent === 'save fail: folder not here. trying again.'), edit = () => { __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')); }; __notes.write = async () => { throw new Error('NO_FOLDER'); }; return edit().then(() => { __typeAt('.nt-body .cm-content', ' NF1'); __key('Escape'); return __until(() => said() === 'not saved. folder not here.' && n()).catch(() => { throw new Error('said ' + said() + ', toast ' + __toast()); }); }).then(() => { first = n(); __notes.pick = async () => null; return __cmd('Pick Notes Folder'); }).then(edit).then(() => { __typeAt('.nt-body .cm-content', ' NF2'); __key('Escape'); return __until(() => n() && n() !== first, 2000).catch(() => { throw new Error('not said after the switch'); }); }).then(() => { __notes.write = real; return __until(() => !__S.notes.dirty && __S.notes.files['people/Maya.md'].endsWith(' NF1 NF2'), 3000); }).finally(() => { __notes.write = real; __notes.pick = rp; })`,
    undefined,
    0,
  ],
  // a note whose file starts with a BOM before its own `# Title` shows the title once too
  [
    'notes view bom heading',
    `const shown = () => { const h = document.querySelector('.nt-h h1'); return h && getComputedStyle(h).position !== 'absolute'; }; __notes.outside.put('Bom.md', '\\uFEFF# Bom\\nx\\n'); return __until(() => document.querySelector('[data-note="Bom.md"]')).then((r) => { r.click(); return __until(() => __S.notes.open === 'Bom.md' && document.querySelector('.nt-h h1')?.textContent === 'Bom' && !shown()).catch(() => { throw new Error('title shown twice'); }); }).then(() => __click('[data-note="people/Maya.md"]'))`,
    undefined,
    0,
  ],
  // a note typed past the size a save takes: said till it saves, and it saves once cut down (no retry meanwhile)
  [
    'notes view too big said',
    `const real = __notes.write, said = () => document.querySelector('.nt-said.warn')?.textContent; __notes.write = async (p, t, b) => { if (t.includes('BIG2')) throw new Error('TOO_BIG'); return real(p, t, b); }; __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')).then(() => { __typeAt('.nt-body .cm-content', ' BIG2'); __key('Escape'); return __until(() => said() === 'not saved. too big. open in another app.').catch(() => { throw new Error('said ' + document.querySelector('.nt-said')?.textContent); }); }).then(() => { __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')); }).then(() => { const v = __ed(document.querySelector('.nt-body .cm-content')).view, n = v.state.doc.length; v.dispatch({ changes: { from: n - 5, to: n }, userEvent: 'delete' }); __key('Escape'); return __until(() => !said() && !__S.notes.dirty && document.querySelector('.nt-said')?.textContent === 'saved.', 2000); }).finally(() => { __notes.write = real; })`,
    undefined,
    0,
  ],
  // Rename Note from the palette while typing: editing ends (its text saved), so the keys after it read, as shown
  [
    'notes view palette rename ends edit',
    `const c = () => document.querySelector('.nt-body .cm-content'), check = (w) => { if (__S.notes.edit || c().getAttribute('contenteditable') !== 'false') throw new Error(w + ': still editing'); }; __click('[data-note="people/Maya.md"]'); __key('Enter'); return __until(() => document.activeElement === c()).then(() => { __typeAt('.nt-body .cm-content', ' RNE'); return __cmd('Rename Note'); }).then(() => __until(() => document.activeElement?.dataset.n === 'ask')).then(() => { check('asked'); __key('Escape'); return __until(() => !__S.notes.ask); }).then(() => { check('Esc'); if (!__S.notes.files['people/Maya.md'].endsWith(' RNE')) throw new Error('not saved'); __key('Enter'); return __until(() => document.activeElement === c()); }).then(() => __cmd('Rename Note')).then(() => __until(() => document.activeElement?.dataset.n === 'ask')).then(() => { __type('[data-n="ask"]', 'Maya Two'); __key('Enter'); return __until(() => __S.notes.open === 'people/Maya Two.md'); }).then(() => { check('Enter'); __key('F2'); return __until(() => document.activeElement?.dataset.n === 'ask'); }).then(() => { __type('[data-n="ask"]', 'Maya'); __key('Enter'); return __until(() => __S.notes.open === 'people/Maya.md'); })`,
    undefined,
    0,
  ],
  // Z after another folder is picked: never the old folder's rename, moved in the new one
  [
    'notes view z after switch',
    `__notes.outside.put('Zs.md', 'zs.\\n'); return __until(() => document.querySelector('[data-note="Zs.md"]')).then((r) => { r.click(); __key('F2'); return __until(() => document.activeElement?.dataset.n === 'ask'); }).then(() => { __type('[data-n="ask"]', 'Zs Two'); __key('Enter'); return __until(() => __S.notes.open === 'Zs Two.md' && __toast() === 'renamed. Z undo'); }).then(() => __cmd('Pick Notes Folder')).then(() => __until(() => __S.notes.dir === '~/Notes' && document.querySelector('[data-note="Zs Two.md"]'))).then(() => { __key('z'); return __until(() => __toast() === 'nothing to undo.', 1000).catch(() => { throw new Error('toast ' + __toast()); }); }).then(() => { if (!('Zs Two.md' in __S.notes.files) || 'Zs.md' in __S.notes.files) throw new Error('undone in the new folder'); __click('[data-note="people/Maya.md"]'); })`,
    undefined,
    0,
  ],
  // Create Event from the palette on the notes: the event form, on the week (the notes have no side pane for it)
  [
    'notes view create event',
    `const was = __S.notes.open; return __cmd('Create Event').then(() => __until(() => __S.screen === 'calendar' && document.querySelector('[data-e="title"]'), 1000).catch(() => { throw new Error('screen ' + __S.screen + ', form ' + !!__S.eventForm + ', title field ' + !!document.querySelector('[data-e="title"]')); })).then(() => { __key('Escape'); return __until(() => !__S.eventForm); }).then(() => { __key('4'); return __until(() => __S.screen === 'notes' && __S.notes.open === was); })`,
    undefined,
    0,
  ],
  // the search's field left (a click elsewhere): / takes it again, and Esc closes the search
  [
    'notes view search left',
    `const inFind = () => document.activeElement?.dataset.n === 'find'; __key('/'); return __until(inFind).then(() => { __type('[data-n="find"]', 'maya'); document.activeElement.blur(); __key('/'); return __until(inFind, 1000).catch(() => { throw new Error('/ left the field: ' + document.activeElement?.tagName); }); }).then(() => { if (__val('[data-n="find"]') !== 'maya') throw new Error('words lost'); document.activeElement.blur(); __key('Escape'); return __until(() => !__S.notes.find && !!document.querySelector('.nt-row'), 1000).catch(() => { throw new Error('Esc left the search open'); }); })`,
    undefined,
    0,
  ],
  // the quit while a save of the note fails on its way, newer text typed: saved from the folder's text as it is, never
  // an (other copy) of dude's own older text (the quit's save runs at a folder switch here)
  [
    'notes view quit flying fail',
    `const rw = __notes.write, rp = __notes.pick; let done = false; __notes.outside.put('Qff.md', 'qff.\\n'); return __until(() => document.querySelector('[data-note="Qff.md"]')).then((r) => { r.click(); __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')); }).then(() => { __notes.write = async () => { await new Promise((ok) => setTimeout(ok, 600)); done = true; throw new Error('ENOSPC'); }; __notes.pick = async () => null; __typeAt('.nt-body .cm-content', 'QF1'); __key('Escape'); __key('Enter'); __typeAt('.nt-body .cm-content', 'QF2'); return __cmd('Pick Notes Folder'); }).then(() => __notes.open()).then((f) => { const t = f.files.find((x) => x.path === 'Qff.md')?.text, copies = f.files.filter((x) => x.path.startsWith('Qff (')).map((x) => x.path); if (t !== 'qff.\\nQF1QF2' || copies.length) throw new Error('saved ' + JSON.stringify(t) + ', copies ' + copies); return __until(() => done, 2000); }).finally(() => { __notes.write = rw; __notes.pick = rp; __click('[data-note="people/Maya.md"]'); })`,
    undefined,
    0,
  ],
  // Z of a rename puts the links back in the open note even when its box is gone a moment (C asks a title over it)
  [
    'notes view undo relinks open note',
    `__notes.outside.put('Rl A.md', 'see [[Rl B]].\\n'); __notes.outside.put('Rl B.md', 'b.\\n'); return __until(() => document.querySelector('[data-note="Rl B.md"]')).then((r) => { r.click(); __key('F2'); return __until(() => document.activeElement?.dataset.n === 'ask'); }).then(() => { __type('[data-n="ask"]', 'Rl C'); __key('Enter'); return __until(() => __S.notes.open === 'Rl C.md' && __S.notes.files['Rl A.md'] === 'see [[Rl C]].\\n' && __toast().startsWith('renamed. 1 note relinked.')); }).then(() => { __click('[data-note="Rl A.md"]'); return __until(() => __S.notes.open === 'Rl A.md' && __val('.nt-body .cm-content') === 'see [[Rl C]].\\n'); }).then(() => { __key('z'); __key('c'); return __until(() => 'Rl B.md' in __S.notes.files && __toast() === 'undone.'); }).then(() => { __key('Escape'); return __until(() => __val('.nt-body .cm-content') === 'see [[Rl B]].\\n' && __S.notes.files['Rl A.md'] === 'see [[Rl B]].\\n', 2000).catch(() => { throw new Error('box ' + JSON.stringify(__val('.nt-body .cm-content')) + ', saved ' + JSON.stringify(__S.notes.files['Rl A.md'])); }); }).then(() => __click('[data-note="people/Maya.md"]'))`,
    undefined,
    0,
  ],
  // titles in one order everywhere: the list, linked from, Mod O and the [[ suggestions (numbers as numbers, any case)
  [
    'notes view one order',
    `const want = 'Ord 2,ord 3,Ord 10'; for (const p of ['Ord 10', 'ord 3', 'Ord 2']) __notes.outside.put('ord/' + p + '.md', 'to [[Ord Target]].\\n'); __notes.outside.put('Ord Target.md', 'x.\\n'); return __until(() => document.querySelector('[data-note="ord/Ord 10.md"]') && document.querySelector('[data-note="Ord Target.md"]')).then(() => { const list = [...document.querySelectorAll('.nt-row')].map((r) => r.textContent).filter((t) => /^ord \\d/i.test(t)).join(); if (list !== want) throw new Error('list ' + list); __click('[data-note="Ord Target.md"]'); return __until(() => document.querySelector('.nt-back')); }).then(() => { const from = [...document.querySelectorAll('.nt-back')].map((b) => b.textContent).join(); if (from !== want) throw new Error('linked from ' + from); __key('o', { ctrlKey: true }); return __until(() => document.querySelector('.cmd input')); }).then(() => { __type('.cmd input', 'ord '); return __until(() => document.querySelectorAll('.cmd li').length >= 3); }).then(() => { const rows = [...document.querySelectorAll('.cmd li .t')].map((t) => t.textContent).filter((t) => /^ord \\d/i.test(t)).join(); __key('Escape'); if (rows !== want) throw new Error('Mod O ' + rows); __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')); }).then(() => { __typeAt('.nt-body .cm-content', '[[Ord '); return __until(() => __S.sugg?.items.length >= 3); }).then(() => { const s = __S.sugg.items.map((i) => i.label).filter((t) => /^ord \\d/i.test(t)).join(); __key('Escape'); __key('Escape'); if (s !== want) throw new Error('[[ ' + s); }).finally(() => __click('[data-note="people/Maya.md"]'))`,
    undefined,
    0,
  ],
  // another app's text in the open note lets go of the link Tab picked: Enter then never follows another link
  [
    'notes view outside drops pick',
    `__notes.outside.put('Pk.md', 'go [[Welcome]] or [[Later]].\\n'); return __until(() => document.querySelector('[data-note="Pk.md"]')).then((r) => { r.click(); return __until(() => __S.notes.open === 'Pk.md'); }).then(() => { __key('Tab'); __key('Tab'); return __until(() => __picked() === '[[Later]]'); }).then(() => { __notes.outside.put('Pk.md', 'go [[Later]].\\n'); return __until(() => __val('.nt-body .cm-content') === 'go [[Later]].\\n'); }).then(() => { if (__S.notes.pick !== -1 || document.querySelector('.nt-body .cm-wl-on')) throw new Error('pick ' + __S.notes.pick + ' kept: ' + document.querySelector('.nt-body .cm-wl-on')?.textContent); __click('[data-note="people/Maya.md"]'); })`,
    undefined,
    0,
  ],
  // the quit with a save on its way and newer text typed: saved from the text that save leaves (the last steps here)
  [
    'notes view quit flying',
    `const real = __notes.write, rs = __notes.saveNow; __notes.write = async (...a) => { const r = await real(...a); await new Promise((ok) => setTimeout(ok, 3000)); return r; }; __notes.saveNow = (...a) => { localStorage.setItem('smoke:quit2', JSON.stringify(a)); return rs(...a); }; __key('Enter'); return __until(() => document.activeElement === document.querySelector('.nt-body .cm-content')).then(() => { __typeAt('.nt-body .cm-content', 'Q1'); __key('Escape'); __key('Enter'); __typeAt('.nt-body .cm-content', 'Q2'); })`,
    undefined,
    0,
  ],
  ['notes view quit flying reload', 'location.reload()', undefined, 300],
  [
    'notes view quit flying saved',
    `const a = JSON.parse(localStorage.getItem('smoke:quit2')); if (a?.[0] !== 'people/Maya.md' || !a[1].includes('Q1Q2') || !a[2]?.includes('Q1') || a[2].includes('Q2')) throw new Error('saveNow: ' + JSON.stringify(a))`,
    undefined,
    0,
  ],
  // Settings → ai's effort: a dropdown as the model's, kept for each provider. Letters, then Enter or Tab, pick it;
  // default sends none; a level the provider does not take (xhigh on OpenRouter) shows default and sends none; a model
  // that can't think gets none, and one whose provider answers too short says so. Last: they reload
  [
    'effort pick',
    `return ${DEMO_IN}.then(() => __until(() => document.querySelector('.row'))).then(() => { ${EFFORT_AI}; __key(',', { ctrlKey: true }); return __until(() => document.querySelector('[data-ai="claude"]')); }).then(() => { __click('[data-ai="claude"]'); return __until(() => __val('[data-a="aieffort"]') === 'default'); }).then(() => { const f = document.querySelector('[data-a="aieffort"]'); if (f.getAttribute('role') !== 'combobox' || f.getAttribute('aria-label') !== 'Effort' || f.getAttribute('aria-describedby') !== 'ai-effort-hint ai-effort-bad' || document.getElementById('ai-effort-hint')?.textContent !== 'effort: how hard model thinks. more costs more.' || f.title !== 'Pick Effort (Enter)' || f.getAttribute('spellcheck') !== 'false' || document.querySelector('[data-a="aimodel"]').getAttribute('spellcheck') !== 'false') throw new Error('field: ' + f.outerHTML); __focus('[data-a="aieffort"]'); return __until(() => __efRows() === 'default,low,medium,high,xhigh,max' && __efPicked() === 'default' && f.getAttribute('aria-expanded') === 'true'); }).then(() => { __type('[data-a="aieffort"]', 'x'); return __until(() => __efRows() === 'xhigh' && __efPicked() === 'xhigh'); }).then(() => { __key('Enter'); return __until(() => !document.querySelector('#sugg-aieffort') && __efSet().aiEfforts?.claude === 'xhigh' && __val('[data-a="aieffort"]') === 'xhigh'); }).then(() => { __type('[data-a="aieffort"]', 'ma'); return __until(() => __efPicked() === 'max'); }).then(() => { __key('Tab'); return __until(() => __efSet().aiEfforts?.claude === 'max' && __val('[data-a="aieffort"]') === 'max'); }).then(() => __efAsk()).then((r) => { if (r.effort !== 'max' || r.provider !== 'claude') throw new Error('asked ' + JSON.stringify(r)); __focus('[data-a="aieffort"]'); __type('[data-a="aieffort"]', 'd'); return __until(() => __efPicked() === 'default'); }).then(() => { __key('Enter'); return __until(() => __val('[data-a="aieffort"]') === 'default' && !__efSet().aiEfforts?.claude); }).then(() => __efAsk()).then((r) => { if ('effort' in r) throw new Error('default sent ' + r.effort); __focus('[data-a="aieffort"]'); __type('[data-a="aieffort"]', 'zz'); return __until(() => !document.querySelector('#sugg-aieffort')); }).then(() => { __key('Enter'); return __until(() => __val('[data-a="aieffort"]') === 'default' && document.activeElement?.dataset.a === 'aieffort'); }).then(() => { __key('Escape'); __type('[data-a="aieffort"]', 'x'); return __until(() => __efPicked() === 'xhigh'); }).then(() => { __key('Enter'); return __until(() => __efSet().aiEfforts?.claude === 'xhigh'); }).then(() => { const f = document.querySelector('[data-a="aieffort"]'); let sc = f.parentElement; while (sc && !(sc.scrollHeight > sc.clientHeight && /auto|scroll/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement; sc.scrollTop += f.getBoundingClientRect().bottom - (innerHeight - 20); if (f.getBoundingClientRect().bottom < innerHeight - 30) throw new Error('field not low: ' + f.getBoundingClientRect().bottom + ' of ' + innerHeight); __key('ArrowDown'); return __until(() => { const r = document.querySelector('#sugg-aieffort')?.getBoundingClientRect(); return __efRows().split(',').length === 6 && __efPicked() === 'xhigh' && r.top >= 0 && r.bottom <= innerHeight + 1; }); }).then(() => { __key('Escape'); return __until(() => !document.querySelector('#sugg-aieffort') && __val('[data-a="aieffort"]') === 'xhigh'); }).then(() => { const s = __efSet(); s.aiModels = { ...s.aiModels, openrouter: 'x/think' }; s.aiEfforts = { ...s.aiEfforts, openrouter: 'xhigh' }; localStorage.setItem('dude:settings', JSON.stringify(s)); })`,
    undefined,
    0,
  ],
  ['effort reload', 'location.reload()', undefined, 0],
  [
    'effort kept',
    `return ${DEMO_IN}.then(() => __until(() => document.querySelector('.row'))).then(() => { ${EFFORT_AI}; __key(',', { ctrlKey: true }); return __until(() => __val('[data-a="aieffort"]') === 'xhigh'); }).then(() => { if (__efSet().aiProvider !== 'claude') throw new Error('provider ' + __efSet().aiProvider); return __efAsk(); }).then((r) => { if (r.effort !== 'xhigh') throw new Error('asked ' + JSON.stringify(r)); })`,
    undefined,
    0,
  ],
  [
    'effort switch',
    `const NT = 'model does not think. effort not sent.', pickModel = (id) => { __focus('[data-a="aimodel"]'); __type('[data-a="aimodel"]', id); return __until(() => document.querySelector('#sugg-aimodel .sg[aria-selected="true"]')).then(() => __key('Enter')); }; __click('[data-ai="openrouter"]'); return __until(() => __val('[data-a="aieffort"]') === 'default' && __val('[data-a="aimodel"]') === 'x/think' && document.querySelector('[data-a="ai-test"]')).then(() => { if (__efBad() !== null) throw new Error('hint at default: ' + __efBad()); if (__efSet().aiEfforts?.openrouter !== 'xhigh' || __efSet().aiEfforts?.claude !== 'xhigh') throw new Error('stored ' + JSON.stringify(__efSet().aiEfforts)); return __efAsk(); }).then((r) => { if (r.provider !== 'openrouter' || 'effort' in r) throw new Error('asked ' + JSON.stringify(r)); return pickModel('x/plain'); }).then(() => __until(() => __val('[data-a="aimodel"]') === 'x/plain')).then(() => { if (__efBad() !== null) throw new Error('no think at default: ' + __efBad()); return __efAsk(); }).then((r) => { if ('effort' in r) throw new Error('asked ' + JSON.stringify(r)); __focus('[data-a="aieffort"]'); return __until(() => __efRows() === 'default,low,medium,high' && __efPicked() === 'default'); }).then(() => { __type('[data-a="aieffort"]', 'h'); return __until(() => __efPicked() === 'high'); }).then(() => { __key('Enter'); return __until(() => __efSet().aiEfforts?.openrouter === 'high' && __val('[data-a="aieffort"]') === 'high' && __efBad() === NT); }).then(() => { const b = document.getElementById('ai-effort-bad'); if (b.getAttribute('role') !== 'status' || !document.querySelector('[data-a="aieffort"]').getAttribute('aria-describedby').split(' ').includes(b.id)) throw new Error('not told: ' + b.outerHTML); return __efAsk(); }).then((r) => { if ('effort' in r) throw new Error('no think, sent ' + r.effort); return pickModel('x/think'); }).then(() => __until(() => __val('[data-a="aimodel"]') === 'x/think' && __efBad() === 'model answers too short for high. pick lower effort.')).then(() => __efAsk()).then((r) => { if (r.effort !== 'high') throw new Error('asked ' + JSON.stringify(r)); __focus('[data-a="aieffort"]'); __type('[data-a="aieffort"]', 'm'); return __until(() => __efPicked() === 'medium'); }).then(() => { __key('Enter'); return __until(() => __efSet().aiEfforts?.openrouter === 'medium' && __efBad() === null); }).then(() => __efAsk()).then((r) => { if (r.effort !== 'medium') throw new Error('asked ' + JSON.stringify(r)); return pickModel('x/plain'); }).then(() => __until(() => __val('[data-a="aimodel"]') === 'x/plain' && __efBad() === NT)).then(() => { __click('[data-ai="claude"]'); return __until(() => __val('[data-a="aieffort"]') === 'xhigh' && __efBad() === null); }).then(() => { __click('[data-ai="off"]'); return __until(() => !document.querySelector('[data-a="aieffort"]')); }).then(() => { for (const k of ['aiSetup', 'aiModels', 'ai', 'aiStop']) delete __B[k]; localStorage.setItem('dude:settings', JSON.stringify({ ...__efSet(), aiProvider: 'openrouter' })); })`,
    undefined,
    0,
  ],
  ['effort reload 2', 'location.reload()', undefined, 0],
  // an ai: command before settings opened (no model list yet) sends no effort to a model kept as one that can't think
  [
    'effort cold',
    `return ${DEMO_IN}.then(() => __until(() => document.querySelector('.row'))).then(() => { ${EFFORT_AI}; __press('ai-test'); return __until(() => __ef.some((c) => c[0] === 'ai')); }).then(() => { const r = __ef.find((c) => c[0] === 'ai')[1]; if (r.model !== 'x/plain' || 'effort' in r || __ef.some((c) => c[0] === 'aiModels')) throw new Error('cold: ' + JSON.stringify(__ef)); __key(',', { ctrlKey: true }); return __until(() => __val('[data-a="aieffort"]') === 'medium' && __efBad() === 'model does not think. effort not sent.'); }).then(() => { __click('[data-ai="off"]'); return __until(() => !document.querySelector('[data-a="aieffort"]')); }).then(() => { for (const k of ['aiSetup', 'aiModels', 'ai', 'aiStop']) delete __B[k]; })`,
    undefined,
    0,
  ],
];
