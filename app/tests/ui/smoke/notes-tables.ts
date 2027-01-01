// The smoke's notes tables chapter (smoke.ts CHAPTERS)
import { DEMO_IN, type Step } from './lib.ts';

// a note with a table, its cells as drawn, a caret put after some text, and a paste of text with its html beside it
const TOOLS = `window.__T = 'above\\n\\n| Name | What |\\n| :-- | --: |\\n| Ada | **bold** a\\\\|b |\\n| Bo | [[Maya]] |\\n\\nbelow\\n';
window.__box = () => document.querySelector('.nt-body .cm-content'); window.__view = () => __ed(__box()).view;
window.__cells = () => [...document.querySelectorAll('.cm-tr')].map((r) => [...r.querySelectorAll('.cm-td')].map((c) => c.textContent.trim()).join('/')).join(' ');
window.__at = (s) => __view().dispatch({ selection: { anchor: __view().state.doc.toString().indexOf(s) + s.length } });
window.__is = (got, want, what) => { if (got !== want) throw new Error(what + ': ' + JSON.stringify(got)); };
window.__doc = (want, what) => __is(__view().state.doc.toString(), want, what);
window.__paste = (text, html) => { const d = new DataTransfer(); d.setData('text/plain', text); if (html) d.setData('text/html', html); __box().dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); };`;

const step = (name: string, js: string): Step => [
  `notes tables ${name}`,
  `return (async () => { ${js} })()`,
  undefined,
  0,
];

export const notesTables: Step[] = [
  // ---------- chapter: notes tables
  ['notes tables start', `${TOOLS} return ${DEMO_IN}`, '.row', 2000],
  // reading: rows and cells, no pipes, dashes or marks; its columns line up, and a right one's text is at the right
  step(
    'read',
    `__key('4'); (await __until(() => document.querySelector('[data-a="notes-home"]'))).click(); await __until(() => document.querySelector('.nt-row')); __notes.outside.put('T.md', __T); (await __until(() => document.querySelector('[data-note="T.md"]'))).click(); await __until(() => document.querySelectorAll('.cm-tr').length === 3 && __cells() === 'Name/What Ada/bold a|b Bo/Maya').catch(() => __is(__cells(), '', 'cells')); const col = [...document.querySelectorAll('.cm-tr')].map((r) => r.querySelectorAll('.cm-td')[1]); if (new Set(col.map((c) => c.getBoundingClientRect().left)).size !== 1 || getComputedStyle(col[1]).textAlign !== 'right') throw new Error('columns'); if (document.querySelector('.cm-tdash').getBoundingClientRect().height || document.querySelector('.cm-tadd')) throw new Error('dashes or + while reading'); if (document.querySelector('.cm-table').getAttribute('role') !== 'table') throw new Error('no name');`,
  ),
  // typing stays in its cell, a pipe too; marks show at the caret; Backspace at a cell's start eats nothing
  step(
    'type',
    `__key('Enter'); await __until(() => document.activeElement === __box()); __at('| Ada'); __typeAt('.nt-body .cm-content', ' L|'); __doc(__T.replace('Ada', 'Ada L\\\\|'), 'typed'); __at('**bo'); await __until(() => __cells().includes('**bold**')); __at('| '); __key('Backspace'); __doc(__T.replace('Ada', 'Ada L\\\\|'), 'a border eaten'); __key('z', { ctrlKey: true }); __doc(__T, 'undo');`,
  ),
  // Tab goes to the next cell, and past the last adds a row; Enter on that empty row drops it and starts a line of text below
  step(
    'tab',
    `__at('| Bo'); __key('Tab'); __doc(__T, 'Tab wrote'); __typeAt('.nt-body .cm-content', '!'); __doc(__T.replace('[[Maya]]', '[[Maya]]!'), 'next cell'); __key('Tab'); __doc(__T.replace('[[Maya]] |', '[[Maya]]! |\\n|  |  |'), 'row'); __key('Enter'); __doc(__T.replace('[[Maya]] |', '[[Maya]]! |\\n\\n'), 'row left'); __key('z', { ctrlKey: true }); __key('z', { ctrlKey: true }); __key('z', { ctrlKey: true }); __doc(__T, 'undo');`,
  ),
  // a command changes its column alone, and the caret stays in the cell
  step(
    'commands',
    `__at('| Bo'); __press('move-column-right'); __doc('above\\n\\n| What | Name |\\n| --: | :-- |\\n| **bold** a\\\\|b | Ada |\\n| [[Maya]] | Bo |\\n\\nbelow\\n', 'moved'); __typeAt('.nt-body .cm-content', 'b'); if (!__view().state.doc.toString().includes('| Bob |')) throw new Error('caret lost'); __key('z', { ctrlKey: true }); __key('z', { ctrlKey: true }); __doc(__T, 'undo');`,
  ),
  // cells copied from a sheet fill cells, and the table grows for them; a line break pasted is a space
  step(
    'paste',
    `__at('| Bo'); __paste('a|b\\t2\\t3\\nc\\t5\\t6\\n'); __doc('above\\n\\n| Name | What |  |\\n| :-- | --: | --- |\\n| Ada | **bold** a\\\\|b |\\n| a\\\\|b | 2 | 3 |\\n| c | 5 | 6 |\\n\\nbelow\\n', 'sheet'); __key('z', { ctrlKey: true }); __doc(__T, 'undo'); __at('| Bo'); __paste(' one\\ntwo'); __doc(__T.replace('Bo', 'Bo one two'), 'lines'); __key('z', { ctrlKey: true }); __key('Escape'); await __until(() => !__S.notes.edit); await __until(() => __S.notes.files['T.md'] === __T);`,
  ),
];
