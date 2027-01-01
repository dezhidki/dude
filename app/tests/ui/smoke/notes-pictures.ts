// The smoke's notes pictures chapter (smoke.ts CHAPTERS)
import { DEMO_IN, type Step } from './lib.ts';

// the notes' box, its pictures drawn, a picture's bytes as a file, and a paste or a drop of files with text beside them
const TOOLS = `window.__box = () => document.querySelector('.nt-body .cm-content'); window.__view = () => __ed(__box()).view;
window.__pics = () => [...document.querySelectorAll('.nt-body .nt-pic img')];
window.__png = async (name, w = 60, h = 30) => { const c = new OffscreenCanvas(w, h); c.getContext('2d').fillRect(0, 0, w, h); return new File([await c.convertToBlob()], name, { type: 'image/png' }); };
window.__give = (type, files, o = {}) => { const d = new DataTransfer(); for (const f of files) d.items.add(f); if (o.text) d.setData('text/plain', o.text); const e = type === 'paste' ? new ClipboardEvent(type, { clipboardData: d, bubbles: true, cancelable: true }) : new DragEvent(type, { dataTransfer: d, bubbles: true, cancelable: true, clientX: o.x, clientY: o.y }); (o.to ?? __box()).dispatchEvent(e); return e; };
window.__note = (p, edit) => { document.activeElement?.blur(); __click('[data-note="' + p + '"]'); return __until(() => __S.notes.open === p).then(() => { if (edit) { __key('Enter'); return __until(() => document.activeElement === __box()); } }); };
window.__is = (got, want, what) => { if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(what + ': ' + JSON.stringify(got)); };`;

const step = (name: string, js: string): Step => [
  `notes pictures ${name}`,
  `return (async () => { ${js} })()`,
  undefined,
  0,
];

