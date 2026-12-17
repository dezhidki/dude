// The looks worker: every full Lezer parse of what the user writes runs here, off the window's thread. Lezer can't stop
// inside one parse step, and on crafted text one step runs for seconds (lezer-markdown reads a paragraph in time that
// grows with its square), so the window (looks.ts) stops a job that runs past 1 s by killing this worker. It answers
// a box's marks and code colours, a mail's sent HTML (toHtml), and whether a pasted URL may make a link.
import { html } from '@codemirror/lang-html';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { languageDataProp } from '@codemirror/language';
import type { SyntaxNodeRef, Tree } from '@lezer/common';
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
}
export type Ask = { marks: string } | { html: string } | { link: string; from: number; to: number };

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
  return { toks, cls };
}

// {id, ask} -> {id, out}; out null when the answer threw (a tree too deep to build): no looks, a plain-text mail
globalThis.onmessage = ({ data: { id, ask } }: MessageEvent<{ id: number; ask: Ask }>) => {
  let out: ReturnType<typeof answer> | null = null;
  try {
    out = answer(ask);
  } catch {}
  postMessage({ id, out }, { transfer: out instanceof Object && 'toks' in out ? [out.toks.buffer] : [] });
};
