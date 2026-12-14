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

// Colours code with inline styles: comments, strings, numbers, keywords, function calls.
function highlight(code: string) {
  const re =
    /(\/\/[^\n]*|#[^\n]*|--[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|\b(\d+(?:\.\d+)?)\b|\b([A-Za-z_]\w*)(?=\s*\()|\b([A-Za-z_]\w*)\b/g;
  let out = '',
    last = 0;
  for (const m of code.matchAll(re)) {
    out += esc(code.slice(last, m.index));
    const [t] = m;
    const color = m[1]
      ? C.com
      : m[2]
        ? C.str
        : m[3]
          ? C.num
          : m[4]
            ? KW.has(m[4])
              ? C.kw
              : C.fn
            : KW.has(m[5])
              ? C.kw
              : null;
    out += color ? `<span style="color:${color}">${esc(t)}</span>` : esc(t);
    last = m.index + t.length;
  }
  return out + esc(code.slice(last));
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
    .replace(
      /\[([^\]]+)\]\((https?:\/\/(?:[^\s()\0]|\([^\s()\0]*\))+|mailto:[^\s)\0]+)\)/g,
      (_, t: string, u: string) => keep(`<a href="${u}">`) + t + keep('</a>'),
    )
    // <https://…>, as a quoted HTML mail writes a link's address after its text. The address ends at the next
    // &lt; or &gt;, so a run of &lt;https:// with no &gt; is read once, not rescanned to its end from each one
    .replace(/&lt;((?:https?:\/\/|mailto:)(?:[^\s&\0]|&(?![lg]t;))+)&gt;/g, (_, u: string) => link(u))
    .replace(
      /(^|[\s(])(https?:\/\/(?:[^\s<()\0]|\([^\s<()\0]*\))*(?:[^\s<.,;:!?()\0]|\([^\s<()\0]*\)))/g,
      (_, b: string, u: string) => b + link(u),
    )
    .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<b>$1</b>')
    .replace(/__(?=\S)([\s\S]*?\S)__/g, '<b>$1</b>')
    .replace(/(^|[^*\w])\*(?=\S)([^*\n]*?\S)\*(?!\*)/g, '$1<i>$2</i>')
    .replace(/(^|[^_\w])_(?=\S)([^_\n]*?\S)_(?!\w)/g, '$1<i>$2</i>')
    .replace(/~~(?=\S)([\s\S]*?\S)~~/g, '<s>$1</s>');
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

// Colours code of a known language with its Lezer parse; other languages get highlight().
function colour(code: string, info: string, plain = false) {
  if (plain) {
    return esc(code);
  }
  const lang = langFor(info);
  if (!lang) {
    return highlight(code);
  }
  let out = '',
    at = 0;
  highlightTree(lang.parser.parse(code), hl, (from, to, color) => {
    out += `${esc(code.slice(at, from))}<span style="color:${color}">${esc(code.slice(from, to))}</span>`;
    at = to;
  });
  return out + esc(code.slice(at));
}

const LIST = /^([ \t]*)([-*+]|\d+[.)]) +(.*)$/;

// Gmail clips mail whose HTML is over 102 KB ("[Message clipped]"); coloured code adds ~30 bytes a token.
// Past CLIP the code goes uncoloured, which leaves room for the quote and the headers.
const CLIP = 60_000;

// One column: wraps the body in a readable width. The blockquote recursion uses render() so it adds none.
// Word (classic Outlook) ignores max-width, so a ghost table, seen only by it, holds the same width.
function toHtml(text: unknown): string {
  const wrapIt = (body: string) =>
    `<!--[if mso]><table role="presentation" width="640" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]--><div style="max-width:640px">${body}</div><!--[if mso]></td></tr></table><![endif]-->`;
  const html = wrapIt(render(text));
  return html.length > CLIP ? wrapIt(render(text, true)) : html;
}

function render(text: unknown, plain = false): string {
  const lines = String(text || '')
    .replace(/\r\n/g, '\n')
    .split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    // a fence may be indented (Tab, or under a list item), as the editor and wrap() take it: its indent is not code
    const fence = /^(\s*)```\s*([\w+-]*)\s*$/.exec(l);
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
    if (/^>/.test(l)) {
      const q = [];
      while (i < lines.length && /^>/.test(lines[i])) {
        q.push(lines[i++].replace(/^> ?/, ''));
      }
      out.push(
        `<blockquote style="margin:0 0 0 6px;border-left:2px solid #ccc;padding-left:8px;color:#555">${render(q.join('\n'), plain)}</blockquote>`,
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
    const h = /^(#{1,3}) +(.*)$/.exec(l);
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

export { highlight, toHtml };
