import type { MessageStructureObject } from 'imapflow';

export interface TextPart {
  key: string;
  encoding: string;
  charset: string;
  html: boolean;
}

/** the first text/plain part not marked attachment, else the first text/html; null if neither */
export function textPart(bs: MessageStructureObject | undefined): TextPart | null {
  let html: TextPart | null = null;
  const walk = (n: MessageStructureObject): TextPart | null => {
    for (const c of n.childNodes ?? []) {
      const r = walk(c);
      if (r) {
        return r;
      }
    }
    const type = n.type?.toLowerCase();
    if ((type !== 'text/plain' && type !== 'text/html') || n.disposition?.toLowerCase() === 'attachment') {
      return null;
    }
    const p = {
      key: n.part ?? '1',
      encoding: (n.encoding ?? '7bit').toLowerCase(),
      charset: (n.parameters?.charset ?? 'utf-8').toLowerCase(),
      html: type === 'text/html',
    };
    if (!p.html) {
      return p;
    }
    html ??= p;
    return null;
  };
  return bs ? (walk(bs) ?? html) : null;
}

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', apos: "'" };

/** a possibly cut-off part: base64, quoted-printable, 7bit/8bit; any TextDecoder charset (unknown: utf-8); html to text */
export function decodePart(buf: Buffer, p: TextPart): string {
  let bytes: Buffer = buf;
  if (p.encoding === 'base64') {
    const s = buf.toString('latin1').replace(/[^A-Za-z0-9+/]/g, '');
    bytes = Buffer.from(s.slice(0, s.length - (s.length % 4)), 'base64');
  } else if (p.encoding === 'quoted-printable') {
    const s = buf.toString('latin1').replace(/=\r?\n/g, '');
    bytes = Buffer.from(
      s.replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(Number.parseInt(h, 16))),
      'latin1',
    );
  }
  let text: string;
  try {
    text = new TextDecoder(p.charset).decode(bytes);
  } catch {
    text = new TextDecoder().decode(bytes);
  }
  if (!p.html) {
    return text;
  }
  return htmlText(text.replace(/<blockquote\b[\s\S]*?(<\/blockquote>|$)/gi, ''));
}

/** drop the first <tag>…</tag> pair; no closer after the opener: kept, so the body survives. Linear */
function cut(s: string, tag: string): string {
  const open = s.search(new RegExp(`<${tag}\\b`, 'i'));
  if (open < 0) {
    return s;
  }
  const closer = new RegExp(`</${tag}>`, 'gi'); // not toLowerCase: İ lowercases to 2 chars and shifts offsets
  closer.lastIndex = open;
  return closer.exec(s) ? s.slice(0, open) + s.slice(closer.lastIndex) : s;
}

const blocks = new Set([
  'p',
  'div',
  'tr',
  'td',
  'th',
  'li',
  'ul',
  'ol',
  'table',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'pre',
  'hr',
]);

const decode = (t: string) =>
  t.replace(/&(#\d+|#x[0-9a-f]+|amp|lt|gt|quot|apos|nbsp);/gi, (_, e: string) => {
    if (e[0] !== '#') {
      return e.toLowerCase() === 'nbsp' ? ' ' : entities[e.toLowerCase()];
    }
    const cp = e[1].toLowerCase() === 'x' ? Number.parseInt(e.slice(2), 16) : Number(e.slice(1));
    return cp <= 0x10ffff && (cp < 0xd800 || cp > 0xdfff) ? String.fromCodePoint(cp) : ' ';
  });

const sameLink = (a: string, b: string) => {
  const n = (x: string) => x.replace(/^(https?:\/\/|mailto:)/i, '').replace(/\/$/, '');
  return n(a) === n(b);
};

/**
 * html to text, one pass: a block tag ends the line if it has text (so touching blocks give one newline),
 * <br> always ends it (so <div><br></div> is a blank line), entities decode, a link keeps its address
 * as "text <url>", a list item starts "- " (or "1. "), and a <blockquote> line starts "> " (nested "> > ").
 */
export function htmlText(html: string): string {
  const lines: string[] = [];
  const lists: { n: number; ol: boolean }[] = [];
  let depth = 0; // the "> " prefix stops at 8 levels, so a deep pile of tags cannot grow the text without bound
  let cur = '';
  let start = true; // nothing yet on this line: source whitespace is dropped
  let href: { url: string; text: string; line: number } | null = null;
  const push = (blankOk: boolean) => {
    const pre = '> '.repeat(Math.min(depth, 8));
    const blank = cur.replace(/[\s ]/g, '') === '';
    const line = blank ? pre.trimEnd() : pre + cur;
    if (blank ? blankOk && lines.length > 0 && lines[lines.length - 1] !== line : true) {
      lines.push(line);
    }
    cur = '';
    start = true;
  };
  const end = () => {
    if (cur !== '') {
      push(true);
    }
  };
  const src = cut(cut(html.replace(/<(style|script)\b[\s\S]*?(<\/\1>|$)/gi, ''), 'head'), 'title')
    .slice(0, 1e6) // a cap on the work; [^<>] below is what stops the slow scan on broken tags
    .replace(/<[^<>]*$/, '');
  for (const [tok] of src.matchAll(/<[^<>]*>|[^<]+|</g)) {
    if (tok[0] !== '<' || tok.length === 1) {
      let t = tok.replace(/[ \t\r\n\f]+/g, ' ');
      if (start) {
        t = t.replace(/^ /, '');
      }
      if (t) {
        t = decode(t);
        cur += t;
        if (href) {
          href.text += t;
        }
        start = false;
      }
      continue;
    }
    const m = /^<(\/?)([a-z][a-z0-9]*)/i.exec(tok);
    if (!m) {
      continue;
    }
    const close = !!m[1];
    const tag = m[2].toLowerCase();
    if (tag === 'br') {
      push(true);
    } else if (tag === 'a') {
      if (close) {
        const text = href?.text.trim();
        if (href && text && href.line === lines.length && !sameLink(text, href.url)) {
          cur += ` <${href.url}>`;
        }
        href = null;
      } else {
        const h = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tok);
        const url = decode(h?.[1] ?? h?.[2] ?? h?.[3] ?? '').trim();
        href = /^(https?:|mailto:)/i.test(url) ? { url, text: '', line: lines.length } : null;
      }
    } else if (tag === 'blockquote') {
      end();
      depth = Math.max(0, depth + (close ? -1 : 1));
    } else if (blocks.has(tag)) {
      end();
      if (tag === 'ul' || tag === 'ol') {
        close ? lists.pop() : lists.push({ n: 0, ol: tag === 'ol' });
      } else if (tag === 'li' && !close) {
        const l = lists[lists.length - 1];
        cur = l?.ol ? `${++l.n}. ` : '- ';
      }
    }
  }
  end();
  return lines.join('\n').replace(/ /g, ' ');
}

const quoteStart = /^\s*(on\b.*\bwrote:|.*\bkirjoitti:|-+\s*original message\s*-+)\s*$/i;

/** the mail's own words: quoted replies removed, whitespace squeezed, at most 4096 chars */
export function ownText(text: string): string {
  const lines = text.split(/\r?\n/);
  const end = lines.findIndex(
    (l, i) =>
      quoteStart.test(l) ||
      (/^\s*from:/i.test(l) && lines.slice(i + 1, i + 5).some((x) => /^\s*(sent|date):/i.test(x))),
  );
  return (end < 0 ? lines : lines.slice(0, end))
    .filter((l) => !l.startsWith('>'))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 4096);
}
