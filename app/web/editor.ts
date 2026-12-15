// The writing box: a CodeMirror view showing markdown source, marks kept and dimmed. Framework-free:
// render.tsx's editor() mounts it in Solid; notes can mount it too. dude's data-* attributes sit on the
// content element, so the app's key handler and lookups find it as they found the textarea.
import {
  deleteCharBackwardStrict,
  history,
  historyKeymap,
  indentLess,
  indentMore,
  insertNewline,
  isolateHistory,
  standardKeymap,
} from '@codemirror/commands';
import { html } from '@codemirror/lang-html';
import {
  deleteMarkupBackward,
  insertNewlineContinueMarkupCommand,
  markdown,
  markdownLanguage,
} from '@codemirror/lang-markdown';
import { HighlightStyle, indentUnit, LanguageSupport, syntaxHighlighting, syntaxTree } from '@codemirror/language';
import {
  Annotation,
  ChangeSet,
  type ChangeSpec,
  EditorSelection,
  EditorState,
  type Range,
  type StateCommand,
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
import { styleTags, tags } from '@lezer/highlight';
import { capLang, langFor } from './langs.ts';

interface EdOpts {
  doc: string;
  attrs: Record<string, string>; // on the content element, e.g. { 'data-c': 'text', 'aria-label': 'Message' }
  placeholder?: string;
  onChange: (text: string) => void; // user edits only, never for setText/reset
}
export interface Ed {
  view: EditorView;
  text(): string;
  setText(t: string): void; // an outside change: the minimal diff(), undoable, no onChange
  reset(t: string): void; // a new EditorState: fresh undo history, caret at 0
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

const outside = Annotation.define<boolean>(); // setText's changes: not the user's, so no onChange

const style = HighlightStyle.define([
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strong, fontWeight: 'bold' },
  { tag: tags.heading, fontWeight: 'bold' },
  { tag: tags.heading1, fontWeight: 'bold', fontSize: '20px' },
  { tag: tags.heading2, fontWeight: 'bold', fontSize: '17px' },
  { tag: tags.monospace, fontFamily: 'var(--mono)' },
  { tag: tags.link, color: 'var(--link)' }, // a link's text, and a bare URL
  { tag: tags.url, color: 'var(--link)' },
  { tag: tags.special(tags.url), color: 'var(--text-3)' }, // the URL inside a link: a mark
  { tag: [tags.processingInstruction, tags.meta], color: 'var(--text-3)' }, // marks: after link, so a link's [ ] ( ) dim too
  {
    tag: [
      tags.keyword,
      tags.controlKeyword,
      tags.definitionKeyword,
      tags.moduleKeyword,
      tags.operatorKeyword,
      tags.bool,
      tags.null,
      tags.self,
    ],
    color: 'var(--hl-kw)',
  },
  { tag: [tags.string, tags.special(tags.string), tags.regexp, tags.character], color: 'var(--hl-str)' },
  { tag: [tags.number, tags.integer, tags.float], color: 'var(--hl-num)' },
  { tag: [tags.comment, tags.lineComment, tags.blockComment, tags.docComment], color: 'var(--hl-com)' },
  {
    tag: [
      tags.function(tags.variableName),
      tags.function(tags.propertyName),
      tags.function(tags.definition(tags.variableName)),
    ],
    color: 'var(--hl-fn)',
  },
  { tag: [tags.typeName, tags.className, tags.namespace], color: 'var(--hl-type)' },
  { tag: [tags.tagName, tags.propertyName, tags.attributeName], color: 'var(--hl-tag)' },
]);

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
        let [f, t] = [Math.max(r.from, line.from + lead), Math.min(r.to, line.to)];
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

// HTML's <script>, <style>, style= and on…= nest JS and CSS: its parse is capped as a fence's is
const tagLang = html({ matchClosingTags: false, autoCloseTags: false });

// setup's keymap continues lists; no closing tag added to typed HTML, and a pasted URL over a selection makes a link
const md = markdown({
  base: markdownLanguage,
  codeLanguages: langFor,
  addKeymap: false,
  htmlTagLanguage: new LanguageSupport(capLang(tagLang.language), tagLang.support),
  pasteURLAsLink: true,
  extensions: [
    { remove: ['SetextHeading', 'IndentedCode'] }, // not sent as a heading or code
    { props: [styleTags({ 'Link/URL': tags.special(tags.url) })] }, // a link's own URL is dimmed, not link-coloured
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
  syntaxHighlighting(style),
  lines,
];
// lezer-markdown reads a paragraph in one step, in time that grows with its square, and CodeMirror can't stop a step:
// a crafted mail of 128 KB froze Forward for 7 s, and each key in its quote for 7 more. A box that opens on over 8000
// characters (a long mail's quote, a draft that holds one) gets no markdown and shows plain: the worst 8000 characters
// found open in about 0.1 s.
const plain = setup.filter((e) => e !== md);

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
  const fresh = (doc: string) => EditorState.create({ doc, extensions: [doc.length > 8000 ? plain : setup, own] });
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
