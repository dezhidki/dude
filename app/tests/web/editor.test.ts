import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ensureSyntaxTree, LanguageSupport, syntaxTree } from '@codemirror/language';
import { EditorState, type EditorStateConfig, type Extension, type Transaction } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { diff, isQuoteLine, nl, setup } from '../../web/editor.ts';
import { full } from '../../web/looks-worker.ts';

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

// A new state with its whole tree. CodeMirror gives a new state's parse 20 ms by the clock, and on a machine with more
// work than cores even a short text can lose them waiting for a core; a box's view parses the rest a moment later.
const create = (config: EditorStateConfig) => {
  const st = EditorState.create(config);
  ensureSyntaxTree(st, st.doc.length, 1e9);
  return st.update({}).state;
};

// Setext headings and indented code are not styled: they are sent as plain lines.
const names = (doc: string) => {
  const out: string[] = [];
  syntaxTree(create({ doc, extensions: setup })).iterate({ enter: (n) => void out.push(n.name) });
  return out;
};
assert.ok(!names('Hi\n---').includes('SetextHeading2'));
assert.ok(!names('a\n\n    code').includes('CodeBlock'));

// The box parses blocks only, on the window's thread; marks and code colours come from the looks worker. On the
// spike's crafted texts no parse step, in 1 ms slices as CodeMirror runs them, takes 100 ms: at a box's first open, at a
// paste into it, at each of 20 keys, at setText. Before, one step of 32 KB of ]* took 0.8 s, at every key. A step is
// timed as wall time less the time this thread waited for a core (Linux's schedstat): on a machine with more work than
// cores that wait isn't its own, but a step that stalls the thread off its core (a lock, Atomics.wait) is (AO11).
// Elsewhere, this thread's CPU time
const SCHED = '/proc/thread-self/schedstat',
  clock = existsSync(SCHED)
    ? () => performance.now() - Number(readFileSync(SCHED, 'utf8').split(' ')[1]) / 1e6
    : () => {
        const { user, system } = process.threadCpuUsage();
        return (user + system) / 1000;
      };
