// A note's tables (tables.ts), over editor states with the box's own setup: no window.
import assert from 'node:assert';
import { test } from 'node:test';
import { ensureSyntaxTree } from '@codemirror/language';
import { EditorState, type TransactionSpec } from '@codemirror/state';
import { setup } from '../../web/editor.ts';
import {
  type At,
  addColumn,
  addRow,
  addTable,
  alignColumn,
  cellAt,
  cellsIn,
  copied,
  enter,
  fill,
  goTo,
  guard,
  moveColumn,
  moveRow,
  removeColumn,
  removeRow,
  removeTable,
  settle,
  step,
  type Table,
  tableAt,
  textOf,
} from '../../web/tables.ts';

const guarded = EditorState.transactionFilter.of((tr) => (tr.docChanged ? (guard(tr) ?? tr) : tr));
/** a state from text with ^ at the caret, or [ ] would be text: two ^ make a selection */
function at(text: string) {
  const [a, b, c] = text.split('^');
  const st = EditorState.create({
    doc: a + b + (c ?? ''),
    selection: c === undefined ? { anchor: a.length } : { anchor: a.length, head: a.length + b.length },
    extensions: [setup, guarded],
  });
  ensureSyntaxTree(st, st.doc.length, 1e9);
  return st.update({}).state;
}
const show = (s: EditorState) => {
  const { from, to } = s.selection.main,
    d = s.doc.toString();
  return from === to
    ? `${d.slice(0, from)}^${d.slice(from)}`
    : `${d.slice(0, from)}^${d.slice(from, to)}^${d.slice(to)}`;
};
type Op = (s: EditorState, t: Table, a: At) => TransactionSpec | null;
const run = (text: string, f: Op) => {
  const s = at(text),
    t = tableAt(s, s.selection.main.head) as Table,
    tr = f(s, t, cellAt(t, s.selection.main.head) as At);
  return tr && show(s.update(tr).state);
};
const typed = (text: string, ins: string) => {
  const s = at(text);
  return show(s.update({ ...s.replaceSelection(ins), userEvent: 'input.type' }).state);
};
const back = (text: string) => {
  const s = at(text),
    r = s.selection.main;
  return show(
    s.update({ changes: { from: r.empty ? r.from - 1 : r.from, to: r.to }, userEvent: 'delete.backward' }).state,
  );
};
const del = (text: string) => {
  const s = at(text),
    p = s.selection.main.head;
  return show(s.update({ changes: { from: p, to: p + 1 }, userEvent: 'delete.forward' }).state);
};
const T = '| a | b |\n|---|:-:|\n| 1 | 2 |\n| 3 | 4 |';
const cells = (text: string) => {
  const s = at(`^${text}`);
  const t = tableAt(s, text.indexOf('|'));
  return t && [...t.rows].map((r) => r.cells.map((c) => s.sliceDoc(textOf(s.doc, c).from, textOf(s.doc, c).to)));
};

test('a table is read as the parser reads it', () => {
  assert.deepStrictEqual(cells(T), [
    ['a', 'b'],
    ['1', '2'],
    ['3', '4'],
  ]);
  assert.deepStrictEqual(cells('a | b\n--|--\nx \\| y | `c \\| d`\n'), [
    ['a', 'b'],
    ['x \\| y', '`c \\| d`'],
  ]);
  assert.deepStrictEqual(cells('| a | b |\n|--|--|\n| `x|y` | z |'), [
    ['a', 'b'],
    ['`x', 'y`', 'z'],
  ]); // as GFM
  assert.deepStrictEqual(cells('| a | b |\n|--|--|\n| 1 |\n|| 2 |\nx'), [['a', 'b'], ['1'], ['', '2'], ['x']]);
  assert.deepStrictEqual(cells('| a |\n|--|\n| x\\\\| y |'), [['a'], ['x\\\\', 'y']]);
  assert.deepStrictEqual(cells('> | a | b |\n> |--|--|\n> | 1 | 2 |'), [
    ['a', 'b'],
    ['1', '2'],
  ]);
  assert.deepStrictEqual(cells('- x\n\n  | a |\n  |--|\n  | 1 |'), [['a'], ['1']]);
  for (const no of ['| a | b |\n| 1 | 2 |', '```\n| a |\n|--|\n```', '| a | b |\n|--|', '- | a |\n  |--|']) {
    assert.strictEqual(cells(no), null, no);
  }
});

