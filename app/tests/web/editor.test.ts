import assert from 'node:assert';
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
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

// A code block whose tree is too deep to build (1,200 [ in yaml overflowed the stack) opens and takes keys, uncoloured;
// so does one long enough for a parse step of 0.75 s (8 KB of + in js). A short one is still coloured.
for (const doc of [
  `\`\`\`yaml\n${'['.repeat(1200)}\n\`\`\``,
  `\`\`\`yaml\n${'['.repeat(1500)}\n\`\`\``,
  `\`\`\`js\n${'+'.repeat(8192)}\n\`\`\``,
]) {
  let state = EditorState.create({ doc, extensions: setup });
  const t0 = performance.now();
  for (let i = 0; i < 5; i++) {
    state = state.update({ changes: { from: doc.length >> 1, insert: 'x' } }).state;
  }
  assert.ok(performance.now() - t0 < 500, `${doc.slice(0, 12)}: ${Math.round(performance.now() - t0)} ms for 5 keys`);
}
// HTML in a box (a Forward's quote, Reply + Tab's > lines) nests JS: 7,600 + in a <script> gave a parse step of
// 0.3 s, then a throw, and every key after it threw. Parsed to the end in 1 ms slices, then 5 keys.
for (const doc of [
  `<script>\n${'+'.repeat(7600)}\n</script>`,
  `<script>\n${'+'.repeat(7600)}\n</script>`.replace(/^/gm, '> '),
  `x <a onclick="${'+'.repeat(7600)}">y</a>`,
]) {
  let state = EditorState.create({ doc, extensions: setup }),
    slowest = 0;
  for (let t0 = performance.now(); performance.now() - t0 < 10e3; ) {
    const t = performance.now(),
      done = ensureSyntaxTree(state, doc.length, 1);
    slowest = Math.max(slowest, performance.now() - t);
    if (done) {
      break;
    }
  }
  for (let i = 0; i < 5; i++) {
    state = state.update({ changes: { from: doc.length >> 1, insert: 'x' } }).state;
  }
  assert.ok(slowest < 100, `${doc.slice(0, 12)}: a parse step of ${Math.round(slowest)} ms`);
}
const inner = syntaxTree(EditorState.create({ doc: '```js\nlet a = 1;\n```', extensions: setup })).resolveInner(10, 1);
assert.strictEqual(inner.name, 'VariableDefinition');

// CR and CRLF from outside become \n
assert.strictEqual(nl('a\r\nb\rc\n'), 'a\nb\nc\n');

// Run the box's bindings for a key in order, as CodeMirror does.
const run = (doc: string, key: string, anchor = doc.length, head = anchor) => {
  let state = EditorState.create({ doc, selection: { anchor, head }, extensions: setup });
  let tr: Transaction | undefined;
  const dispatch = (t: Transaction) => {
    tr = t;
    state = t.state;
  };
  const done = state
    .facet(keymap)
    .flat()
    .filter((b) => b.key === key)
    .some((b) => b.run?.({ state, dispatch } as unknown as EditorView));
  return { state, done, tr };
};
const press = (doc: string, key: string, anchor = doc.length, head = anchor) => {
  const { state, done } = run(doc, key, anchor, head);
  return { text: state.doc.toString(), done };
};
// where the caret ends up after a key
const caret = (doc: string, key: string, anchor = doc.length, head = anchor) =>
  run(doc, key, anchor, head).state.selection.main.head;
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
// a line under a quote that doesn't start with > is not quoted: Enter there adds no >
assert.strictEqual(press('> q\nmy answer', 'Enter').text, '> q\nmy answer\n');
assert.ok(!press('> ', 'Enter').text.split('\n').at(-1)?.includes('>')); // Enter on an empty quote line ends it
assert.strictEqual(press('> > ', 'Enter').text, '> '); // one level out
// a quoted code block is left to the quote box: Tab and Shift-Tab are not taken
assert.strictEqual(press('> ```\n> x\n> ```', 'Tab', 7).done, false);
assert.strictEqual(press('> ```\n> x\n> ```', 'Shift-Tab', 7).done, false);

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
// with nothing selected, a second press closes the mark: past the closing marks, or an empty pair is dropped
assert.deepStrictEqual(press('**word**', 'Mod-b', 6), { text: '**word**', done: true });
assert.strictEqual(caret('**word**', 'Mod-b', 6), 8);
assert.strictEqual(press('ab****c', 'Mod-b', 4).text, 'abc');
assert.strictEqual(caret('ab****c', 'Mod-b', 4), 2);
assert.strictEqual(press('*word*', 'Mod-i', 5).text, '*word*');
assert.strictEqual(caret('*word*', 'Mod-i', 5), 6);
assert.strictEqual(press('ab**c', 'Mod-i', 3).text, 'abc');
assert.strictEqual(caret('ab**c', 'Mod-i', 3), 2);
assert.strictEqual(press('`word`', 'Mod-e', 5).text, '`word`');
assert.strictEqual(caret('`word`', 'Mod-e', 5), 6);
assert.strictEqual(press('ab``c', 'Mod-e', 3).text, 'abc');
assert.strictEqual(caret('ab``c', 'Mod-e', 3), 2);
// marks go inside list, quote and task markers, and before trailing spaces
assert.strictEqual(sel('- a\n- b', 'Mod-b', 0, 7), '- **a**\n- **b**');
assert.strictEqual(sel('> a', 'Mod-b', 0, 3), '> **a**');
assert.strictEqual(sel('- [ ] a', 'Mod-b', 0, 7), '- [ ] **a**');
assert.strictEqual(sel('**x**\ny', 'Mod-b', 0, 7), '**x**\n**y**'); // a wrapped line is not wrapped again
assert.strictEqual(sel('word ', 'Mod-b', 0, 5), '**word** ');
// the selection keeps its text and its direction, and is scrolled to
const picked = (doc: string, key: string, a: number, b: number) => {
  const s = run(doc, key, a, b).state;
  return [s.sliceDoc(s.selection.main.from, s.selection.main.to), s.selection.main.anchor > s.selection.main.head];
};
assert.deepStrictEqual(picked('abc', 'Mod-b', 1, 2), ['b', false]); // wrap
assert.deepStrictEqual(picked('a**b**c', 'Mod-b', 3, 4), ['b', false]); // unwrap, marks outside
assert.deepStrictEqual(picked('a**b**c', 'Mod-b', 1, 6), ['b', false]); // unwrap, marks inside
assert.deepStrictEqual(picked('abc', 'Mod-b', 2, 1), ['b', true]); // backward stays backward
assert.ok(run('abc', 'Mod-b', 1, 2).tr?.scrollIntoView);
