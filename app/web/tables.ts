// A note's tables as text (GFM, as Obsidian reads the same file): where a table's cells are, and what a key, a paste or
// a command does to it. Pure, over an editor state: livetables.ts draws and the tests use it. A change touches only
// the rows or the column it is for, and no text typed in a cell can break the table.
import { syntaxTree } from '@codemirror/language';
import {
  ChangeSet,
  type ChangeSpec,
  EditorSelection,
  type EditorState,
  type Line,
  type Text,
  Transaction,
  type TransactionSpec,
} from '@codemirror/state';
import type { SyntaxNode } from '@lezer/common';

/** what stands between two pipes, its padding too */
export interface Cell {
  from: number;
  to: number;
}
export interface Row {
  line: number; // its line's start: a quote's > or an indent stands before from
  from: number;
  to: number;
  cells: Cell[];
  open: boolean; // a pipe before its first cell
  close: boolean; // and after its last
  end: number; // after its last pipe, or its last cell when no pipe closes it
}
export interface Table {
  from: number; // the header line's start
  to: number;
  rows: Row[]; // the header first, the dashes row not among them
  dashes: Row;
  lists: number; // how deep in lists it is
  cols: number; // the widest row's: GFM drops what goes past the header, dude shows it
}
/** a cell by its row in Table.rows and its column */
export interface At {
  row: number;
  col: number;
}

export const COLS = 100; // a wider table stays as written: each cell is an element to draw

/** the end of an escape: a pipe after an odd run of \ is text */
const odd = (t: string) => (/\\*$/.exec(t) as RegExpExecArray)[0].length % 2 === 1;

// as @lezer/markdown's parseRow counts cells, so a row here has the cells the parser saw (code spans split too: GFM)
function readRow(doc: Text, at: number): Row {
  const l = doc.lineAt(at),
    pipes: number[] = [];
  for (let i = at; i < l.to; i++) {
    const c = l.text[i - l.from];
    if (c === '\\') {
      i++;
    } else if (c === '|') {
      pipes.push(i);
    }
  }
  const from = at + l.text.slice(at - l.from).search(/[^ \t]|$/),
    open = pipes[0] === from,
    last = pipes.at(-1),
    close = last !== undefined && !/[^ \t]/.test(doc.sliceString(last + 1, l.to)),
    cuts = [...(open ? [] : [from - 1]), ...pipes, ...(close ? [] : [l.to])];
  return {
    line: l.from,
    from,
    to: l.to,
    cells: cuts.slice(1).map((to, i) => ({ from: cuts[i] + 1, to })),
    open,
    close,
    end: close ? (last as number) + 1 : l.to,
  };
}

function read(s: EditorState, n: SyntaxNode): Table | null {
  const rows: Row[] = [];
  let dashes: Row | null = null;
  for (let c = n.firstChild; c; c = c.nextSibling) {
    if (c.name === 'TableDelimiter') {
      dashes = readRow(s.doc, c.from);
    } else if (c.name === 'TableHeader' || c.name === 'TableRow') {
      rows.push(readRow(s.doc, c.from));
    }
  }
  let lists = 0;
  for (let p = n.parent; p; p = p.parent) {
    lists += p.name === 'ListItem' ? 1 : 0;
  }
  const head = rows[0],
    cols = Math.max(0, ...rows.map((r) => r.cells.length));
  // a table that starts on its list item's own line stays as written: the item's mark would stand in its header
  return head && dashes && cols <= COLS && /^[\s>]*$/.test(s.sliceDoc(head.line, head.from))
    ? { from: head.line, to: (rows.length > 1 ? (rows.at(-1) as Row) : dashes).to, rows, dashes, lists, cols }
    : null;
}

/** the tables with a line in from..to, in order */
export function tablesIn(s: EditorState, from: number, to: number): Table[] {
  const out: Table[] = [];
  syntaxTree(s).iterate({
    from: s.doc.lineAt(from).from,
    to: s.doc.lineAt(to).to,
    enter: (n) => {
      if (n.name !== 'Table') {
        return;
      }
      const t = read(s, n.node);
      if (t) {
        out.push(t);
      }
      return false;
    },
  });
  return out;
}
export const tableAt = (s: EditorState, pos: number): Table | null => tablesIn(s, pos, pos)[0] ?? null;

