// ---------- thread ----------

import { onSettled } from 'solid-js';
import type { Msg } from '../api.ts';
import { draftKeyOf } from '../draft.ts';
import { errText, fullStop } from '../errors.ts';
import { toPeople } from '../reply.ts';
import { blankDraft, focusComposer, openCopy, stashReply } from './compose.ts';
import { B, type Composer, type Conv, change, keyOf, M, type Mail1, minus, plus, root, S, toast } from './core.ts';
import { current, mergeMsgs, prefetch, related, visible } from './data.ts';
import { scheduled, scheduledDraft, setScheduled } from './send.ts';
import { SET, setSetting } from './settings.tsx';

/** plain: read it as a conversation whatever the list shows (a todo's mail), not as a draft or a scheduled send */
export async function openThread(t0: Conv | undefined, plain = false) {
  if (!t0) {
    return;
  }
  let t: Conv = t0;
  let early: Mail1[] | undefined, wasUnread: boolean | undefined;
  const opening = change(() => {
    if (!plain) {
      leaveTodoMail(); // another mail: Esc goes back to the list
    }
    if (S.screen === 'thread') {
      stashReply();
    }
    if (t.sched && !plain) {
      return openScheduled(t);
    }
    if (t.draft && !plain) {
      return openServerDraft(t); // a mail in Drafts, whatever list it's in; never another folder's mail in the Drafts view
    }
    S.open = t;
    t = S.open as Conv; // the store's own: what S.open is compared with later
    S.screen = 'thread';
    S.msgs = [];
    S.newer = null;
    S.composer = null;
    S.expanded = new Set();
    S.quotes = new Set();
    S.allPeople = new Set();
    S.images = new Set();
    S.focus = 0;
    early = M.tcache.get(t.id);
    if (early) {
      showMsgs(t, early);
    }
    wasUnread = t.unread;
    if (t.unread) {
      t.unread = false;
    }
    return true;
  });
  if (opening !== true) {
    return;
  }
  if (early) {
    onSettled(() => {
      root.querySelector('.msg.focus')?.scrollIntoView({ block: 'nearest' });
    });
  }
  let got: Msg[] | undefined;
  // nothing to show yet (say a dropped connection): try again while it's open, 5 s, 10 s … then every minute
  for (let wait = 5e3; ; wait = Math.min(wait * 2, 60e3)) {
    try {
      got = await B.thread(t, { unread: wasUnread });
      break;
    } catch (e) {
      if (early) {
        break; // the copy from before shows
      }
      if (wait === 5e3) {
        toast(`cannot open: ${fullStop(errText(e))} trying again.`);
      }
    }
    await new Promise((r) => setTimeout(r, wait));
    if (S.open !== t) {
      return; // left it
    }
  }
  if (got) {
    const fresh = got;
    if (early && S.open === t) {
      // already showing: only redraw if the server knows more than we did, or has a mail somewhere else now (done
      // since it was read: its files open from there)
      change(() => takeServerCopies(t, fresh));
      const was = new Map(S.msgs.map((m) => [m.messageId || m.id, m]));
      if (
        fresh.every((m) => {
          const w = was.get(m.messageId || m.id);
          return w && w.folder === m.folder && w.uid === m.uid;
        })
      ) {
        return mergeRelated(t);
      }
    }
    if (S.open !== t) {
      return;
    }
    change(() => {
      showMsgs(t, fresh);
      M.tcache.set(t.id, S.msgs);
    });
  }
  onSettled(() => {
    root.querySelector('.msg.focus')?.scrollIntoView({ block: 'nearest' });
  });
  void mergeRelated(t);
}

// Your own replies (from Sent) arrive a moment after the conversation opens.
export const lastRealIndex = (list: Mail1[]) => {
  for (let i = list.length - 1; i >= 0; i--) {
    if (!list[i]?.draft) {
      return i;
    }
  }
  return Math.max(0, list.length - 1);
};

/** the mail a key or command acts on: the focused one, or with a draft focused the last real one */
export const focusedMsg = (): Mail1 | null | undefined =>
  S.screen === 'thread'
    ? S.msgs[S.focus] && !S.msgs[S.focus]?.draft
      ? S.msgs[S.focus]
      : S.msgs[lastRealIndex(S.msgs)]
    : null;