test('the caret never stands on a border', () => {
  const s = at(`^top\n\n${T}\n\nend`),
    d = s.doc.toString(),
    to = (p: number, dir: number) => show(s.update({ selection: { anchor: settle(s, p, dir) } }).state).split('\n');
  const a = d.indexOf('a |');
  assert.ok(to(a + 2, 1).includes('| a | ^b |'));
  assert.ok(to(a + 2, 0).includes('| a^ | b |'));
  assert.ok(to(a + 3, -1).includes('| a^ | b |'));
  assert.ok(to(d.indexOf('b |') + 2, 1).includes('| ^1 | 2 |')); // over the dashes row
  assert.ok(to(d.indexOf('1 |') - 1, -1).includes('| a | b^ |'));
  assert.strictEqual(settle(s, d.indexOf('a |') - 1, -1), 4); // the line above
  assert.strictEqual(settle(s, d.indexOf('4 |') + 2, 1), d.indexOf('\n\nend') + 1);
  assert.strictEqual(settle(at(`^${T}`), T.length, 1), T.length - 2); // no line below: stays
});

test('typed text stays in its cell', () => {
  assert.strictEqual(typed(T.replace('1', '1^'), '|'), T.replace('1', '1\\|^'));
  assert.strictEqual(typed(T.replace('1', '1^'), 'x\ny'), T.replace('1', '1x y^'));
  assert.strictEqual(typed('|a|b|\n|-|-|\n|1^|2|', '\\'), '|a|b|\n|-|-|\n|1\\^ |2|'); // no escape of the border
  assert.strictEqual(typed('|a|b|\n|-|-|\n|^\\||2|', '\\'), '|a|b|\n|-|-|\n|\\^\\\\||2|');
  assert.strictEqual(typed('a | b\n--|--\n^1 | 2', '-'), 'a | b\n--|--\n| -^1 | 2 |'); // a row with no outer pipes
  assert.strictEqual(typed(T.replace('| 1 | 2 |', '| ^1 | 2^ |'), 'x'), T.replace('| 1 | 2 |', '| x^ |  |'));
  assert.strictEqual(typed(`${T}\n^`, 'x'), `${T}\n\nx^`); // right under it, not its next row
  assert.strictEqual(typed(`${T}\n^`, '| 5 | 6 |'), `${T}\n| 5 | 6 |^`);
  assert.strictEqual(typed('> | a |\n> |--|\n> | 1 |\n> ^', 'x'), '> | a |\n> |--|\n> | 1 |\n> \n> x^');
  assert.strictEqual(typed('| a | b |\n|--|-^', '-'), '| a | b |\n|--|--^'); // the dashes row, by hand
});

test('a delete leaves the borders', () => {
  for (const p of ['| ^1 | 2 |', '| 1 | ^2 |', '|^ 1 | 2 |']) {
    const was = T.replace('| 1 | 2 |', p);
    assert.strictEqual(back(was).replace('^', ''), T, p);
  }
  assert.strictEqual(del(T.replace('1', '1^')), T.replace('1', '1^'));
  assert.strictEqual(back(T.replace('1', '1^')), T.replace(' 1 ', ' ^ '));
  assert.strictEqual(back(T.replace('1', '1\\|^')), T.replace('1', '1^')); // an escape goes whole
  assert.strictEqual(
    back(T.replace('| 1 | 2 |\n| 3 | 4 |', '| 1 | ^2 |\n| 3^ | 4 |')),
    T.replace('| 1 | 2 |\n| 3 | 4 |', '| 1 | ^ |\n|  | 4 |'),
  );
  assert.strictEqual(back(`${T}\n\n^end`), `${T.slice(0, -2)}^ |\n\nend`); // end is not pulled into the table
  assert.strictEqual(
    back(`to^p\n\n${T.replace('1', '1^')}\n\nend`),
    `to^\n${T.replace('1', '').replace('a', '').replace('b', '')}\n\nend`,
  );
  assert.strictEqual(back(`top\n\n${T.replace('4', '^4')}\n\ne^nd`), `top\n\n${T.replace('4', '^')}\n\nnd`);
  assert.strictEqual(back(`x\n\n^${T}^\n\nend`), 'x\n\n^\n\nend'); // the whole of it goes
  assert.strictEqual(back(`^${T}\n\nend^`), '^');
});

