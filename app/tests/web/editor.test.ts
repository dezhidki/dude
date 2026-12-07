import assert from 'node:assert';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { diff, setup } from '../../web/editor.ts';

assert.deepStrictEqual(diff('abc', 'abc'), { from: 3, to: 3, insert: '' });
assert.deepStrictEqual(diff('ab', 'aXb'), { from: 1, to: 1, insert: 'X' });
assert.deepStrictEqual(diff('hello world', 'hello there world'), { from: 6, to: 6, insert: 'there ' });
assert.deepStrictEqual(diff('aaa', 'aa'), { from: 2, to: 3, insert: '' });
assert.deepStrictEqual(diff('', 'x'), { from: 0, to: 0, insert: 'x' });

// A keystroke goes through the input handlers first: the box has none, so a typed > never adds a </tag>.
assert.deepStrictEqual(EditorState.create({ doc: '<div', extensions: setup }).facet(EditorView.inputHandler), []);
