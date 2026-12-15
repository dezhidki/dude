// A save replaces the whole draft, files and all. With a lot of files, saves wait so typing doesn't re-upload them every pause.
const BIG = 1048576,
  GAP = 30000;

export const draftDelay = (fileBytes: number, sinceLastSave: number) =>
  fileBytes > BIG ? Math.max(2000, GAP - sinceLastSave) : 2000;

// A forwarded file that arrives after you left: save the draft again unless the mail is gone.
export const lateFileSave = (open: boolean, sent?: boolean, discarded?: boolean) => !open && !sent && !discarded;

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
  /** the Message-ID of its last save, until that save's uid comes back */
  pendingId?: string;
  /** when its last save began */
  savedAt?: number;
  files?: { name: string; data: string }[];
};

/** the draft key in a saved copy's Message-ID */
export const draftKeyOf = (id?: string) => /^<dude\.draft\.(\w+)\./.exec(id || '')?.[1];

/** a mail the server may lack the last words of: never saved to Drafts, its last save failed, or one is on its way */
export const unsure = (c: Held) => !c.draftUid || !!c.unsaved || !!c.saving;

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
 * one on the wire when the app went. lost: files left out to fit. both: another app changed its copy in Drafts
 * meanwhile, and that copy stays too */
export type Kept<C> = { c: C; why?: keyof typeof WHY; lost?: string[]; both?: true };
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

/** a copy in Drafts: its uid, Message-ID and Date (when known) */
type Copy = { uid: number; id?: string; date?: number };

/** a row of the Drafts list, as the start reads it: a conversation, with each copy's uid and Message-ID */
type DraftRow = { uid?: number; uids?: number[]; mids?: string[]; messageId?: string; key?: string; date?: number };

/** What the Drafts list tells the start: the uids and draft keys in it (null when not known: not read, or full, so older
 * copies may be missing), and each key's newest copy, with its Message-ID and, when the row is dated by it, its Date */
export function inDrafts(rows: DraftRow[] | null) {
  const drafts = new Set<unknown>(),
    newest = new Map<string, Copy>();
  for (const t of rows || []) {
    const uids = t.uids || [t.uid],
      mids = t.mids || [t.messageId]; // without mids, the first copy's
    drafts.add(draftKeyOf(t.key));
    uids.forEach((u, i) => {
      const k = draftKeyOf(mids[i]);
      drafts.add(u).add(k);
      if (k && u && u > (newest.get(k)?.uid || 0)) {
        newest.set(k, { uid: u, id: mids[i], date: mids[i] === t.key ? t.date : undefined });
      }
    });
  }
  drafts.delete(undefined);
  // ponytail: the desktop lists a folder's newest 200 mails; a full list says nothing of what's gone
  const full = (rows || []).reduce((n, t) => n + (t.uids?.length || 1), 0) >= 200;
  return { drafts: rows && !full ? drafts : null, newest };
}

/** The copy of c in Drafts its next save replaces: its key's newest copy, when dude saved it: no newer than c's uid, or
 * the copy of a save whose uid never came back, dated by that save. A newer copy is another app's change, even under a
 * Message-ID of dude's (an app can keep it): 'theirs', and both stay. No copy with its key: c's uid */
export function ownCopy(c: Held, newest?: Copy) {
  if (!newest) {
    return c.draftUid;
  }
  // ponytail: dude's copy is dated as its save began; one dated over 2 min later is taken as changed elsewhere. A change
  // that keeps the Message-ID and comes within those 2 min, or keeps the Date too, still passes as dude's
  const dated = !newest.date || !c.savedAt || newest.date <= c.savedAt + 120e3;
  return newest.uid <= (c.draftUid || 0) || (!!c.pendingId && newest.id === c.pendingId && dated)
    ? newest.uid
    : 'theirs';
}

/** what the start says of the mails that came back: the most pressing reason, how many, and files left out */
export function keptSaid(back: Kept<unknown>[]) {
  const top = [...back].sort((a, b) => rank(b) - rank(a))[0]?.why,
    sched = back.filter((x) => x.why === 'sched').length,
    lost = back.flatMap((x) => x.lost || []),
    why =
      top === 'sched' && sched > 1 ? `${sched} old scheduled mails not sent. kept as drafts. ` : top ? WHY[top] : '';
  return `${why}${back.length > (top === 'sched' ? sched : 1) ? `${back.length} kept. ` : top ? '' : 'draft kept. '}${back.some((x) => x.both) ? 'changed elsewhere too. both kept. ' : ''}${lost.length ? `files not kept: ${lost.join(', ')}. add again. ` : ''}`;
}

/** Writes the list. When it doesn't fit (localStorage holds about 5 MB), the mail with the most file data goes without
 * its files, their names kept to say so, until it fits */
export function fit<T extends Kept<Held>>(list: T[], write: (l: T[]) => void) {
  const bytes = (x: T) => (x.c.files || []).reduce((n, f) => n + f.data.length, 0);
  for (;;) {
    try {
      write(list);
      return;
    } catch {
      const big = list.reduce<T | undefined>((b, x) => (bytes(x) > (b ? bytes(b) : 0) ? x : b), undefined);
      if (!big) {
        return; // ponytail: its text alone doesn't fit; nothing more to leave out
      }
      const { files, ...c } = big.c;
      list = list.map((x) =>
        x === big ? { ...x, c, lost: [...(x.lost || []), ...(files || []).map((f) => f.name)] } : x,
      );
    }
  }
}
