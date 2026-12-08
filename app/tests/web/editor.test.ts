import assert from 'node:assert';
import { syntaxTree } from '@codemirror/language';
import { EditorState, type Transaction } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { diff, isQuoteLine, nl, setup } from '../../web/editor.ts';

assert.deepStrictEqual(diff('abc', 'abc'), { from: 3, to: 3, insert: '' });
assert.deepStrictEqual(diff('ab', 'aXb'), { from: 1, to: 1, insert: 'X' });
assert.deepStrictEqual(diff('hello world', 'hello there world'), { from: 6, to: 6, insert: 'there ' });
assert.deepStrictEqual(diff('aaa', 'aa'), { from: 2, to: 3, insert: '' });
assert.deepStrictEqual(diff('', 'x'), { from: 0, to: 0, insert: 'x' });

// A keystroke goes through the input handlers first: the box has none, so a typed > never adds a </tag>.
assert.deepStrictEqual(EditorState.create({ doc: '<div', extensions: setup }).facet(EditorView.inputHandler), []);

// Only a line that starts with > looks quoted; a lazy-continuation line under it is sent unquoted.
assert.ok(isQuoteLine('> a') && isQuoteLine('   > a') && isQuoteLine('>'));
assert.ok(!isQuoteLine('Yes.') && !isQuoteLine('    > code') && !isQuoteLine('a > b'));

// Setext headings and indented code are not styled: they are sent as plain lines.
const names = (doc: string) => {
  const out: string[] = [];
  syntaxTree(EditorState.create({ doc, extensions: setup })).iterate({ enter: (n) => void out.push(n.name) });
  return out;
};
assert.ok(!names('Hi\n---').includes('SetextHeading2'));
assert.ok(!names('a\n\n    code').includes('CodeBlock'));

// CR and CRLF from outside become \n
assert.strictEqual(nl('a\r\nb\rc\n'), 'a\nb\nc\n');

// Run the box's bindings for a key in order, as CodeMirror does.
const press = (doc: string, key: string, anchor = doc.length, head = anchor) => {
  let state = EditorState.create({ doc, selection: { anchor, head }, extensions: setup });
  const dispatch = (tr: Transaction) => {
    state = tr.state;
  };
  const done = state
    .facet(keymap)
    .flat()
    .filter((b) => b.key === key)
    .some((b) => b.run?.({ state, dispatch } as unknown as EditorView));
  return { text: state.doc.toString(), done };
};
// where the caret ends up after a key
const caret = (doc: string, key: string, anchor = doc.length, head = anchor) => {
  let state = EditorState.create({ doc, selection: { anchor, head }, extensions: setup });
  state
    .facet(keymap)
    .flat()
    .filter((b) => b.key === key)
    .some((b) => b.run?.({ state, dispatch: (tr: Transaction) => (state = tr.state) } as unknown as EditorView));
  return state.selection.main.head;
};
assert.strictEqual(press('- a', 'Enter').text, '- a\n- ');
assert.strictEqual(press('1. a', 'Enter').text, '1. a\n2. ');
assert.strictEqual(press('- [ ] a', 'Enter').text, '- [ ] a\n- [ ] ');
assert.strictEqual(press('> a', 'Enter').text, '> a\n> ');
assert.ok(!/^\s*- $/m.test(press('- a\n- ', 'Enter').text)); // Enter on an empty item ends the list
assert.strictEqual(press('- a\n    - ', 'Enter').text, '- a\n- '); // a nested empty item moves out one level
assert.strictEqual(press('```\nx', 'Enter').text, '```\nx\n'); // no markup in code
assert.ok(!/-/.test(press('- a\n- ', 'Backspace').text.split('\n')[1])); // Backspace drops an empty marker
assert.strictEqual(press('a  ', 'Backspace').text, 'a '); // still one character elsewhere
assert.strictEqual(press('- a', 'Tab').text, '    - a');
assert.strictEqual(press('    - a', 'Shift-Tab').text, '- a');
assert.strictEqual(press('```\nx\n```', 'Tab', 5).text, '```\n    x\n```'); // code indents
assert.strictEqual(press('- a\n- b', 'Tab', 0, 7).text, '    - a\n    - b'); // every selected line
assert.deepStrictEqual(press('hello', 'Tab'), { text: 'hello', done: false }); // plain line: left to the app
assert.deepStrictEqual(press('- a\n\nb', 'Tab', 4), { text: '- a\n\nb', done: false }); // blank line too

// format keys
const sel = (doc: string, key: string, a: number, b: number) => press(doc, key, a, b).text;
assert.strictEqual(press('abc', 'Mod-b', 2).text, 'ab****c'); // empty: the pair, caret between
assert.strictEqual(caret('abc', 'Mod-b', 2), 4);
assert.strictEqual(sel('abc', 'Mod-b', 1, 2), 'a**b**c');
assert.strictEqual(sel('a**b**c', 'Mod-b', 3, 4), 'abc'); // marks outside the selection
assert.strictEqual(sel('a**b**c', 'Mod-b', 1, 6), 'abc'); // marks inside the selection
assert.strictEqual(sel('abc', 'Mod-i', 1, 2), 'a*b*c');
assert.strictEqual(sel('a*b*c', 'Mod-i', 2, 3), 'abc');
assert.strictEqual(sel('a**b**c', 'Mod-i', 3, 4), 'a***b***c'); // italic on bold
assert.strictEqual(sel('a***b***c', 'Mod-i', 4, 5), 'a**b**c');
assert.strictEqual(sel('abc', 'Mod-e', 1, 2), 'a`b`c');
assert.strictEqual(sel('x\n\ny', 'Mod-b', 0, 4), '**x**\n\n**y**'); // each non-empty line
assert.strictEqual(sel('**x**\n**y**', 'Mod-b', 0, 11), 'x\ny');