const rep = (u: string, n = 200_000) => u.repeat(Math.ceil(n / u.length)).slice(0, n);
const stair = (line: (i: number) => string) => {
  let s = '';
  for (let i = 1; s.length < 200_000; i++) {
    s += line(i);
  }
  return s;
};
const fence = (lang: string, body: string) => `\`\`\`${lang}\n${body}\n\`\`\``;
for (const [name, doc] of [
  ['md ]* 32K', rep(']*', 32_000)],
  ['md ]* 200K', rep(']*')],
  ['md ]* reply', `On x, y wrote:\n> ${rep(']*')}`],
  ['md - - 1', `${rep('- ', 199_999)}1`],
  ['md *_ nest', `${rep('*_', 100_000)}a${rep('_*', 100_000)}`],
  ['md quote stair', stair((i) => `${'>'.repeat(i)} a\n`)],
  ['md list stair', stair((i) => `${'  '.repeat(i)}- a\n`)],
  ['prose', rep('Hi **Venla**, see [the site](https://a.fi) and `code`, *this* <b>tag</b>.\n\n')],
  ['js + fence', fence('js', rep('+'))],
  ['js --... fences', rep(`${fence('js', rep('--...', 2000))}\n`)],
  ['yaml [ fence', fence('yaml', rep('[', 1500))],
  ['html script +', `<script>\n${rep('+')}\n</script>`],
  ['html script + quoted', `<script>\n${rep('+', 7600)}\n</script>`.replace(/^/gm, '> ')],
  ['html onclick +', `x <a onclick="${rep('+')}">y</a>`],
]) {
  const pin = () => {
    let slowest = 0;
    const parsed = (st: EditorState, what: string) => {
      for (let t0 = performance.now(); performance.now() - t0 < 10e3; ) {
        const t = clock(),
          done = ensureSyntaxTree(st, st.doc.length, 1);
        slowest = Math.max(slowest, clock() - t);
        assert.ok(slowest < 100, `${name}, ${what}: a parse step of ${Math.round(slowest)} ms`);
        if (done) {
          return st;
        }
      }
      assert.fail(`${name}, ${what}: not parsed in 10 s`);
    };
    let state = parsed(EditorState.create({ doc, extensions: setup }), 'open');
    for (let i = 0; i < 20; i++) {
      state = parsed(state.update({ changes: { from: (doc.length >> 1) + i, insert: 'x' } }).state, `key ${i}`);
    }
    parsed(state.update({ changes: { from: 0, to: state.doc.length, insert: `${doc}y` } }).state, 'setText');
    const hi = parsed(EditorState.create({ doc: 'Hi,\n\n', extensions: setup }), 'open');
    parsed(hi.update({ changes: { from: 5, insert: doc }, userEvent: 'input.paste' }).state, 'paste');
  };
  // up to 3 tries: a step that shares its core (another thread on the same core) runs slower; a step slow in itself
  // fails each time, at its first slow step
  for (let k = 0; ; k++) {
    try {
      pin();
      break;
    } catch (e) {
      if (k === 2) {
        throw e;
      }
    }
  }
}
// AL1: an HTML block isn't parsed as HTML here, only kept out of markdown: 48 KB of unclosed tags (a Forward of a crafted
// plain-text mail) held 1.3 GB as it parsed, and 200 KB 3.9 GB, a crash. Its parse runs in a 150 MB heap, which no load
// changes
assert.strictEqual(
  spawnSync(
    process.execPath,
    [
      '--max-old-space-size=150',
      '--input-type=module',
      '-e',
      `import { ensureSyntaxTree } from '@codemirror/language';
       import { EditorState } from '@codemirror/state';
       import { setup } from './web/editor.ts';
       const st = EditorState.create({ doc: '<div\\n' + '<a '.repeat(16000), extensions: setup });
       while (!ensureSyntaxTree(st, st.doc.length, 5));`,
    ],
    { cwd: fileURLToPath(new URL('../..', import.meta.url)), stdio: 'ignore' },
  ).status,
  0,
  "an HTML block's parse went past 150 MB",
);
// CR and CRLF from outside become \n
assert.strictEqual(nl('a\r\nb\rc\n'), 'a\nb\nc\n');

// Run the box's bindings for a key in order, as CodeMirror does.
const run = (doc: string, key: string, anchor = doc.length, head = anchor, extensions: Extension = setup) => {
  let state = create({ doc, selection: { anchor, head }, extensions });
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

// Enter and Backspace on the block parse do what they did on the full one (the looks worker's): the spike's 24 cases,
// and code, HTML and tasks in lists and quotes. Past 20 nested blocks a line opens no more (each open block is checked
// on each line), so there the two differ.
const withFull = [...setup.filter((e) => !(e instanceof LanguageSupport)), full.language];
let cases = 0;
for (const doc of [
  ...['- a', '1. a', '- [ ] a', '> a', '> - a', '> > b', '- a\n  - b', '1. a\n2. b', 'text', '```js\nx', '- ', '> '],
  ...['- ```js\n  x', '> ```js\n> x', '> ```\n> x', '- [x] a', '1) a', '> 1. a\n> 2. ', '- a\n\n  b', '> <div>\n> x'],
  ...['- <b>a</b>', '> a <i>b', '- a **b', '> [a](b', '- a\n    - b\n        - c', `${'>'.repeat(20)} a`],
]) {
  for (const key of ['Enter', 'Backspace']) {
    for (const at of [doc.length, doc.length >> 1, doc.indexOf(' ') + 1]) {
      cases++;
      assert.deepStrictEqual(
        run(doc, key, at).state.doc.toString(),
        run(doc, key, at, at, withFull).state.doc.toString(),
        `${key} at ${at} in ${JSON.stringify(doc)}`,
      );
    }
  }
}
assert.ok(cases >= 72);
assert.strictEqual(press(`${'>'.repeat(30)} a`, 'Enter').text, `${'>'.repeat(30)} a\n${'>'.repeat(20)}`); // 20 of 30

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
