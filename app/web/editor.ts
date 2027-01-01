// The writing box: a CodeMirror view showing markdown source, marks kept and dimmed. Framework-free:
// composer.tsx's editor() mounts it in Solid; notes can mount it too. dude's data-* attributes sit on the
// content element, so the app's key handler and lookups find it as they found the textarea.
import {
  deleteCharBackwardStrict,
  history,
  historyKeymap,
  indentLess,
  indentMore,
  insertNewline,
  isolateHistory,
  redo,
  standardKeymap,
  undo,
} from '@codemirror/commands';
import {
  deleteMarkupBackward,
  insertNewlineContinueMarkupCommand,
  markdown,
  markdownLanguage,
} from '@codemirror/lang-markdown';
import { indentUnit, LanguageSupport, StreamLanguage, syntaxTree } from '@codemirror/language';
import {
  Annotation,
  ChangeSet,
  type ChangeSpec,
  EditorSelection,
  EditorState,
  type Extension,
  Facet,
  type Range,
  RangeSetBuilder,
  type StateCommand,
  StateEffect,
  type Text,
} from '@codemirror/state';
import {
  type Command,
  Decoration,
  type DecorationSet,
  EditorView,
  keymap,
  placeholder,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view';
import type { SyntaxNode } from '@lezer/common';
import { linkable, marks } from './looks.ts';
import type { Marks } from './looks-worker.ts';

interface EdOpts {
  doc: string;
  attrs: Record<string, string>; // on the content element, e.g. { 'data-c': 'text', 'aria-label': 'Message' }
  placeholder?: string;
  onChange: (text: string) => void; // user edits only, never for setText/reset
  extensions?: Extension; // in place of setup: another kind of box (pills.ts's address rows)
  end?: boolean; // a fresh state's caret at its end, not its start
}
export interface Ed {
  view: EditorView;
  text(): string;
  setText(t: string): void; // an outside change: the minimal diff(), undoable, no onChange
  reset(t: string): void; // a new EditorState: fresh undo history, caret at 0 (with end: at its end)
  focus(pos?: number): void; // focus, optionally put the caret at pos and scroll it into view
  caret(): number; // the main selection's head
  destroy(): void;
}

// What changed from a to b: the common prefix and suffix trimmed (the suffix never overlaps the prefix).
export function diff(a: string, b: string) {
  const n = Math.min(a.length, b.length);
  let s = 0,
    e = 0;
  while (s < n && a[s] === b[s]) {
    s++;
  }
  while (e < n - s && a[a.length - 1 - e] === b[b.length - 1 - e]) {
    e++;
  }
  return { from: s, to: a.length - e, insert: b.slice(s, b.length - e) };
}

// CR and CRLF from outside become \n, as CodeMirror reads them.
export const nl = (t: string) => t.replace(/\r\n?/g, '\n');
// A line looks quoted only if it starts with > (a lazy-continuation line under one is sent unquoted).
export const isQuoteLine = (t: string) => /^\s{0,3}>/.test(t);

export const outside = Annotation.define<boolean>(); // setText's changes: not the user's, so no onChange

// The marks and code colours come from the looks worker (looks-worker.ts), for the text as it was when the box asked;
// till the answer comes, the last ones, moved with the edits. With no answer in 1 s the box shows plain till its next
// edit. Only the marks on screen are drawn, at most PER_LINE a line: a long line is on screen whole, and 32 KB of ]*
// holds 7,490 marks, which took 60-170 ms a frame to draw.
export const PER_LINE = 1000;
export const looks = StateEffect.define<Marks | null>(); // the worker's answer
/** a box that draws its marks as what they mean (livemarks.ts) asks the worker for that too */
export const wantsLive = Facet.define<boolean, boolean>({ combine: (v) => v.includes(true) });
const markOf = new Map<string, Decoration>();
/** the mark of a look's class, one for each */
export const lookOf = (cls: string) => {
  const d = markOf.get(cls) ?? Decoration.mark({ class: cls });
  markOf.set(cls, d);
  return d;
};
function decorate(m: Marks): DecorationSet {
  const b = new RangeSetBuilder<Decoration>();
  for (let i = 0; i < m.toks.length; i += 3) {
    b.add(m.toks[i] as number, m.toks[i + 1] as number, lookOf(m.cls[m.toks[i + 2] as number] as string));
  }
  return b.finish();
}
function onScreen(v: EditorView, all: DecorationSet): DecorationSet {
  const b = new RangeSetBuilder<Decoration>();
  for (const { from, to } of v.visibleRanges) {
    for (let p = from; p <= to; ) {
      const l = v.state.doc.lineAt(p),
        lo = Math.max(l.from, from),
        hi = Math.min(l.to, to);
      let n = 0;
      all.between(lo, hi, (f, t, d) => {
        if (Math.min(t, hi) > Math.max(f, lo)) {
          b.add(Math.max(f, lo), Math.min(t, hi), d);
        }
        n++;
        return n < PER_LINE ? undefined : false; // past PER_LINE, the rest of the line is plain
      });
      p = l.to + 1;
    }
  }
  return b.finish();
}
const workerLooks = ViewPlugin.fromClass(
  class {
    view: EditorView;
    all = Decoration.none;
    decorations = Decoration.none;
    asked = false; // the worker has this box's text
    again = false; // and the text changed since: ask again when it answers
    gone = false;
    dead = Infinity; // the length of a long text the worker gave up on: each such job takes its second, so the box stays
    // as it is, not asked again, until it is shorter. A short one's was a slow moment (it waited behind another): asked
    // again at the next key
    constructor(v: EditorView) {
      this.view = v;
      this.ask();
    }
    update(u: ViewUpdate) {
      let got = false;
      for (const tr of u.transactions) {
        for (const e of tr.effects) {
          if (e.is(looks)) {
            this.all = e.value ? decorate(e.value) : Decoration.none;
            got = true;
          }
        }
      }
      if (u.docChanged) {
        this.all = this.all.map(u.changes);
        this.ask();
      }
      if (got || u.docChanged || u.viewportChanged) {
        this.decorations = onScreen(u.view, this.all);
      }
    }
    ask() {
      if (this.view.state.doc.length >= this.dead) {
        return;
      }
      if (this.asked) {
        this.again = true;
        return;
      }
      this.asked = true;
      const doc = this.view.state.doc;
      void marks(doc.toString(), this.view.state.facet(wantsLive)).then((m) => {
        this.asked = false;
        this.dead = m || doc.length < 5000 ? Infinity : doc.length;
        if (this.gone) {
          return;
        }
        if (this.again && this.view.state.doc.length < this.dead) {
          this.again = false;
          this.ask();
        } else if (!m || this.view.state.doc === doc) {
          this.again = false; // given up on: the last marks go, as no answer will put them right
          this.view.dispatch({ effects: looks.of(m) });
        }
      });
    }
    destroy() {
      this.gone = true;
    }
  },
  { decorations: (p) => p.decorations },
);

// A URL pasted over a selection makes a link wherever @codemirror/lang-markdown's pasteURLAsLink would: the looks worker
// reads the full parse. The box pastes it at once, so a send right after has it; the worker's answer then turns it into
// a link if nothing changed meanwhile, as one step for Z with the paste.
const pasteLink = EditorView.domEventHandlers({
  paste(e, v) {
    const sel = v.state.selection.main,
      doc = v.state.doc,
      text = e.clipboardData?.getData('text/plain') ?? '';
    if (sel.empty || !/^(https?:\/\/|mailto:|xmpp:|www\.)/.test(text)) {
      return false;
    }
    let pasted: Text | undefined;
    queueMicrotask(() => {
      pasted = v.state.doc; // after the box's own paste, which runs once this returns
    });
    void linkable(doc.toString(), sel.from, sel.to).then((ok) => {
      if (!ok || !v.dom.isConnected || !pasted || pasted === doc || v.state.doc !== pasted || !undo(v)) {
        return;
      }
      if (!v.state.doc.eq(doc)) {
        redo(v); // that step was not the paste (a script's edit in its task): put it back, and no link
        return;
      }
      const url = text.startsWith('www.') ? `https://${text}` : text;
      v.dispatch({
        changes: [
          { from: sel.from, insert: '[' },
          { from: sel.to, insert: `](${url})` },
        ],
        userEvent: 'input.paste',
        scrollIntoView: true,
      });
    });
    return false;
  },
});

// Whole-line looks: a quote's bar, a code block's background.
const LINE: Record<string, Decoration> = {
  Blockquote: Decoration.line({ class: 'cm-q' }),
  FencedCode: Decoration.line({ class: 'cm-code' }),
};
function lineDeco(v: EditorView): DecorationSet {
  const out: Range<Decoration>[] = [];
  for (const { from, to } of v.visibleRanges) {
    syntaxTree(v.state).iterate({
      from,
      to,
      enter: (n) => {
        const d = LINE[n.name];
        for (let p = Math.max(n.from, from); d && p <= Math.min(n.to, to); ) {
          const l = v.state.doc.lineAt(p);
          if (n.name !== 'Blockquote' || isQuoteLine(l.text)) {
            out.push(d.range(l.from));
          }
          p = l.to + 1;
        }
      },
    });
  }
  return Decoration.set(out, true); // sorted: a code block inside a quote is entered after the quote's lines
}
const lines = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(v: EditorView) {
      this.decorations = lineDeco(v);
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.viewportChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) {
        this.decorations = lineDeco(u.view);
      }
    }
  },
  { decorations: (p) => p.decorations },
);