/** a cell's text, its padding left out; an empty cell: where its text goes (from = to) */
export function textOf(doc: Text, c: Cell): Cell {
  const t = doc.sliceString(c.from, c.to),
    lead = t.search(/[^ \t]|$/);
  if (lead === t.length) {
    const at = c.from + (lead > 1 ? 1 : 0);
    return { from: at, to: at };
  }
  let to = c.to;
  while (/[ \t]/.test(t[to - 1 - c.from])) {
    to--;
  }
  return { from: c.from + lead, to };
}
const str = (doc: Text, c: Cell) => {
  const t = textOf(doc, c);
  return doc.sliceString(t.from, t.to);
};

/** the cell pos stands in, its padding too; null on a border, before the first pipe or on the dashes row */
export function cellAt(t: Table, pos: number): At | null {
  const row = t.rows.findIndex((r) => r.line <= pos && pos <= r.to),
    col = row < 0 ? -1 : t.rows[row].cells.findIndex((c) => c.from <= pos && pos <= c.to);
  return col < 0 ? null : { row, col };
}

/** the table a blank line is right under: text put there would be its next row */
export const above = (s: EditorState, l: Line): Table | null =>
  l.from > 0 && /^[\s>]*$/.test(l.text) ? tableAt(s, l.from - 1) : null;

/** the caret's place for pos: pos itself outside a table and in a cell's text. On a border or a hidden row, the cell
 * the way it goes (dir; 0: the nearest), and past the first or last cell, the line above or below the table */
export function settle(s: EditorState, pos: number, dir: number): number {
  const t = tableAt(s, pos);
  if (!t) {
    return pos;
  }
  const cells = t.rows.flatMap((r) => r.cells.map((c) => textOf(s.doc, c))),
    inside = cells.find((c) => c.from <= pos && pos <= c.to);
  if (inside || !cells.length) {
    return pos;
  }
  const after = cells.find((c) => c.from > pos),
    before = cells.findLast((c) => c.to < pos),
    at = cellAt(t, pos),
    own = at && textOf(s.doc, t.rows[at.row].cells[at.col]);
  if (dir > 0) {
    return after ? after.from : t.to < s.doc.length ? t.to + 1 : (before as Cell).to;
  }
  if (dir < 0) {
    return before ? before.to : t.from > 0 ? t.from - 1 : (after as Cell).from;
  }
  if (own) {
    return pos < own.from ? own.from : own.to;
  }
  const line = s.doc.lineAt(pos).from;
  return before && (before.from >= line || !after) ? before.to : (after as Cell).from;
}

/** a selection whose head stands by its cell's text (assoc), not by the hidden border beyond it: that is where the
 * window scrolls to */
export function select(s: EditorState, anchor: number, head: number, goal?: number): EditorSelection {
  const t = tableAt(s, head),
    at = t && cellAt(t, head),
    c = at && textOf(s.doc, t.rows[at.row].cells[at.col]),
    side = c ? (head > c.from && head >= c.to ? -1 : 1) : undefined;
  return EditorSelection.create([EditorSelection.range(anchor, head, goal, undefined, side)]);
}

// ---------- text put in a cell ----------

/** what makes cell text safe where it stands: each bare pipe escaped, each line break a space, and a space after a \ at
 * its end, which would escape the border. As changes to the text at `at` */
function mend(text: string, at: number): { from: number; to?: number; insert: string }[] {
  const out: { from: number; to?: number; insert: string }[] = [];
  let esc = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '|' && !esc) {
      out.push({ from: at + i, insert: '\\' });
    } else if (c === '\n') {
      out.push({ from: at + i, to: at + i + 1, insert: ' ' });
    }
    esc = !esc && c === '\\';
  }
  if (esc) {
    out.push({ from: at + text.length, insert: ' ' });
  }
  return out;
}
const safe = (text: string) => {
  let out = '',
    at = 0;
  for (const m of mend(text, 0)) {
    out += text.slice(at, m.from) + m.insert;
    at = m.to ?? m.from;
  }
  return out + text.slice(at);
};
/** a cell's text from outside (a sheet's) */
const clean = (text: string) => safe(text.trim().replace(/\s*\n\s*/g, ' '));

