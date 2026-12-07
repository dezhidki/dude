import type { Msg, Person } from './api.ts';

type M = Pick<Msg, 'from' | 'to' | 'cc' | 'replyTo'> & { bcc?: Person[] };
const low = (a: string | undefined) => (a || '').toLowerCase();
const addrOf = (s: string) => low(/<([^>]+)>/.exec(s)?.[1] || s.trim());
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

/** The Reply-To the RTA switch sets: you, then To, then Cc, without repeats. */
export function replyAllOf(me: string, to: string, cc: string) {
  const split = (s: string) => (s.match(/(?:"[^"]*"|<[^>]*>|[^,;])+/g) || []).map((x) => x.trim()).filter(Boolean);
  return uniq([me, ...split(to), ...split(cc)], addrOf).join(', ');
}

/** The RTA Reply-To, or nothing when there is a Bcc: RTA and Bcc never mix. */
export const rtaReplyTo = (on: boolean | undefined, me: string, to: string, cc: string, bcc: string) =>
  on && !bcc.trim() ? replyAllOf(me, to, cc) : undefined;

/** True when the mail's Reply-To is you plus its To and Cc, i.e. it was sent with RTA. */
export function rtaOf(m: M, me: string) {
  if (!m.replyTo?.length || m.bcc?.length) {
    return false; // RTA and Bcc never mix
  }
  const want = new Set([me, ...(m.to || []).map(addr), ...(m.cc || []).map(addr)]);
  const got = new Set(m.replyTo.map(addr));
  return got.size === want.size && [...got].every((a) => want.has(a));
}