export const notesPictures: Step[] = [
  // ---------- chapter: notes pictures
  ['notes pictures start', `${TOOLS} return ${DEMO_IN}`, '.row', 2000],
  // reading: the picture is drawn, none of its text shows, and its folder (pictures, no note) is not in the list
  step(
    'read',
    `__key('4'); (await __until(() => document.querySelector('[data-a="notes-home"]'))).click(); await __until(() => document.querySelector('[data-note="ideas/Later.md"]')); await __note('ideas/Later.md'); const i = await __until(() => __pics().find((x) => x.naturalWidth)); if (!i.src.startsWith('blob:') || i.width !== 360) throw new Error(i.src + ' ' + i.width); if (__box().textContent.includes('![[')) throw new Error('its text shows: ' + __box().textContent); if (document.querySelector('[data-dir="images"]')) throw new Error('images in the list');`,
  ),
  // Tab never stops at it: the one link in the note, then on to the buttons
  step(
    'no link',
    `__key('Tab'); await __until(() => document.querySelector('.cm-wl-on')?.textContent === 'Someday'); const e = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }); document.body.dispatchEvent(e); if (e.defaultPrevented || document.querySelector('.cm-wl-on')) throw new Error('Tab stops at the picture');`,
  ),
  // editing: its text at the caret, the picture below it, drawn at once; the caret gone, the picture alone. Typing beside
  // it leaves it as it is
  step(
    'caret',
    `await __note('ideas/Later.md', true); const v = __view(), at = v.state.doc.toString().indexOf('![['); v.dispatch({ selection: { anchor: at + 4 } }); if (!__box().textContent.includes('![[kickoff room.svg|360]]')) throw new Error('no text at the caret'); const i = __pics()[0]; if (__pics().length !== 1 || !i.complete || i.closest('.cm-line')) throw new Error('not below its text, or blank'); v.dispatch({ selection: { anchor: 0 } }); const j = __pics()[0]; if (__box().textContent.includes('![[') || !j.complete || !j.closest('.cm-line')) throw new Error('its text stays'); __typeAt('.nt-body .cm-content', 'x'); if (__pics()[0] !== j) throw new Error('typing drew it again'); __val('.nt-body .cm-content').startsWith('xa') || __is(__val('.nt-body .cm-content'), 'xa…', 'text');`,
  ),
  // the mouse down on it changes nothing under the mouse; let go, its text shows
  step(
    'mouse',
    `const i = __pics()[0], r = i.getBoundingClientRect(), o = { clientX: r.left + 20, clientY: r.top + 20, bubbles: true, cancelable: true, button: 0, detail: 1 }; i.dispatchEvent(new MouseEvent('mousedown', { ...o, buttons: 1 })); await new Promise((ok) => setTimeout(ok, 50)); if (__box().textContent.includes('![[')) throw new Error('moved under the mouse'); document.dispatchEvent(new MouseEvent('mouseup', o)); await __until(() => __box().textContent.includes('![[kickoff'));`,
  ),
  // a screenshot pasted: saved by the note's title, its text where it was pasted, before what was typed meanwhile
  step(
    'paste',
    `await __note('ideas/Later.md', true); const was = __val('.nt-body .cm-content'); __view().dispatch({ selection: { anchor: 2 } }); if (!__give('paste', [await __png('image.png')]).defaultPrevented) throw new Error('not taken'); __typeAt('.nt-body .cm-content', 'typed '); const text = () => __val('.nt-body .cm-content'), name = () => /Later \\d{4}-\\d\\d-\\d\\d \\d\\d\\.\\d\\d\\.\\d\\d\\.png/.exec(text())?.[0]; await __until(() => name() && text() === was.slice(0, 2) + '![[' + name() + ']]typed ' + was.slice(2)).catch(() => __is(text(), '', 'text')); if (!__S.notes.images['images/' + name()]) throw new Error('not saved'); await __until(() => __pics().some((x) => x.naturalWidth === 60)); await __until(() => __S.notes.files['ideas/Later.md'].includes('![[' + name() + ']]'));`,
  ),
  // over a selection it takes its place, in one step for undo; several go in on lines of their own
  step(
    'paste over',
    `const v = __view(), at = v.state.doc.toString().indexOf('typed'); v.dispatch({ selection: { anchor: at, head: at + 5 } }); __give('paste', [await __png('a:b.png'), await __png('image.png')]); await __until(() => /!\\[\\[a-b\\.png\\]\\]\\n!\\[\\[Later [-\\d .]+\\.png\\]\\] /.test(__val('.nt-body .cm-content'))).catch(() => __is(__val('.nt-body .cm-content'), '', 'text')); if (__val('.nt-body .cm-content').includes('typed')) throw new Error('beside the selection'); __key('z', { ctrlKey: true }); await __until(() => /Later [-\\d .]+\\.png\\]\\]typed /.test(__val('.nt-body .cm-content')));`,
  ),
  // words with a picture of themselves (an office app's copy): the words
  step(
    'text wins',
    `const n = Object.keys(__S.notes.images).length; __view().dispatch({ selection: { anchor: 0 } }); __give('paste', [await __png('image.png')], { text: 'cells ' }); await __until(() => __val('.nt-body .cm-content').startsWith('cells ')); await new Promise((ok) => setTimeout(ok, 50)); __is(Object.keys(__S.notes.images).length, n, 'pictures');`,
  ),
  // one not in the folder is said; it comes, it shows; it goes, it is said again
  step(
    'missing',
    `__type('.nt-body .cm-content', '\\n![[lost.png]]\\n'); __view().dispatch({ selection: { anchor: 0 } }); const no = () => document.querySelector('.nt-body .nt-nopic')?.textContent; await __until(() => no() === 'no picture: lost.png.'); __notes.outside.image('pics/lost.png', new Uint8Array(await (await __png('x', 70)).arrayBuffer())); await __until(() => __pics()[0]?.naturalWidth === 70 && !no()); __notes.outside.image('pics/lost.png', new Uint8Array([1, 2, 3])); await __until(() => no() === 'no picture: lost.png. broken, or not reached.'); __notes.outside.image('pics/lost.png', null); await __until(() => no() === 'no picture: lost.png.');`,
  ),
  // a save that fails is said, and the note stays as it was; so is a file that is no picture dude saves
  step(
    'save fails',
    `const was = __val('.nt-body .cm-content'), real = __notes.addImage; __notes.addImage = () => Promise.reject(new Error('ENOSPC')); __give('paste', [await __png('image.png')]); await __until(() => __toast() === 'picture fail: disk full.').finally(() => { __notes.addImage = real; }); __give('paste', [new File(['<svg/>'], 'x.svg', { type: 'image/svg+xml' })]); await __until(() => __toast() === 'picture fail: only png, jpg, gif, webp, avif, bmp.'); __give('drop', [new File(['x'], 'a.pdf', { type: 'application/pdf' })], { x: 600, y: 200 }); await __until(() => __toast() === 'only pictures or text drop here.'); __is(__val('.nt-body .cm-content'), was, 'text');`,
  ),
  // another note opened while it is saved: that note gets nothing, and it is said
  step(
    'note left',
    `const real = __notes.addImage, was = __S.notes.files['work/Weekly.md']; let go; __notes.addImage = async function (...a) { await new Promise((ok) => (go = ok)); return real.apply(this, a); }; __give('paste', [await __png('image.png')]); await __until(() => go); await __note('work/Weekly.md', true); go(); __notes.addImage = real; await __until(() => __toast().startsWith('saved, not in note: images/Later')); __is(__val('.nt-body .cm-content'), was, 'the other note');`,
  ),
  // its box gone to another screen while it is saved: it goes in all the same
  step(
    'screen left',
    `const real = __notes.addImage; let go; __notes.addImage = async function (...a) { await new Promise((ok) => (go = ok)); return real.apply(this, a); }; __give('paste', [await __png('image.png')]); await __until(() => go); __key('Escape'); __key('1'); await __until(() => !__box()); go(); __notes.addImage = real; await __until(() => /!\\[\\[Weekly [-\\d .]+\\.png\\]\\]/.test(__S.notes.files['work/Weekly.md'])); __key('4'); await __until(() => __pics()[0]?.naturalWidth);`,
  ),
  // dropped while reading: nothing, and the browser stays; while editing: where it is dropped, by its own name
  step(
    'drop',
    `const n = Object.keys(__S.notes.images).length; let e = __give('dragover', [await __png('d.png')]); if (!e.defaultPrevented) throw new Error('reading: drag let through'); e = __give('drop', [await __png('d.png')]); if (!e.defaultPrevented) throw new Error('reading: would leave dude'); e = __give('drop', [await __png('d.png')], { to: document.querySelector('.nt-side') }); if (!e.defaultPrevented) throw new Error('list: would leave dude'); await new Promise((ok) => setTimeout(ok, 50)); __is(Object.keys(__S.notes.images).length, n, 'pictures'); __key('Enter'); await __until(() => document.activeElement === __box()); __type('.nt-body .cm-content', 'one\\ntwo\\n'); const c = __view().coordsAtPos(3); __give('drop', [await __png('My Shot (1).png')], { x: c.left, y: (c.top + c.bottom) / 2 }); await __until(() => __val('.nt-body .cm-content') === 'one![[My Shot (1).png]]\\ntwo\\n').catch(() => __is(__val('.nt-body .cm-content'), '', 'text'));`,
  ),
  // Add Picture, from the palette while reading: where the caret last was
  step(
    'command',
    `__key('Escape'); await __until(() => !__S.notes.edit); const f = await __png('picked.png'), click = HTMLInputElement.prototype.click; HTMLInputElement.prototype.click = function () { HTMLInputElement.prototype.click = click; const d = new DataTransfer(); d.items.add(f); this.files = d.files; this.onchange(); }; __key('k', { ctrlKey: true }); await __until(() => document.querySelector('.cmd input')); __type('.cmd input', 'add picture'); await __until(() => document.querySelector('.cmd li')?.textContent.includes('Add Picture')); __key('Enter'); await __until(() => __val('.nt-body .cm-content') === 'one![[My Shot (1).png]]![[picked.png]]\\ntwo\\n').catch(() => __is(__val('.nt-body .cm-content'), '', 'text')); if (__S.notes.edit) throw new Error('editing');`,
  ),
];
