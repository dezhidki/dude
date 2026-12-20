// An attachment's text for an ai: command's read: plain kinds as they are, html without its tags, a PDF's text.
// Pure, no DOM: the tests load it under node. The window runs it in filetext-worker.ts, killed after 3 s on one read.
// Every scan here is linear in its input: a crafted file must not hold the worker for long, nor swell it.

const MAX = 20000;
const TEXT_BYTES = 1 << 20; // a text or html file: only its first 1 MB is read
const STREAM_BYTES = 2 << 20; // a PDF stream: only its first 2 MB inflated
const PDF_BYTES = 8 << 20; // a PDF: 8 MB inflated in all
const TEXT = new Set(['txt', 'csv', 'ics', 'md', 'eml']);
const TYPES: Record<string, 'text' | 'html' | 'pdf'> = {
  'text/plain': 'text',
  'text/csv': 'text',
  'text/calendar': 'text',
  'text/markdown': 'text',
  'message/rfc822': 'text',
  'text/html': 'html',
  'application/pdf': 'pdf',
};
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function kindOf(name: string, type: string) {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '';
  if (TEXT.has(ext)) {
    return 'text';
  }
  if (ext === 'html' || ext === 'htm') {
    return 'html';
  }
  return ext === 'pdf' ? 'pdf' : TYPES[type.split(';')[0].trim().toLowerCase()];
}

/** text cut at 20 000 characters, with [cut] when it was longer */
export const cut = (text: string) => (text.length > MAX ? `${text.slice(0, MAX)}\n[cut]` : text);

/** an attachment's text, cut at 20 000 characters; null when no text can be got */
export async function fileText(name: string, type: string, base64: string): Promise<string | null> {
  const kind = kindOf(name, type);
  if (!kind) {
    return null;
  }
  const s = atob(base64),
    bytes = new Uint8Array(kind === 'pdf' ? s.length : Math.min(s.length, TEXT_BYTES));
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = s.charCodeAt(i);
  }
  let text =
    kind === 'pdf'
      ? await pdfText(bytes)
      : kind === 'html'
        ? htmlText(new TextDecoder().decode(bytes))
        : new TextDecoder().decode(bytes);
  text = text.trim();
  // a binary file, or a PDF's font read as text: mostly control characters
  let junk = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    junk += c < 9 || (c > 13 && c < 32) || c === 0xfffd ? 1 : 0;
  }
  return text && junk <= text.length / 10 ? cut(text) : null;
}

// ponytail: regex strip; DOMParser if html attachments read badly
function htmlText(html: string): string {
  // matched in html itself, any case: a lower-cased copy can be longer (İ is two), so its offsets would be off
  const open = /<(script|style)\b/gi;
  let out = '',
    i = 0;
  // <script> and <style> blocks dropped; one never closed drops the rest
  for (let m = open.exec(html); m; m = open.exec(html)) {
    out += html.slice(i, m.index);
    const close = new RegExp(`</${m[1]}`, 'gi');
    close.lastIndex = m.index;
    const end = close.exec(html)?.index ?? -1;
    i = end < 0 ? html.length : html.indexOf('>', end) + 1 || html.length;
    open.lastIndex = i;
  }
  out += html.slice(i);
  return out
    .replace(/<[^<>]*>/g, '')
    .replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(amp|lt|gt|quot|apos|nbsp));/gi, (e, d, x, name) => {
      const n = d ? Number(d) : x ? parseInt(x, 16) : -1;
      return n < 0 ? ENTITIES[name.toLowerCase()] : n <= 0x10ffff ? String.fromCodePoint(n) : e;
    });
}

// a stream that holds no page text: a font, an image, object and xref streams, an embedded file, metadata
const NOT_TEXT =
  /\/Length[123]\b|\/Subtype\s*\/(Image|Type1C|CIDFontType0C|OpenType)\b|\/Type\s*\/(ObjStm|XRef|EmbeddedFile|Metadata)\b/;

