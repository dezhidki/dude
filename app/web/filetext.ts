// An attachment's text for an ai: command's read: plain kinds as they are, html without its tags, a PDF's text.
// Pure, no DOM: the tests load it under node.

const MAX = 20000;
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
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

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

/** an attachment's text, cut at 20 000 characters; null when no text can be got */
export async function fileText(name: string, type: string, base64: string): Promise<string | null> {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const kind = kindOf(name, type);
  let text: string;
  if (kind === 'text') {
    text = new TextDecoder().decode(bytes);
  } else if (kind === 'html') {
    // ponytail: regex strip; DOMParser if html attachments read badly
    text = new TextDecoder()
      .decode(bytes)
      .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, '')
      .replace(/<[^>]*>/g, '')
      .replace(/&(amp|lt|gt|quot|apos|nbsp|#39);/g, (_, e: string) => ENTITIES[e]);
  } else if (kind === 'pdf') {
    text = await pdfText(bytes);
  } else {
    return null;
  }
  text = text.trim();
  if (!text) {
    return null;
  }
  return text.length > MAX ? `${text.slice(0, MAX)}\n[cut]` : text;
}

// ponytail: Flate streams and literal strings only; hex strings, ToUnicode maps and other filters give null
async function pdfText(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const raw = new TextDecoder('latin1').decode(bytes),
    out: string[] = [];
  // latin1 keeps one character per byte: an index in raw is one in bytes
  for (const m of raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/dg)) {
    const [start, end] = m.indices?.[1] ?? [0, 0],
      part = bytes.subarray(start, end);
    try {
      const inflated = await new Response(
        new Blob([part]).stream().pipeThrough(new DecompressionStream('deflate')),
      ).arrayBuffer();
      out.push(shown(new TextDecoder('latin1').decode(inflated)));
    } catch {
      // not Flate, or broken: skipped
    }
  }
  return out.join('\n').replace(/\n\s*\n/g, '\n');
}

const unesc = (s: string) => s.replace(/\\([()\\n])/g, (_, c: string) => (c === 'n' ? '\n' : c));
const STR = /\(((?:\\.|[^\\)])*)\)/g;

/** the text a content stream shows: Tj and TJ strings, a line at Td, TD, T* and ' */
function shown(ops: string): string {
  let text = '';
  for (const m of ops.matchAll(
    /\[((?:\((?:\\.|[^\\)])*\)|[^\]])*)\]\s*TJ|\(((?:\\.|[^\\)])*)\)\s*(Tj|')|(?:Td|TD|T\*)(?![A-Za-z])/g,
  )) {
    if (m[1] !== undefined) {
      text += [...m[1].matchAll(STR)].map((s) => unesc(s[1])).join('');
    } else if (m[2] !== undefined) {
      text += (m[3] === "'" ? '\n' : '') + unesc(m[2]);
    } else {
      text += '\n';
    }
  }
  return text;
}