/** the pipes a row is written without, before its first and after its last cell: a row edited gets them, as emptying
 * its first cell, or a - typed there, would make it another row or a list */
const first = (r: Row): ChangeSpec[] => (r.open ? [] : [{ from: r.from, insert: '| ' }]);
const outer = (r: Row): ChangeSpec[] => [...first(r), ...(r.close ? [] : [{ from: r.to, insert: ' |' }])];

/**
 * What a user's edit becomes at a table, or null: it stays as it is. Text put in a cell is made safe for it; a delete
 * empties cells and leaves their borders; one that holds a whole table takes it. Text right under a table would be its
 * next row, so it gets a blank line first.
 */
export function guard(tr: Transaction): TransactionSpec | readonly TransactionSpec[] | null {
  const s = tr.startState,
    doc = s.doc,
    head = s.selection.main.head,
    more: ChangeSpec[] = []; // on the text after the edit
  const swap: ChangeSpec[] = []; // in place of it
  let other = false,
    caret = -1, // as in the text before the edit
    plus = 0, // what is put there, which it goes after
    opened = -1; // where a row got its first pipe: a caret there goes after it
  const put = (from: number, to: number, insert = '') => {
    if (from < to || insert) {
      swap.push({ from, to, insert });
    }
  };
  tr.changes.iterChanges((f, e, f2, _e2, text) => {
    const ins = text.toString(),
      tables = tablesIn(s, f, e).filter((x) => !(f <= x.from && e >= x.to));
    if (!tables.length) {
      const l = doc.lineAt(f),
        over = above(s, l),
        rest = doc.sliceString(e, doc.lineAt(e).to),
        line = ins.includes('\n') ? ins.slice(0, ins.indexOf('\n')) : ins + rest;
      if (over && /[^\s>]/.test(line)) {
        if (!ins) {
          other = true;
          if (e > l.to + 1) {
            put(f, l.to); // the blank line stays between, and what was selected under it goes
            put(l.to + 1, e);
            caret = l.to + 1;
          } else {
            caret = settle(s, over.to, 0); // the line under it pulled up: the caret goes in the table instead
          }
          return;
        }
        if (!/^\|./.test(ins)) {
          more.push({ from: f2, insert: `\n${l.text}` });
        }
      }
      put(f, e, ins);
      return;
    }
    const t = tables[0],
      at = cellAt(t, f),
      last = tables.at(-1) as Table;
    if (f >= t.dashes.line && e <= t.dashes.to) {
      put(f, e, ins); // the dashes row, while it is typed by hand
      return;
    }
    if (at && tables.length === 1) {
      const r = t.rows[at.row],
        c = r.cells[at.col],
        x = textOf(doc, c),
        pipe = e > f && doc.sliceString(f - 1, f + 1) === '\\|';
      if (e <= c.to && (e === f || (f >= x.from && e <= Math.max(x.to, head) && !pipe))) {
        const from = tr.changes.mapPos(c.from, -1),
          to = tr.changes.mapPos(c.to, 1);
        if (!r.open) {
          opened = tr.changes.mapPos(r.from, -1);
          more.push({ from: opened, insert: '| ' });
        }
        if (c.from === c.to && ins) {
          more.push({ from, insert: ' ' }, { from: to, insert: ' ' }); // || gets its padding
        }
        more.push(...mend(tr.newDoc.sliceString(from, to), from));
        if (!r.close) {
          more.push({ from: tr.changes.mapPos(r.to, 1), insert: ' |' });
        }
        put(f, e, safe(ins));
        return;
      }
    }
    // over borders: each cell loses its part of the selection
    other = true;
    const before = f < t.from,
      cuts = tables.flatMap((x) =>
        x.rows.flatMap((r) => {
          const parts = r.cells.flatMap((c) => {
            const w = textOf(doc, c);
            let from = Math.max(f, w.from),
              to = Math.min(e, Math.max(w.to, c.from <= head && head <= c.to ? head : 0));
            if (from >= to) {
              return [];
            }
            from -= from > c.from && doc.sliceString(from - 1, from + 1) === '\\|' ? 1 : 0; // \| goes whole
            to += to < c.to && doc.sliceString(to - 1, to + 1) === '\\|' ? 1 : 0;
            return [{ from, to, esc: odd(doc.sliceString(c.from, from)), rest: doc.sliceString(to, c.to) }];
          });
          return parts.length ? [{ r, parts }] : [];
        }),
      );
    let text2 = before ? '' : safe(ins);
    if (before) {
      put(f, Math.max(f, t.from - 1), ins);
      if (caret < 0) {
        caret = f;
        plus = ins.length;
      }
    }
    for (const { r, parts } of cuts) {
      if (!r.open) {
        put(r.from, r.from, '| ');
      }
      for (const p of parts) {
        const gap = p.esc && (text2 || /^($|[\\|])/.test(p.rest)) ? ' ' : ''; // a \ left before it would escape what comes
        if (!before && caret < 0) {
          caret = p.from;
          plus = (gap + text2).length + (r.open || p.from > r.from ? 0 : 2);
        }
        put(p.from, p.to, gap + text2);
        text2 = '';
      }
      if (!r.close) {
        put(r.to, r.to, ' |');
      }
    }
    if (text2) {
      const p = settle(s, f, 0); // on a border, with no text to take the place of
      put(p, p, text2);
      caret = p;
      plus = text2.length;
    }
    for (let i = 1; i < tables.length; i++) {
      put(tables[i - 1].to + 1, tables[i].from - 1); // what stands between two tables, but the blank line
    }
    if (e > last.to) {
      const rest = doc.sliceString(e, doc.lineAt(e).to);
      put(last.to + 1, Math.max(e, last.to + 1), /[^\s>]/.test(rest) && e > last.to + 1 ? '\n' : '');
    }
    if (caret < 0) {
      caret = settle(s, head, 0);
    }
  });
  if (other) {
    return {
      changes: swap,
      effects: tr.effects,
      selection: { anchor: s.changes(swap).mapPos(caret, -1) + plus },
      scrollIntoView: true,
      userEvent: swap.length ? tr.annotation(Transaction.userEvent) : 'select',
    };
  }
  if (!more.length) {
    return null;
  }
  // two changes in one row ask for the same pipes
  const once = new Map(more.map((m) => [JSON.stringify(m), m])),
    add = ChangeSet.of([...once.values()], tr.newDoc.length),
    sel = tr.newSelection.main,
    after = (p: number) => add.mapPos(p, -1) + (p === opened ? 2 : 0);
  return [tr, { changes: add, selection: { anchor: after(sel.anchor), head: after(sel.head) }, sequential: true }];
}

