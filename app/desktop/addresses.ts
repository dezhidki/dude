// A To, Cc or Reply-To list's entries, read once for the window (web/reply.ts, the address rows) and the sender
// (outgoing.ts), so both split a list alike. Pure: the window imports it from here, as the packaged app ships only
// desktop/*.ts. isAddr is the one rule for what goes out: Send refuses the rest, and a saved draft keeps it aside (mail.ts).
import type { Person } from '../web/api.ts';

// an entry: a quoted name ("…", \" and \\ inside), an <address> (no < in it: a < that never closes is read once), or
// any other character but , ; and a line break. A quote at an entry's start that isn't closed yet, and has no < after
// it, runs to the end: its commas are still the name's, being typed. One with an <address> after it is done, and holds
// no address after that
const ENTRY = /\s*"(?:[^"\\<]|\\.)*$|(?:"(?:[^"\\]|\\.)*"|<[^<>]*>|[^,;\r\n])+/g;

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

/** one entry as a person: a quoted name loses its quotes and escapes; the address is the last <…>; a (comment) at the
 * end says nothing of where it goes */
export function toPerson(x: string): Person {
  const s = x.replace(/\s*\([^()]*\)$/, ''),
    m = /^(.*)<([^<>]+)>$/.exec(s);
  if (!m) {
    return { name: '', address: s };
  }
  const n = (m[1] as string).trim(),
    q = /^"(.*)"$/.exec(n);
  return { name: q ? (q[1] as string).replace(/\\(.)/g, '$1') : n, address: (m[2] as string).trim() };
}

/** an entry that can go out: an address (its local part quoted or not), after no name or a name whose quotes close and
 * that has no < or > outside them (Al <a@x.fi> <b@y.fi> would show b@y.fi and go to a@x.fi); a group's name before it
 * (list: a@x.fi, b@y.fi;) is no part of it */
export const isAddr = (x: string) => {
  const s = x.replace(/^[^"<>@,;:]+:\s*/, ''),
    p = toPerson(s),
    name = p.name ? s.slice(0, s.lastIndexOf('<')).trim() : '';
  return (
    /^(?:[^\s@<>"]+|"(?:[^"\\]|\\.)*")@[^\s@<>"]+$/.test(p.address) && /^(?:[^"<>]|"(?:[^"\\]|\\.)*")*$/.test(name)
  );
};

/** people as a To box holds them: a name that would split or misread is quoted, its " and \\ escaped, and a line
 * break in it (an encoded word can decode to one) is a space: the box is one line */
export const addrList = (a: Person[] | null | undefined) =>
  (a || [])
    .filter((p) => p.address) // someone with none (a Bcc'd mail's undisclosed-recipients) can't be written to
    .map(({ name, address }) => {
      const n = (name || '').replace(/[\r\n]+/g, ' ');
      return n
        ? `${/[,;"<>@()[\]:\\]|^\s|\s$/.test(n) ? `"${n.replace(/["\\]/g, '\\$&')}"` : n} <${address}>`
        : address;
    })
    .join(', ');

/** a Message-ID as mailparser spells it (trimmed, <> added where the sender left them off), so the envelope's, which is
 * as written, and the window's compare; undefined for none */
export function mid(s?: string | null): string | undefined {
  const v = (s || '').trim();
  return v ? `${v.startsWith('<') ? '' : '<'}${v}${v.endsWith('>') ? '' : '>'}` : undefined;
}

/** a conversation's or a kept mail's Message-IDs: its mids, else (one from before mids, 0.5.15, or a search row) its
 * row's newest mail's */
export const midsOf = (t: { mids?: string[]; messageId?: string }) =>
  (t.mids?.length ? t.mids : [t.messageId]).filter(Boolean) as string[];
