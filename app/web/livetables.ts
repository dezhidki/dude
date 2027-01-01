// A note's tables (tables.ts), drawn and edited in place. The rows stay lines of the one document, each a grid, each
// cell a mark in it, so undo, selection, IME, spellcheck and the other marks work in a cell as anywhere. Pipes, padding
// and the dashes row are only hidden.
import { syntaxTree } from '@codemirror/language';
import {
  EditorSelection,
  EditorState,
  type Extension,
  findClusterBreak,
  Prec,
  type Range,
  RangeSet,
} from '@codemirror/state';
import {
  BlockWrapper,
  type Command,
  Decoration,
  EditorView,
  keymap,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from '@codemirror/view';
import { outside } from './editor.ts';
import { raw, rawMoved } from './live.ts';
import {
  type At,
  above,
  addColumn,
  addRow,
  alignOf,
  type Cell,
  cellAt,
  cellsIn,
  copied,
  enter,
  fill,
  goTo,
  guard,
  type Row,
  select,
  settle,
  step,
  type Table,
  tableAt,
  tablesIn,
  textOf,
} from './tables.ts';

// ---------- drawn ----------

/** a cell its row lacks */
class Missing extends WidgetType {
  role: string;
  col: number;
  constructor(role: string, col: number) {
    super();
    this.role = role;
    this.col = col;
  }
  override eq(o: Missing) {
    return o.role === this.role && o.col === this.col;
  }
  toDOM() {
    const e = document.createElement('span');
    e.className = 'cm-td';
    e.setAttribute('role', this.role);
    e.dataset.col = String(this.col);
    return e;
  }
  override ignoreEvent() {
    return false; // a click writes it (mouse)
  }
}
/** the + at the table's right edge (a column) or lower edge (a row), for the mouse; the palette has both */
class Plus extends WidgetType {
  what: 'Column' | 'Row';
  constructor(what: 'Column' | 'Row') {
    super();
    this.what = what;
  }
  toDOM(v: EditorView) {
    const b = document.createElement('button');
    b.className = `cm-tadd ${this.what === 'Row' ? 'row' : 'col'}`;
    b.type = 'button';
    b.tabIndex = -1;
    b.title = `Add ${this.what}`;
    b.setAttribute('aria-label', b.title);
    b.textContent = '+';
    b.onmousedown = (e) => e.preventDefault(); // the focus stays in the note
    b.onclick = () => {
      const s = v.state,
        t = tableAt(s, v.posAtDOM(b)),
        at = t && { row: 0, col: 0, ...cellAt(t, s.selection.main.head) };
      if (t && at && !s.readOnly) {
        const tr =
          this.what === 'Row'
            ? addRow(s, t, { row: t.rows.length - 1, col: at.col })
            : addColumn(s, t, { row: at.row, col: t.cols - 1 });
        if (tr) {
          v.dispatch(tr);
        }
        v.focus();
      }
    };
    return b;
  }
}
const HIDE = Decoration.replace({}),
  PLUS_COL = Decoration.widget({ widget: new Plus('Column'), side: 2 }),
  PLUS_ROW = Decoration.widget({ widget: new Plus('Row'), side: 2 }),
  WRITTEN = Decoration.mark({ class: 'cm-tw' }), // the dashes row, while it is typed by hand
  // always the same: another's attributes would make the table's element anew, and lose its sideways scroll
  TABLE = BlockWrapper.create({ tagName: 'div', attributes: { class: 'cm-table', role: 'table' } });

const PAD = 24, // a cell's padding and border (style.css .cm-td), and a little for what canvas rounds off
  MIN = 48,
  MOST = 400, // letters measured: more are past the note's width anyway
  KEEP = 80, // a column no wider is never narrowed: the long ones share what is left
  WORD = 200; // nor one below its longest word, up to this: a long address breaks
let pen: CanvasRenderingContext2D | null = null;
/** a cell's text as it reads with its marks hidden, near enough to size its column */
const shown = (t: string) =>
  t
    .replace(/\[\[(?:[^[\]|]*\|)?([^[\]|]*)\]\]/g, '$1')
    .replace(/\[([^[\]]*)\]\([^()\s]*\)/g, '$1')
    .replace(/\*\*|~~|`|\\(?=\|)/g, '');
const widths = new Map<string, [all: number, word: number]>();
/** a cell's width on one line, and its longest word's */
function widthOf(font: string, text: string, marks: boolean): [all: number, word: number] {
  const key = `${font}${marks}\n${text}`;
  let w = widths.get(key);
  if (!w) {
    pen ??= document.createElement('canvas').getContext('2d') as CanvasRenderingContext2D;
    pen.font = font;
    const words = marks ? text : shown(text),
      longest = words.split(/\s/).reduce((a, b) => (b.length > a.length ? b : a)),
      code = text.includes('`') ? 1.2 : 1;
    w = [pen.measureText(words).width * code, pen.measureText(longest).width * code];
    if (widths.size > 100_000) {
      widths.clear();
    }
    widths.set(key, w);
  }
  return w;
}
/** the columns as a grid's tracks: each as wide as its longest text asks, the long ones less when they don't all fit,
 * but no word is cut that a column can hold. From the text of every row, not the rows on screen, so a long table's
 * columns stand still as it scrolls */
