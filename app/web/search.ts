// Search words: from: to: subject: domain: is:unread is:starred is:list,
// "exact phrase", -word to exclude, plain words anywhere. matchQuery(conversation, words) says
// whether one conversation matches: for splits and the demo's search. Also loaded by search.test.js. `me` is the
// signed-in address, which from:me, to:me, cc:me and bcc:me mean (as in Gmail), not a name with "me" in it.
import { bytes, terms, unaccent } from '../desktop/query.ts';
import type { Folder, Person, Thread } from './api.ts';

const IS = new Map<string, (t: Partial<Thread>) => boolean>([
  ['unread', (t) => !!t.unread],
  ['read', (t) => !t.unread],
  ['starred', (t) => !!t.starred],
  ['list', (t) => !!t.list],
]);

function matchQuery(t: Partial<Thread>, q: unknown, me = '') {
  const lc = (x: unknown) => String(x || '').toLowerCase();
  return terms(q).every(({ neg, k, v: typed }) => {
    const v = lc(typed);
    const who = (p: Person | undefined) =>
      v === 'me' && me ? lc(p?.address) === lc(me) : lc(`${p?.name} ${p?.address}`).includes(v);
    let ok: boolean;
    if (k === 'from') {
      ok = who(t.from);
    } else if (k === 'domain') {
      const d = lc(t.from?.address).split('@')[1] || '',
        w = v.replace(/^@/, '');
      ok = !w || d === w || d.endsWith(`.${w}`); // example.com, or mail.example.com, not badexample.com
    } else if (k === 'to' || k === 'cc' || k === 'bcc') {
      ok = (t.to || []).some(who);
    } else if (k === 'subject') {
      ok = lc(t.subject).includes(v);
    } else if (k === 'is') {
      ok = IS.get(v)?.(t) ?? false;
    } else if (k === 'has') {
      ok = /^attachments?$/.test(v) ? !!t.atts?.length : v === 'list' ? !!t.list : false;
    } else if (k === 'filename') {
      ok = (t.atts || []).some((a) => lc(a.name).includes(v));
    } else if (k === 'larger' || k === 'smaller') {
      const n = bytes(v);
      ok = n !== null && (k === 'larger' ? (t.size || 0) > n : (t.size || 0) < n);
    } else {
      ok = `${lc(t.subject)} ${lc(t.snippet)} ${lc(t.from?.name)} ${lc(t.from?.address)}`.includes(v);
    }
    return neg ? !ok : ok;
  });
}

export interface Hint {
  label: string;
  hint: string;
  insert: string;
  /** a recent search's: taking it runs it */
  run?: boolean;
}

const OPS: [string, string][] = [
  ['from:', 'who sent'],
  ['to:', 'who got it'],
  ['cc:', 'in copy'],
  ['bcc:', 'in blind copy'],
  ['subject:', 'in subject'],
  ['in:', 'folder'],
  ['label:', 'gmail label'],
  ['is:', 'unread, read, starred'],
  ['has:', 'attachment'],
  ['filename:', 'file name'],
  ['larger:', 'size, like 5M'],
  ['smaller:', 'size, like 1M'],
  ['before:', 'date, like 2025/06/01'],
  ['after:', 'date, like 2025/06/01'],
  ['older_than:', 'like 3d'],
  ['newer_than:', 'like 1m'],
  ['domain:', "sender's domain"],
];
/** what an empty box offers after the recent searches: the common words, so nobody has to remember them */
const FIRST = ['from:', 'to:', 'subject:', 'in:', 'is:', 'has:', 'before:', 'after:'];
const opHint = ([label, hint]: [string, string]) => ({ label, hint, insert: label });

/** What to offer for the word under the caret; start..end is that word, after a leading '-'. */
function completions(
  text: string,
  caret: number,
  ctx: { people: (q: string, max?: number) => Person[]; folders: Folder[]; gmail: boolean; recent: string[] },
): { start: number; end: number; items: Hint[] } | null {
  let start = caret;
  while (start > 0 && !/\s/.test(text[start - 1] as string)) {
    start--;
  }
  if (text[start] === '-') {
    start++;
  }
  let end = caret;
  while (end < text.length && !/\s/.test(text[end] as string)) {
    end++;
  }
  const word = text.slice(start, caret);
  const m = /^(\w+):"?(.*)$/.exec(word);
  let items: Hint[] = [];
  if (m) {
    const op = (m[1] as string).toLowerCase(),
      q = (m[2] as string).toLowerCase();
    const one = (v: string, hint = '', label = v) => ({ label, hint, insert: `${op}:${/\s/.test(v) ? `"${v}"` : v} ` });
    let vals: Hint[] = [];
    if (op === 'from' || op === 'to' || op === 'cc' || op === 'bcc') {
      vals = ctx.people(q).map((p) => one(p.address, p.address, p.name || p.address));
    } else if (op === 'domain') {
      // every known domain, best known first; the first 6 that fit
      const all = new Set(ctx.people('', Infinity).map((p) => p.address.split('@')[1]?.toLowerCase()));
      vals = [...all]
        .filter((d) => d?.startsWith(q))
        .slice(0, 6)
        .map((d) => one(d as string));
    } else if (op === 'is') {
      vals = ['unread', 'read', 'starred'].map((v) => one(v));
    } else if (op === 'has') {
      vals = [one('attachment')];
    } else if (op === 'in') {
      const roles = ctx.gmail
        ? ['inbox', 'sent', 'drafts', 'spam', 'trash', 'anywhere']
        : ['inbox', 'done', 'sent', 'drafts', 'spam', 'trash', 'all'];
      vals = [...roles, ...(ctx.gmail ? [] : ctx.folders.map((f) => f.path))].map((v) => one(v));
    } else if (op === 'label' && ctx.gmail) {
      vals = ctx.folders.map((f) => one(f.path.toLowerCase().replace(/[\s/]+/g, '-'), '', f.path));
    }
    const lc = (h: Hint) => h.insert.slice(op.length + 1).replace(/^"/, '');
    items = vals.filter(
      (h) => op === 'from' || op === 'to' || op === 'cc' || op === 'bcc' || lc(h).toLowerCase().startsWith(q),
    );
  } else if (/^[a-z_]+$/i.test(word)) {
    items = OPS.filter(([o]) => o.startsWith(word.toLowerCase()) && (o !== 'label:' || ctx.gmail)).map(opHint);
  } else if (!text.trim()) {
    items = [
      ...ctx.recent.map((q) => ({ label: q, hint: 'recent', insert: q, run: true })),
      ...OPS.filter(([o]) => FIRST.includes(o)).map(opHint),
    ];
  }
  return items.length ? { start, end, items } : null;
}

/** lower case, without accents: how names and words are compared */
export const fold = (s: unknown) => unaccent(s || '').toLowerCase();

export { completions, matchQuery };
