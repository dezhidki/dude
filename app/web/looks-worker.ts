// The looks worker: every full Lezer parse of what the user writes runs here, off the window's thread. Lezer can't stop
// inside one parse step, and on crafted text one step runs for seconds (lezer-markdown reads a paragraph in time that
// grows with its square), so the window (looks.ts) stops a job that runs past 1 s by killing this worker. It answers
// a box's marks and code colours, a mail's sent HTML (toHtml), and whether a pasted URL may make a link.
import { html } from '@codemirror/lang-html';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { languageDataProp } from '@codemirror/language';
import type { SyntaxNode, SyntaxNodeRef, Tree } from '@lezer/common';
import { highlightTree, styleTags, tagHighlighter, tags } from '@lezer/highlight';
import { CODE_TAGS, codeRuns, langFor } from './langs.ts';
import { toHtml } from './markdown.ts';

/** a box's full markdown, HTML (with its <script>, <style>, style= and on…=) nested; code fences are coloured apart */
export const full = markdown({
  base: markdownLanguage,
  htmlTagLanguage: html({ matchClosingTags: false, autoCloseTags: false }),
  extensions: [
    { remove: ['SetextHeading', 'IndentedCode'] }, // not sent as a heading or code
    { props: [styleTags({ 'Link/URL': tags.special(tags.url) })] }, // a link's own URL is dimmed, not link-coloured
  ],
});

// the box's looks by class (style.css .md-*, .hl-*); a node with two tags gets both, and style.css's later rule wins
const hl = tagHighlighter([
  { tag: tags.emphasis, class: 'md-em' },
  { tag: [tags.strong, tags.heading], class: 'md-strong' },
  { tag: tags.heading1, class: 'md-h1' },
  { tag: tags.heading2, class: 'md-h2' },
  { tag: tags.monospace, class: 'md-mono' },
  { tag: [tags.link, tags.url], class: 'md-link' }, // a link's text, and a bare URL
  { tag: [tags.special(tags.url), tags.processingInstruction], class: 'md-dim' }, // the marks, a link's URL; not code's
  ...CODE_TAGS.map(([tag, role]) => ({ tag, class: `hl-${role}` })),
]);

/** a box's looks: [from, to, index in cls] for each styled stretch, in order */
export interface Marks {
  toks: Int32Array;
  cls: string[];
  /** a note's live view (asked for with live): [from, to, rawFrom, rawTo, index in cls] for each piece, in order. Its
   * class is a Drawn, or a look of its own. It is drawn so unless rawFrom..rawTo shows raw; none crosses a line */
  live?: Int32Array;
}
/** what is drawn in place of a piece: nothing, a list's bullet, a quote's bar, a rule, a checkbox */
export type Drawn = 'hide' | 'bullet' | 'bar' | 'rule' | 'box';
export type Ask = { marks: string; live?: boolean } | { html: string } | { link: string; from: number; to: number };

// Whether a URL pasted over from..to makes a link: as @codemirror/lang-markdown 6.5.3's pasteURLAsLink decides on the
// full parse. Only in markdown (not code or HTML), and no node starts or ends inside the selection, nor holds a link
const nonLinkContent = /link|processing|image|url/i;
function crossesSide(node: SyntaxNodeRef, from: number, to: number) {
  let { from: f, to: t } = node;
  if (t <= from || f >= to || (f < from && t > to)) {
    return false;
  }
  const first = node.node.firstChild,
    last = node.node.lastChild;
  if (first && last && first.from === f && last.to === t && /Mark/.test(first.name) && last.name === first.name) {
    f = first.to; // a node's own marks don't count
    t = last.from;
  }
  return (from < f || to > t) && (f < from || t > to);
}
function linkable(tree: Tree, doc: string, from: number, to: number) {
  const at = tree.resolveInner(from, 1),
    info = at.name === 'CodeText' ? at.parent?.getChild('CodeInfo') : null;
  if (info && langFor(doc.slice(info.from, info.to))) {
    return false; // code of a known language is not markdown: lang-markdown finds that language's parse there
  }
  for (let n: SyntaxNodeRef | null = at; n; n = n.node.parent) {
    const data = n.type.prop(languageDataProp);
    if (data) {
      if (data !== markdownLanguage.data) {
        return false;
      }
      break;
    }
  }
  let crosses = false;
  const check = (n: SyntaxNodeRef) => {
    crosses ||= nonLinkContent.test(n.name) || crossesSide(n, from, to);
  };
  tree.iterate({ from, to, enter: check, leave: check });
  return !crosses;
}