test('a delete from the blank line under a table takes what is selected, and the line stays', () => {
  assert.strictEqual(back(`${T}\n^\nfoo ^bar`), `${T}\n\n^bar`);
  assert.strictEqual(back(`${T}\n^\nfoo\nmore ^bar`), `${T}\n\n^bar`);
  assert.strictEqual(back(`${T}\n\n^bar`), `${T.slice(0, -2)}^ |\n\nbar`); // only the line's break: as before
});

test('the caret stays where the edit was', () => {
  assert.strictEqual(back(`${T.slice(0, -2)}^ |\n\nfoo ^bar\n\nlater words`), `${T}\n\n^bar\n\nlater words`);
  assert.strictEqual(back(`${T.slice(0, -2)}^ |\n\nfoo bar^`), `${T}\n^`);
  // put over the text between two tables: in the second's first cell, never on its dashes
  assert.match(typed(`${T.slice(0, -2)}^ |\n\nfoo\n\n| x^y | z |\n|---|---|`, 'Q'), /Q\^y \|/);
  // no outer pipes: those added count once, the first cell picked or a later one
  const bare = (row: string) => `a | b\n---|---\n${row}\nx | y`;
  assert.strictEqual(typed(bare('one | t^wo\nx^'), 'Q').split('\n')[2], '| one | tQ^ |');
  assert.strictEqual(typed(bare('^one | t^wo'), 'Q').split('\n')[2], '| Q^ | wo |');
});

test('an edit of two changes gets its pipes and \\ once', () => {
  const two = (text: string, [a, b]: [string, string]) => {
    const st = at(text),
      { from, to } = st.selection.main;
    return st
      .update({
        changes: [
          { from, insert: a },
          { from: to, insert: b },
        ],
        userEvent: 'input',
      })
      .state.doc.toString();
  };
  assert.strictEqual(two('a | b\n---|---\n^one^ | two', ['**', '**']), 'a | b\n---|---\n| **one** | two |');
  assert.strictEqual(
    two('| a |\n|---|\n| ^one^ |', ['[', '](https://x.y/?q=a|b)']),
    '| a |\n|---|\n| [one](https://x.y/?q=a\\|b) |',
  );
});

test('Tab and Enter', () => {
  const tab: Op = (s, t, a) => step(s, t, a, 1),
    bk: Op = (s, t, a) => step(s, t, a, -1);
  assert.strictEqual(run(T.replace('1', '^1'), tab), T.replace('2', '2^'));
  assert.strictEqual(run(T.replace('b', '^b'), tab), T.replace('1', '1^'));
  assert.strictEqual(run(T.replace('1', '^1'), bk), T.replace('b', 'b^'));
  assert.strictEqual(run(T.replace('a', '^a'), bk), null);
  assert.strictEqual(run(T.replace('4', '4^'), tab), `${T}\n| ^ |  |`);
  assert.strictEqual(run(T.replace('1', '^1'), enter), T.replace('3', '3^'));
  assert.strictEqual(run(T.replace('4', '^4'), enter), `${T}\n|  | ^ |`);
  assert.strictEqual(run(`${T}\n|  | ^ |\n\nend`, enter), `${T}\n\n^\n\nend`);
  assert.strictEqual(run('> | a |\n> |--|\n> | x |\n> | ^ |', enter), '> | a |\n> |--|\n> | x |\n> \n> ^');
  assert.strictEqual(run('| a | b |\n|--|--|\n| 1^ |', tab), '| a | b |\n|--|--|\n| 1 | ^ |'); // a short row, written full
  assert.strictEqual(run('- x\n\n  | a |\n  |--|\n  | 1^ |', tab), '- x\n\n  | a |\n  |--|\n  | 1 |\n  | ^ |');
});