// ---------- what a key or a command does ----------

/** the texts put in a row's cells by column: those it lacks are written, up to the last one given */
function write(doc: Text, r: Row, texts: ReadonlyMap<number, string>, blank = ''): ChangeSpec[] {
  const out = first(r),
    n = r.cells.length;
  for (const [col, text] of texts) {
    if (col < n) {
      const c = r.cells[col],
        x = textOf(doc, c);
      out.push({ from: x.from, to: x.to, insert: text + (odd(text) && x.to === c.to ? ' ' : '') });
    }
  }
  let tail = r.close ? '' : ' |';
  for (let col = n; col <= Math.max(-1, ...texts.keys()); col++) {
    tail += ` ${texts.get(col) ?? blank} |`;
  }
  return tail ? [...out, { from: r.end, insert: tail }] : out;
}
/** the header and the dashes row out to n columns: GFM wants as many dashes as headers */
function widen(doc: Text, t: Table, n: number, head = new Map<number, string>()): ChangeSpec[] {
  const upTo = (m: Map<number, string>, blank: string) =>
    n > t.rows[0].cells.length && !m.has(n - 1) ? new Map([...m, [n - 1, blank]]) : m;
  return [
    ...(head.size || n > t.rows[0].cells.length ? write(doc, t.rows[0], upTo(head, '')) : []),
    ...(n > t.rows[0].cells.length ? write(doc, t.dashes, upTo(new Map(), '---'), '---') : []),
  ];
}
const lead = (doc: Text, t: Table) => doc.sliceString(t.dashes.line, t.dashes.from);
const line = (cells: readonly string[]) => `|${cells.map((c) => ` ${c} |`).join('')}`;
/** where a row after t.rows[row] starts: the end of its line, the dashes row's for the header */
const under = (t: Table, row: number) => (row ? t.rows[row] : t.dashes).to;

