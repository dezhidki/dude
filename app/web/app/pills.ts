// The To, Cc and Bcc rows: a one-line writing box (editor.ts) whose text is the list as it goes out. Each entry the
// caret isn't in shows as a pill; the one it is in shows as its text, to edit as it is. The commas between entries
// are hidden, and the caret steps over them.
import {
  cursorDocStart,
  history,
  historyKeymap,
  selectDocEnd,
  selectDocStart,
  standardKeymap,
} from '@codemirror/commands';
import {
  EditorSelection,
  EditorState,
  type Extension,
  Prec,
  type Range,
  StateEffect,
  StateField,
} from '@codemirror/state';
import {
  type Command,
  Decoration,
  type DecorationSet,
  EditorView,
  keymap,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from '@codemirror/view';
import { entries, isAddr, toPerson } from '../reply.ts';
import { addrBeside, nameOf, shown } from './core.ts';

const setSpot = StateEffect.define<boolean>();
// The caret at the end is the typing spot, after the last pill, though no comma follows it: set as the row loses the
// caret (which goes to the end), by a click past the last pill, Enter, End or Right; any other move or edit clears it
const spot = StateField.define<boolean>({
  create: () => true,
  update: (v, tr) => {
    for (const e of tr.effects) {
      if (e.is(setSpot)) {
        return e.value;
      }
    }
    if (tr.selection && tr.isUserEvent('select.pointer')) {
      return tr.newSelection.main.head === tr.newDoc.length;
    }
    return tr.docChanged || tr.selection ? false : v;
  },
});

/** the last entry is a pill though the caret is just after it: at the typing spot */
function atSpot(s: EditorState) {
  const doc = s.doc.toString(),
    last = entries(doc).at(-1),
    sel = s.selection.main;
  return (
    s.field(spot) &&
    sel.empty &&
    sel.head === doc.length &&
    last?.end === doc.length &&
    isAddr(doc.slice(last.from, last.to))
  );
}

/** an entry as a pill: its name (or address), and for a screen reader "name, address"; a name that looks like an
 * address shows the real one beside it, muted, as the read view's header does; a click opens it */
class Pill extends WidgetType {
  text: string;
  constructor(text: string) {
    super();
    this.text = text;
  }
  override eq(o: Pill) {
    return o.text === this.text; // where it is isn't asked: a pill moved by an edit before it is kept as it is
  }
  toDOM(v: EditorView) {
    const p = toPerson(this.text),
      ok = isAddr(this.text),
      beside = ok && /[@＠﹫]/.test(p.name) && addrBeside(p), // ponytail: these @ only, not every lookalike
      el = document.createElement('span'),
      sr = document.createElement('span');
    el.className = ok ? 'cm-pill' : 'cm-pill bad';
    el.textContent = nameOf(p);
    if (!ok) {
      const m = document.createElement('span'); // seen, not heard: the screen reader's words say it
      m.className = 'mark';
      m.setAttribute('aria-hidden', 'true');
      m.textContent = '!';
      el.prepend(m);
    }
    if (beside) {
      const a = document.createElement('span');
      a.className = 'addr';
      a.textContent = shown(p.address);
      el.append(' ', a);
    }
    sr.className = 'sr';
    sr.textContent = !ok ? ', not an address.' : p.name && !beside ? `, ${shown(p.address)}` : '';
    el.append(sr);
    el.title = !ok ? 'not an address.' : p.name ? `${nameOf(p)} <${shown(p.address)}>` : shown(p.address);
    el.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const at = v.posAtDOM(el); // the pill's start, its entry's
      go(v, entries(v.state.doc.toString()).find((x) => x.from === at)?.end ?? at, false);
      v.focus();
    });
    return el;
  }
  override ignoreEvent() {
    return true;
  }
}

/** the commas and spaces between entries: a little room, the same beside a pill or an open entry, and a comma for a
 * screen reader */
