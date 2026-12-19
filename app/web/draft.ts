import { isAddr, splitList } from '../desktop/addresses.ts';

// A save replaces the whole draft, files and all. With a lot of files, saves wait so typing doesn't re-upload them every pause.
const BIG = 1048576,
  GAP = 30000;

export const draftDelay = (fileBytes: number, sinceLastSave: number) =>
  fileBytes > BIG ? Math.max(2000, GAP - sinceLastSave) : 2000;

// A quit or sign-out keeps in localStorage only what the server may lack. Everything else lives in Drafts. Pure: the
// tests load it under node.

/** what these rules read of a mail being written (a Composer) */
type Held = {
  draftUid?: number | null;
  draftKey?: string;
  unsaved?: boolean;
  saving?: boolean;
  /** an old scheduled mail's: its account is not known, so it is saved to no Drafts until C resumes it */
  noAccount?: boolean;
  /** the Message-IDs of its saves since the last whose uid came back: one may have landed, at a quit say */
  pendingIds?: string[];
  files?: { name: string; data: string; saved?: true }[];
  bcc?: string;
};

/** the draft key in a saved copy's Message-ID */
export const draftKeyOf = (id?: string) => /^<dude\.draft\.(\w+)\./.exec(id || '')?.[1];

/** the server may lack its last words: never saved to Drafts, its last save failed, or one is on its way */
const lacks = (c: Held) => !c.draftUid || !!c.unsaved || !!c.saving;

/** a mail the server may lack the last words of, or whose Bcc holds an entry that isn't an address, which no copy in
 * Drafts keeps (desktop/mail.ts lostOf) */
export const unsure = (c: Held) => lacks(c) || splitList(c.bcc).some((e) => !isAddr(e));

/** At the start, Drafts not read (offline, or 200 mails or more there), a kept mail whose copy in Drafts has all of it
 * but its Bcc: it may have been sent or deleted elsewhere since, so it comes back for C but no save puts it in Drafts
 * again on its own. The next start that reads Drafts drops it if its copy is gone (sortKept). spare: keepBeside's, which
 * goes on beside its copy and is saved */
export const keptHere = (c: Held, drafts: Set<unknown> | null, spare: boolean) =>
  !drafts && !spare && !lacks(c) && unsure(c);

/** why a kept mail is kept, least pressing first (C gives the most pressing first), and what the next start says */
const WHY = {
  sched: 'old scheduled mail not sent. kept as draft. ',
  out: 'not sent: you signed out before it went. ',
  quit: 'not sent: you quit before it went. ',
  fail: 'not sent: failed after you signed out. ',
  maybe: 'maybe not sent. check Sent. ',
};
const rank = (x: { why?: keyof typeof WHY }) => (x.why ? Object.keys(WHY).indexOf(x.why) + 1 : 0);

/** a mail kept for its account's next start. why: a send the quit or sign-out stopped in its undo wait, a scheduled mail
 * from before they were kept per account (noAccount says so, whatever kept it), a send that failed after the sign-out, or
 * one on the wire when the app went. lost: files left out to fit. saved: those left out that its copy in Drafts has
 * (the last save that came back carried them); the start puts them in lost when it replaces that copy. both: another
 * app changed its copy in Drafts meanwhile, and that copy stays too. here: back, not saved to Drafts (keptHere) */
export type Kept<C> = { c: C; why?: keyof typeof WHY; lost?: string[]; saved?: string[]; both?: true; here?: true };
/** a send on its way, in the account's outbox from Send on: id its Message-ID, ok once the server took it */
export type Outgoing<C> = Kept<C> & { id: string; ok?: true };

/** At the account's next start: what comes back for C (the last first), and the sends that went, whose copies leave
 * Drafts. drafts and sent hold the uids, draft keys and Message-IDs there; null when not known (offline). A kept mail
 * the server had (its copy was in Drafts) and whose copy has gone went elsewhere: sent from the phone, or deleted. That
 * holds for one open at the quit too, whose last save was on its way or failed: a save adds its new copy before it
 * deletes the old one, so some copy has the uid or the key */
export function sortKept<C extends Held>(
  kept: Kept<C>[],
  out: Outgoing<C>[],
  drafts: Set<unknown> | null,
  sent: Set<unknown> | null,
) {
  const went = out.filter((x) => x.ok || sent?.has(x.id));
  const back: Kept<C>[] = [
    ...kept
      .filter(({ c }) => !c.draftUid || !drafts || drafts.has(c.draftUid) || drafts.has(c.draftKey))
      .map((x) => (x.c.noAccount ? { ...x, why: 'sched' as const } : x)),
    ...out.filter((x) => !went.includes(x)).map((x) => ({ ...x, why: x.why ?? ('maybe' as const) })),
  ];
  return { back: back.sort((a, b) => rank(a) - rank(b)), went };
}

/** a copy in Drafts: its uid and Message-ID */
type Copy = { uid: number; id?: string };

/** a row of the Drafts list, as the start reads it: a conversation, with each copy's uid and Message-ID */
type DraftRow = { uid?: number; uids?: number[]; mids?: string[]; messageId?: string; key?: string };

/** What the Drafts list tells the start: the uids and draft keys in it (null when not known: not read, or full, so older
 * copies may be missing), and the copies of each key it shows */