test('rows and columns, each leaving the rest as it is', () => {
  const R = '| a | b |\n|---|:-:|\n|1|  2  |\n| 3 |\nx | y';
  assert.strictEqual(run(R.replace('1', '^1'), addRow), R.replace('|1|  2  |', '|1|  2  |\n| ^ |  |'));
  assert.strictEqual(run(R.replace('a', 'a^'), addRow), R.replace(':-:|', ':-:|\n| ^ |  |'));
  assert.strictEqual(
    run(R.replace('1', '^1'), addColumn),
    '| a |  | b |\n|---| --- |:-:|\n|1| ^ |  2  |\n| 3 |  |\nx |  | y',
  );
  assert.strictEqual(
    run(R.replace('2', '^2'), addColumn),
    '| a | b |  |\n|---|:-:| --- |\n|1|  2  | ^ |\n| 3 |\n| x | y |  |',
  );
  assert.strictEqual(run(R.replace('1', '^1'), removeRow), R.replace('|1|  2  |\n', '').replace('3', '3^'));
  assert.strictEqual(run(R.replace('a', '^a'), removeRow), null);
  assert.strictEqual(run(R.replace('1', '^1'), removeColumn), '| b |\n|:-:|\n|  2^  |\n|  |\n|  y |');
  assert.strictEqual(run(R.replace('2', '^2'), removeColumn), '| a |\n|---|\n|1^|\n| 3 |\n| x |');
  assert.strictEqual(run('| a |\n|--|\n| ^1 |', removeColumn), null);
  assert.strictEqual(
    run(R.replace('1', '^1'), (s, t, a) => moveRow(s, t, a, 1)),
    R.replace('|1|  2  |\n| 3 |', '| 3 |\n|1^|  2  |'),
  );
  assert.strictEqual(
    run(R.replace('1', '^1'), (s, t, a) => moveRow(s, t, a, -1)),
    null,
  );
  assert.strictEqual(
    run(R.replace('1', '^1'), (s, t, a) => moveColumn(s, t, a, 1)),
    '| b | a |\n|:-:|---|\n|  2  |1^|\n|  | 3 |\n|  y|x  |',
  );
  const al = (x: string) => run(x.replace('1', '^1'), alignColumn) as string;
  assert.ok(al(T).includes('|:-:|:-:|'));
  assert.ok(al(T.replace('---', ':-:')).includes('|--:|'));
  assert.ok(al(T.replace('---', '--:')).includes('|---|'));
  assert.strictEqual(
    run(`x\n\n${T.replace('1', '^1')}\n\ny`, (s, t) => removeTable(s, t)),
    'x\n\n^\n\ny',
  );
});

test('no more columns than a table can have', () => {
  const wide = (n: number) => `|${' a |'.repeat(n)}\n|${'---|'.repeat(n)}`;
  const s = at(`^${wide(100)}`),
    t = tableAt(s, 0) as Table;
  assert.strictEqual(addColumn(s, t, { row: 0, col: 99 }), null);
  assert.ok(addColumn(at(`^${wide(99)}`), tableAt(at(`^${wide(99)}`), 0) as Table, { row: 0, col: 98 }));
});