// Each code fence's colours (langs.ts codeRuns), as [from, to, class] in the box: its code is its lines' CodeText, which
// leaves out a quote's > and a list's indent.
function fenceRuns(tree: Tree, doc: string, id: (c: string) => number) {
  const out: number[] = [];
  tree.iterate({
    enter: (n) => {
      if (n.name !== 'FencedCode') {
        return;
      }
      const info = n.node.getChild('CodeInfo'),
        parts = n.node.getChildren('CodeText');
      const code = parts.map((p) => doc.slice(p.from, p.to)).join('');
      let i = 0,
        at = 0; // parts[i] starts at `at` in code
      for (const [from, to, role] of codeRuns(code, info ? doc.slice(info.from, info.to) : '')) {
        for (; at + parts[i].to - parts[i].from <= from; i++) {
          at += parts[i].to - parts[i].from;
        }
        for (let j = i, o = at; j < parts.length && o < to; o += parts[j].to - parts[j].from, j++) {
          const p = parts[j],
            lo = Math.max(from, o),
            hi = Math.min(to, o + p.to - p.from);
          if (hi > lo) {
            out.push(p.from + lo - o, p.from + hi - o, id(`hl-${role}`));
          }
        }
      }
      return false;
    },
  });
  return out;
}

// A note's live view: each mark hidden or drawn as what it means, and the stretch that shows it raw when the caret
// touches it: its own construct, a heading's or a quote's its line, a list's or a task's the mark itself. HTML and
// pictures stay as written, and a table's | and dashes.
const DRAWN: Record<Drawn, true> = { hide: true, bullet: true, bar: true, rule: true, box: true };
/** how deep a list is set in: deeper ones stay there */
const LI_MAX = 6;
function liveRuns(tree: Tree, doc: string, id: (c: string) => number): Int32Array {
  const out: [from: number, to: number, rawFrom: number, rawTo: number, cls: string][] = [];
  const put = (from: number, to: number, raw: { from: number; to: number }, cls: string) =>
    out.push([from, to, raw.from, raw.to, cls]);
  // a look over lines: a piece for each
  const look = (from: number, to: number, raw: { from: number; to: number }, cls: string) => {
    for (let f = from; f < to; ) {
      const nl = doc.indexOf('\n', f),
        t = nl < 0 ? to : Math.min(nl, to);
      if (t > f) {
        put(f, t, raw, cls);
      }
      f = t + 1;
    }
  };
  // the line at p, asked in order of p: each line's end is looked for once
  const line = { from: 0, to: -1 };
  const lineAt = (p: number) => {
    while (p > line.to) {
      const nl = doc.indexOf('\n', line.to + 1);
      line.from = line.to + 1;
      line.to = nl < 0 ? doc.length : nl;
    }
    return { ...line };
  };
  let quoted = -1; // the last line whose own bar stands for its first >: the start of it
  const space = (p: number) => doc[p] === ' ' || doc[p] === '\t';
  tree.iterate({
    enter: (n) => {
      const { name, from, to } = n;
      if (name === 'Image' || name === 'LinkReference' || name.startsWith('HTML')) {
        return false;
      }
      const up = n.node.parent;
      if (/^(Emphasis|Strikethrough|Code)Mark$/.test(name) || (name === 'LinkMark' && up?.name === 'Autolink')) {
        put(from, to, up ?? n, 'hide');
      } else if (name === 'InlineCode') {
        look(from, to, n, 'md-code');
      } else if (name === 'CodeInfo') {
        look(from, to, n, 'md-lang');
      } else if (name === 'Strikethrough') {
        look(from, to, n, 'md-strike');
      } else if (/^ATXHeading[3-6]$/.test(name)) {
        look(from, to, n, 'md-h3');
      } else if (name === 'Escape') {
        put(from, from + 1, n, 'hide');
      } else if (name === 'HeaderMark') {
        let f = from,
          t = to;
        if (from === up?.from) {
          while (space(t)) {
            t++;
          }
        } else {
          while (space(f - 1)) {
            f--; // the #s a heading may end with
          }
        }
        put(f, t, lineAt(from), 'hide');
      } else if (name === 'QuoteMark') {
        // the line's first > has the box's bar (editor.ts isQuoteLine); one further in, or in a list, gets its own
        const l = lineAt(from),
          first = quoted !== l.from && from - l.from <= 3 && !doc.slice(l.from, from).trim();
        quoted = first ? l.from : quoted;
        put(from, space(to) ? to + 1 : to, l, first ? 'hide' : 'bar');
      } else if (name === 'HorizontalRule') {
        put(from, to, n, 'rule');
      } else if (name === 'ListMark') {
        // the item's line: what it is indented by, and its marker in a column of its own, the space after it too
        const l = lineAt(from),
          task = n.node.nextSibling?.name === 'Task' ? n.node.nextSibling : null,
          bullet = /[-*+]/.test(doc[from] as string);
        let f = from,
          depth = 0;
        while (f > l.from && space(f - 1)) {
          f--;
        }
        for (let p: SyntaxNode | null = n.node; p; p = p.parent) {
          depth += p.name === 'ListItem' ? 1 : 0;
        }
        const d = Math.min(depth, LI_MAX);
        if (f < from && d > 1) {
          put(f, from, n, 'md-ind');
        }
        const boxed = bullet && task && task.from <= l.to,
          mark = boxed ? { from, to: task.from + 3 } : { from, to };
        put(from, space(mark.to) ? mark.to + 1 : mark.to, mark, `md-li${d}`);
        if (bullet && !boxed) {
          put(from, to, n, 'bullet');
          if (space(to)) {
            put(to, to + 1, n, 'hide');
          }
        }
      } else if (name === 'Task') {
        const mark = n.node.firstChild as SyntaxNode, // its [ ]; a bullet goes with it, a number stays
          item = n.node.prevSibling,
          bullet = item && /[-*+]/.test(doc[item.from] as string) && !doc.slice(item.to, from).includes('\n'),
          box = { from: bullet ? item.from : from, to: mark.to };
        put(box.from, box.to, box, 'box');
        if (space(mark.to)) {
          put(mark.to, mark.to + 1, box, 'hide');
        }
        look(mark.to, to, box, 'md-done');
      } else if (name === 'Link') {
        const marks = n.node.getChildren('LinkMark');
        if (n.node.getChild('URL')) {
          const end = marks[1]?.from ?? to;
          if (doc.slice(from + 1, end).trim() && !doc.slice(end, to).includes('\n')) {
            put(from, from + 1, n, 'hide');
            put(end, to, n, 'hide');
          }
        } else if (doc[from - 1] === '[' && doc[to] === ']' && marks.length === 2) {
          // [[name]], [[name|label]]: a table writes its | as \|
          const wiki = { from: from - 1, to: to + 1 },
            inner = doc.slice(from + 1, to - 1),
            label = inner.indexOf('|') + 1;
          if (!/[[\]\n]/.test(inner) && inner.slice(label).trim()) {
            put(wiki.from, from + 1 + label, wiki, 'hide');
            put(to - 1, wiki.to, wiki, 'hide');
          }
        }
      }
      return true;
    },
  });
  out.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const live: number[] = [];
  let end = 0; // of the last piece drawn in place of its text: one inside it is not drawn
  for (const [from, to, rawFrom, rawTo, cls] of out) {
    if (cls in DRAWN) {
      if (from < end) {
        continue;
      }
      end = to;
    }
    live.push(from, to, rawFrom, rawTo, id(cls));
  }
  return Int32Array.from(live);
}