const eds = new WeakMap<Element, Ed>();

const LIST = /^\s*([-*+]|\d+[.)])\s/; // a list item's line
// the quote, list and task marks a line starts with: the format keys wrap only what comes after (as wrap.ts keeps them)
const LEAD = /^(?:\s*>\s?)*\s*(?:(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)?/;
// True when a line under any selection is a list item or inside a fenced code block: the lines Tab indents.
// Quoted lines are not: an indent would break the quote.
function listOrCode(state: EditorState): boolean {
  const tree = syntaxTree(state);
  return state.selection.ranges.some((r) => {
    for (let n = state.doc.lineAt(r.from).number; n <= state.doc.lineAt(r.to).number; n++) {
      const l = state.doc.line(n);
      if (isQuoteLine(l.text)) {
        continue;
      }
      if (LIST.test(l.text)) {
        return true;
      }
      for (let t = tree.resolveInner(l.from, 1) as SyntaxNode | null; t; t = t.parent) {
        if (t.name === 'FencedCode') {
          return true;
        }
      }
    }
    return false;
  });
}
// an empty item ends the list, even the second one (the default makes a two-item list loose)
const continueMarkup = insertNewlineContinueMarkupCommand({ nonTightLists: false });
// Enter continues only list and quote lines (a lazy line under a quote is not quoted), and on a line
// of only quote marks it takes one > off, as an empty item ends a list.
const continueList: StateCommand = ({ state, dispatch }) => {
  const r = state.selection.main;
  const line = state.doc.lineAt(r.head);
  const empty = /^(\s*(?:>\s?)*)>\s?$/.exec(line.text);
  if (empty && r.empty) {
    const at = line.from + empty[1].length;
    dispatch(state.update({ changes: { from: at, to: line.to }, selection: { anchor: at }, userEvent: 'delete' }));
    return true;
  }
  return (LIST.test(line.text) || isQuoteLine(line.text)) && continueMarkup({ state, dispatch });
};
const tab =
  (run: Command): Command =>
  (v) =>
    listOrCode(v.state) && run(v);

// Wrap the selection in a mark, or unwrap it when it already is: **, * (a run of 1 or 3) or ` (a run of 1).
// Each non-empty line of a range toggles, inside its quote, list and task marks; all unwrap only when every
// one is wrapped. With nothing selected: a pair to type in, or a second press closes it.
const toggleMark =
  (mark: string): StateCommand =>
  ({ state, dispatch }) => {
    const c = mark[0];
    const n = mark.length;
    const text = state.doc.toString();
    const count = (p: number, step: number) => {
      let k = 0;
      while (text[p + step * k - (step < 0 ? 1 : 0)] === c) {
        k++;
      }
      return k;
    };
    const runs = (from: number, to: number) => {
      const out = Math.min(count(from, -1), count(to, 1));
      return out || Math.min(count(from, 1), count(to, -1), (to - from) >> 1);
    };
    const wrapped = (k: number) => (c === '`' ? k === 1 : k === 3 || k === n);
    const tr = state.changeByRange((r) => {
      if (r.empty) {
        const p = r.head;
        if (wrapped(count(p, -1)) && wrapped(count(p, 1))) {
          return { changes: { from: p - n, to: p + n }, range: EditorSelection.cursor(p - n) }; // an empty pair: dropped
        }
        if (wrapped(count(p, 1)) && /\S/.test(text[p - 1] ?? '')) {
          return { range: EditorSelection.cursor(p + count(p, 1)) }; // closing marks: step past them
        }
        return { changes: { from: p, insert: mark + mark }, range: EditorSelection.cursor(p + n) };
      }
      const segs: [number, number][] = [];
      for (let l = state.doc.lineAt(r.from).number; l <= state.doc.lineAt(r.to).number; l++) {
        const line = state.doc.line(l);
        const lead = (LEAD.exec(line.text) as RegExpExecArray)[0].length;
        let parts = [[line.from + lead, line.to]];
        syntaxTree(state).iterate({
          from: line.from,
          to: line.to,
          enter: (x) => {
            if (x.name === 'Table') {
              parts = []; // its cells, each on its own; its dashes none
            } else if (x.name === 'TableCell') {
              parts.push([x.from, x.to]);
            }
          },
        });
        for (const [a, b] of parts) {
          let [f, t] = [Math.max(r.from, a), Math.min(r.to, b)];
          while (f < t && /\s/.test(text[f])) {
            f++;
          }
          while (f < t && /\s/.test(text[t - 1])) {
            t--;
          }
          if (f < t) {
            segs.push([f, t]);
          }
        }
      }
      const out: ChangeSpec[] = [];
      const off = segs.every(([f, t]) => wrapped(runs(f, t)));
      for (const [f, t] of segs) {
        if (!off) {
          if (!wrapped(runs(f, t))) {
            out.push({ from: f, insert: mark }, { from: t, insert: mark }); // a wrapped one is left as is
          }
        } else if (text[f - 1] === c && text[t] === c) {
          out.push({ from: f - n, to: f }, { from: t, to: t + n }); // marks outside the selection
        } else {
          out.push({ from: f, to: f + n }, { from: t - n, to: t }); // marks inside it
        }
      }
      const cs = ChangeSet.of(out, text.length);
      const map = (p: number) => cs.mapPos(p, p === r.from ? 1 : -1);
      return { changes: cs, range: EditorSelection.range(map(r.anchor), map(r.head)) }; // same direction
    });
    dispatch(state.update(tr, { userEvent: 'input', scrollIntoView: true }));
    return true;
  };

// The box's own parse is of blocks only (lists, quotes, fences, HTML blocks), for Enter, Backspace, Tab and the quote and
// code lines; its looks come from the full parse in the looks worker. No inline parse runs here (lezer-markdown reads a
// paragraph in one step, in time that grows with its square: 32 KB of ]* froze each key for 0.8 s), and no code
// language. An HTML block is only kept out of markdown, for Enter and Backspace, with no HTML parse: 48 KB of unclosed
// tags held 1.3 GB in it. setup's keymap continues lists.
const DEPTH = 20; // nested blocks (cx.depth counts the document too): past them a line opens no more, as lezer-markdown checks each open block on each line
const md = markdown({
  base: markdownLanguage,
  addKeymap: false,
  completeHTMLTags: false,
  pasteURLAsLink: false, // pasteLink
  htmlTagLanguage: new LanguageSupport(
    StreamLanguage.define({
      name: 'html',
      token: (s) => {
        s.skipToEnd();
        return null;
      },
    }),
  ),
  extensions: [
    { remove: ['SetextHeading', 'IndentedCode'] }, // not sent as a heading or code
    {
      remove: ['Escape', 'Entity', 'InlineCode', 'HTMLTag', 'Emphasis', 'HardBreak', 'Link', 'Image', 'LinkEnd'],
    },
    { remove: ['Strikethrough', 'Autolink', 'Subscript', 'Superscript', 'Emoji'] },
    {
      defineNodes: ['DeepLine'],
      parseBlock: [
        {
          name: 'DeepLine',
          before: 'FencedCode',
          parse(cx, line) {
            if (cx.depth <= DEPTH) {
              return false;
            }
            cx.addElement(cx.elt('DeepLine', cx.lineStart + line.pos, cx.lineStart + line.text.length));
            cx.nextLine();
            return true;
          },
        },
      ],
    },
  ],
});

// What every box has, whatever it holds (editor.test.ts builds a state with it).
export const setup = [
  history(),
  indentUnit.of('    '),
  keymap.of([
    ...historyKeymap,
    { key: 'Enter', run: continueList },
    { key: 'Enter', run: insertNewline },
    { key: 'Backspace', run: deleteMarkupBackward },
    { key: 'Backspace', run: deleteCharBackwardStrict }, // one character, as the textarea did
    { key: 'Tab', run: tab(indentMore) }, // other lines: false, so the app moves focus
    { key: 'Shift-Tab', run: tab(indentLess) },
    { key: 'Mod-b', run: toggleMark('**') },
    { key: 'Mod-i', run: toggleMark('*') },
    { key: 'Mod-e', run: toggleMark('`') },
    ...standardKeymap.filter((b) => b.key !== 'Enter'),
  ]),
  md,
  EditorView.lineWrapping,
  lines,
  workerLooks,
  pasteLink,
];

export function mountEditor(parent: HTMLElement, o: EdOpts): Ed {
  const own = [
    o.placeholder ? placeholder(o.placeholder) : [],
    EditorView.contentAttributes.of({ spellcheck: 'true', ...o.attrs }),
    EditorView.updateListener.of((u) => {
      if (u.docChanged && !u.transactions.some((t) => t.annotation(outside))) {
        o.onChange(u.state.doc.toString());
      }
    }),
  ];
  const fresh = (doc: string) =>
    EditorState.create({
      doc,
      selection: { anchor: o.end ? nl(doc).length : 0 },
      extensions: [o.extensions ?? setup, own],
    });
  const view = new EditorView({ state: fresh(o.doc), parent });
  const text = () => view.state.doc.toString();
  const ed: Ed = {
    view,
    text,
    // an undo step of its own: never merged with the typing just before it
    setText: (t) =>
      view.dispatch({ changes: diff(text(), nl(t)), annotations: [outside.of(true), isolateHistory.of('full')] }),
    reset: (t) => view.setState(fresh(t)),
    focus: (pos) => {
      view.focus();
      if (pos !== undefined) {
        view.dispatch({ selection: { anchor: Math.min(pos, view.state.doc.length) }, scrollIntoView: true });
      }
    },
    caret: () => view.state.selection.main.head,
    destroy: () => view.destroy(),
  };
  eds.set(view.dom, ed);
  return ed;
}

// The editor an element belongs to: its content element, or anything inside its .cm-editor.
export function edOf(el: Element | null | undefined): Ed | undefined {
  const dom = el?.closest('.cm-editor');
  return dom ? eds.get(dom) : undefined;
}
