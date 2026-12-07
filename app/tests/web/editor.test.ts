import assert from 'node:assert';
import { deleteCharBackwardStrict } from '@codemirror/commands';
import { syntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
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

// Backspace deletes one character, as the textarea did
const bs = EditorState.create({ extensions: setup })
  .facet(keymap)
  .flat()
  .find((b) => b.key === 'Backspace');
assert.strictEqual(bs?.run, deleteCharBackwardStrict);