class Gap extends WidgetType {
  toDOM() {
    const el = document.createElement('span'),
      sr = el.appendChild(document.createElement('span'));
    el.className = 'cm-gap';
    sr.className = 'sr';
    sr.textContent = ', ';
    return el;
  }
  override eq() {
    return true;
  }
}
const gap = Decoration.replace({ widget: new Gap() });
// every entry but the one with the caret is a pill; the gaps between entries are atomic
function look(v: EditorView) {
  const s = v.state,
    doc = s.doc.toString(),
    list = entries(doc),
    head = s.selection.main.head,
    shut = atSpot(s),
    mine = v.root.activeElement === v.contentDOM, // the caret's row, as :focus-within reads it (no system focus needed)
    deco: Range<Decoration>[] = [],
    gaps: Range<Decoration>[] = [];
  let at = 0;
  list.forEach((e, i) => {
    if (e.from > at) {
      gaps.push(gap.range(at, e.from));
    }
    if (!mine || head < e.from || head > e.end || (shut && i === list.length - 1)) {
      deco.push(Decoration.replace({ widget: new Pill(doc.slice(e.from, e.to)) }).range(e.from, e.end));
    }
    at = e.end;
  });
  if (doc.length > at) {
    gaps.push(gap.range(at, doc.length));
  }
  return { deco: Decoration.set([...deco, ...gaps], true), gaps: Decoration.set(gaps) };
}
const looks = ViewPlugin.fromClass(
  class {
    deco: DecorationSet;
    gaps: DecorationSet;
    constructor(v: EditorView) {
      ({ deco: this.deco, gaps: this.gaps } = look(v));
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.selectionSet || u.focusChanged || u.startState.field(spot) !== u.state.field(spot)) {
        ({ deco: this.deco, gaps: this.gaps } = look(u.view));
      }
    }
  },
  {
    decorations: (p) => p.deco,
    provide: (p) => EditorView.atomicRanges.of((v) => v.plugin(p)?.gaps ?? Decoration.none),
  },
);

const go = (v: EditorView, anchor: number, on: boolean) => {
  v.dispatch({ selection: { anchor }, effects: setSpot.of(on) });
  return true;
};
const under = (s: EditorState) => {
  const h = s.selection.main.head,
    list = entries(s.doc.toString());
  return { h, list, i: list.findIndex((e) => h >= e.from && h <= e.end) };
};
// Backspace at the typing spot or just after a comma opens the entry before, the caret at its end; Delete just before
// a comma opens the one after. Neither joins two entries
const back: Command = (v) => {
  if (!v.state.selection.main.empty) {
    return false;
  }
  if (atSpot(v.state)) {
    return go(v, v.state.doc.length, false);
  }
  const { h, list } = under(v.state),
    i = list.findIndex((e) => e.from >= h),
    prev = list[(i < 0 ? list.length : i) - 1],
    afterGap = i < 0 ? h === v.state.doc.length : list[i]?.from === h; // at the next entry's start, or the end
  return !!prev && afterGap && prev.end < h && go(v, prev.end, false);
};
const forward: Command = (v) => {
  const { h, list, i } = under(v.state),
    next = list[i + 1];
  return v.state.selection.main.empty && i >= 0 && list[i]?.end === h && !!next && go(v, next.from, false);
};
// Ctrl+Backspace in an open entry, or at the typing spot after the last: the whole entry goes, with its comma
const drop: Command = (v) => {
  const { h, list, i } = under(v.state),
    at = i < 0 && h === v.state.doc.length ? list.length - 1 : i,
    e = list[at];
  if (!e || !v.state.selection.main.empty) {
    return false;
  }
  const to = list[at + 1]?.from ?? v.state.doc.length;
  v.dispatch({ changes: { from: e.from, to }, selection: { anchor: e.from }, userEvent: 'delete' });
  return true;
};
// Enter after an address, End, and Right at the end: to the typing spot
const done: Command = (v) => {
  const { list, i } = under(v.state),
    e = list[i];
  return !e || isAddr(v.state.sliceDoc(e.from, e.to)) ? go(v, v.state.doc.length, true) : true; // never a new line
};
const toEnd: Command = (v) => go(v, v.state.doc.length, true);
// Home and End (and Shift with them) go to the row's ends: its one line's, though it wraps, and not measured (past the
// last pill, CodeMirror's line end stops before it)
const KEYS = [
  { key: 'Enter', run: done },
  { key: 'End', run: toEnd, shift: selectDocEnd },
  { mac: 'Cmd-ArrowRight', run: toEnd, shift: selectDocEnd },
  { key: 'Home', run: cursorDocStart, shift: selectDocStart },
  { mac: 'Cmd-ArrowLeft', run: cursorDocStart, shift: selectDocStart },
  {
    key: 'ArrowRight',
    run: (v: EditorView) => v.state.selection.main.head === v.state.doc.length && go(v, v.state.doc.length, true),
  },
  { key: 'ArrowLeft', run: (v: EditorView) => atSpot(v.state) && go(v, v.state.doc.length, false) },
  { key: 'Backspace', run: back },
  { key: 'Delete', run: forward },
  { key: 'Mod-Backspace', run: drop },
];