// Draft rows in a conversation: none while you're writing a reply in it; otherwise only one (yours
// from this session, else the newest saved copy). A saved copy of a draft dude holds (the open one, this
// conversation's, or one C brings back) shows only as that. None is deleted: an older copy and another reply look alike.
export function tidyDrafts(t: Conv, list: Mail1[]): Mail1[] {
  const composing = !!S.composer && S.composer.mode !== 'new' && S.screen === 'thread';
  const real = list.filter((m) => !m.draft);
  if (composing) {
    return real;
  }
  const held = new Set([
    ...[S.composer, S.replyDrafts.get(keyOf(t)), ...M.drafts]
      .flatMap((c) => [c?.draftUid, c?.draftKey])
      .filter(Boolean),
    ...M.sentDrafts,
  ]);
  const drafts = list.filter((m) => m.draft && (m.local || !(held.has(m.uid) || held.has(draftKeyOf(m.messageId)))));
  drafts.sort((a, b) => (b.local ? 1 : 0) - (a.local ? 1 : 0) || b.date - a.date);
  const keep = drafts[0];
  return keep ? [...real, keep] : real;
}

export function withLocalDraft(t: Conv, list: Mail1[]): Mail1[] {
  const c = S.replyDrafts.get(keyOf(t));
  const out = list.filter((m) => !(m.draft && c?.draftUid && m.uid === c.draftUid));
  if (c && !blankDraft(c)) {
    out.push({
      id: 'local-draft',
      draft: true,
      local: c,
      to: toPeople(c.to),
      text: c.text,
      date: Date.now(),
    } as Mail1); // a row standing for the reply being written
  }
  return out;
}

// A conversation's messages: yours sent from here joined in, the draft being written as a row, the last one open.
function showMsgs(t: Conv, list: Mail1[]) {
  S.msgs = tidyDrafts(t, withLocalDraft(t, mergeMsgs(list, M.sentIn[keyOf(t)] || [])));
  const last = lastRealIndex(S.msgs);
  S.expanded = new Set([last]);
  S.focus = last;
}

async function mergeRelated(t: Conv) {
  if (S.open !== t || !S.msgs.length) {
    return;
  }
  const more = await related(t, S.msgs);
  if (S.open !== t || !more.length) {
    return;
  }
  change(() => mergeIn(t, more));
}

/** after a send from here: the server's copy of it, if the server has it yet, takes its place */
export async function refetchSent(t: Conv) {
  if (S.open !== t) {
    return;
  }
  const got = await B.thread(t, { peek: true }).catch((): Msg[] => []); // Gmail's: the conversation comes whole
  if (S.open === t) {
    change(() => takeServerCopies(t, got));
  }
  return mergeRelated(t); // other servers': from Sent
}

/** a mail you sent, shown from here before the server had it, gives way to the server's copy (same
 * Message-ID, with a uid): its files open from there. In place, so what's open and in focus stays */
export function takeServerCopies(t: Conv, got: Msg[]) {
  S.msgs.forEach((m, i) => {
    const copy = !m.uid && m.messageId && got.find((x) => x.uid && x.messageId === m.messageId);
    if (copy) {
      S.msgs[i] = copy;
      M.tcache.set(t.id, S.msgs);
      M.sentIn[keyOf(t)] = (M.sentIn[keyOf(t)] || []).filter((x) => x.messageId !== copy.messageId); // the server has it
    }
  });
}

function mergeIn(t: Conv, more: Mail1[]) {
  takeServerCopies(t, more);
  const localUid = (S.composer && S.open === t && S.composer.draftUid) || S.replyDrafts.get(keyOf(t))?.draftUid;
  const merged = mergeMsgs(
    S.msgs,
    more.filter((m) => !(m.draft && localUid && m.uid === localUid)),
  );
  if (merged.length === S.msgs.length) {
    return;
  }
  const wasLast = S.focus === S.msgs.length - 1,
    fm = S.msgs[S.focus],
    focusId = fm && (fm.messageId || fm.id);
  const open = new Set([...S.expanded].map((i) => S.msgs[i] && (S.msgs[i].messageId || S.msgs[i].id)));
  S.msgs = tidyDrafts(t, merged);
  S.expanded = new Set(S.msgs.map((m, i) => (open.has(m.messageId || m.id) ? i : -1)).filter((i) => i >= 0));
  if (wasLast) {
    S.expanded = plus(S.expanded, S.msgs.length - 1);
    S.focus = S.msgs.length - 1;
  } else {
    S.focus = Math.max(
      0,
      S.msgs.findIndex((m) => (m.messageId || m.id) === focusId),
    );
  }
  M.tcache.set(t.id, S.msgs);
}