export function answer(a: Ask): Marks | string | boolean {
  if ('html' in a) {
    return toHtml(a.html);
  }
  const doc = 'marks' in a ? a.marks : a.link,
    tree = full.language.parser.parse(doc);
  if ('link' in a) {
    return linkable(tree, doc, a.from, a.to);
  }
  const cls: string[] = [],
    ix = new Map<string, number>();
  const id = (c: string) => {
    let i = ix.get(c);
    if (i === undefined) {
      i = cls.push(c) - 1;
      ix.set(c, i);
    }
    return i;
  };
  const md: number[] = [];
  highlightTree(tree, hl, (f, t, c) => {
    md.push(f, t, id(c));
  });
  const code = fenceRuns(tree, doc, id),
    toks = new Int32Array(md.length + code.length);
  // both in order of from: merged, as the box's RangeSetBuilder takes them (a fence's runs sit in its CodeText's md-mono)
  for (let i = 0, j = 0, k = 0; k < toks.length; k += 3) {
    const src = j >= code.length || (i < md.length && (md[i] as number) <= (code[j] as number)) ? md : code,
      x = src === md ? i : j;
    toks[k] = src[x] as number;
    toks[k + 1] = src[x + 1] as number;
    toks[k + 2] = src[x + 2] as number;
    if (src === md) {
      i += 3;
    } else {
      j += 3;
    }
  }
  return 'marks' in a && a.live ? { toks, cls, live: liveRuns(tree, doc, id) } : { toks, cls };
}

// {id, ask} -> {id, out}; out null when the answer threw (a tree too deep to build): no looks, a plain-text mail
globalThis.onmessage = ({ data: { id, ask } }: MessageEvent<{ id: number; ask: Ask }>) => {
  let out: ReturnType<typeof answer> | null = null;
  try {
    out = answer(ask);
  } catch {}
  const sent = out instanceof Object && 'toks' in out ? [out.toks.buffer, ...(out.live ? [out.live.buffer] : [])] : [];
  postMessage({ id, out }, { transfer: sent });
};
