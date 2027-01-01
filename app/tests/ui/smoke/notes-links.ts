// The smoke's notes links chapter (smoke.ts CHAPTERS)
import { START, type Step } from './lib.ts';

export const notesLinks: Step[] = [
  // ---------- chapter: notes links
  // dude links followed (dudelinks.ts): a line with one is put first in Welcome; __lk types it (edit: left editing, the
  // caret in it), __lkGo Tabs to it and presses Enter, __back is 4 again, onto Welcome. __toasted: every toast shown;
  // __mbm: the demo's mailByMid, for the stand-ins to call and to put back
  START('notes links'),
  // the folder's read failing: only that is said, not also that there's no folder
  [
    'links add read fail',
    `const said = [], o = __notes.open; new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => n.nodeType === 1 && said.push(n.textContent)))).observe(document.getElementById('toast'), { childList: true }); __notes.open = () => Promise.reject(new Error('folder gone')); return __cmd('Add to Note').then(() => __until(() => said.includes('notes fail: folder gone'))).then(() => new Promise((ok) => setTimeout(ok, 200))).then(() => { if (said.some((t) => t.startsWith('no notes folder'))) throw new Error('said ' + said); if (__S.notes || __S.overlay) throw new Error('notes ' + JSON.stringify(__S.notes?.dir) + ' ' + JSON.stringify(__S.overlay)); }).finally(() => { __notes.open = o; })`,
    undefined,
    0,
  ],
  // no folder picked yet (the demo's first 4 offers one): Add to Note says so, and the screen stays
  [
    'links no folder',
    `if (__S.notes) throw new Error('notes read already'); return __cmd('Add to Note').then(() => __until(() => __toast() === 'no notes folder. 4 picks one.').catch(() => { throw new Error('toast ' + __toast() + ' notes ' + JSON.stringify(__S.notes?.dir) + ' on ' + __S.screen + ' ' + JSON.stringify(__S.overlay)); })).then(() => { if (__S.screen !== 'list' || __S.overlay) throw new Error(__S.screen + ' ' + JSON.stringify(__S.overlay)); })`,
    undefined,
    0,
  ],
  [
    'links notes',
    `window.__mbm = __demo.mailByMid; window.__toasted = []; new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => n.nodeType === 1 && __toasted.push(n.textContent)))).observe(document.getElementById('toast'), { childList: true }); const body = () => document.querySelector('.nt-body .cm-content'); window.__back = () => { document.activeElement?.blur(); __key('4'); return __until(() => __S.screen === 'notes' && __S.notes?.open === 'Welcome.md'); }; window.__lk = (line, edit) => { __key('Enter'); return __until(() => __S.notes.edit && document.activeElement === body()).then(() => { __ed(body()).view.dispatch({ changes: { from: 0, insert: line + '\\n' }, selection: { anchor: 3 }, userEvent: 'input.type' }); if (!edit) __key('Escape'); return __until(() => edit || (!__S.notes.edit && document.activeElement !== body())); }); }; window.__lkGo = () => { __toasted = []; __key('Tab'); return __until(() => __picked().includes('dude://')).then(() => __key('Enter')); }; __key('4'); return __until(() => document.querySelector('[data-a="notes-home"]')).then((b) => { b.click(); return __until(() => __S.notes?.dir === '~/Notes' && document.querySelector('[data-note="Welcome.md"]')); }).then(() => { __click('[data-note="Welcome.md"]'); return __until(() => __S.notes.open === 'Welcome.md'); })`,
    undefined,
    0,
  ],
  // a mail in no list read: main finds it (finding mail…); Esc goes back to the list
  [
    'links follow mail',
    `return __demo.search('Bucket quota').then((r) => __lk('[Bucket](dude://mail/' + r.threads[0].mids[0].slice(1, -1) + ')')).then(__lkGo).then(() => __until(() => __S.screen === 'thread' && __S.open?.subject === 'Bucket quota')).then(() => { if (!__toasted.includes('finding mail…')) throw new Error('toasts: ' + __toasted); __key('Escape'); return __until(() => __S.screen === 'list'); })`,
    undefined,
    0,
  ],
  // a mail in the list read opens from it: main isn't asked
  [
    'links follow mail list',
    `const t = __S.threads.find((x) => x.subject.startsWith('Room booking')); window.__mids = []; __B.mailByMid = (id) => (__mids.push(id), __mbm.call(__B, id)); return __back().then(() => __lk('[Room](dude://mail/' + t.mids[0].slice(1, -1) + ')')).then(__lkGo).then(() => __until(() => __S.screen === 'thread' && __S.open?.id === t.id)).then(() => { if (__mids.length || __toasted.includes('finding mail…')) throw new Error('asked main: ' + __mids + ' ' + __toasted); })`,
    undefined,
    0,
  ],
  [
    'links mail gone',
    `return __back().then(() => __lk('[Gone](dude://mail/nope@x)')).then(__lkGo).then(() => __until(() => __toast() === 'mail not here.')).then(() => { if (__S.screen !== 'notes') throw new Error('on ' + __S.screen); })`,
    undefined,
    0,
  ],
  // a slow answer, the notes left meanwhile: it never pulls the screen to the mail
  [
    'links slow mail',
    `__B.mailByMid = (id) => new Promise((ok) => setTimeout(() => ok(__mbm.call(__B, id)), 300)); return __demo.search('Bucket quota').then((r) => __lk('[Slow](dude://mail/' + r.threads[0].mids[0].slice(1, -1) + ')')).then(__lkGo).then(() => __until(() => __toasted.includes('finding mail…'))).then(() => { __key('1'); return new Promise((ok) => setTimeout(ok, 500)); }).then(() => { if (__S.screen === 'notes' || __S.open?.subject === 'Bucket quota') throw new Error('pulled to ' + __S.screen + ' ' + __S.open?.subject); __B.mailByMid = __mbm; })`,
    undefined,
    0,
  ],
  // editing, Alt Enter at the caret: the week on the event's day, its form open; Esc lets the form go
  [
    'links follow event',
    `return __back().then(() => __lk('[Lunch](dude://event/cl?day=' + __day(0) + ')', true)).then(() => { __key('Enter', { altKey: true }); return __until(() => __S.screen === 'calendar' && __S.eventForm?.title === 'Lunch with Jun'); }).then(() => { const d = new Date(__S.calDay); if (d.toDateString() !== new Date().toDateString()) throw new Error('day ' + d); if (__S.notes.edit) throw new Error('note still editing'); document.activeElement?.blur(); __key('Escape'); return __until(() => !__S.eventForm); })`,
    undefined,
    0,
  ],
  [
    'links event moved',
    `return __back().then(() => __lk('[Lunch](dude://event/cl?day=' + __day(21) + ')')).then(__lkGo).then(() => __until(() => __toast() === 'event not here now. moved or gone.')).then(() => { const d = new Date(__S.calDay), w = new Date(); w.setDate(w.getDate() + 21); if (__S.screen !== 'calendar' || d.toDateString() !== w.toDateString() || __S.eventForm) throw new Error(__S.screen + ' ' + d + ' ' + !!__S.eventForm); })`,
    undefined,
    0,
  ],
  // reading, a click: the board with the todo open (the board seeds the demo's todos first); one not here is said
  [
    'links follow todo',
    `const click = (s) => { const c = document.querySelector('.nt-body .cm-content'), v = __ed(c).view, r = v.coordsAtPos(v.state.doc.toString().indexOf(s) + 2); c.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: r.left + 1, clientY: (r.top + r.bottom) / 2 })); }; document.activeElement?.blur(); __key('3'); return __until(() => __S.screen === 'board').then(__back).then(() => __lk('[Todo](dude://todo/demo1)')).then(() => { click('[Todo]'); return __until(() => __S.screen === 'board' && __S.todoForm?.id === 'demo1'); }).then(() => { document.activeElement?.blur(); __key('Escape'); return __until(() => !__S.todoForm); }).then(__back).then(() => __lk('[None](dude://todo/nope)')).then(() => { click('[None]'); return __until(() => __toast() === 'todo not here. todos stay on one computer.'); }).then(() => { if (__S.screen !== 'notes') throw new Error('on ' + __S.screen); })`,
    undefined,
    0,
  ],
  // the side pane on the person, till J takes it on to the next mail's sender
  [
    'links follow person',
    `const em = () => document.querySelector('.contact .em')?.textContent, nm = () => document.querySelector('.contact .nm')?.textContent; return __lk('[@Pat](dude://person/sam.rivera@gmail.com)').then(__lkGo).then(() => __until(() => (__S.screen === 'list' || __S.screen === 'thread') && nm() === 'Pat' && em() === 'sam.rivera@gmail.com')).then(() => { document.activeElement?.blur(); __key('j'); return __until(() => nm() !== 'Pat' && em() && em() !== 'sam.rivera@gmail.com'); })`,
    undefined,
    0,
  ],
  // a dude link drawn as a link, its address dimmed
  [
    'links look',
    `return __back().then(() => { return __until(() => [...document.querySelectorAll('.nt-body .cm-wl')].some((x) => x.textContent === '@Pat')); }).then(() => { __key('Enter'); return __until(() => __S.notes.edit); }).then(() => { const v = __ed(document.querySelector('.nt-body .cm-content')).view; v.dispatch({ selection: { anchor: v.state.doc.toString().indexOf('dude://person') } }); const l = [...document.querySelectorAll('.nt-body .cm-wl')].find((x) => x.textContent.includes('dude://person')), a = l?.querySelector('.cm-dude-addr'); if (!l || a?.textContent !== '](dude://person/sam.rivera@gmail.com)') throw new Error('link ' + l?.outerHTML); if (getComputedStyle(a).color === getComputedStyle(l).color) throw new Error('address not dimmed'); __key('Escape'); return __until(() => !__S.notes.edit); })`,
    undefined,
    0,
  ],
  // main's search failing: said, and the note stays
  [
    'links mail find fail',
    `__B.mailByMid = () => Promise.reject(new Error('boom')); return __back().then(() => __lk('[Fail](dude://mail/fail@x)')).then(__lkGo).then(() => __until(() => __toast()?.startsWith('mail find fail: '))).then(() => { __B.mailByMid = __mbm; if (__S.screen !== 'notes') throw new Error('on ' + __S.screen); })`,
    undefined,
    0,
  ],
  // nothing found, a folder past the inbox not answering: said so, not a plain miss
  [
    'links mail unsure',
    `__B.mailByMid = () => Promise.resolve('unsure'); return __back().then(() => __lk('[Unsure](dude://mail/unsure@x)')).then(__lkGo).then(() => __until(() => __toast() === 'mail not here. some folders did not answer.')).then(() => { __B.mailByMid = __mbm; if (__S.screen !== 'notes') throw new Error('on ' + __S.screen); })`,
    undefined,
    0,
  ],
  // the person pinned is let go once J moves on: K back shows the mail's own sender, and the day pane is left as it was
  [
    'links person j k',
    `const nm = () => document.querySelector('.contact .nm')?.textContent; return __lk('[@Pat](dude://person/sam.rivera@gmail.com)').then(__lkGo).then(() => __until(() => nm() === 'Pat')).then(() => { document.activeElement?.blur(); __key('j'); return __until(() => nm() && nm() !== 'Pat'); }).then(() => { __key('k'); return __until(() => !__S.person && nm() && nm() !== 'Pat'); }).then(__back)`,
    undefined,
    0,
  ],
  // @ at a word's start: people, typing goes on; Enter writes the link
  [
    'links at',
    `const c = '.nt-body .cm-content', sg = () => (__S.sugg?.items || []).map((i) => i.label).join('|'), wait = (ms) => new Promise((ok) => setTimeout(ok, ms)); __key('Enter'); return __until(() => __S.notes.edit && document.activeElement === document.querySelector(c)).then(() => { __typeAt(c, ' @pa'); return __until(() => sg().split('|').includes('Jun Park')); }).then(() => { if (__S.sugg.items.length > 6) throw new Error('many ' + sg()); __typeAt(c, 'rk'); return __until(() => sg() === 'Jun Park'); }).then(() => { __key('Enter'); return __until(() => !__S.sugg && __val(c).includes(' [@Jun Park](dude://person/jun.park@example.org)')); })`,
    undefined,
    0,
  ],
  // a space after the name: the name is done, the list shuts, and Enter is a new line, never Jun's link
  [
    'links at space',
    `const c = '.nt-body .cm-content', sg = () => (__S.sugg?.items || []).map((i) => i.label).join('|'), n = () => __val(c).split('dude://person/jun.park').length, was = n(); __typeAt(c, ' ping @jun'); return __until(() => sg().split('|').includes('Jun Park')).then(() => { __typeAt(c, ' '); return __until(() => !__S.sugg); }).then(() => { __key('Enter'); return __until(() => __val(c).includes('ping @jun \\n')); }).then(() => { if (n() !== was || __S.sugg) throw new Error(JSON.stringify(__val(c).slice(-80))); })`,
    undefined,
    0,
  ],
  // an address, a name no one has and a bare @: no list, and Enter after the @ is a new line; Esc stops editing
  [
    'links at no',
    `const c = '.nt-body .cm-content', sg = () => (__S.sugg?.items || []).map((i) => i.label).join('|'), wait = (ms) => new Promise((ok) => setTimeout(ok, ms)); __typeAt(c, ' ann@aal'); return wait(150).then(() => { if (__S.sugg) throw new Error('address ' + sg()); __typeAt(c, ' @zzzz'); return wait(150); }).then(() => { if (__S.sugg) throw new Error('zzzz ' + sg()); __typeAt(c, ' @'); return wait(150); }).then(() => { if (__S.sugg) throw new Error('bare @ ' + sg()); const was = __val(c).split('dude://person/').length; __key('Enter'); return wait(100).then(() => { if (!__val(c).includes(' @\\n') || __val(c).split('dude://person/').length !== was) throw new Error(JSON.stringify(__val(c).slice(-80))); }); }).then(() => { __key('Escape'); return __until(() => !__S.notes.edit); })`,
    undefined,
    0,
  ],
  // Copy Link on the mail in the reader
  [
    'links copy',
    `navigator.clipboard.writeText = (t) => ((window.__clip = t), Promise.resolve()); return __demo.search('Bucket quota').then((r) => { window.__bq = r.threads[0].mids.map((m) => m.slice(1, -1)); return __lk('[Bucket](dude://mail/' + __bq[0] + ')'); }).then(__lkGo).then(() => __until(() => __S.screen === 'thread' && __S.open?.subject === 'Bucket quota' && __S.msgs.length)).then(() => __cmd('Copy Link')).then(() => __until(() => __toast() === 'link copied.')).then(() => { const m = /^\\[Bucket quota\\]\\(dude:\\/\\/mail\\/(.+)\\)$/.exec(__clip); if (!m || !__bq.includes(m[1])) throw new Error('copied ' + __clip); })`,
    undefined,
    0,
  ],
  // Add to Note on it: the line at Weekly's end, the reader still there
  [
    'links add',
    `const pick = (t) => __until(() => [...document.querySelectorAll('.cmd li')].find((l) => l.querySelector('.t')?.textContent === t)).then((r) => r.click()); window.__addTo = (q, row) => __cmd('Add to Note').then(() => __until(() => document.querySelector('.cmd input') && __S.overlay?.mode === 'addnote')).then(() => { __type('.cmd input', q); return pick(row); }); return __addTo('Weekly', 'Weekly').then(() => __until(() => __toast() === 'added to Weekly.')).then(() => { const t = __S.notes.files['work/Weekly.md']; if (t !== 'talk to [[Maya]] about [[Plan Q1]].\\n' + __clip.replace(/^/, '- ') + '\\n') throw new Error('Weekly ' + JSON.stringify(t)); if (__S.screen !== 'thread' || __S.open?.subject !== 'Bucket quota') throw new Error('on ' + __S.screen); })`,
    undefined,
    0,
  ],
  // the target open with typing not saved yet: both kept, in the note itself, no other copy
  [
    'links add open dirty',
    `const n = Object.keys(__S.notes.files).length; return __back().then(() => { __key('Enter'); return __until(() => __S.notes.edit); }).then(() => { __typeAt('.nt-body .cm-content', 'qqzz'); document.activeElement?.blur(); __key('1'); return __until(() => __S.screen === 'list' || __S.screen === 'thread'); }).then(() => __addTo('Welcome', 'Welcome')).then(() => __until(() => __toast() === 'added to Welcome.' && /qqzz[\\s\\S]*\\n- \\[[^\\n]*\\]\\(dude:\\/\\/mail\\/[^\\n]+\\)\\n$/.test(__S.notes.files['Welcome.md'] || ''), 3000)).then(() => { const k = Object.keys(__S.notes.files); if (k.length !== n || k.some((p) => p.includes('other copy'))) throw new Error('files ' + k); })`,
    undefined,
    0,
  ],
  // the target open on screen when the line lands (4 pressed while a slow save is answered): its editor takes it, the caret stays
  [
    'links add open editor',
    `const c = '.nt-body .cm-content', w = __notes.write, lines = (t) => t.split('- [Bucket quota](').length; let head, was; __notes.write = function (...a) { return new Promise((ok) => setTimeout(ok, 1500)).then(() => w.apply(this, a)); }; return __back().then(() => { __key('Enter'); return __until(() => __S.notes.edit); }).then(() => { __typeAt(c, 'ww'); was = lines(__val(c)); document.activeElement?.blur(); __key('1'); return __until(() => __S.screen === 'list' || __S.screen === 'thread'); }).then(() => { __toasted = []; return __addTo('Welcome', 'Welcome'); }).then(() => { __key('4'); return __until(() => __S.screen === 'notes' && document.querySelector(c)); }).then(() => { head = __ed(document.querySelector(c)).view.state.selection.main.head; if (__toasted.length) throw new Error('landed before the mount: ' + __toasted); return __until(() => __toasted.includes('added to Welcome.'), 3000); }).then(() => { const v = __ed(document.querySelector(c)).view, t = v.state.doc.toString(); if (!t.includes('ww') || lines(t) !== was + 1 || !/\\]\\(dude:\\/\\/mail\\/[^\\n]+\\)\\n$/.test(t)) throw new Error('editor ' + JSON.stringify(t.slice(-120))); if (v.state.selection.main.head !== head) throw new Error('caret ' + head + ' to ' + v.state.selection.main.head); return __until(() => __S.notes.files['Welcome.md'] === __val(c) && !__S.notes.dirty, 4000); }).finally(() => { __notes.write = w; })`,
    undefined,
    0,
  ],
  // an event's pane: a new note made with the line, its link carrying the day
  [
    'links add new',
    `document.activeElement?.blur(); __key('2'); return __until(() => __S.screen === 'calendar').then(() => { __key('t'); return __until(() => document.querySelector('.cal-ev') && [...document.querySelectorAll('.cal-ev')].some((c) => c.textContent.includes('Lunch with Jun'))); }).then(() => { __ev_click('Lunch with Jun'); return __until(() => __S.eventForm?.uid === 'cl'); }).then(() => __addTo('Lunch log', 'New Note: Lunch log')).then(() => __until(() => __toast() === 'added to Lunch log.')).then(() => { const t = __S.notes.files['Lunch log.md']; if (!/^- \\[Lunch with Jun\\]\\(dude:\\/\\/event\\/cl\\?day=\\d{4}-\\d{2}-\\d{2}\\)\\n$/.test(t || '')) throw new Error('Lunch log ' + JSON.stringify(t)); if (__S.screen !== 'calendar' || !__S.eventForm) throw new Error('left'); document.activeElement?.blur(); __key('Escape'); return __until(() => !__S.eventForm); })`,
    undefined,
    0,
  ],
  // an event just made, its iCalUID not here yet: said, no link
  [
    'links event no id',
    `document.activeElement?.blur(); __ev_click('Lunch with Jun'); return __until(() => __S.eventForm?.uid === 'cl').then(() => { __change(() => { __S.eventForm.uid = undefined; }); return __cmd('Copy Link'); }).then(() => __until(() => __toast() === 'event has no id yet. try again soon.')).then(() => { document.activeElement?.blur(); __key('Escape'); return __until(() => !__S.eventForm); })`,
    undefined,
    0,
  ],
  // the board's picked todo
  [
    'links add todo',
    `document.activeElement?.blur(); __key('3'); return __until(() => __S.screen === 'board' && document.querySelector('.tb')).then(() => __until(() => { if (__S.todoSel && __todo(__S.todoSel)) return true; __key('Tab'); return false; })).then(() => __addTo('Weekly', 'Weekly')).then(() => __until(() => __toast() === 'added to Weekly.' && (__S.notes.files['work/Weekly.md'] || '').endsWith('](dude://todo/' + __S.todoSel + ')\\n'))).then(() => { if (__S.screen !== 'board') throw new Error('on ' + __S.screen); })`,
    undefined,
    0,
  ],
  // Weekly's save failed and held: the line goes after its held text, the one save writes both, no other copy
  [
    'links add held',
    `const w = __notes.write, n = Object.keys(__S.notes.files).length; let fail = 1; __notes.write = function (...a) { return fail-- > 0 ? Promise.reject(new Error('disk gone')) : w.apply(this, a); }; document.activeElement?.blur(); __key('4'); return __until(() => __S.screen === 'notes').then(() => { __click('[data-note="work/Weekly.md"]'); return __until(() => __S.notes.open === 'work/Weekly.md'); }).then(() => { __key('Enter'); return __until(() => __S.notes.edit); }).then(() => { __typeAt('.nt-body .cm-content', 'hh'); document.activeElement?.blur(); __key('Escape'); __click('[data-note="Welcome.md"]'); return __until(() => __S.notes.open === 'Welcome.md' && __toast()?.startsWith('save fail: disk gone. trying again.')); }).then(() => { document.activeElement?.blur(); __key('3'); return __until(() => __S.screen === 'board'); }).then(() => __addTo('Weekly', 'Weekly')).then(() => __until(() => __toast() === 'added to Weekly. not saved yet. trying again.')).then(() => __until(() => { const t = __S.notes.files['work/Weekly.md'] || ''; return t.includes('hh') && t.endsWith('](dude://todo/' + __S.todoSel + ')\\n') && t.split('dude://todo/' + __S.todoSel).length === 3; }, 5000)).then(() => { const k = Object.keys(__S.notes.files); if (k.length !== n || k.some((p) => p.includes('other copy'))) throw new Error('files ' + k); }).finally(() => { __notes.write = w; })`,
    undefined,
    0,
  ],
  // in notes: Weekly links Bucket quota (links add), and Welcome does too (links copy). → goes in, Enter opens it for
  // reading, 1 comes back. __bqr: Weekly's Bucket link followed; __welcome: 4, onto Welcome
  [
    'links back mail',
    `const b = () => document.querySelector('.thread .in-notes [data-note="work/Weekly.md"]'); window.__welcome = () => { document.activeElement?.blur(); __key('4'); return __until(() => __S.screen === 'notes').then(() => { __click('[data-note="Welcome.md"]'); return __until(() => __S.notes.open === 'Welcome.md'); }); }; window.__bqr = () => { document.activeElement?.blur(); __key('4'); return __until(() => __S.screen === 'notes').then(() => { __click('[data-note="work/Weekly.md"]'); return __until(() => __S.notes.open === 'work/Weekly.md'); }).then(() => __until(() => { if (__picked().includes('dude://mail')) return true; __key('Tab'); return false; })).then(() => { __key('Enter'); return __until(() => __S.screen === 'thread' && __S.open?.subject === 'Bucket quota' && __S.msgs.length); }); }; return __bqr().then(() => __until(b)).then(() => { if (b().closest('.in-notes').firstElementChild.textContent !== 'in notes:' || b().textContent !== 'Weekly') throw new Error(b().closest('.in-notes').outerHTML); __key('ArrowRight'); if (document.activeElement !== b()) throw new Error('focus on ' + document.activeElement?.outerHTML.slice(0, 120)); __key('Enter'); return __until(() => __S.screen === 'notes' && __S.notes.open === 'work/Weekly.md'); }).then(() => { if (__S.notes.edit) throw new Error('editing'); document.activeElement?.blur(); __key('1'); return __until(() => __S.screen === 'thread' && __S.open?.subject === 'Bucket quota' && !!b()); })`,
    undefined,
    0,
  ],
  [
    'links back click',
    `document.querySelector('.thread .in-notes [data-note="work/Weekly.md"]').click(); return __until(() => __S.screen === 'notes' && __S.notes.open === 'work/Weekly.md').then(() => { document.activeElement?.blur(); __key('1'); return __until(() => __S.screen === 'thread' && __S.open?.subject === 'Bucket quota'); })`,
    undefined,
    0,
  ],
  // at 1100 px the side pane is hidden: → J K walk the reader's notes alone, J at the last stays on it
  ['links back narrow', 'resize:1100', '.thread .in-notes', 400],
  [
    'links back narrow j',
    `const b = [...document.querySelectorAll('.thread .in-notes [data-note]')]; document.activeElement?.blur(); __key('ArrowRight'); if (document.activeElement !== b[0]) throw new Error('→ to ' + document.activeElement?.outerHTML.slice(0, 120)); for (const _ of b) __key('j'); if (document.activeElement !== b.at(-1)) throw new Error('J to ' + document.activeElement?.outerHTML.slice(0, 120)); __key('k'); if (b.length > 1 && document.activeElement !== b.at(-2)) throw new Error('K to ' + document.activeElement?.outerHTML.slice(0, 120)); __key('Escape');`,
  ],
  ['links back wide', 'resize:1400', '.thread .in-notes', 400],
  // the event's pane: its notes, a note renamed by another app follows
  [
    'links back event',
    `const n = (p) => document.querySelector('.evform .in-notes [data-note="' + p + '"]'); document.activeElement?.blur(); __key('2'); return __until(() => __S.screen === 'calendar' && [...document.querySelectorAll('.cal-ev')].some((c) => c.textContent.includes('Lunch with Jun'))).then(() => { __ev_click('Lunch with Jun'); return __until(() => __S.eventForm?.uid === 'cl' && n('Lunch log.md')); }).then((b) => { if (b.textContent !== 'Lunch log' || b.closest('.in-notes').firstElementChild.textContent !== 'in notes:') throw new Error(b.closest('.in-notes').outerHTML); __notes.outside.move('Lunch log.md', 'Lunch notes.md'); return __until(() => n('Lunch notes.md')?.textContent === 'Lunch notes' && !n('Lunch log.md')); }).then(() => { document.activeElement?.blur(); __key('Escape'); return __until(() => !__S.eventForm); })`,
    undefined,
    0,
  ],
  // a series: every date has its notes, by its iCalUID; the link's day is next year's
  [
    'links back series',
    `const ny = new Date(); ny.setFullYear(ny.getFullYear() + 1); const n = () => document.querySelector('.evform .in-notes [data-note="Welcome.md"]'); return __welcome().then(() => __lk('[Team](dude://event/ty?day=' + __day(Math.round((ny - new Date()) / 864e5)) + ')')).then(__lkGo).then(() => __until(() => __S.screen === 'calendar' && __S.eventForm?.uid === 'ty' && n(), 3000)).then(() => { if (new Date(__S.calDay).getFullYear() !== ny.getFullYear()) throw new Error('day ' + new Date(__S.calDay)); window.__ny = __S.eventForm.id; document.activeElement?.blur(); __key('Escape'); return __until(() => !__S.eventForm); }).then(() => { __key('t'); return __until(() => [...document.querySelectorAll('.cal-chip')].find((c) => c.textContent.includes('Team day'))); }).then((c) => { c.click(); return __until(() => __S.eventForm?.uid === 'ty' && __S.eventForm.id !== __ny && n()); }).then(() => { document.activeElement?.blur(); __key('Escape'); return __until(() => !__S.eventForm); })`,
    undefined,
    0,
  ],
  // the todo's pane: its note opens; the form stays as typed, hidden on the notes (no pane there), and Esc there leaves
  // it be. 3 shows it again, as after 4
  [
    'links back todo',
    `const id = /dude:\\/\\/todo\\/([^)]+)\\)/.exec(__S.notes.files['work/Weekly.md'])[1], hidden = () => __S.screen === 'notes' && __S.todoForm?.id === id && !document.querySelector('.todo-pane'); document.activeElement?.blur(); __key('3'); return __until(() => __S.screen === 'board' && document.querySelector('[data-todo-id="' + id + '"]')).then((c) => { c.click(); return __until(() => __S.todoForm?.id === id && document.querySelector('.todo-pane .in-notes [data-note="work/Weekly.md"]')); }).then((b) => { __type('[data-todo="title"]', 'Typed, not saved'); b.click(); return __until(() => hidden() && __S.notes.open === 'work/Weekly.md'); }).then(() => { __key('Escape'); __key('Enter', { ctrlKey: true }); return new Promise((ok) => setTimeout(ok, 150)); }).then(() => { if (!hidden()) throw new Error('form let go on the notes'); __key('3'); return __until(() => __S.screen === 'board' && __val('[data-todo="title"]') === 'Typed, not saved'); }).then(() => { document.activeElement?.blur(); __key('4'); return __until(hidden); }).then(() => { __key('3'); return __until(() => __S.screen === 'board' && __val('[data-todo="title"]') === 'Typed, not saved'); }).then(() => { document.activeElement?.blur(); __key('Escape'); return __until(() => !__S.todoForm); }).then(() => { document.activeElement?.blur(); __key('4'); return __until(() => __S.screen === 'notes'); })`,
    undefined,
    0,
  ],
  // a todo form typed in, hidden on the notes: a todo or event link says so and drops nothing; one to that todo shows it
  [
    'links todo unsaved',
    `const t = '[data-todo="title"]', kept = () => __S.todoForm?.id === 'demo1' && __S.todoForm.title === 'Typed, kept', no = () => __until(() => __toast() === 'form open, not saved. save or close it first.').then(() => { if (__S.screen !== 'notes' || !kept()) throw new Error(__S.screen + ' ' + JSON.stringify(__S.todoForm?.title)); return __back(); }); document.activeElement?.blur(); __key('3'); return __until(() => __S.screen === 'board' && document.querySelector('[data-todo-id="demo1"]')).then((c) => { c.click(); return __until(() => __S.todoForm?.id === 'demo1' && document.querySelector(t)); }).then(() => { __type(t, 'Typed, kept'); return __welcome(); }).then(() => __lk('[Two](dude://todo/demo2)')).then(__lkGo).then(no).then(() => __lk('[Lunch](dude://event/cl?day=' + __day(0) + ')')).then(__lkGo).then(no).then(() => __lk('[One](dude://todo/demo1)')).then(__lkGo).then(() => __until(() => __S.screen === 'board' && __val(t) === 'Typed, kept'))`,
    undefined,
    0,
  ],
  // a person link over that form says so too, as the other kinds do, and drops nothing. On the mail the form shows in
  // the pane, and D there keeps it as typed
  [
    'links person unsaved',
    `const kept = () => __S.todoForm?.id === 'demo1' && __S.todoForm.title === 'Typed, kept'; return __welcome().then(() => __lk('[@Pat](dude://person/sam.rivera@gmail.com)')).then(__lkGo).then(() => __until(() => __toast() === 'form open, not saved. save or close it first.')).then(() => { if (__S.screen !== 'notes' || __S.person || !kept()) throw new Error(__S.screen + ' ' + JSON.stringify(__S.todoForm?.title)); document.activeElement?.blur(); __key('1'); return __until(() => (__S.screen === 'list' || __S.screen === 'thread') && document.querySelector('.todo-pane')).catch(() => { throw new Error(__S.screen + ' ' + document.querySelector('.pane')?.className); }); }).then(() => { document.activeElement?.blur(); __key('d'); return new Promise((ok) => setTimeout(ok, 150)); }).then(() => { if (!kept() || __val('[data-todo="title"]') !== 'Typed, kept') throw new Error('D replaced the form: ' + JSON.stringify(__S.todoForm?.title)); __change(() => { __S.todoForm = null; }); })`,
    undefined,
    0,
  ],
  // an event form typed in: its in notes button says so, and the form stays
  [
    'links back event typed',
    `const n = () => document.querySelector('.evform .in-notes [data-note="Lunch notes.md"]'); document.activeElement?.blur(); __key('2'); return __until(() => __S.screen === 'calendar').then(() => { __key('t'); return __until(() => [...document.querySelectorAll('.cal-ev')].some((c) => c.textContent.includes('Lunch with Jun'))); }).then(() => { __ev_click('Lunch with Jun'); return __until(() => __S.eventForm?.uid === 'cl' && n()); }).then(() => { __type('[data-e="title"]', 'Lunch, typed'); n().click(); return __until(() => __toast() === 'form open, not saved. save or close it first.'); }).then(() => { if (__S.screen !== 'calendar' || __S.eventForm?.title !== 'Lunch, typed') throw new Error(__S.screen + ' ' + __S.eventForm?.title); __change(() => { __S.eventForm = null; }); })`,
    undefined,
    0,
  ],
  // at 1200 px or less there is no side pane: a person link searches their mail
  ['links person narrow size', 'resize:1100', undefined, 400],
  [
    'links person narrow',
    `return __welcome().then(() => __lk('[@Pat](dude://person/sam.rivera@gmail.com)')).then(__lkGo).then(() => __until(() => __S.view === 'search' && __S.search?.q === 'from:sam.rivera@gmail.com' && !__S.loading).catch(() => { throw new Error(__S.screen + ' ' + __S.view + ' ' + JSON.stringify(__S.search)); })).then(() => { if (__S.person) throw new Error('pinned'); document.activeElement?.blur(); __key('Escape'); return __until(() => !__S.search); }).then(() => { if (__S.screen === 'thread') __key('Escape'); return __until(() => __S.screen === 'list' && __S.view === 'inbox' && !__S.loading); })`,
    undefined,
    0,
  ],
  // an address no search takes: said, nothing searched
  [
    'links person odd',
    `return __welcome().then(() => __lk('[@Odd](dude://person/a,b@x.fi)')).then(__lkGo).then(() => __until(() => __toast() === 'odd address. not searched.')).then(() => { if (__S.search || __S.person) throw new Error(JSON.stringify(__S.search ?? __S.person)); })`,
    undefined,
    0,
  ],
  ['links person wide', 'resize:1400', undefined, 400],
  // a todo form not touched closes for a person link: the person shows in the pane, not under the form
  [
    'links person untouched',
    `document.activeElement?.blur(); __key('3'); return __until(() => __S.screen === 'board' && document.querySelector('[data-todo-id="demo1"]')).then((c) => { c.click(); return __until(() => __S.todoForm?.id === 'demo1' && document.querySelector('[data-todo="title"]')); }).then(__welcome).then(() => __lk('[@Pat](dude://person/sam.rivera@gmail.com)')).then(__lkGo).then(() => __until(() => document.querySelector('.contact .nm')?.textContent === 'Pat').catch(() => { throw new Error(__S.screen + ' ' + JSON.stringify(__S.todoForm?.id) + ' ' + __toast()); })).then(() => { if (__S.todoForm || document.querySelector('.todo-pane')) throw new Error('form still open'); return __back(); })`,
    undefined,
    0,
  ],
  // an event kept here (ev and a number) not found: made on another computer
  [
    'links event here only',
    `return __welcome().then(() => __lk('[Mine](dude://event/ev1700000000000?day=' + __day(0) + ')')).then(__lkGo).then(() => __until(() => __toast() === 'event made on another computer. links to it work there only.'))`,
    undefined,
    0,
  ],
  // the person pane: Welcome links Jun Park (links at); → then J reach it, Enter opens it
  [
    'links back person',
    `const n = () => document.querySelector('.contact [data-note="Welcome.md"]'); document.activeElement?.blur(); __key('1'); return __until(() => __S.screen === 'list' || __S.screen === 'thread').then(() => { if (__S.screen === 'thread') __key('Escape'); return __until(() => __S.screen === 'list' && [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Lunch on Friday?'))); }).then((r) => { r.click(); return __until(() => __S.open?.from.address === 'jun.park@example.org' && n()); }).then(() => { if (n().closest('.sec').querySelector('.sec-h').textContent.trim() !== 'in notes' || n().textContent !== 'Welcome') throw new Error(n().closest('.sec').outerHTML); document.activeElement?.blur(); __key('ArrowRight'); if (!document.activeElement?.closest('.contact')) throw new Error('→ to ' + document.activeElement?.outerHTML.slice(0, 120)); return __until(() => { if (document.activeElement === n()) return true; __key('j'); return false; }); }).then(() => { __key('Enter'); return __until(() => __S.screen === 'notes' && __S.notes.open === 'Welcome.md'); })`,
    undefined,
    0,
  ],
  // Weekly in the trash: gone from the reader's in notes; Welcome stays
  [
    'links back trash',
    `const q = (p) => document.querySelector('.thread .in-notes [data-note="' + p + '"]'); return __bqr().then(() => __until(() => q('work/Weekly.md'))).then(() => { __key('4'); return __until(() => __S.screen === 'notes' && __S.notes.open === 'work/Weekly.md'); }).then(() => { __key('#'); return __until(() => !('work/Weekly.md' in __S.notes.files)); }).then(() => { __key('1'); return __until(() => __S.screen === 'thread' && __S.open?.subject === 'Bucket quota' && q('Welcome.md')); }).then(() => { if (q('work/Weekly.md') || document.querySelector('.thread .in-notes [data-note^=".trash/"]')) throw new Error(document.querySelector('.thread .in-notes').outerHTML); })`,
    undefined,
    0,
  ],
  // signed in, a folder there, 4 never pressed: the notes read 2 s on, and the reader has its in notes
  ['links back reload', 'location.reload()', undefined, 0],
  [
    'links back before 4',
    `return __until(() => window.__opened && document.querySelector('[data-a="start"]')).then(() => __notes.useHome()).then(() => __B.accounts()).then((a) => { __opened(a); return __until(() => __S.screen === 'list' && __S.threads.find((t) => t.subject.startsWith('Room booking'))); }).then((t) => { __notes.outside.put('Plans.md', '- [Room](dude://mail/' + t.mids[0].slice(1, -1) + ')\\n'); __notified(t.id); return __until(() => __S.screen === 'thread' && __S.open?.id === t.id && __S.msgs.length); }).then(() => __until(() => document.querySelector('.thread .in-notes [data-note="Plans.md"]'), 3000)).then(() => { if (__S.screen !== 'thread') throw new Error('on ' + __S.screen); })`,
    undefined,
    0,
  ],
  // the read at start failing: nothing said then (only logged); the 4 after reads again and says it
  ['links quiet reload', 'location.reload()', undefined, 0],
  [
    'links quiet start',
    `const said = []; new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => n.nodeType === 1 && said.push(n.textContent)))).observe(document.getElementById('toast'), { childList: true }); const o = __notes.open; return __until(() => window.__opened && document.querySelector('[data-a="start"]')).then(() => { __notes.open = () => Promise.reject(new Error('folder gone')); return __B.accounts(); }).then((a) => { __opened(a); return __until(() => __S.screen === 'list').then(() => new Promise((ok) => setTimeout(ok, 2600))); }).then(() => { if (said.some((t) => t.startsWith('notes fail'))) throw new Error('said at start: ' + said); document.activeElement?.blur(); __key('4'); return __until(() => __toast() === 'notes fail: folder gone'); }).finally(() => { __notes.open = o; })`,
    undefined,
    0,
  ],
];