/** the changes, and the caret at the end of a cell's text once they are made */
function done(s: EditorState, t: Table, changes: ChangeSpec[], at: At, userEvent = 'input'): TransactionSpec {
  const cs = s.changes(changes),
    next = s.update({ changes: cs, filter: false }).state,
    now = tableAt(next, cs.mapPos(t.from, -1)),
    cells = now?.rows[at.row]?.cells,
    c = cells?.[at.col] ?? cells?.at(-1);
  const head = c ? textOf(next.doc, c).to : cs.mapPos(s.selection.main.head);
  return {
    changes: cs,
    selection: select(next, head, head),
    scrollIntoView: true,
    filter: false,
    userEvent,
  };
}

/** the caret to a cell; one its row lacks is written first */
export function goTo(s: EditorState, t: Table, { row, col }: At): TransactionSpec {
  const r = t.rows[row];
  if (r.cells[col]) {
    const { to } = textOf(s.doc, r.cells[col]);
    return { selection: select(s, to, to), scrollIntoView: true, userEvent: 'select' };
  }
  return done(s, t, row ? write(s.doc, r, new Map([[col, '']])) : widen(s.doc, t, col + 1), { row, col });
}

/** Tab, Shift Tab: the next or previous cell; past the last, a new row. null: no cell before the first */
export function step(s: EditorState, t: Table, { row, col }: At, d: 1 | -1): TransactionSpec | null {
  const i = row * t.cols + col + d;
  if (i < 0) {
    return null;
  }
  return i < t.rows.length * t.cols
    ? goTo(s, t, { row: Math.floor(i / t.cols), col: i % t.cols })
    : addRow(s, t, { row, col: 0 });
}

/** Enter: the cell below, a new row after the last one. An empty last row goes, and the caret leaves the table */
export function enter(s: EditorState, t: Table, at: At): TransactionSpec {
  const r = t.rows[at.row];
  if (at.row < t.rows.length - 1) {
    return goTo(s, t, { row: at.row + 1, col: at.col });
  }
  if (!at.row || r.cells.some((c) => str(s.doc, c))) {
    return addRow(s, t, at);
  }
  const text = `\n${s.sliceDoc(r.line, r.from)}`; // the blank line ends the table: text right under it would be a row
  return {
    changes: { from: r.from, to: r.to, insert: text },
    selection: { anchor: r.from + text.length },
    scrollIntoView: true,
    filter: false,
    userEvent: 'input',
  };
}

export function addRow(s: EditorState, t: Table, { row, col }: At): TransactionSpec {
  const text = `\n${lead(s.doc, t)}${line(Array(t.rows[0].cells.length).fill(''))}`;
  return done(s, t, [{ from: under(t, row), insert: text }], { row: row + 1, col });
}

/** null: as many as a table can have */
export function addColumn(s: EditorState, t: Table, { row, col }: At): TransactionSpec | null {
  if (t.cols >= COLS) {
    return null;
  }
  const add = (r: Row, text: string): ChangeSpec[] =>
    r.cells.length <= col
      ? []
      : col < r.cells.length - 1 || r.close
        ? [{ from: r.cells[col].to, insert: `| ${text} ` }]
        : write(s.doc, r, new Map([[col + 1, text]]));
  return done(s, t, [...t.rows.flatMap((r) => add(r, '')), ...add(t.dashes, '---')], { row, col: col + 1 });
}

/** null: the header stays, as a table with none is none */
export function removeRow(s: EditorState, t: Table, { row, col }: At): TransactionSpec | null {
  const r = t.rows[row],
    to = { row: Math.min(row, t.rows.length - 2), col };
  return row ? done(s, t, [{ from: r.line - 1, to: r.to }], to, 'delete') : null;
}

