// Light markdown for writing mail: **bold**, *italic* / _italic_, ~~strike~~, `code`, ```code blocks```
// (coloured as the writing box colours them), > quotes, - / * / 1. lists, # headings, [text](url) and bare links.
// toHtml() gives email-safe HTML (inline styles only, as mail apps drop <style>). Also loaded by markdown.test.js.
import { highlightTree, tagHighlighter } from '@lezer/highlight';
import { CODE_TAGS, FENCE, langFor } from './langs.ts';

// the one escaper, for sent HTML and the window (core.ts)
const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c] as string);

const C = {
  kw: '#a626a4',
  str: '#38721c',
  num: '#8a5d00',
  com: '#6b6863',
  fn: '#2f5fb3',
  type: '#0f6e78',
  tag: '#b8262d',
};

// A bold or a strike ends at the first close after it (x** with x not a space), so none starts past the last close.
// Only the text up to it is searched: a run of ** with no close would be read to its end from each one.
function upToLastClose(s: string, mark: string, re: RegExp, to: string) {
  let j = s.lastIndexOf(mark);
  while (j > 0 && !/\S/.test(s[j - 1])) {
    j = s.lastIndexOf(mark, j - 1);
  }
  const end = j > 0 ? j + mark.length : 0;
  return s.slice(0, end).replace(re, to) + s.slice(end);
}

/** the links in escaped text, each made by `a`: the writing box's, and the window's in plain-text mail and an event's
 * notes. One pass, so a link made is never read again: an address inside one would make another, whose " ends the
 * first one's href, and the rest would be the mail's own attributes. <https://…>, as a quoted HTML mail or Outlook's
 * text writes a link's address after its text: the address ends at the next &lt; or &gt;, so a run of &lt;https://
 * with no &gt; is read once, not rescanned to its end from each one. A bare address, after a space, a ( or a quote,
 * takes an escape (&amp; &#39; …) whole, and never ends on one, on a closing bracket or quote (”https://…”, 「…」) or
 * on a *: a ' or & typed after it is not its. It may end on (1) or [1]. It stops at a &lt;, as Outlook's text writes
 * https://…<https://…>. After a quote it ends at that quote ("https://…"b). wide
 * (the window): after any mark too (Link:https://…, [https://…], 詳細はhttps://…); sent HTML keeps *https://…* emphasis */
