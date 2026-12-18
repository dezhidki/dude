import type { Msg, Person } from './api.ts';

type M = Pick<Msg, 'from' | 'to' | 'cc' | 'replyTo' | 'bcc'>;
const low = (a: string | undefined) => (a || '').toLowerCase();
const uniq = <T>(xs: T[], key: (x: T) => string) => {
  const seen = new Set<string>();
  return xs.filter((x) => !seen.has(key(x)) && seen.add(key(x)));
};
const addr = (p: Person) => low(p.address);

/** Who a reply goes to. A Reply-To that differs from From (a mail without one has none; dude reads the header itself) wins over From. */
export function replyRecipients(m: M, mode: 'reply' | 'replyall', me: string) {
  const notMe = (p: Person | undefined): p is Person => !!p && low(p.address) !== me;
  const all = (m.replyTo || []).filter((p) => p.address); // no address (`<>`, group): not a Reply-To
  const rt = all.filter(notMe);
  const rtSet = new Set(all.map(addr));
  const custom = low(m.from.address) !== me && rt.length > 0 && !(rtSet.size === 1 && rtSet.has(low(m.from.address)));
  if (mode === 'reply') {
    if (custom) {
      return { to: uniq(rt, addr), cc: [] };
    }
    return { to: low(m.from.address) === me ? m.to || [] : [m.from], cc: [] };
  }
  const to = custom ? uniq(rt, addr) : uniq([m.from].filter(notMe), addr);
  const rest = uniq([...(custom ? [] : [m.from]), ...(m.to || []), ...(m.cc || [])].filter(notMe), addr);
  if (custom) {
    const used = new Set(to.map(addr));
    return { to, cc: rest.filter((p) => !used.has(addr(p))) };
  }
  const everyone = uniq([m.from, ...(m.to || []), ...(m.cc || [])].filter(notMe), addr);
  return { to: everyone.slice(0, 1), cc: everyone.slice(1) };
}

// an entry: a quoted name ("…", \" and \\ inside), an <address>, or any other character but , and ;. A quote at an
// entry's start that isn't closed yet runs to the end: its commas are still the name's
const ENTRY = /\s*"(?:[^"\\]|\\.)*$|(?:"(?:[^"\\]|\\.)*"|<[^>]*>|[^,;])+/g;

/** a To, Cc or Reply-To box's entries, where they are: the text is s.slice(from, to); end also takes the spaces after it */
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

/** a box's entries: commas and semicolons inside a quoted name or <…> don't split */
export const splitList = (s: unknown) => {
  const t = String(s || '');
  return entries(t).map((e) => t.slice(e.from, e.to));
};

/** one entry as a person: a quoted name loses its quotes and escapes; the address is the last <…> */
export function toPerson(x: string): Person {
  const m = /^(.*)<([^<>]+)>$/.exec(x);
  if (!m) {
    return { name: '', address: x };
  }
  const n = (m[1] as string).trim(),
    q = /^"(.*)"$/.exec(n);
  return { name: q ? (q[1] as string).replace(/\\(.)/g, '$1') : n, address: (m[2] as string).trim() };
}

/** a box's entries as people: "Doe, Jane" <j@x.fi> is one */
export const toPeople = (s: unknown): Person[] => splitList(s).map(toPerson);
const addrOf = (s: string) => low(toPerson(s).address);
const othersIn = (me: string, to: string) => uniq(splitList(to), addrOf).filter((x) => addrOf(x) !== addrOf(me));

/** The Reply-To the RTA switch sets: you, then To, then Cc, without repeats. A lone To is the one who replies, so it is left out, unless it is the mailing list. */
export function replyAllOf(me: string, to: string, cc: string, list?: string) {
  const others = othersIn(me, to);
  const keep = others.length > 1 || (!!list && others.length === 1 && addrOf(others[0]) === addrOf(list));
  return uniq([me, ...(keep ? others : []), ...splitList(cc)], addrOf).join(', ');
}

/** The RTA Reply-To, or nothing when there is a Bcc: RTA and Bcc never mix. */
export const rtaReplyTo = (on: boolean | undefined, me: string, to: string, cc: string, bcc: string, list?: string) =>
  on && !bcc.trim() ? replyAllOf(me, to, cc, list) : undefined;

/** A saved draft's list: its lone To, when its Reply-To kept it. */
export function keptList(me: string, to: string, replyTo: string) {
  const others = othersIn(me, to);
  return others.length === 1 && splitList(replyTo).some((x) => addrOf(x) === addrOf(others[0])) ? others[0] : undefined;
}

/** True when the mail's Reply-To is what RTA sets (or set before 0.5.4: you plus all of To and Cc). */
export function rtaOf(m: M, me: string) {
  if (!m.replyTo?.length || m.bcc?.length) {
    return false; // RTA and Bcc never mix
  }
  const to = [...new Set((m.to || []).map(addr))].filter((a) => a !== me);
  const cc = (m.cc || []).map(addr);
  const got = new Set(m.replyTo.map(addr));
  const is = (want: Set<string>) => got.size === want.size && [...got].every((a) => want.has(a));
  return is(new Set([me, ...(to.length > 1 ? to : []), ...cc])) || is(new Set([me, ...to, ...cc]));
}
