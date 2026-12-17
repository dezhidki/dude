// Search words (from:ann, -is:unread, "exact phrase", larger:10mb, newer_than:3d), read once for the three places
// that answer them: the IMAP search (criteria.ts), the index (searchdb.ts) and the screens' own check (web/search.ts).
// Pure: the screens import it from here, as the packaged app ships only desktop/*.ts.

/** one search word: `-from:"Ann Lee"` is { neg: true, k: 'from', v: 'Ann Lee' }; a plain word has k '' */
export interface Term {
  neg: boolean;
  k: string;
  v: string;
}

export function terms(q: unknown): Term[] {
  return (String(q || '').match(/-?\w+:"[^"]*"|-?\w+:\S+|-?"[^"]*"|\S+/g) || []).map((tok) => {
    const neg = tok.startsWith('-'),
      t = neg ? tok.slice(1) : tok,
      key = /^(\w+):/.exec(t);
    return { neg, k: key ? key[1].toLowerCase() : '', v: (key ? t.slice(key[0].length) : t).replace(/^"|"$/g, '') };
  });
}

/** the text without its accents (é is e, ö is o): what search matches on */
export const unaccent = (s: unknown) =>
  String(s)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

/** "3d", "2w", "6m", "1y" as the moment that long ago (a month is 30 days), or null */
export function ago(v: string): number | null {
  const m = /^(\d+)([dwmy])$/.exec(v);
  return m ? Date.now() - { d: 1, w: 7, m: 30, y: 365 }[m[2] as 'd'] * +m[1] * 864e5 : null;
}

/** "10mb", "1.5k", "200" as bytes, or null */
export function bytes(v: string): number | null {
  const m = /^(\d+(?:\.\d+)?)([kmg]?)b?$/i.exec(v);
  return m ? +m[1] * { '': 1, k: 1024, m: 1048576, g: 1073741824 }[m[2].toLowerCase() as ''] : null;
}