async function openServerDraft(t: Conv) {
  try {
    const got = await B.thread(t, { peek: true });
    const m = got[got.length - 1];
    if (!m) {
      return;
    }
    M.back = { screen: 'list' };
    change(() => {
      // a draft dude holds already (C's, or a conversation's) opens as itself, not as a second copy of it
      const mine = (c: Composer) =>
          (!!m.uid && (c.draftUid === m.uid || c.theirCopy === m.uid)) ||
          (!!c.draftKey && c.draftKey === draftKeyOf(m.messageId)),
        i = M.drafts.findIndex(mine),
        kept = [...S.replyDrafts].find(([, c]) => mine(c));
      if (kept) {
        S.replyDrafts = minus(S.replyDrafts, kept[0]);
      }
      const held = (i >= 0 && M.drafts.splice(i, 1)[0]) || kept?.[1];
      if (held) {
        S.composer = held;
      } else {
        openCopy(m, m.inReplyTo ? 'reply' : 'new');
      }
      S.screen = 'compose';
      focusComposer('text');
    });
  } catch (e) {
    toast(`cannot open draft: ${errText(e)}`);
  }
}

function openScheduled(t: Conv) {
  const sched = t.sched as NonNullable<Conv['sched']>;
  setScheduled(scheduled().filter((x) => x.at !== sched.at || x.msg.subject !== sched.msg.subject));
  M.back = { screen: 'list' };
  S.composer = scheduledDraft(sched.msg);
  S.screen = 'compose';
  focusComposer('text');
  toast('unscheduled. send now or later.');
}

/** a todo's or event's mail is left: the todo open on the board comes back. Gives where it was opened from (the board, or the calendar), if it was */
export function leaveTodoMail() {
  const from = M.threadFrom;
  M.threadFrom = null;
  if (from?.form && !S.todoForm) {
    S.todoForm = from.form;
  }
  return from;
}

export function closeThread(keep?: boolean) {
  if (!keep) {
    stashReply();
  }
  const from = leaveTodoMail();
  S.screen = from ? from.screen : 'list'; // back to the todo or event it was opened from
  const again = from?.screen === 'thread' && from.open; // the mail read beside the day pane
  if (from?.event && !S.eventForm) {
    S.eventForm = from.event; // only here: any other way out of the mail leaves it shut
    if (from.screen !== 'calendar') {
      S.pane = 'calendar';
    }
  }
  if (again) {
    S.screen = 'list'; // openThread below shows it again
  }
  S.open = null;
  S.msgs = [];
  if (!keep) {
    S.composer = null;
  }
  if (again) {
    void openThread(again, true);
  }
}

export function step(d: number) {
  const v = visible();
  if (!v.length) {
    return;
  }
  S.sel = Math.max(0, Math.min(v.length - 1, S.sel + d));
  if (S.screen === 'thread') {
    void openThread(v[S.sel]);
  } else {
    updateSel();
  }
  onSettled(scrollSel);
}

function updateSel() {
  if (S.screen !== 'list' || !root.querySelector('.list')) {
    return;
  }
  prefetch(current()); // only the highlight moves, and the pane beside it follows
}

