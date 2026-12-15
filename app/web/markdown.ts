// Light markdown for writing mail: **bold**, *italic* / _italic_, ~~strike~~, `code`, ```code blocks```
// (with simple colouring), > quotes, - / * / 1. lists, # headings, [text](url) and bare links.
// toHtml() gives email-safe HTML (inline styles only, as mail apps drop <style>). Also loaded by markdown.test.js.
import { highlightTree, tagHighlighter, tags } from '@lezer/highlight';
import { langFor } from './langs.ts';

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const esc = (s: unknown) => String(s).replace(/[&<>"]/g, (c) => ESC[c] as string);

const KW = new Set(
  'if else for while do return function const let var class new import from export default async await try catch finally throw switch case break continue def lambda elif in is not and or None True False null undefined true false this self public private static void int string bool fn pub struct impl use mod match enum type interface select where insert update delete create table join on as with yield'.split(
    ' ',
  ),
);

const C = { kw: '#a626a4', str: '#38721c', num: '#8a5d00', com: '#6b6863', fn: '#2f5fb3' };

// Colours code with inline styles: comments, strings, numbers, keywords, function calls, one token at a time. A
// string or /* comment that never closes stays plain, and its text is not read again from each quote or /* in it:
// no /* past the last */ closes, and a string opened at a quote the failed one ran over stops where it stopped.
function highlight(code: string) {
  const str = /(["'`])(?:\\.|(?!\1)[^\\])*(\1?)/y, // to the closing quote, or to where it stops without one
    word = /\b(?:(\d+(?:\.\d+)?)\b|([A-Za-z_]\w*)(?=\s*\()|([A-Za-z_]\w*)\b)/y,
    lastClose = code.lastIndexOf('*/'),
    dead: Record<string, number> = {}; // a string opened before dead[quote] never closes
  let out = '',
    last = 0;
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    let end = -1,
      color: string | null = null;
    if (code.startsWith('//', i) || code.startsWith('--', i) || c === '#') {
      const nl = code.indexOf('\n', i);
      end = nl < 0 ? code.length : nl;
      color = C.com;
    } else if (code.startsWith('/*', i)) {
      if (lastClose >= i + 2) {
        end = code.indexOf('*/', i + 2) + 2;
        color = C.com;
      }
    } else if (c === '"' || c === "'" || c === '`') {
      if (i >= (dead[c] ?? 0)) {
        str.lastIndex = i;
        const m = str.exec(code) as RegExpExecArray;
        if (m[2]) {
          end = str.lastIndex;
          color = C.str;
        } else {
          dead[c] = str.lastIndex;
        }
      }
    } else {
      word.lastIndex = i;
      const m = word.exec(code);
      if (m) {
        end = word.lastIndex;
        color = m[1] ? C.num : m[2] ? (KW.has(m[2]) ? C.kw : C.fn) : KW.has(m[3]) ? C.kw : null;
      }
    }
    if (end > i) {
      const t = esc(code.slice(i, end));
      out += esc(code.slice(last, i)) + (color ? `<span style="color:${color}">${t}</span>` : t);
      last = end;
      i = end - 1;
    }
  }
  return out + esc(code.slice(last));
}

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

function inline(s: string) {
  // code spans and link addresses are set aside behind NUL markers so the rules below leave them alone
  const kept: string[] = [];
  const keep = (html: string) => `\u0000${kept.push(html) - 1}\u0000`;
  const link = (url: string) => keep(`<a href="${url}">${url}</a>`);
  // a NUL typed or quoted would pass for a marker
  s = s
    .replaceAll('\u0000', '')
    .replace(/`([^`\n]+)`/g, (_, c: string) =>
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
      (all, t: string, u?: string) => (u ? keep(`<a href="${u}">`) + t + keep('</a>') : all),
    )
    // <https://…>, as a quoted HTML mail writes a link's address after its text. The address ends at the next
    // &lt; or &gt;, so a run of &lt;https:// with no &gt; is read once, not rescanned to its end from each one
    .replace(/&lt;((?:https?:\/\/|mailto:)(?:[^\s&\0]|&(?![lg]t;))+)&gt;/g, (_, u: string) => link(u))
    .replace(
      /(^|[\s(])(https?:\/\/(?:[^\s<()\0]|\([^\s<()\0]*\))*(?:[^\s<.,;:!?()\0]|\([^\s<()\0]*\)))/g,
      (_, b: string, u: string) => b + link(u),
    );
  s = upToLastClose(s, '**', /\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<b>$1</b>');
  s = upToLastClose(s, '__', /__(?=\S)([\s\S]*?\S)__/g, '<b>$1</b>')
    .replace(/(^|[^*\w])\*(?=\S)([^*\n]*?\S)\*(?!\*)/g, '$1<i>$2</i>')
    .replace(/(^|[^_\w])_(?=\S)([^_\n]*?\S)_(?!\w)/g, '$1<i>$2</i>');
  s = upToLastClose(s, '~~', /~~(?=\S)([\s\S]*?\S)~~/g, '<s>$1</s>');
  // biome-ignore lint/suspicious/noControlCharactersInRegex: the NUL markers set above
  const marker = /\u0000(\d+)\u0000/g;
  return s.replace(marker, (_, i: string) => kept[+i] as string);
}

const hl = tagHighlighter([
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
    class: C.kw,
  },
  { tag: [tags.string, tags.special(tags.string), tags.regexp, tags.character], class: C.str },
  { tag: [tags.number, tags.integer, tags.float], class: C.num },
  { tag: [tags.comment, tags.lineComment, tags.blockComment, tags.docComment], class: C.com },
  {
    tag: [
      tags.function(tags.variableName),
      tags.function(tags.propertyName),
      tags.function(tags.definition(tags.variableName)),
    ],
    class: C.fn,
  },
  { tag: [tags.typeName, tags.className, tags.namespace], class: '#0f6e78' },
  { tag: [tags.tagName, tags.propertyName, tags.attributeName], class: '#b8262d' },
]);

// Lezer's error recovery slows with each token on some broken code: 64 KB of (* in a js block takes 32 s. One
// toHtml gives Lezer 100 ms in all (4 KB of real code takes 10), and code past that gets highlight(), as
// CodeMirror's own ensureSyntaxTree stops at a timeout. The step running at 100 ms ends first: when a stack is 2800
// deep Lezer cuts it in one step, about 300 ms here (200 KB of --= in a ts block takes 350 ms in all).
let lezerUntil = 0;

// Colours code of a known language with its Lezer parse; other languages get highlight().
function colour(code: string, info: string, plain = false) {
  if (plain) {
    return esc(code);
  }
  const lang = langFor(info);
  // lezer-markdown reads a whole paragraph in one step, in time that grows with its square (128 KB of ]* took 25 s,
  // and no budget stops a step), and nests a level for each > (5000 overflow the stack): md over 2 KB gets highlight()
  if (!lang || (lang.name === 'markdown' && code.length > 2000)) {
    return highlight(code);
  }
  const parse = lang.parser.startParse(code);
  let tree = parse.advance();
  while (!tree) {
    if (performance.now() > lezerUntil) {
      return highlight(code);
    }
    tree = parse.advance();
  }
  let out = '',
    at = 0;
  highlightTree(tree, hl, (from, to, color) => {
    out += `${esc(code.slice(at, from))}<span style="color:${color}">${esc(code.slice(from, to))}</span>`;
    at = to;
  });
  return out + esc(code.slice(at));
}

// (?! ) makes ' +' take every space: else a line of spaces ending in a CR or U+2028, which . doesn't take, is tried
// once for each way to share the spaces between ' +' and (.*)
const LIST = /^([ \t]*)([-*+]|\d+[.)]) +(?! )(.*)$/;

// Gmail clips mail whose HTML is over 102 KB ("[Message clipped]"); coloured code adds ~30 bytes a token.
// Past CLIP the code goes uncoloured, which leaves room for the quote and the headers.
const CLIP = 60_000;

// One column: wraps the body in a readable width. The blockquote recursion uses render() so it adds none.
// Word (classic Outlook) ignores max-width, so a ghost table, seen only by it, holds the same width.
function toHtml(text: unknown): string {
  const wrapIt = (body: string) =>
    `<!--[if mso]><table role="presentation" width="640" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]--><div style="max-width:640px">${body}</div><!--[if mso]></td></tr></table><![endif]-->`;
  lezerUntil = performance.now() + 100;
  const html = wrapIt(render(text));
  return html.length > CLIP ? wrapIt(render(text, true)) : html;
}

// Quotes nest 100 deep at most; a deeper > is text. Each level copies its lines, and a line of > alone would nest
// once for each, past what the stack holds.
function render(text: unknown, plain = false, depth = 0): string {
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
        `<pre style="font-family:Menlo,Consolas,monospace;font-size:13px;line-height:1.5;background:#f2f0eb;color:#141413;border-radius:6px;padding:12px 14px;overflow-x:auto;white-space:pre"><code>${colour(body.join('\n'), fence[2], plain)}</code></pre>`,
      );
      continue;
    }
    if (/^>/.test(l) && depth < 100) {
      const q = [];
      while (i < lines.length && /^>/.test(lines[i])) {
        q.push(lines[i++].replace(/^> ?/, ''));
      }
      out.push(
        `<blockquote style="margin:0 0 0 6px;border-left:2px solid #ccc;padding-left:8px;color:#555">${render(q.join('\n'), plain, depth + 1)}</blockquote>`,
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
