// Search words: from: to: subject: domain: is:unread is:starred is:list,
// "exact phrase", -word to exclude, plain words anywhere. matchQuery(conversation, words) says
// whether one conversation matches: for splits and the demo's search. Also loaded by search.test.js.
import type { Folder, Person, Thread } from './api.ts';

const SIZE: Record<string, number> = { '': 1, k: 1024, m: 1048576, g: 1073741824 };

function matchQuery(t: Partial<Thread>, q: unknown) {
  const toks = String(q || '').match(/-?\w+:"[^"]*"|-?\w+:\S+|-?"[^"]*"|\S+/g) || [];
  const lc = (x: unknown) => String(x || '').toLowerCase();
  const who = (p: Person | undefined) => lc(`${p?.name} ${p?.address}`);
  return toks.every((tok) => {
    const neg = tok.startsWith('-');
    if (neg) {
      tok = tok.slice(1);
    }
    let [k, v] = /^\w+:/.test(tok)
      ? [tok.slice(0, tok.indexOf(':')).toLowerCase(), tok.slice(tok.indexOf(':') + 1)]
      : ['', tok];
    v = lc(v.replace(/^"|"$/g, ''));
    let ok: boolean;
    if (k === 'from') {
      ok = who(t.from).includes(v);
    } else if (k === 'domain') {
      const d = lc(t.from?.address).split('@')[1] || '',
        w = v.replace(/^@/, '');
      ok = !w || d === w || d.endsWith(`.${w}`); // example.com, or mail.example.com, not badexample.com
    } else if (k === 'to' || k === 'cc' || k === 'bcc') {
      ok = (t.to || []).some((p) => who(p).includes(v));
    } else if (k === 'subject') {
      ok = lc(t.subject).includes(v);
    } else if (k === 'is') {
      ok =
        v === 'unread'
          ? !!t.unread
          : v === 'read'
            ? !t.unread
            : v === 'starred'
              ? !!t.starred
              : v === 'list'
                ? !!t.list
                : false;
    } else if (k === 'has') {
      ok = /^attachments?$/.test(v) ? !!t.atts?.length : v === 'list' ? !!t.list : false;
    } else if (k === 'filename') {
      ok = (t.atts || []).some((a) => lc(a.name).includes(v));
    } else if (k === 'larger' || k === 'smaller') {
      const m = /^(\d+(?:\.\d+)?)([kmg]?)b?$/.exec(v),
        n = m ? +(m[1] as string) * (SIZE[m[2] as string] as number) : 0;
      ok = !!m && (k === 'larger' ? (t.size || 0) > n : (t.size || 0) < n);
    } else {
      ok = `${lc(t.subject)} ${lc(t.snippet)} ${who(t.from)}`.includes(v);
    }
    return neg ? !ok : ok;
  });
}

export interface Hint {
  label: string;
  hint: string;
  insert: string;
  /** a room for an event's where: taking it picks the room */
  room?: Person;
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
/** what an empty box offers: the common words, so nobody has to remember them */
const FIRST = ['from:', 'to:', 'subject:', 'in:', 'is:', 'has:', 'before:', 'after:'];
const opHint = ([label, hint]: [string, string]) => ({ label, hint, insert: label });

/** What to offer for the word under the caret; start..end is that word, after a leading '-'. */
function completions(
  text: string,
  caret: number,
  ctx: { people: (q: string, max?: number) => Person[]; folders: Folder[]; gmail: boolean },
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
    items = OPS.filter(([o]) => FIRST.includes(o)).map(opHint);
  }
  return items.length ? { start, end, items } : null;
}

// no DOM here, so not core.ts's fold
const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const roomWords = (q: string) => fold(q).split(/\s+/).filter(Boolean);

/** the folded name has w at the start of a word: "a1" in "konemiehentie 2, a106" */
function atWordStart(n: string, w: string) {
  for (let i = n.indexOf(w); i >= 0; i = n.indexOf(w, i + 1)) {
    if (!i || !/[a-z0-9]/.test(n[i - 1] as string)) {
      return true;
    }
  }
  return false;
}

/** how many typed words start a word of the room's name */
const roomLead = (name: string, q: string) => {
  const n = fold(name);
  return roomWords(q).filter((w) => atWordStart(n, w)).length;
};

/** the rooms whose name has every typed word, in any order; those with more words starting one first, else the list's order */
function matchRooms(rooms: Person[], q: string, max = 8): Person[] {
  const words = roomWords(q);
  return rooms
    .filter((r) => words.every((w) => fold(r.name).includes(w)))
    .map((r) => ({ r, lead: roomLead(r.name, q) }))
    .sort((a, b) => b.lead - a.lead)
    .slice(0, max)
    .map((x) => x.r);
}

/** the where text still names the room */
const keepsRoom = (where: string, room: Person) => !!room.name && fold(where).includes(fold(room.name));

/** an edit of where frees the room: the text named it and no longer does, or is empty */
const dropsRoom = (was: string, now: string, room: Person) =>
  !now.trim() || (keepsRoom(was, room) && !keepsRoom(now, room));

export { completions, dropsRoom, keepsRoom, matchQuery, matchRooms, roomLead };
