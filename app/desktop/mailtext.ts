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

/** html to text: block tags become newlines, other tags go, entities decode; a <blockquote> line starts with "> " (nested: "> > ") */
export function htmlText(html: string): string {
  let depth = 0; // the "> " prefix stops at 8 levels, so a deep pile of tags cannot grow the text without bound
  const text = cut(cut(html.replace(/<(style|script)\b[\s\S]*?(<\/\1>|$)/gi, ''), 'head'), 'title')
    .slice(0, 1e6) // a cap on the work; [^<>] below is what stops the slow scan on broken tags
    .replace(/<[^<>]*$/, '')
    .replace(
      /<(\/?)(p|div|br|tr|td|th|li|ul|ol|table|h[1-6]|pre|hr|blockquote)\b[^<>]*>/gi,
      (_, close: string, tag: string) => {
        if (tag.toLowerCase() === 'blockquote') {
          depth = Math.max(0, depth + (close ? -1 : 1));
        }
        return `\n${'> '.repeat(Math.min(depth, 8))}`;
      },
    )
    .replace(/<[^<>]*>/g, '')
    .replace(/&(#\d+|#x[0-9a-f]+|amp|lt|gt|quot|apos|nbsp);/gi, (_, e: string) => {
      if (e[0] !== '#') {
        return entities[e.toLowerCase()];
      }
      const cp = e[1].toLowerCase() === 'x' ? Number.parseInt(e.slice(2), 16) : Number(e.slice(1));
      return cp <= 0x10ffff && (cp < 0xd800 || cp > 0xdfff) ? String.fromCodePoint(cp) : ' ';
    });
  // a run of empty lines (or bare "> ") shrinks to one empty line, and none stays right above a quote
  return text
    .split('\n')
    .filter(
      (l, i, a) => l.replace(/[>\s]/g, '') || (i > 0 && a[i - 1].replace(/[>\s]/g, '') && !a[i + 1]?.startsWith('>')),
    )
    .map((l) => (l.replace(/[>\s]/g, '') ? l : ''))
    .join('\n');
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