/** a row's box. held: the keys the app takes first (the suggestions' ↑ ↓ Enter Tab Esc) */
export function pills(held: (e: KeyboardEvent, v: EditorView) => boolean): Extension {
  let owed = -1; // where an IME's text began at the typing spot, its comma not in yet
  return [
    Prec.highest(EditorView.domEventHandlers({ keydown: held })),
    EditorView.domEventHandlers({
      // a click right of a line's last pill, on any line of a row that wraps, or under the last line: CodeMirror would
      // put the caret before that pill, so here it goes to the typing spot (Shift: the selection runs to the end)
      mousedown: (e, v) => {
        // the clicked line's end, x only: after a gap widget its top and bottom are one point
        const len = v.state.doc.length,
          at = v.posAtCoords({ x: e.clientX, y: e.clientY }, false),
          end = v.coordsAtPos(v.moveToLineBoundary(EditorSelection.cursor(at), true).head, -1),
          bottom = v.lineBlockAt(len).bottom + v.documentTop; // the row's last visual line ends here
        if (e.button !== 0 || !end || (e.clientY <= bottom && e.clientX <= end.right)) {
          return false;
        }
        e.preventDefault();
        const anchor = e.shiftKey ? v.state.selection.main.anchor : len;
        v.dispatch({ selection: { anchor, head: len }, effects: setSpot.of(anchor === len) });
        v.focus();
        return true;
      },
      // an IME at the typing spot: the comma goes in before its text once it's done, never while it composes (a change
      // by its text then breaks it: its first letter stayed behind). A timeout: after CodeMirror's last flush, a microtask
      compositionstart: (_, v) => {
        owed = atSpot(v.state) ? v.state.doc.length : -1;
        return false;
      },
      compositionend: (_, v) => {
        const at = owed;
        owed = -1;
        if (at >= 0) {
          setTimeout(() => {
            const len = v.state.doc.length;
            if (len > at && !/^[\s,;]/.test(v.state.sliceDoc(at, at + 1))) {
              v.dispatch({ changes: { from: at, insert: ', ' }, userEvent: 'input' });
            } else if (at === len && v.state.selection.main.head === len) {
              go(v, len, true); // given up: still at the typing spot
            }
          });
        }
        return false;
      },
      focusout: (_, v) => {
        if (v.dom.isConnected) {
          go(v, v.state.doc.length, true); // all pills; back by Tab, the caret is at the typing spot
        }
        return false;
      },
    }),
    history(),
    keymap.of([...KEYS, ...historyKeymap, ...standardKeymap]), // KEYS' Enter never makes a new line
    spot,
    looks,
    EditorView.lineWrapping,
    EditorView.contentAttributes.of({ 'aria-multiline': 'false' }),
    // one line: a pasted list's line breaks become commas; typing at the typing spot starts a new entry
    EditorState.transactionFilter.of((tr) => {
      if (!tr.docChanged) {
        return tr;
      }
      const len = tr.startState.doc.length,
        nl = [];
      for (let n = 2; n <= tr.newDoc.lines; n++) {
        const from = tr.newDoc.line(n).from;
        nl.push({ from: from - 1, to: from, insert: ', ' });
      }
      let typed = false;
      if (tr.isUserEvent('input') && !tr.isUserEvent('input.type.compose') && atSpot(tr.startState)) {
        tr.changes.iterChanges((f, t, _f, _t, ins) => {
          typed ||= f === len && t === len && !/^[\s,;]/.test(ins.toString());
        });
      }
      const more = [...(typed ? [{ from: len, insert: ', ' }] : []), ...nl];
      return more.length ? [tr, { changes: more, sequential: true }] : tr;
    }),
  ];
}