/** null: the header keeps one */
export function removeColumn(s: EditorState, t: Table, { row, col }: At): TransactionSpec | null {
  if (!col && t.rows[0].cells.length < 2) {
    return null;
  }
  const cut = (r: Row): ChangeSpec[] => {
    const c = r.cells[col];
    if (!c) {
      return [];
    }
    if (r.cells.length === 1) {
      return [...outer(r), { from: c.from, to: c.to, insert: '  ' }]; // a row of no cells has no place for the caret
    }
    return [
      ...first(r),
      col < r.cells.length - 1
        ? { from: c.from, to: c.to + 1 }
        : r.close
          ? { from: c.from - 1, to: c.to }
          : { from: c.from, to: c.to },
      ...(r.close || col === r.cells.length - 1 ? [] : [{ from: r.to, insert: ' |' }]),
    ];
  };
  return done(s, t, [...t.rows, t.dashes].flatMap(cut), { row, col: Math.min(col, t.cols - 2) }, 'delete');
}

export function moveRow(s: EditorState, t: Table, { row, col }: At, d: 1 | -1): TransactionSpec | null {
  const a = t.rows[row],
    b = t.rows[row + d];
  return row && row + d && b
    ? done(
        s,
        t,
        [
          { from: a.from, to: a.to, insert: s.sliceDoc(b.from, b.to) },
          { from: b.from, to: b.to, insert: s.sliceDoc(a.from, a.to) },
        ],
        { row: row + d, col },
      )
    : null;
}

export function moveColumn(s: EditorState, t: Table, { row, col }: At, d: 1 | -1): TransactionSpec | null {
  const to = col + d,
    lo = Math.min(col, to),
    hi = lo + 1;
  if (to < 0 || to >= t.cols) {
    return null;
  }
  const swap = (r: Row, blank: string): ChangeSpec[] => {
    const a = r.cells[lo],
      b = r.cells[hi];
    if (a && b) {
      return [
        ...outer(r),
        { from: a.from, to: a.to, insert: s.sliceDoc(b.from, b.to) },
        { from: b.from, to: b.to, insert: s.sliceDoc(a.from, a.to) },
      ];
    }
    const text = a ? str(s.doc, a) : '';
    return a && (text || blank || r === t.rows[0])
      ? write(
          s.doc,
          r,
          new Map([
            [lo, blank],
            [hi, text],
          ]),
        )
      : [];
  };
  return done(s, t, [...t.rows.flatMap((r) => swap(r, '')), ...swap(t.dashes, '---')], { row, col: to });
}

type Align = '' | 'left' | 'center' | 'right';
export const alignOf = (doc: Text, t: Table, col: number): Align => {
  const d = t.dashes.cells[col] ? str(doc, t.dashes.cells[col]) : '';
  return d.endsWith(':') ? (d.startsWith(':') ? 'center' : 'right') : d.startsWith(':') ? 'left' : '';
};
/** the column's next alignment: left, center, right, and around */
export function alignColumn(s: EditorState, t: Table, at: At): TransactionSpec | null {
  const c = t.dashes.cells[at.col];
  if (!c) {
    return null;
  }
  const x = textOf(s.doc, c),
    now = alignOf(s.doc, t, at.col),
    dashes = '-'.repeat(Math.max(3, x.to - x.from)),
    insert = now === 'center' ? `${dashes.slice(1)}:` : now === 'right' ? dashes : `:${dashes.slice(2)}:`;
  return done(s, t, [{ from: x.from, to: x.to, insert }], at);
}

export function removeTable(_s: EditorState, t: Table): TransactionSpec {
  return {
    changes: { from: t.rows[0].from, to: t.to },
    selection: { anchor: t.rows[0].from },
    scrollIntoView: true,
    filter: false,
    userEvent: 'delete',
  };
}

/** a new table of two columns at the caret's line, or under it when it has text; null in a table or in code */
export function addTable(s: EditorState): TransactionSpec | null {
  const l = s.doc.lineAt(s.selection.main.head);
  if (tableAt(s, l.from)) {
    return null;
  }
  for (let n = syntaxTree(s).resolveInner(l.to, -1) as SyntaxNode | null; n; n = n.parent) {
    if (n.name === 'FencedCode') {
      return null;
    }
  }
  const pre = (/^[\s>]*/.exec(l.text) as RegExpExecArray)[0],
    full = pre.length < l.text.length,
    bare = (n: number) => n < 1 || n > s.doc.lines || /^[\s>]*$/.test(s.doc.line(n).text),
    before = full ? `\n${pre}\n${pre}` : bare(l.number - 1) ? '' : `\n${pre}`,
    text = [line(['', '']), line(['---', '---']), line(['', ''])].join(`\n${pre}`);
  return {
    changes: { from: l.to, insert: `${before}${text}${bare(l.number + 1) ? '' : `\n${pre}`}` },
    selection: { anchor: l.to + before.length + 2 },
    scrollIntoView: true,
    filter: false,
    userEvent: 'input',
  };
}