// Inside a conversation: arrows move between its messages; J/K move between conversations.
export function moveFocus(d: number) {
  if (!S.msgs.length) {
    return;
  }
  S.focus = Math.max(0, Math.min(S.msgs.length - 1, S.focus + d)); // only the highlight moves
  onSettled(() => {
    root.querySelector('.msg.focus')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
}

// A mail's remote images and CSS backgrounds (tracking pixels among them) stay off until you show them:
// once (I), or always for its sender or domain, kept in settings. Inline images are data: URLs and show.
// Only https: the frame never loads http. The frame's CSP keeps them off; this only says whether there are any:
// an https: as a src, srcset or background, in a url(), in any tag but a link (a srcset's second size, image-set(), an
// SVG image, a poster, a base address) or in a style block. Each part stops where the one before can't go on, so a long
// mail is read once
const REMOTE =
  /\b(?:src|srcset|background)\s*=\s*["']?https:|url\(\s*(?:["']|&quot;)?https:|<(?!(?:a|area)[\s>])[^<>]*https:|<style\b[^<>]*>[^<]*https:/i;
// by where the server keeps it: the sender writes the Message-ID, and could copy one you showed
const msgId = (m: Mail1) => `${m.folder}:${m.id}`;

/** one plain address: one @, no space, quote, bracket, comma or semicolon. Servers read a@evil@x.com, "a@evil"@x.com
 * or a list their own ways; with no space or quote, `from:<address>` is one search word, and with no ( or {, not
 * Gmail's own */
export const plainAddr = (a: string) => /^[^@\s"<>,;(){}]+@[^@\s"<>,;(){}]+$/.test(a);

/** whom "always" can name for a mail: its sender and the sender's domain. Only a plain address in a plain From
 * counts (a second From is another server's reading too), so none is from x.com but mail from x.com. */
export function imagesFrom(m: Mail1 | null | undefined): string[] {
  const a = (m?.from?.address || '').toLowerCase();
  return !m?.oddFrom && plainAddr(a) ? [a, a.slice(a.indexOf('@') + 1)] : [];
}

// free mail: a domain of millions of senders, so "always" names only the sender there (one kept before goes: dropWide),
// and the side pane offers no search of it
export const FREEMAIL =
  /^(?:g(?:oogle)?mail\.com|icloud\.com|me\.com|mac\.com|proton\.me|protonmail\.(?:com|ch)|pm\.me|msn\.com|windowslive\.com|ymail\.com|rocketmail\.com|(?:outlook|hotmail|live|yahoo|gmx)\.[a-z]{2,3}(?:\.[a-z]{2})?|aol\.com|yandex\.(?:ru|com)|mail\.ru|web\.de|t-online\.de|fastmail\.com|hey\.com|zoho\.com|mail\.com|qq\.com|163\.com|luukku\.com|suomi24\.fi|elisanet\.fi)$/;
/** what "always" offers for a mail: its sender, and its domain unless that's free mail */
export const alwaysFrom = (m: Mail1 | null | undefined) => imagesFrom(m).filter((w, i) => !i || !FREEMAIL.test(w));

/** "always from" a free-mail domain, kept before "always" offered only its senders there: it goes, said once */
// ponytail: delete after 0.5.17 has started once
export function dropWide() {
  const all = SET().imagesFrom || [],
    wide = all.filter((w) => FREEMAIL.test(w));
  if (wide.length) {
    setSetting(
      'imagesFrom',
      all.filter((w) => !wide.includes(w)),
    );
    toast(
      `images always from ${wide.join(', ')} removed. too wide: millions of senders. pick senders one by one.`,
      12000,
    );
  }
}

export const imagesOn = (m: Mail1) =>
  S.images.has(msgId(m)) || imagesFrom(m).some((w) => SET().imagesFrom?.includes(w));

/** the mail has remote images, and they are off */
export const imagesOff = (m: Mail1 | null | undefined): m is Mail1 => !!m?.html && REMOTE.test(m.html) && !imagesOn(m);

export function showImages(m: Mail1 | null | undefined = focusedMsg()) {
  if (imagesOff(m)) {
    S.images = plus(S.images, msgId(m));
  }
}

export function alwaysImages(who: string) {
  setSetting('imagesFrom', [...new Set([...(SET().imagesFrom || []), who])]);
  toast(`images always from ${who}. remove in settings.`);
}

export function toggleMsg(i = S.focus) {
  S.expanded = S.expanded.has(i) ? minus(S.expanded, i) : plus(S.expanded, i);
  S.focus = i;
}

export function expandAll() {
  const all = S.msgs.every((_, i) => S.expanded.has(i));
  S.expanded = all ? new Set([S.focus]) : new Set(S.msgs.map((_, i) => i));
}

function scrollSel() {
  const r = root.querySelector('.row.sel');
  if (r) {
    r.scrollIntoView({ block: 'nearest' });
  }
}