// ponytail: Flate streams and literal strings only; hex strings, ToUnicode maps and other filters give null
async function pdfText(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const raw = new TextDecoder('latin1').decode(bytes); // one character per byte: an index in raw is one in bytes
  let text = '',
    left = PDF_BYTES,
    i = 0;
  const until = Date.now() + 2000; // past 2 s, what was got so far: the window kills the worker at 3 s
  while (left > 0 && text.length < MAX && Date.now() < until) {
    const at = raw.indexOf('stream', i);
    if (at < 0) {
      break;
    }
    const nl = raw[at + 6] === '\r' ? at + 7 : at + 6;
    if (raw[nl] !== '\n' || raw.startsWith('end', at - 3)) {
      i = at + 6;
      continue;
    }
    const end = raw.indexOf('endstream', nl);
    if (end < 0) {
      break;
    }
    // the stream's dictionary: what comes after its obj, within the 2 000 characters before it
    const head = raw.slice(Math.max(i, at - 2000), at),
      dict = head.slice(head.lastIndexOf('obj') + 1);
    i = end + 9;
    if (end - nl < 3 || NOT_TEXT.test(dict)) {
      continue;
    }
    const inflated = await inflate(bytes.subarray(nl + 1, end), Math.min(left, STREAM_BYTES));
    left -= inflated.length;
    text += shown(new TextDecoder('latin1').decode(inflated));
  }
  return text.replace(/\n\s*\n/g, '\n');
}

/** a Flate stream inflated, at most cap bytes of it; what came before an error (not Flate, or broken) */
async function inflate(part: Uint8Array<ArrayBuffer>, cap: number): Promise<Uint8Array> {
  let at = 0;
  // fed 4 kB at a time: one chunk inflates to 4 MB at most, so the cap holds while it is read
  const src = new ReadableStream<Uint8Array<ArrayBuffer>>(
    {
      pull: (c) => {
        if (at >= part.length) {
          return c.close();
        }
        c.enqueue(part.subarray(at, at + 4096));
        at += 4096;
      },
    },
    { highWaterMark: 0 },
  );
  const r = src.pipeThrough(new DecompressionStream('deflate')).getReader(),
    out: Uint8Array[] = [];
  let n = 0;
  try {
    while (n < cap) {
      const { done, value } = await r.read();
      if (done) {
        break;
      }
      out.push(value.subarray(0, cap - n));
      n += out[out.length - 1].length;
    }
  } catch {
    // not Flate, or broken: what came is kept
  }
  r.cancel().catch(() => {});
  const all = new Uint8Array(n);
  let to = 0;
  for (const b of out) {
    all.set(b, to);
    to += b.length;
  }
  return all;
}

const ESC: Record<string, string> = { n: '\n', r: '', t: ' ', b: '', f: '' };
const OP = /[A-Za-z*'"]/;

/** the text a content stream shows: Tj and TJ strings, a line at Td, TD, T*, ' and ". One pass, no backtracking */
function shown(ops: string): string {
  let text = '',
    strs: string[] = [];
  for (let i = 0; i < ops.length; ) {
    const c = ops[i];
    if (c === '(') {
      // a literal string: nested parentheses kept, escapes undone
      let depth = 1,
        s = '',
        j = i + 1;
      for (; j < ops.length; j++) {
        const d = ops[j];
        if (d === '\\') {
          const e = ops[++j] ?? '';
          const oct = /^[0-7]{1,3}/.exec(ops.slice(j, j + 3))?.[0];
          if (oct) {
            s += String.fromCharCode(parseInt(oct, 8));
            j += oct.length - 1;
          } else {
            s += e in ESC ? ESC[e] : e === '\n' || e === '\r' ? '' : e;
          }
        } else if (d === '(') {
          depth++;
          s += d;
        } else if (d === ')' && !--depth) {
          break;
        } else {
          s += d;
        }
      }
      if (depth) {
        break; // never closed: the rest is not text
      }
      strs.push(s);
      i = j + 1;
    } else if (c === '/') {
      // a name, not an operator
      for (i++; i < ops.length && !/[\s/[\]()<>{}%]/.test(ops[i]); i++) {}
    } else if (OP.test(c)) {
      let j = i + 1;
      while (j < ops.length && OP.test(ops[j])) {
        j++;
      }
      const op = ops.slice(i, j);
      if (op === 'Tj' || op === 'TJ') {
        text += strs.join('');
      } else if (op === "'" || op === '"') {
        text += `\n${strs.join('')}`;
      } else if (op === 'Td' || op === 'TD' || op === 'T*') {
        text += '\n';
      }
      strs = [];
      i = j;
    } else {
      i++;
    }
  }
  return text;
}