// ---------- cells copied and pasted ----------

/** a sheet's copied cells: tabs between, a line a row, a cell with either in it in "…" */
function sheet(text: string): string[][] {
  const rows: string[][] = [[]];
  for (const m of text.replace(/\n$/, '').matchAll(/(?:"((?:[^"]|"")*)"(?=[\t\n]|$)|([^\t\n]*))(\t|\n|$)/g)) {
    (rows.at(-1) as string[]).push(m[1]?.replace(/""/g, '"') ?? m[2]);
    if (m[3] === '\n') {
      rows.push([]);
    } else if (!m[3]) {
      break;
    }
  }
  return rows;
}
/** rows written as markdown, the dashes row under the first left out. Not a row of lone -: those are cells' text */
function rowsOf(s: EditorState, text: string): string[][] {
  const doc = s.toText(text);
  return text
    .split('\n')
    .map((_, i) => readRow(doc, doc.line(i + 1).from).cells.map((c) => str(doc, c)))
    .filter((r, i) => i !== 1 || !r.every((c) => /^:?-+:?$/.test(c)) || r.every((c) => c === '-'));
}

/** the cells in text pasted from a sheet (tabs, or a table by its html), or copied from a table here; null: it's text */
export function cellsIn(s: EditorState, text: string, html = ''): string[][] | null {
  const t = text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  if (/^[ \t]*\|[^\n]*\|[ \t]*(\n[ \t]*\|[^\n]*\|[ \t]*)*$/.test(t)) {
    return rowsOf(s, t);
  }
  return t.includes('\t') || (t.includes('\n') && /<t[dh][\s>]/i.test(html)) ? sheet(t) : null;
}

/** cells pasted from a cell on, right and down: they take the place of what is there, and the table grows to hold them.
 * null: it would be too wide to draw */
export function fill(s: EditorState, t: Table, at: At, cells: readonly (readonly string[])[]): TransactionSpec | null {
  const wide = at.col + Math.max(...cells.map((r) => r.length)),
    n = Math.max(t.rows[0].cells.length, wide),
    texts = (r: readonly string[]) => new Map(r.map((c, i) => [at.col + i, clean(c)] as const)),
    here = cells.slice(0, t.rows.length - at.row),
    past = cells.slice(here.length);
  if (n > COLS) {
    return null;
  }
  const changes = here.flatMap((r, i) => (at.row + i ? write(s.doc, t.rows[at.row + i], texts(r)) : []));
  changes.push(...widen(s.doc, t, n, at.row ? undefined : new Map(texts(here[0]))));
  const rows = past.map((r) => {
    const m = texts(r);
    return `\n${lead(s.doc, t)}${line(Array.from({ length: n }, (_, i) => m.get(i) ?? ''))}`;
  });
  if (rows.length) {
    changes.push({ from: t.to, insert: rows.join('') });
  }
  const last = cells.at(-1) as readonly string[];
  return done(s, t, changes, { row: at.row + cells.length - 1, col: at.col + last.length - 1 }, 'input.paste');
}

/** a selection over a table's cells as markdown rows, to copy; null when it isn't over several */
export function copied(s: EditorState): string | null {
  const { from, to } = s.selection.main,
    t = tableAt(s, from),
    a = t && cellAt(t, from),
    b = t && cellAt(t, to);
  if (!t || !a || !b || (a.row === b.row && a.col === b.col)) {
    return null;
  }
  const rows = t.rows.slice(a.row, b.row + 1).map((r) =>
    r.cells
      .filter((c) => c.to >= from && c.from <= to)
      .map((c) => {
        const x = textOf(s.doc, c);
        return s.sliceDoc(Math.max(x.from, from), Math.max(from, Math.min(x.to, to)));
      }),
  );
  const out = rows.map(line);
  if (!a.row && b.row) {
    out.splice(1, 0, line(t.dashes.cells.slice(a.col).map((c) => str(s.doc, c).replace(/^-$/, '---'))));
  }
  return out.join('\n');
}