export function inDrafts(rows: DraftRow[] | null) {
  const drafts = new Set<unknown>(),
    copies = new Map<string, Copy[]>();
  for (const t of rows || []) {
    const uids = t.uids || [t.uid],
      mids = t.mids || [t.messageId]; // without mids, the first copy's
    drafts.add(draftKeyOf(t.key));
    uids.forEach((u, i) => {
      const k = draftKeyOf(mids[i]);
      drafts.add(u).add(k);
      if (k && u) {
        copies.set(k, [...(copies.get(k) || []), { uid: u, id: mids[i] }]);
      }
    });
  }
  drafts.delete(undefined);
  // ponytail: the desktop lists a folder's newest 200 mails; a full list says nothing of what's gone
  const full = (rows || []).reduce((n, t) => n + (t.uids?.length || 1), 0) >= 200;
  return { drafts: rows && !full ? drafts : null, copies };
}

/** The copy of c in Drafts its next save replaces. A mail in Drafts never changes: a change anywhere is a new copy, so
 * dude's own is the last it knows it saved: c's uid, or the copy of a save whose uid never came back (on its way at the
 * quit), by that save's Message-ID. c's copy gone and another of its key there (drafts known): another app changed it,
 * so theirs, and both stay */
export function ownCopy(c: Held, drafts: Set<unknown> | null, copies: Copy[] = []) {
  const mine = copies.filter((x) => x.id && c.pendingIds?.includes(x.id)).map((x) => x.uid);
  return {
    uid: mine.length ? Math.max(...mine) : (c.draftUid ?? undefined),
    theirs: !mine.length && !!drafts && !drafts.has(c.draftUid) && copies.length > 0,
  };
}

/** At the start, a kept mail some of whose files didn't fit: its copy in Drafts isn't replaced by a save without them,
 * but stays beside it (the mail goes on under a new key), if that copy is there still and may have some. Dude's last
 * copy has those its save carried (saved); one a save on its way at the quit made may have any. own: ownCopy's */
export function keepBeside(x: Kept<Held>, own: { uid?: number; theirs: boolean }, drafts: Set<unknown> | null) {
  const mayHave = own.uid === x.c.draftUid ? x.saved : [...(x.lost || []), ...(x.saved || [])];
  return !own.theirs && !!own.uid && (!drafts || drafts.has(own.uid)) && !!mayHave?.length;
}

/** what the start says of the mails that came back: the most pressing reason, how many, and files left out */
export function keptSaid(back: Kept<unknown>[]) {
  const top = [...back].sort((a, b) => rank(b) - rank(a))[0]?.why,
    sched = back.filter((x) => x.why === 'sched').length,
    both = back.filter((x) => x.both).length,
    here = back.filter((x) => x.here).length,
    many = back.length > (top === 'sched' ? sched : 1),
    lost = back.flatMap((x) => x.lost || []),
    withCopy = back.flatMap((x) => x.saved || []),
    why =
      top === 'sched' && sched > 1 ? `${sched} old scheduled mails not sent. kept as drafts. ` : top ? WHY[top] : '',
    changed = both
      ? `${many ? (both > 1 ? `${both} ` : 'one ') : ''}changed elsewhere too. ${both > 1 ? 'all' : 'both'} copies kept. `
      : '',
    only = here
      ? `${many ? (here === back.length ? 'all' : here > 1 ? here : 'one') : 'draft'} kept here only, not saved to Drafts: maybe sent or deleted elsewhere. `
      : '';
  return `${why}${many ? `${back.length} kept. ` : top || both || here ? '' : 'draft kept. '}${changed}${only}${lost.length ? `files not kept: ${lost.join(', ')}. add again. ` : ''}${withCopy.length ? `files not kept: ${withCopy.join(', ')}. copy in Drafts has them. ` : ''}`;
}

/** Writes the list, and leaves room (room throws when there's too little) if given. When it doesn't fit
 * (localStorage holds about 5M characters in a browser, about 49M in the desktop app), the mail with the most file
 * data goes without its files, their names kept to say so (saved: those in Drafts). With no files left, the biggest
 * mail goes whole, and the rest is tried again, files and all; unless drop is false (the outbox: an older send there
 * may be on the wire), when nothing is written and all are given. Gives the mails left out; too little room alone
 * leaves none out */
export function fit<T extends Kept<Held>>(all: T[], write: (l: T[]) => void, room?: () => void, drop = true) {
  const bytes = (x: T) => (x.c.files || []).reduce((n, f) => n + f.data.length, 0),
    size = (x: T) => JSON.stringify(x).length,
    gone: T[] = [];
  let list = all;
  for (;;) {
    let wrote = false;
    try {
      write(list);
      wrote = true;
      room?.();
      return gone;
    } catch {
      const big = list.reduce<T | undefined>((b, x) => (bytes(x) > (b ? bytes(b) : 0) ? x : b), undefined);
      if (big) {
        const { files = [], ...c } = big.c,
          lost = [...(big.lost || []), ...files.filter((f) => !f.saved).map((f) => f.name)],
          saved = [...(big.saved || []), ...files.filter((f) => f.saved).map((f) => f.name)];
        list = list.map((x) => (x === big ? { ...x, c, lost, ...(saved.length ? { saved } : {}) } : x));
      } else if (wrote || !list.length) {
        return gone;
      } else if (!drop) {
        return all;
      } else {
        const rest = all.filter((x) => !gone.includes(x)); // list is rest, some without their files
        gone.push(rest[list.reduce((b, x, i) => (size(x) > size(list[b]) ? i : b), 0)]);
        list = all.filter((x) => !gone.includes(x));
      }
    }
  }
}
