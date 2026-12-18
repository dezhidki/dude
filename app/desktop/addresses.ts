// A To, Cc or Reply-To list's entries, read once for the window (web/reply.ts, the address rows) and the sender
// (outgoing.ts), so both split a list alike. Pure: the window imports it from here, as the packaged app ships only
// desktop/*.ts.

// an entry: a quoted name ("…", \" and \\ inside), an <address>, or any other character but , ; and a line break. A
// quote at an entry's start that isn't closed yet, and has no < after it, runs to the end: its commas are still the
// name's, being typed. One with an <address> after it is done, and holds no address after that
const ENTRY = /\s*"(?:[^"\\<]|\\.)*$|(?:"(?:[^"\\]|\\.)*"|<[^>]*>|[^,;\r\n])+/g;

/** a list's entries, where they are: the text is s.slice(from, to); end also takes the spaces after it */
export function entries(s: string) {
  const out: { from: number; to: number; end: number }[] = [];
  for (const m of s.matchAll(ENTRY)) {
    const t = m[0].trim();
    if (t) {
      const from = m.index + m[0].indexOf(t);
      out.push({ from, to: from + t.length, end: m.index + m[0].length });
    }
  }
  return out;
}

/** a list's entries: commas and semicolons inside a quoted name or <…> don't split */
export const splitList = (s: unknown) => {
  const t = String(s || '');
  return entries(t).map((e) => t.slice(e.from, e.to));
};