function tracks(v: EditorView, t: Table, font: string): string {
  let min = 0;
  const cols = Array.from({ length: t.cols }, (_, col) => {
    let all = 0,
      word = 0;
    for (const r of t.rows) {
      const c = r.cells[col];
      if (c) {
        const text = v.state.sliceDoc(c.from, Math.min(c.to, c.from + MOST)).trim(),
          // the cell edited has room for its marks too
          w = widthOf(r === t.rows[0] ? `bold ${font}` : font, text, raw(v.state, c.from, c.to));
        all = Math.max(all, w[0]);
        word = Math.max(word, w[1]);
      }
    }
    const px = Math.max(MIN, Math.ceil(all) + PAD),
      low = Math.min(px, Math.max(KEEP, Math.min(WORD, Math.ceil(word) + PAD)));
    min += low;
    return `minmax(${low}px,${px}px)`;
  });
  return `grid-template-columns:${cols.join(' ')};min-width:${min}px;--sp:${widthOf(font, ' ', true)[0]}px;--d:${t.lists}`;
}

const fontOf = (v: EditorView) => {
  const st = getComputedStyle(v.contentDOM);
  return `${st.fontSize} ${st.fontFamily}`;
};

/** the cell element pos is drawn in */
function cellOf(v: EditorView, pos: number): HTMLElement | null {
  const { node } = v.domAtPos(pos, 1);
  return (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>('.cm-td') ?? null;
}
/** the caret's cell in view, in a table that scrolls sideways: CodeMirror scrolls the note alone */
const reveal = (v: EditorView) => ({
  key: reveal,
  read: () => {
    const cell = cellOf(v, v.state.selection.main.head),
      table = cell?.closest('.cm-table');
    if (!cell || !table) {
      return null;
    }
    const c = cell.getBoundingClientRect(),
      t = table.getBoundingClientRect(),
      left = c.left - t.left - 1;
    return { table, by: left < 0 ? left : Math.max(0, Math.min(left, c.right - t.right + 25)) };
  },
  write: (to: { table: Element; by: number } | null) => {
    if (to?.by) {
      to.table.scrollLeft += to.by;
    }
  },
});

const plugin = ViewPlugin.fromClass(
  class {
    tables: Table[] = []; // on screen
    marks = Decoration.none;
    rest = Decoration.none;
    wraps: RangeSet<BlockWrapper> = RangeSet.empty;
    font = ''; // none till the box is in the page
    constructor(v: EditorView) {
      this.read(v);
      this.draw(v);
    }
    update(u: ViewUpdate) {
      const fresh =
        u.docChanged ||
        u.viewportChanged ||
        syntaxTree(u.startState) !== syntaxTree(u.state) ||
        (u.geometryChanged && this.font !== fontOf(u.view));
      if (fresh) {
        this.read(u.view);
      }
      if (fresh || rawMoved(u)) {
        this.draw(u.view);
      }
      if (u.transactions.some((tr) => tr.scrollIntoView)) {
        u.view.requestMeasure(reveal(u.view));
      }
    }
    read(v: EditorView) {
      this.font = fontOf(v);
      const on = new Map(v.visibleRanges.flatMap((r) => tablesIn(v.state, r.from, r.to)).map((t) => [t.from, t]));
      this.tables = [...on.values()];
    }
    draw(v: EditorView) {
      const s = v.state,
        doc = s.doc,
        head = s.selection.main.head,
        marks: Range<Decoration>[] = [],
        rest: Range<Decoration>[] = [];
      for (const t of this.tables) {
        const style = tracks(v, t, this.font),
          on = !s.readOnly && t.from <= head && head <= t.to ? ' on' : '',
          cls = Array.from({ length: t.cols }, (_, k) => `cm-td ${alignOf(doc, t, k)}`.trim()),
          last = t.rows.length - 1,
          d = t.dashes,
          typed = !s.readOnly && s.selection.main.empty && d.line <= head && head <= d.to;
        rest.push(
          Decoration.line(
            typed ? { class: 'cm-tr' } : { class: 'cm-tdash', attributes: { 'aria-hidden': 'true' } },
          ).range(d.line),
        );
        (typed ? marks : rest).push((typed ? WRITTEN : HIDE).range(d.line, d.to));
        t.rows.forEach((r, i) => {
          if (!v.visibleRanges.some((x) => r.line <= x.to && r.to >= x.from)) {
            return;
          }
          rest.push(
            Decoration.line({ class: `cm-tr${i ? '' : ' cm-th'}${on}`, attributes: { style, role: 'row' } }).range(
              r.line,
            ),
          );
          this.row(s, r, i ? 'cell' : 'columnheader', cls, marks, rest);
          if (!s.readOnly && !i) {
            rest.push(PLUS_COL.range(r.to));
          }
          if (!s.readOnly && i === last && !typed) {
            rest.push(PLUS_ROW.range(r.to));
          }
        });
      }
      this.marks = Decoration.set(marks, true);
      this.rest = Decoration.set(rest, true);
      this.wraps = BlockWrapper.set(
        this.tables.map((t) => TABLE.range(t.from, t.to)),
        true,
      );
    }
    row(s: EditorState, r: Row, role: string, cls: string[], marks: Range<Decoration>[], rest: Range<Decoration>[]) {
      const head = s.selection.main.head;
      let at = r.line;
      const hide = (to: number) => {
        if (to > at) {
          rest.push(HIDE.range(at, to));
        }
      };
      r.cells.forEach((c, k) => {
        const x = textOf(s.doc, c);
        if (!s.readOnly && head > x.to && head <= c.to) {
          x.to = head; // a space just typed at its end
        }
        hide(x.from);
        // a mark holds a space of its cell's padding too, or with none in an empty cell its border, not seen: the caret
        // needs text there, and so does an IME, as Chrome drops an element whose whole text a composition replaces
        const bare = x.from === x.to,
          nil = bare && x.to === c.to;
        if (bare || x.to < c.to) {
          x.to++;
        }
        const pad = nil ? ' cm-tnil' : s.sliceDoc(x.to - 1, x.to) === ' ' ? ' pad' : '';
        marks.push(Decoration.mark({ class: cls[k] + pad, attributes: { role } }).range(x.from, x.to));
        if (!bare) {
          this.escapes(s, x, rest);
        }
        at = x.to;
      });
      hide(r.to);
      for (let k = r.cells.length; k < cls.length; k++) {
        rest.push(Decoration.widget({ widget: new Missing(role, k), side: 1 }).range(r.to));
      }
    }
    /** \| reads as | */
    escapes(s: EditorState, c: Cell, rest: Range<Decoration>[]) {
      const t = s.sliceDoc(c.from, c.to);
      for (let i = t.indexOf('\\'); i >= 0; i = t.indexOf('\\', i + 2)) {
        const at = c.from + i;
        if (t[i + 1] === '|' && !raw(s, at, at + 2)) {
          rest.push(HIDE.range(at, at + 1));
        }
      }
    }
  },
  {
    provide: (p) => [
      Prec.high(EditorView.decorations.of((v) => v.plugin(p)?.rest ?? Decoration.none)),
      EditorView.outerDecorations.of((v) => v.plugin(p)?.marks ?? Decoration.none),
      EditorView.blockWrappers.of((v) => v.plugin(p)?.wraps ?? RangeSet.empty),
    ],
  },
);

// ---------- the caret ----------

/** where pos stands in a cell or line. At its end, from the text before: what follows is a hidden border */
const rect = (v: EditorView, { from, to }: Cell, pos: number) => v.coordsAtPos(pos, pos === to && from < to ? -1 : 1);

/** the place in from..to nearest a point. The text runs left to right, line by line: halved, not read whole */
function near(v: EditorView, c: Cell, x: number, y: number): number {
  let lo = c.from,
    hi = c.to;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1,
      r = rect(v, c, mid);
    if (r && (r.bottom <= y || (r.top <= y && r.left <= x))) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  if (lo < c.to && (rect(v, c, lo)?.bottom ?? y + 1) <= y) {
    lo++; // the point is left of its line, set in from the edge: where that line starts
  }
  const a = rect(v, c, lo),
    b = lo < c.to ? v.coordsAtPos(lo + 1, -1) : null,
    right = a && b && b.top <= y && b.bottom > y && Math.abs(b.left - x) < Math.abs(a.left - x),
    text = v.state.sliceDoc(c.from, c.to),
    off = lo - c.from + (right ? 1 : 0),
    before = off > 0 ? findClusterBreak(text, off, false) : 0;
  return c.from + (off > 0 && findClusterBreak(text, before) > off ? before : off); // never inside an emoji
}

/** the place under the mouse in a table's cell, its empty part too; null: not over one. missing: a cell its row lacks */
function under(v: EditorView, e: MouseEvent): { pos: number; missing?: [Table, At] } | null {
  const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('.cm-td');
  if (!el || !v.contentDOM.contains(el)) {
    return null;
  }
  const pos = v.posAtDOM(el),
    t = tableAt(v.state, pos),
    at = t && cellAt(t, pos);
  if (t && el.dataset.col) {
    const row = t.rows.findIndex((r) => r.line <= pos && pos <= r.to);
    return { pos: settle(v.state, pos, 0), missing: [t, { row, col: Number(el.dataset.col) }] };
  }
  return t && at ? { pos: near(v, textOf(v.state.doc, t.rows[at.row].cells[at.col]), e.clientX, e.clientY) } : null;
}
/** where a click lands: in the cell it is over, in a table */
export const clickPos = (v: EditorView, e: MouseEvent): number | null => under(v, e)?.pos ?? v.posAtCoords(e);

const mouse = [
  EditorView.domEventHandlers({
    mousedown: (e, v) => {
      const m = e.button || e.shiftKey || v.state.readOnly ? undefined : under(v, e)?.missing;
      if (!m) {
        return false;
      }
      e.preventDefault();
      v.focus();
      v.dispatch(goTo(v.state, ...m));
      return true;
    },
  }),
  EditorView.mouseSelectionStyle.of((v, e) => {
    const at = e.button ? null : under(v, e);
    if (!at) {
      return null;
    }
    if (e.detail > 1) {
      // two clicks: the word; three: the cell's text, not the row with its borders
      const t = tableAt(v.state, at.pos),
        c = t && cellAt(t, at.pos),
        r = e.detail > 2 && c ? textOf(v.state.doc, t.rows[c.row].cells[c.col]) : v.state.wordAt(at.pos);
      return { get: () => EditorSelection.single(r?.from ?? at.pos, r?.to), update: () => false };
    }
    let from = at.pos;
    return {
      get: (ev, extend) =>
        EditorSelection.single(
          extend ? v.state.selection.main.anchor : from,
          clickPos(v, ev) ?? v.posAtCoords(ev, false),
        ),
      update: (u) => {
        from = u.changes.mapPos(from);
        return false;
      },
    };
  }),
];

/** the table and cell the caret is in (row -1: on its dashes row, typed by hand) */
function here(s: EditorState): [Table, At] | null {
  const head = s.selection.main.head,
    t = s.readOnly ? null : tableAt(s, head);
  return t && [t, cellAt(t, head) ?? { row: -1, col: 0 }];
}
/** the table and cell a command acts on */
export const cellHere = (s: EditorState): [Table, At] | null => {
  const h = here(s);
  return h && h[1].row >= 0 ? h : null;
};

// ↑ ↓: through a cell's lines, then the cell above or below; out of the table at its edges, a line made there when the
// note has none
const vertical =
  (d: 1 | -1, extend: boolean): Command =>
  (v) => {
    const s = v.state,
      r = s.selection.main,
      h = here(s),
      cell = h?.[0].rows[h[1].row]?.cells[h[1].col],
      own = cell ? textOf(s.doc, cell) : s.doc.lineAt(r.head),
      c = rect(v, own, r.head);
    if (s.readOnly || !c || (!extend && !r.empty)) {
      return false;
    }
    const left = v.contentDOM.getBoundingClientRect().left,
      x = r.goalColumn === undefined ? c.left : left + r.goalColumn;
    const go = (pos: number, add?: string) => {
      v.dispatch({
        ...(add && { changes: { from: d > 0 ? s.doc.length : 0, insert: add } }),
        selection: add ? EditorSelection.single(pos) : select(s, extend ? r.anchor : pos, pos, x - left),
        scrollIntoView: true,
        userEvent: 'select',
        filter: false,
      });
      return true;
    };
    // into a cell or a line at its first line (↓) or its last
    const into = (p: Cell) => {
      const e = rect(v, p, d > 0 ? p.from : p.to);
      return go(e ? near(v, p, x, (e.top + e.bottom) / 2) : d > 0 ? p.from : p.to);
    };
    const edge = rect(v, own, d > 0 ? own.to : own.from),
      half = (c.bottom - c.top) / 2;
    if (edge && (d > 0 ? edge.top >= c.bottom - 2 : edge.bottom <= c.top + 2)) {
      return !!h && go(near(v, own, x, d > 0 ? c.bottom + half : c.top - half)); // another line of the same text
    }
    if (!h) {
      const n = s.doc.lineAt(r.head).number + d,
        t = n > 0 && n <= s.doc.lines ? tableAt(s, s.doc.line(n).from) : null,
        cells = (d > 0 ? t?.rows[0] : t?.rows.at(-1))?.cells.map((p) => textOf(s.doc, p));
      // the cell the caret is over
      return (
        !!cells?.length &&
        into(cells.findLast((p) => (cellOf(v, p.from)?.getBoundingClientRect().left ?? 0) <= x) ?? cells[0])
      );
    }
    const [t, at] = h,
      next = t.rows[at.row < 0 ? (d > 0 ? 1 : 0) : at.row + d]?.cells;
    if (next?.length) {
      return into(textOf(s.doc, next[Math.min(at.col, next.length - 1)]));
    }
    if (d > 0 ? t.to < s.doc.length : t.from > 0) {
      return into(s.doc.lineAt(d > 0 ? t.to + 1 : t.from - 1));
    }
    return extend || go(d > 0 ? s.doc.length + 2 : 0, '\n\n'); // a blank line between, so text there is no row
  };
/** Home, End: of the line in the cell */
const edge =
  (d: 1 | -1, extend: boolean): Command =>
  (v) => {
    const s = v.state,
      r = s.selection.main,
      h = here(s),
      cell = h?.[0].rows[h[1].row]?.cells[h[1].col],
      own = cell && textOf(s.doc, cell),
      c = own && rect(v, own, r.head);
    if (!c) {
      return false;
    }
    const pos = near(v, own, d * 1e6, (c.top + c.bottom) / 2);
    v.dispatch({
      selection: select(s, extend ? r.anchor : pos, pos),
      scrollIntoView: true,
      userEvent: 'select',
    });
    return true;
  };

const onward =
  (d: 1 | -1): Command =>
  (v) => {
    const h = here(v.state);
    if (!h) {
      return false;
    }
    const tr = step(v.state, h[0], h[1].row < 0 ? { row: 0, col: d > 0 ? h[0].cols - 1 : 1 } : h[1], d);
    if (tr) {
      v.dispatch(tr);
    }
    return true;
  };
const down: Command = (v) => {
  const h = here(v.state);
  if (!h) {
    return false;
  }
  v.dispatch(enter(v.state, h[0], h[1].row < 0 ? { row: 0, col: 0 } : h[1]));
  return true;
};

const keys = keymap.of([
  { key: 'Tab', run: onward(1), shift: onward(-1) },
  { key: 'Enter', run: down, shift: down },
  { key: 'ArrowDown', run: vertical(1, false), shift: vertical(1, true) },
  { key: 'ArrowUp', run: vertical(-1, false), shift: vertical(-1, true) },
  { key: 'Home', run: edge(-1, false), shift: edge(-1, true) },
  { key: 'End', run: edge(1, false), shift: edge(1, true) },
]);

// ---------- text that comes in, and the caret kept in the cells ----------

const kept = EditorState.transactionFilter.of((tr) => {
  const s = tr.startState;
  if (tr.annotation(outside)) {
    return tr;
  }
  if (tr.docChanged) {
    return guard(tr) ?? tr; // reading too: a picture added then goes in a cell as well
  }
  if (s.readOnly) {
    return tr;
  }
  const sel = tr.selection?.main,
    was = s.selection.main;
  if (!sel || (sel.head === was.head && sel.anchor === was.anchor)) {
    return tr;
  }
  const t = tableAt(s, sel.head);
  if (!t || (sel.from <= t.from && sel.to >= t.to)) {
    return tr; // the whole table selected, its borders too: a delete takes it
  }
  const dir = tr.isUserEvent('select.pointer') ? 0 : Math.sign(sel.head - was.head),
    typed = t.dashes.line <= sel.head && sel.head <= t.dashes.to && was.head === sel.head,
    head = typed ? sel.head : settle(s, sel.head, dir),
    anchor = sel.empty ? head : sel.anchor === was.anchor ? sel.anchor : settle(s, sel.anchor, 0);
  return head === sel.head && anchor === sel.anchor
    ? tr
    : [tr, { selection: select(s, anchor, head), sequential: true }];
});

// what guard would put beside the first letter is there before an IME composes it (the padding of ||, the blank line
// under a table): a change next to what it composes ends it
const compose = EditorView.domEventHandlers({
  compositionstart: (_, v) => {
    const { from, to } = v.state.selection.main,
      t = tableAt(v.state, from),
      r = t && cellAt(t, from),
      one = t && r && to <= t.rows[r.row].cells[r.col].to;
    if (from < to && !one && tablesIn(v.state, from, to).length) {
      v.dispatch({ changes: { from, to }, userEvent: 'delete.selection' }); // over borders: the cells emptied first
    }
    const s = v.state,
      head = s.selection.main.head,
      h = cellHere(s),
      c = h?.[0].rows[h[1].row].cells[h[1].col],
      l = s.doc.lineAt(head),
      insert = c ? (c.from === c.to ? '  ' : '') : !s.readOnly && above(s, l) ? `\n${l.text}` : '';
    if (insert) {
      v.dispatch({
        changes: { from: head, insert },
        selection: { anchor: head + (c ? 1 : insert.length) },
        userEvent: 'input.type.compose',
        filter: false,
      });
    }
    return false;
  },
});

const clipboard = [
  EditorView.domEventHandlers({
    paste: (e, v) => {
      const d = e.clipboardData,
        { from, to } = v.state.selection.main,
        t = tableAt(v.state, from),
        at = t && to <= t.to && cellAt(t, from), // over several cells: from the first. Out of the table: as text
        h = at ? ([t, at] as const) : null,
        cells = d && h && cellsIn(v.state, d.getData('text/plain'), d.getData('text/html')),
        tr = cells && fill(v.state, ...h, cells);
      if (!tr) {
        return false;
      }
      e.preventDefault();
      v.dispatch(tr);
      return true;
    },
  }),
  EditorView.clipboardOutputFilter.of((text, s) => copied(s) ?? text),
];

export const liveTables: Extension = [plugin, mouse, Prec.high(keys), kept, compose, clipboard];
