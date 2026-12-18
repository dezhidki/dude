import { splitList } from '../desktop/addresses.ts';
import type { Msg, Person } from './api.ts';

export { entries, splitList } from '../desktop/addresses.ts';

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

/** an entry that can go out: an address (its local part quoted or not), after no name, a plain one or a wholly quoted
 * one; a group's name before it (list: a@x.fi, b@y.fi;) is no part of it */
export const isAddr = (x: string) => {
  const s = x.replace(/^[^"<>@,;:]+:\s*/, ''),
    p = toPerson(s),
    name = p.name ? s.slice(0, s.lastIndexOf('<')).trim() : '';
  return (
    /^(?:[^\s@<>"]+|"(?:[^"\\]|\\.)*")@[^\s@<>"]+$/.test(p.address) &&
    (!name.includes('"') || /^"(?:[^"\\]|\\.)*"$/.test(name))
  );
};

/** a box's text on one line, as an address row shows it: a line break is a comma, as when it's pasted (pills.ts) */
export const oneLine = (s: string) => s.replace(/\r\n?|\n/g, ', ');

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