test('a new table', () => {
  const add = (text: string) => {
      const s = at(text),
        tr = addTable(s);
      return tr && show(s.update(tr).state);
    },
    N = '| ^ |  |\n| --- | --- |\n|  |  |';
  assert.strictEqual(add('^'), N);
  assert.strictEqual(add('hi^ you\nx'), `hi you\n\n${N}\n\nx`);
  assert.strictEqual(add('hi\n^\nx'), `hi\n\n${N}\n\nx`);
  assert.strictEqual(add('```\n^\n```'), null);
  assert.strictEqual(add(T.replace('1', '^')), null);
  assert.strictEqual(add('> hi^'), `> hi\n> \n> ${N.replaceAll('\n', '\n> ')}`);
});

test('cells copied and pasted', () => {
  const s = at(`^${T}`);
  assert.deepStrictEqual(cellsIn(s, 'a\tb\r\n"x\ny"\t"say ""hi"""\r\n'), [
    ['a', 'b'],
    ['x\ny', 'say "hi"'],
  ]);
  assert.deepStrictEqual(cellsIn(s, 'a\t\tb'), [['a', '', 'b']]);
  assert.deepStrictEqual(cellsIn(s, 'a\nb', '<table><tr><td>a</td>'), [['a'], ['b']]);
  assert.deepStrictEqual(cellsIn(s, T), [
    ['a', 'b'],
    ['1', '2'],
    ['3', '4'],
  ]);
  // a row of - is some cells' text: only a real dashes row, under the first, is left out
  assert.deepStrictEqual(cellsIn(s, '| a | b |\n| - | - |\n| 3 | 4 |'), [
    ['a', 'b'],
    ['-', '-'],
    ['3', '4'],
  ]);
  assert.deepStrictEqual(cellsIn(s, '|---|---|'), [['---', '---']]);
  assert.strictEqual(copied(at('| ^a |\n| - |\n| 1^ |')), '| a |\n| --- |\n| 1 |');
  assert.strictEqual(cellsIn(s, 'a\nb'), null);
  assert.strictEqual(cellsIn(s, 'a | b'), null);
  const paste = (text: string, c: string[][]) => run(text, (x, t, a) => fill(x, t, a, c));
  assert.strictEqual(
    paste(T.replace('2', '^2'), [
      ['p|q', 'r'],
      ['s', 't\nu'],
      ['v', '\\'],
    ]),
    '| a | b |  |\n|---|:-:| --- |\n| 1 | p\\|q | r |\n| 3 | s | t u |\n|  | v | \\^  |',
  );
  assert.strictEqual(
    paste(T.replace('a', '^a'), [['x', 'y', 'z']]),
    T.replace('| a | b |', '| x | y | z^ |').replace(':-:|', ':-:| --- |'),
  );
  assert.strictEqual(copied(at(T.replace('1', '^1').replace('4', '4^'))), '| 1 | 2 |\n| 3 | 4 |');
  assert.strictEqual(copied(at(T.replace('a', '^a').replace('2', '2^'))), '| a | b |\n| --- | :-: |\n| 1 | 2 |');
  assert.strictEqual(copied(at(T.replace('1', '^1^'))), null);
});