export const links = (s: string, a: (url: string) => string, wide = false) =>
  s.replace(
    /&lt;((?:https?:\/\/|mailto:)(?:[^\s&\0]|&(?![lg]t;))+)&gt;|(^|[^\w/]|&quot;|&#39;)(https?:\/\/(?:[^\s<()&\0]|&(?:amp|gt|quot|#39);|\([^\s<()\0]*\))*(?:[^\s<.,;:!?()&\0\]\p{Pe}\p{Pf}*]|\([^\s<()\0]*\)|\[[^\s<()[\]\0]*\]))/gu,
    (all, angle: string | undefined, b: string, u: string) => {
      if (angle) {
        return a(angle);
      }
      if (!wide && !/^(|[\s(]|&quot;|&#39;)$/.test(b)) {
        return all;
      }
      const q = b[0] === '&' ? u.indexOf(b) : -1; // after &quot; or &#39;
      return q < 0 ? b + a(u) : b + a(u.slice(0, q)) + u.slice(q);
    },
  );

function inline(s: string) {
  // code spans and link addresses are set aside behind NUL markers so the rules below leave them alone
  const kept: string[] = [];
  const keep = (html: string) => `\u0000${kept.push(html) - 1}\u0000`;
  const link = (url: string) => keep(`<a href="${url}">${url}</a>`);
  s = s.replace(/`([^`\n]+)`/g, (_, c: string) =>
    keep(
      `<code style="font-family:Menlo,Consolas,monospace;font-size:13px;background:#f2f0eb;border-radius:3px;padding:1px 4px">${esc(c)}</code>`,
    ),
  );
  s = esc(s)
    // a URL may hold one level of brackets: wiki/Foo_(bar). No URL takes in a marker (NUL), or it would carry it out raw
    // A [ that starts no link is passed over to its ], as no [ before that ] starts one either: each would read on to
    // the same ], or to the end. A mailto address stops at ( too, so it never reads on into the next [x](mailto:
    .replace(
      /\[([^\]]+)(?:\]\((https?:\/\/(?:[^\s()\0]|\([^\s()\0]*\))+|mailto:[^\s()\0]+)\))?/g,
      // its label is text: an address in it is set aside, so no link sits in another
      (all, t: string, u?: string) =>
        u ? keep(`<a href="${u}">`) + t.replace(/https?:|mailto:/g, (m) => keep(m)) + keep('</a>') : all,
    );
  s = links(s, link);
  s = upToLastClose(s, '**', /\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<b>$1</b>');
  s = upToLastClose(s, '__', /__(?=\S)([\s\S]*?\S)__/g, '<b>$1</b>')
    .replace(/(^|[^*\w])\*(?=\S)([^*\n]*?\S)\*(?!\*)/g, '$1<i>$2</i>')
    .replace(/(^|[^_\w])_(?=\S)([^_\n]*?\S)_(?!\w)/g, '$1<i>$2</i>');
  s = upToLastClose(s, '~~', /~~(?=\S)([\s\S]*?\S)~~/g, '<s>$1</s>');
  // biome-ignore lint/suspicious/noControlCharactersInRegex: the NUL markers set above
  const marker = /\u0000(\d+)\u0000/g;
  return s.replace(marker, (_, i: string) => kept[+i] as string);
}

const hl = tagHighlighter(CODE_TAGS.map(([tag, role]) => ({ tag, class: C[role] })));

// Lezer's error recovery slows with each token on broken code, in short steps: 2 KB of --... in a js block takes
// 3.6 s, 64 KB of (* 32 s. One toHtml gives Lezer 100 ms in all, checked before each step (4 KB of real code takes
// 10), and code past that goes plain, as CodeMirror's own ensureSyntaxTree stops at a timeout. No step is long:
// Lezer reads no fence over FENCE (langs.ts).
let lezerUntil = 0;

// Colours code of a known language with its Lezer parse. Code the writing box shows plain goes out plain: another
// language, a fence over FENCE, a parse past its time, a tree too deep to walk (a save never fails on what a mail holds).
function colour(code: string, info: string) {
  const lang = langFor(info);
  if (!lang || code.length > FENCE) {
    return esc(code);
  }
  const parse = lang.parser.startParse(code);
  let tree = null;
  while (!tree) {
    if (performance.now() > lezerUntil) {
      return esc(code);
    }
    tree = parse.advance();
  }
  let out = '',
    at = 0;
  try {
    highlightTree(tree, hl, (from, to, color) => {
      out += `${esc(code.slice(at, from))}<span style="color:${color}">${esc(code.slice(from, to))}</span>`;
      at = to;
    });
  } catch {
    return esc(code);
  }
  return out + esc(code.slice(at));
}

// (?! ) makes ' +' take every space: else a line of spaces ending in a CR or U+2028, which . doesn't take, is tried
// once for each way to share the spaces between ' +' and (.*)
const LIST = /^([ \t]*)([-*+]|\d+[.)]) +(?! )(.*)$/;

// Gmail clips mail whose HTML is over 102 KB ("[Message clipped]"); coloured code adds ~30 bytes a token.
// Past CLIP the code goes uncoloured, which leaves room for the quote and the headers: its colours, the only spans
// render makes, come off, so a long quote isn't rendered twice
const CLIP = 60_000;

// One column: wraps the body in a readable width. The blockquote recursion uses render() so it adds none.
// Word (classic Outlook) ignores max-width, so a ghost table, seen only by it, holds the same width.
function toHtml(text: unknown): string {
  const wrapIt = (body: string) =>
    `<!--[if mso]><table role="presentation" width="640" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]--><div style="max-width:640px">${body}</div><!--[if mso]></td></tr></table><![endif]-->`;
  lezerUntil = performance.now() + 100;
  // no NUL goes out: a code span or link address set aside behind NUL markers (inline) and a NUL typed or quoted,
  // which would pass for one, alike
  const t = String(text || '').replaceAll('\u0000', ''),
    html = wrapIt(render(t));
  return html.length > CLIP ? html.replace(/<span style="color:[^"]*">|<\/span>/g, '') : html;
}

// Quotes nest 100 deep at most; a deeper > is text. Each level copies its lines, and a line of > alone would nest
// once for each, past what the stack holds.
function render(text: unknown, depth = 0): string {
  const lines = String(text || '')
    .replace(/\r\n/g, '\n')
    .split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    // a fence may be indented (Tab, or under a list item), as the editor and wrap() take it: its indent is not code
    const fence = /^(\s*)```\s*(?!\s)([\w+-]*)\s*$/.exec(l); // (?!\s): as LIST's (?! )
    if (fence) {
      const body = [];
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) {
        body.push(lines[i++].replace(/^ +/, (sp) => sp.slice(fence[1].length)));
      }
      i++;
      out.push(
        `<pre style="font-family:Menlo,Consolas,monospace;font-size:13px;line-height:1.5;background:#f2f0eb;color:#141413;border-radius:6px;padding:12px 14px;overflow-x:auto;white-space:pre"><code>${colour(body.join('\n'), fence[2])}</code></pre>`,
      );
      continue;
    }
    if (/^>/.test(l) && depth < 100) {
      const q = [];
      while (i < lines.length && /^>/.test(lines[i])) {
        q.push(lines[i++].replace(/^> ?/, ''));
      }
      out.push(
        `<blockquote style="margin:0 0 0 6px;border-left:2px solid #ccc;padding-left:8px;color:#555">${render(q.join('\n'), depth + 1)}</blockquote>`,
      );
      continue;
    }
    const item = LIST.exec(l);
    if (item) {
      // a run of list lines becomes nested lists: a stack of open lists, by indent column (tab = 4)
      const stack: { indent: number; tag: string }[] = [];
      let html = '';
      for (; i < lines.length; i++) {
        const m = LIST.exec(lines[i]);
        if (!m) {
          break;
        }
        const indent = m[1].replace(/\t/g, '    ').length,
          tag = /\d/.test(m[2]) ? 'ol' : 'ul';
        while (stack.length && stack[stack.length - 1].indent > indent) {
          html += `</li></${stack.pop()?.tag}>`;
        }
        const top = stack[stack.length - 1];
        if (top && top.indent === indent && top.tag === tag) {
          html += '</li>';
        } else {
          if (top && top.indent === indent) {
            html += `</li></${stack.pop()?.tag}>`;
          }
          const start = tag === 'ol' && parseInt(m[2], 10) !== 1 ? ` start="${parseInt(m[2], 10)}"` : '';
          html += `<${tag}${start} style="margin:0 0 0 22px;padding:0">`;
          stack.push({ indent, tag });
        }
        const task = /^\[([ xX])\] /.exec(m[3]);
        html += task
          ? `<li style="list-style-type:none">${task[1] === ' ' ? '☐' : '☑'} ${inline(m[3].slice(4))}`
          : `<li>${inline(m[3])}`;
      }
      while (stack.length) {
        html += `</li></${stack.pop()?.tag}>`;
      }
      out.push(html);
      continue;
    }
    const h = /^(#{1,3}) +(?! )(.*)$/.exec(l); // (?! ): as LIST's
    if (h) {
      out.push(
        `<div style="font-weight:700;font-size:${[0, 20, 17, 15][h[1].length]}px;margin:6px 0 2px">${inline(h[2])}</div>`,
      );
      i++;
      continue;
    }
    if (/^-- ?$/.test(l)) {
      out.push('<div>--&nbsp;</div>');
      i++;
      continue;
    }
    out.push(l.trim() ? `<div>${inline(l)}</div>` : '<div><br></div>');
    i++;
  }
  return out.join('\n');
}

export { toHtml };