// the worst that could happen is text lost: random edits on random tables leave the text beside them, the other rows,
// and a table of as many columns
test('random edits never damage a table or what is beside it', () => {
  let seed = 7;
  const rnd = (n: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % n;
  };
  const any = <X>(l: readonly X[]) => l[rnd(l.length)];
  const WORDS = ['', 'x', 'two words', 'a \\| b', '`c`', '\\\\', '**b**', '-', '# h', '> q', '1. n'];
  const INS = ['|', '\\', 'x', '\n', 'a\nb|c\\', '\\|', ' ', '-', '', '', '', ''];
  const OPS: Op[] = [
    addRow,
    addColumn,
    removeRow,
    removeColumn,
    alignColumn,
    enter,
    (s, t, a) => moveRow(s, t, a, 1),
    (s, t, a) => moveRow(s, t, a, -1),
    (s, t, a) => moveColumn(s, t, a, 1),
    (s, t, a) => moveColumn(s, t, a, -1),
    (s, t, a) => step(s, t, a, 1),
    (s, t, a) => goTo(s, t, { row: a.row, col: t.cols - 1 }),
    (s, t, a) => fill(s, t, a, [['p|q', 'r\\'], ['s']]),
  ];
  for (let i = 0; i < 3000; i++) {
    const n = 1 + rnd(3),
      pre = any(['', '', '> ', '  ']),
      pipe = n === 1 || rnd(3) > 0;
    const row = (w: string[]) => {
      const m = w.map((y) => ` ${y} `).join('|');
      return pre + (pipe || !/^\s*[a-z`*]/.test(m) ? `|${m}|` : m.trim());
    };
    const rows = Array.from({ length: rnd(4) }, () => row(Array.from({ length: 1 + rnd(n + 1) }, () => any(WORDS))));
    const table = [row(Array.from({ length: n }, () => 'h')), `${pre}|${' --- |'.repeat(n)}`, ...rows].join('\n');
    const doc = `${pre}top line\n${pre}\n${table}\n${pre}\n${pre}end line`;
    const top = doc.indexOf(table);
    let s = at(`^${doc}`);
    const t0 = tableAt(s, top);
    assert.ok(t0, doc);
    const r = rnd(t0.rows.length),
      c = t0.rows[r].cells,
      cell = c[rnd(c.length)] ?? t0.rows[0].cells[0];
    const x = textOf(s.doc, cell),
      a = x.from + rnd(x.to - x.from + 1);
    s = s.update({ selection: { anchor: a } }).state;
    const where = cellAt(t0, a) as At;
    let next: EditorState;
    if (rnd(2)) {
      const to = rnd(2) ? a : Math.max(a - 1 - rnd(30), t0.from),
        ins = any(INS);
      next = s.update({
        changes: { from: to, to: a, insert: ins },
        selection: { anchor: to + ins.length },
        userEvent: 'input',
      }).state;
      const now = tableAt(next, top);
      assert.strictEqual(
        now?.rows.length,
        t0.rows.length,
        `${JSON.stringify(ins)} at ${to}-${a}\n${doc}\n=>\n${next.doc}`,
      );
      assert.strictEqual(now.rows[0].cells.length, n, `${next.doc}`);
      for (let k = 0; k < t0.rows.length; k++) {
        if (to > t0.rows[k].to || a < t0.rows[k].line) {
          assert.strictEqual(
            next.sliceDoc(now.rows[k].line, now.rows[k].to),
            s.sliceDoc(t0.rows[k].line, t0.rows[k].to),
          );
        }
        assert.strictEqual(
          now.rows[k].cells.length,
          t0.rows[k].cells.length,
          `${JSON.stringify(ins)}\n${doc}\n=>\n${next.doc}`,
        );
      }
      assert.ok(cellAt(now, next.selection.main.head), `caret: ${show(s)}\n=>\n${show(next)}`);
    } else {
      const k = rnd(OPS.length),
        tr = OPS[k](s, t0, where);
      if (!tr) {
        continue;
      }
      next = s.update(tr).state;
      const now = tableAt(next, top);
      assert.ok(now, `op ${k}: ${show(s)}\n=>\n${show(next)}`);
      // no word of it gone, but by a remove and a paste
      const words = (e: EditorState) =>
        e.doc
          .toString()
          .replace(/^[> ]+/gm, '')
          .split(/[|\s]+|:?-{3,}:?|:-+:/)
          .filter(Boolean)
          .sort()
          .join(' ');
      if (k !== 2 && k !== 3 && k !== 12) {
        assert.strictEqual(words(next), words(s), `op ${k}: ${show(s)}\n=>\n${show(next)}`);
      }
      assert.ok(
        next.selection.main.empty && (k === 5 || cellAt(now, next.selection.main.head)),
        `op ${k}: ${show(next)}`,
      );
    }
    const d = next.doc.toString();
    assert.ok(
      d.startsWith(`${pre}top line\n${pre}\n`) && d.endsWith(`\n${pre}\n${pre}end line`),
      `beside:\n${doc}\n=>\n${d}`,
    );
  }
});
