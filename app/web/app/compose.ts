// ---------- compose ----------

import { onSettled } from 'solid-js';
import type { Msg, OutFile } from '../api.ts';
import { draftDelay, draftKeyOf } from '../draft.ts';
import { edOf } from '../editor.ts';
import { mailHtml } from '../links.ts';
import { html } from '../looks.ts';
import { keptList, replyRecipients, rtaOf, rtaReplyTo } from '../reply.ts';
import { parseWhen } from '../when.ts';
import { targets } from './actions.ts';
import {
  addrList,
  B,
  type Composer,
  type Conv,
  change,
  DAY,
  era,
  fullDate,
  glyph,
  keyOf,
  layer,
  M,
  type Mail1,
  minus,
  nameOf,
  plus,
  root,
  S,
  type ToastMsg,
  toast,
  type Undo,
} from './core.ts';
import { setSnoozes, visible } from './data.ts';
import { openCmd, renderLayer } from './layer.tsx';
import { SET, sigBlock } from './settings.tsx';
import { closeThread, lastRealIndex } from './thread.ts';

export const meAddr = () => (S.account?.email || '').toLowerCase();

// A composer that r or f replaces goes the way Esc takes a reply: kept as a draft, or dropped if blank.
function leaveOld() {
  if (S.composer && S.screen !== 'compose') {
    stashReply();
  }
}

/** the kept mail C brought back last: left again while others are kept, it goes under them, so C gives the next */
let cycled: Composer | null = null;

/** a kept draft's toast, after what `said`: C brings it back (or the next of several), Shift C writes a blank mail */
export const keptToast = (said: string, next = false): ToastMsg => [
  said,
  'C',
  next ? ' for next. ' : ' resume. ',
  glyph('Shift'),
  ' ',
  'C',
  ' new.',
];

const blankMail = (): Composer => ({ mode: 'new', to: '', cc: '', subject: '', text: sigBlock() });

/** a blank new mail, whatever is kept (Shift+C): a mail open on the compose page is left first, kept as Esc keeps it */
export function newMail() {
  if (S.screen === 'compose' && S.composer) {
    leaveCompose();
  }
  startCompose('new', blankMail());
}

/** fresh: a new mail with what's in it already (else C brings back the newest kept one, or a blank one) */
export function startCompose(mode: Composer['mode'], fresh?: Composer) {
  if (mode === 'new' && S.screen === 'compose' && S.composer) {
    focusComposer('text'); // this message is open already: C only brings you back to it
    return;
  }
  if (mode === 'new') {
    M.back = S.screen === 'compose' ? M.back : { screen: S.screen, open: S.open, msgs: S.msgs };
    const back = fresh ? undefined : M.drafts.pop(),
      c = fresh || back || blankMail();
    if (back) {
      delete back.noAccount; // resumed: a mail of the account you're in
    }
    leaveOld();
    S.composer = c;
    cycled = back ? S.composer : null;
    S.screen = 'compose';
    focusComposer(c.to ? 'text' : 'to');
    if (back && M.drafts.length) {
      toast([`${M.drafts.length + 1} kept. `, 'C', ' again for next.']);
    }
    return;
  }
  const di = S.msgs.findIndex((x) => x.draft);
  if (di >= 0 && mode !== 'forward') {
    return resumeDraft(di); // a reply is already drafted here
  }
  const f = S.msgs[S.focus];
  const m = (f && !f.draft && f) || S.msgs[lastRealIndex(S.msgs)];
  if (!m) {
    return;
  }
  const subj = S.open?.subject || m.subject || '';
  const base = /^(re|fwd?):/i.test(subj) ? subj.replace(/^(re|fwd?):\s*/i, '') : subj;
  const refs = [m.references, m.messageId].filter(Boolean).join(' ').trim();
  const r = mode === 'forward' ? { to: [], cc: [] } : replyRecipients(m, mode, meAddr());
  const to = addrList(r.to),
    cc = addrList(r.cc);
  const c: Composer = {
    mode,
    to,
    cc,
    text: sigBlock(),
    subject: (mode === 'forward' ? 'Fwd: ' : 'Re: ') + base,
    inReplyTo: mode === 'forward' ? undefined : m.messageId,
    references: mode === 'forward' ? undefined : refs,
    quote: quoteText(mode, m),
    list: m.list,
    showQuote: mode === 'forward',
  };
  leaveOld();
  S.composer = c;
  if (mode === 'forward') {
    mailFiles(S.composer as Composer, m); // the store's copy: writes to `c` would not draw
  }
  focusComposer(mode === 'forward' ? 'to' : 'text');
}

// A forward carries the mail's files, and a copy opened from Drafts its own (copy: they are in it already, so no save
// goes over it till they're here, and one that doesn't come leaves it be). Each shows in the file row at once and fills
// in when it arrives.
function mailFiles(c: Composer, m: Msg, copy?: boolean) {
  const atts = m.attachments || [];
  if (!atts.length) {
    return;
  }
  const folder = m.folder || '',
    uid = m.uid || 0; // the demo's mails have neither
  c.files = atts.map((a) => ({
    name: a.filename,
    type: a.type,
    size: a.size,
    data: '',
    loading: true,
    ...(copy ? { saved: true as const } : {}),
  }));
  const rows = [...c.files];
  // a forward's file, or a save that waited for the copy's, is saved now. Only a forward saved already is: one never
  // saved is on its first change
  const save = () => {
    if (copy && !c.unsaved) {
      return;
    }
    if (S.composer === c) {
      if (c.draftUid || c.unsaved) {
        scheduleDraftSave(); // reads S.composer: only when it is still this mail's
      }
    } else {
      void saveDraftNow(c); // left already: its saved copy lacks this file, or the save waited for it (not once sent or discarded)
    }
  };
  atts.forEach(async (a, i) => {
    const row = rows[i] as OutFile;
    try {
      const r = await B.attachmentData(folder, uid, a.filename, i, m.messageId);
      change(() => {
        const f = c.files?.find((x) => x === row); // not by name: two files can share one
        if (f) {
          f.data = r.data;
          f.type = r.type || f.type;
          f.loading = false;
        }
        save();
      });
    } catch {
      if (!c.files?.includes(row)) {
        return; // ✕ took it off already
      }
      change(() => {
        c.files = (c.files || []).filter((x) => x !== row);
        if (copy) {
          // it goes on beside the copy that has the file: no save, send or throw-away takes that copy out
          c.draftUid = undefined;
          c.draftKey = undefined;
          c.theirCopy = undefined;
          save();
        }
      });
      if (S.composer === c) {
        toast(`file not come: ${a.filename}.${copy ? ' copy in Drafts has it.' : ''}`);
      }
    }
  });
}

export const blankDraft = (c: Composer | null | undefined) =>
  !c ||
  !(
    c.to.trim() ||
    (c.cc || '').trim() ||
    (c.bcc || '').trim() ||
    (c.files || []).length ||
    c.subject.trim() ||
    (c.text.trim() && c.text.trim() !== sigBlock().trim())
  );

// Drafts are saved in the mailbox's Drafts folder a moment after you stop typing.
// Each save has a Message-ID of its own (Gmail would merge a save into an older copy of one Message-ID), with the draft's key in it.
export const newMessageId = (kind: string) =>
  `<dude.${kind}${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 10)}@${meAddr().split('@')[1] || 'dude.local'}>`;
export let draftTimer: ReturnType<typeof setTimeout> | undefined;

export function scheduleDraftSave() {
  clearTimeout(draftTimer);
  const c = S.composer;
  if (c) {
    if (c.asIs) {
      change(() => {
        c.asIs = false; // changed: saved from now
      });
      if (!c.draftUid) {
        toast('edits save beside the copy in Drafts. it stays as it was.', 6000); // another app's, or its file didn't come
      }
    }
    const bytes = (c.files || []).reduce((n, f) => n + (f.size || 0), 0);
    draftTimer = setTimeout(() => saveDraftNow(c), draftDelay(bytes, Date.now() - (c.savedAt || 0)));
  }
}

export async function saveDraftNow(c: Composer | null) {
  if (!c || !B.saveDraft || c.asIs || c.sent || c.discarded || c.noAccount || blankDraft(c)) {
    return;
  }
  if (c.files?.some((f) => f.loading && f.saved)) {
    change(() => {
      c.unsaved = true; // its copy's own files still coming: saved once they're here (mailFiles), not over it without them
    });
    return;
  }
  if (c.saving) {
    change(() => {
      c.again = true;
    });
    return;
  }
  const key = c.draftKey || Math.random().toString(36).slice(2, 10),
    id = newMessageId(`draft.${key}.`),
    files = (c.files || []).filter((f) => !f.loading),
    out = outgoing(c),
    at = era;
  change(() => {
    c.saving = true;
    c.savedAt = Date.now();
    c.draftKey = key;
    // ponytail: the last 10. An older failed save that landed is taken for another app's copy: both stay
    c.pendingIds = [...(c.pendingIds || []), id].slice(-10);
  });
  try {
    const h = await out.html;
    if (era !== at || c.sent || c.discarded) {
      return; // sent, thrown away, or a quit or sign-out (keepForLater kept it) while its HTML came: no save starts
    }
    const r = await B.saveDraft({
      ...out,
      html: h,
      files,
      fromName: S.account?.name || '',
      messageId: id,
      replaceUid: c.draftUid,
    });
    change(() => {
      c.unsaved = false;
      if (c.sent || c.discarded) {
        void dropCopies(c, r?.uid);
      } else if (r?.uid) {
        c.draftUid = r.uid;
        c.pendingIds = undefined;
        for (const f of files) {
          f.saved = true; // a quit with no room for it says its copy in Drafts has it
        }
      }
    });
  } catch {
    change(() => {
      c.unsaved = true; // kept here, and at a quit (keepForLater); saved again on the next change
    });
  } finally {
    const again = c.again && !c.sent && !c.discarded;
    change(() => {
      c.saving = false;
      if (again) {
        c.again = false;
      }
    });
    if (again) {
      void saveDraftNow(c);
    }
  }
}

export function discardDraft(c: Composer | null) {
  if (!c) {
    return;
  }
  c.discarded = true;
  clearTimeout(draftTimer);
  void dropCopies(c);
  unkeep(c);
}

/** c's saved copies leave Drafts: uid's, and every older one with its key, and another app's copy it was opened from (by
 * the uid the user saw, never by key). True once they're gone (or it had none) */
export function dropCopies(c: Composer, uid = c.draftUid): Promise<boolean> {
  const drop = (u?: number | null, key?: string) =>
    B.deleteDraft && (u || key)
      ? B.deleteDraft(u || null, key).then(
          () => true,
          () => false,
        )
      : Promise.resolve(true);
  return Promise.all([drop(uid, c.draftKey), drop(c.theirCopy)]).then((r) => r.every(Boolean));
}

/** the open conversation stops keeping c as its draft. Only c: a reply kept there stays through a forward's send or discard */
export function unkeep(c: Composer) {
  if (S.open && S.replyDrafts.get(keyOf(S.open)) === c) {
    S.replyDrafts = minus(S.replyDrafts, keyOf(S.open));
  }
}

// Throws the reply or forward away: no draft stays, and no file that comes later saves one.
export function dropComposer() {
  discardDraft(S.composer);
  S.composer = null;
}

/** nothing a throw-away could lose: no copy in Drafts or on its way there, and no words or files of its own (a reply's
 * addresses and subject came with it) */
const nothingToLose = (c: Composer) =>
  !c.draftUid &&
  !c.theirCopy &&
  !c.saving &&
  !c.pendingIds?.length &&
  blankDraft(c.mode === 'new' ? c : { ...c, to: '', cc: '', bcc: '', subject: '' });

/** Thrown away on purpose (Ctrl+Shift+D, Discard, Esc on an empty reply): gone from here at once, and from Drafts once Z
 * can't bring it back, as a send waits out its undo. Z puts it back where it was, copies and all (keepUnsent). A quit
 * or sign-out meanwhile leaves its copies in Drafts (keepForLater). With no undo wait it goes at once, and one with
 * nothing to lose just goes */
export function discardComposer() {
  const c = S.composer,
    wait = SET().undoSeconds * 1000,
    lose = !!c && !nothingToLose(c);
  if (!c || !lose || !wait) {
    if (S.screen === 'compose') {
      leaveCompose(true);
    } else {
      dropComposer();
    }
    if (lose) {
      toast('draft gone.'); // no undo wait: no Z
    }
    return;
  }
  const inThread = S.screen === 'thread' && S.open && c.mode !== 'new' ? S.open : null,
    me = meAddr();
  clearTimeout(draftTimer);
  unkeep(c);
  S.composer = null;
  const u: Undo = {
    away: setTimeout(() => {
      M.undo = M.undo.filter((x) => x !== u);
      if (meAddr() === me) {
        change(() => {
          c.discarded = true;
        });
        void dropCopies(c);
      }
    }, wait),
    c,
    back: () => keepUnsent(c, inThread, 'undone.'),
  };
  M.undo.push(u);
  if (S.screen === 'compose') {
    leaveCompose(true);
  }
  toast(['draft gone. ', 'Z', ' undo'], wait);
}

// A reply you leave behind stays with its conversation, as "Draft to …".
export function stashReply() {
  const c = S.composer;
  if (!c || !S.open || c.mode === 'new') {
    return;
  }
  if (blankDraft(c)) {
    discardDraft(c);
    return;
  }
  const k = keyOf(S.open),
    kept = S.replyDrafts.get(k);
  if (kept && kept !== c) {
    M.drafts.push(c); // the conversation keeps the reply it holds already (a forward on it): C brings this one back
    toast(keptToast('draft kept. '));
  } else {
    S.replyDrafts = plus(S.replyDrafts, k, c);
  }
  void saveDraftNow(c);
  clearTimeout(draftTimer); // the save above is the last one for this composer
}

export function resumeDraft(i: number) {
  const m = S.msgs[i];
  if (!m?.draft) {
    return;
  }
  S.msgs.splice(i, 1);
  S.expanded = new Set([...S.expanded].filter((x) => x !== i).map((x) => (x > i ? x - 1 : x)));
  S.focus = Math.max(0, S.msgs.length - 1);
  if (S.open) {
    S.replyDrafts = minus(S.replyDrafts, keyOf(S.open));
  }
  leaveOld(); // after the line above: the composer it replaces is kept under the key, not removed again
  if (m.local) {
    S.composer = m.local;
  } else {
    openCopy(m, 'reply');
  }
  focusComposer('text');
}

// dude's head line, then > lines to the end: a quote outgoing() put after the text. Only when its HTML has the quote
// box's wrapper, which typed text can't fake: a quote you wrote yourself stays in the writing box
const QUOTED = /\n\n(On [^\n]* wrote:(?:\n>[^\n]*)+)\s*$/;

/** a copy in Drafts that dude doesn't hold, open to write on as it is there, files and all. Saved over only if dude
 * wrote it (its Message-ID has a draft key): another app's may hold what dude can't show (formatting, pictures), so
 * saves go beside it, and a send or a throw-away takes it out by its uid (theirCopy). Nothing saves it till it changes
 * (asIs) */
export function openCopy(m: Msg, mode: Composer['mode']) {
  // a reply of dude's has its quote back in the box, as it went in (quoteText): the reply goes out with it wrapped
  const quoted =
    mode === 'reply' && draftKeyOf(m.messageId) && /class=["']?gmail_quote\b/.test(m.html || '')
      ? QUOTED.exec(m.text || '')
      : null;
  const away = M.undo.find(
    (u) =>
      'away' in u &&
      ((!!m.uid && (u.c.draftUid === m.uid || u.c.theirCopy === m.uid)) ||
        (!!u.c.draftKey && u.c.draftKey === draftKeyOf(m.messageId))),
  );
  if (away && 'away' in away) {
    // thrown away, its copy not gone yet: it opens as itself, and stays (a new copy's saves would go with it)
    clearTimeout(away.away);
    M.undo = M.undo.filter((u) => u !== away);
    S.composer = away.c;
    return;
  }
  S.composer = {
    mode,
    to: addrList(m.to),
    cc: addrList(m.cc),
    bcc: addrList(m.bcc),
    subject: m.subject || '',
    text: quoted ? (m.text || '').slice(0, quoted.index) : m.text || '',
    quote: quoted?.[1],
    inReplyTo: m.inReplyTo,
    references: m.references,
    draftUid: draftKeyOf(m.messageId) ? m.uid : undefined,
    draftKey: draftKeyOf(m.messageId),
    rta: rtaOf(m, meAddr()),
    list: keptList(meAddr(), addrList(m.to), addrList(m.replyTo)),
    asIs: true,
    theirCopy: draftKeyOf(m.messageId) ? undefined : m.uid,
  };
  mailFiles(S.composer as Composer, m, true); // the store's copy: writes to a plain one would not draw
}

// Leaving a new message keeps it as a draft (C brings it back); an empty one is dropped, its saved copy too.
export function leaveCompose(discard?: boolean) {
  if (discard || (blankDraft(S.composer) && !S.composer?.asIs)) {
    discardDraft(S.composer);
  } else if (S.composer && !S.composer.asIs) {
    // (asIs: opened from Drafts and not changed, so it's there as it is: nothing to keep)
    const under = S.composer === cycled && M.drafts.length > 0;
    if (under) {
      M.drafts.unshift(S.composer);
    } else {
      M.drafts.push(S.composer);
    }
    void saveDraftNow(S.composer);
    clearTimeout(draftTimer);
    toast(keptToast('draft kept. ', under));
  }
  S.composer = null;
  const b = M.back || { screen: 'list' };
  M.back = null;
  S.screen =
    b.screen === 'thread' && b.open ? 'thread' : b.screen === 'calendar' || b.screen === 'board' ? b.screen : 'list';
  if (S.screen === 'thread') {
    S.open = b.open as Conv;
    S.msgs = b.msgs as Mail1[];
  }
}

/** at: a writing box's caret (the message's: its start, scrolled into view) */
export function focusNow(f: string, at = f === 'text' ? 0 : undefined) {
  const el =
    root.querySelector<HTMLInputElement>(`[data-c="${f}"]`) || layer.querySelector<HTMLInputElement>(`[data-c="${f}"]`);
  const ed = edOf(el);
  if (ed) {
    ed.focus(at);
  } else {
    el?.focus();
  }
}

export function focusComposer(f: string, at?: number) {
  onSettled(() => focusNow(f, at));
}

/** back to the field Esc left, its caret where it was (else the message's) */
export function writeAgain() {
  const el =
      M.left?.isConnected && M.left.closest('.composer')
        ? M.left
        : root.querySelector<HTMLElement>('.composer [data-c="text"]'),
    v = edOf(el)?.view;
  if (v) {
    v.focus();
    v.dispatch({ scrollIntoView: true });
  } else {
    el?.focus();
  }
}

export function showCc() {
  if (!S.composer) {
    return;
  }
  S.composer.showCc = true;
  focusComposer('cc');
}

/** why c's replies can't go to everyone (a bcc would show), or '' */
export const rtaRefusal = (c: Composer) =>
  !c.rta && (c.bcc || '').trim() ? 'rta no go with bcc. empty bcc first.' : '';
/** why c can't take a bcc (replies go to everyone), or '' */
export const bccRefusal = (c: Composer) => (c.rta ? 'bcc no go with rta. rta off first.' : '');

export function showBcc() {
  if (!S.composer) {
    return;
  }
  const no = bccRefusal(S.composer);
  if (no) {
    toast(no);
    return;
  }
  S.composer.showBcc = true;
  focusComposer('bcc');
}

export function toggleRta() {
  if (!S.composer) {
    return;
  }
  const no = rtaRefusal(S.composer);
  if (no) {
    toast(no);
    return;
  }
  S.composer.rta = !S.composer.rta;
  toast(S.composer.rta ? 'replies go to all.' : 'replies go to you.');
  scheduleDraftSave();
}

// the quote as it first stands in the box
function quoteText(mode: Composer['mode'], m: Msg) {
  const body = (m.text || '').trim();
  if (mode === 'forward') {
    return `---------- Forwarded message ----------\nFrom: ${addrList([m.from])}\nDate: ${fullDate(m.date)}\nSubject: ${m.subject || S.open?.subject || ''}\nTo: ${addrList(m.to)}\n\n${body}`;
  }
  return (
    `On ${fullDate(m.date)}, ${nameOf(m.from)} wrote:\n` +
    body
      .split('\n')
      .map((l) => `> ${l}`)
      .join('\n')
  );
}

// a quote stays the same from save to save: its HTML job runs once, not at each draft save, where it would hold up the
// boxes' looks. One that ran out (null) is asked again at the next save or the send: a slow moment passes. A long one
// that runs out again goes as its text from then on; a short one is always asked again
let lastQuote: { q: string; h: Promise<string | null>; again: boolean } | undefined;
function quoteHtml(q: string) {
  const was = lastQuote?.q === q ? lastQuote : undefined;
  if (was && !was.again) {
    return was.h;
  }
  const now = { q, h: html(q), again: false };
  void now.h.then((x) => {
    now.again = x === null && (!was || q.length < 5000);
  });
  lastQuote = now;
  return now.h;
}

// The mail as it goes out, read from c now. Its HTML comes a moment later from the looks worker (looks.ts), within 1 s
// (mailHtml: a part with none by then goes as its text). A reply's quote is wrapped as Gmail wraps it, so mail apps fold
// it; your own > lines and a forward's part stay in view.
export const outgoing = (c: Composer) => {
  const quote = c.quote?.trim() ? c.quote : '', // the quote box as it is now: emptied, nothing
    wrap = c.mode !== 'forward';
  return {
    to: c.to,
    cc: c.cc || '',
    bcc: c.bcc || '',
    subject: c.subject,
    text: quote ? `${c.text}\n\n${quote}` : c.text,
    html: Promise.all([html(c.text), quote ? quoteHtml(quote) : '']).then(([th, qh]) =>
      mailHtml(c.text, th, quote, qh, wrap),
    ),
    replyTo: rtaReplyTo(c.rta, meAddr(), c.to, c.cc || '', c.bcc || '', c.list),
    inReplyTo: c.inReplyTo,
    references: c.references,
  };
};

export const filesLoading = (c: Composer) => (c.files || []).some((f) => f.loading);

/** a reply or mail that didn't go out, back where you'd look for it: its box if you're still in that conversation,
 * else that conversation's draft (a reply or forward) or C (a new mail, or a reply whose conversation holds another
 * one already); saved to Drafts as leaving it would */
export function keepUnsent(draft: Composer, inThread: Conv | null, said: string): ToastMsg {
  draft.sent = false;
  const k = inThread && keyOf(inThread),
    here = S.screen === 'thread' && !!S.open && keyOf(S.open) === k,
    free = k && !S.replyDrafts.has(k) && !(here && S.composer); // the conversation holds no other reply
  if (free && here) {
    S.composer = draft;
    return said;
  }
  void saveDraftNow(draft);
  if (free) {
    S.replyDrafts = plus(S.replyDrafts, k, draft);
    return `${said} ${draft.mode === 'forward' ? 'forward' : 'reply'} kept as draft.`;
  }
  M.drafts.push(draft);
  return keptToast(`${said} draft kept. `);
}

// ---------- reminders ----------
/** when a reminder or a send is: the weekday and time, and the date too from six days on (a weekday is no longer one) */
export const whenLabel = (t: number) =>
  new Date(t).toLocaleString([], {
    weekday: 'short',
    ...(t - Date.now() >= 6 * DAY ? { day: 'numeric', month: 'short' } : {}),
    hour: 'numeric',
    minute: '2-digit',
  });

// Choices for the Remind me / Send later palette: what was typed (if it reads as a time), then presets.
/** [label, time, how it reads] */
type WhenOption = [string, number, string];

/** shrug: someday reads as a shrug (Remind); else as its date (Send later: the mail goes then) */
export function whenOptions(q0: string | undefined, shrug = true): WhenOption[] {
  const now = new Date(),
    at = (text: string) => (parseWhen(text, now) as { start: number }).start;
  const presets: [string, number][] = [
    ['tomorrow', at('tomorrow')],
    ['next week', at('next week')],
    ['this weekend', at('this weekend')],
    ['someday', now.getTime() + 90 * DAY],
  ];
  const q = (q0 || '').trim().toLowerCase();
  const typed = q ? parseWhen(q, now) : null;
  const list = presets
    .filter(([l]) => !q || l.startsWith(q))
    .map(([l, t]): WhenOption => [l, t, l === 'someday' && shrug ? '¯\\_(ツ)_/¯' : whenLabel(t)]);
  if (typed && !list.some(([l]) => l === q)) {
    list.unshift([q, typed.start, whenLabel(typed.start)]);
  }
  return list;
}

export function remind(until: number, list = targets()) {
  if (!list.length) {
    return;
  }
  setSnoozes(list.map(keyOf), until);
  M.undo.push({ snooze: list.map(keyOf) });
  // only what it took leaves the view: the remind palette, the open conversation, the picks (a plan step's mail may be
  // neither)
  if (S.overlay?.kind === 'cmd' && S.overlay.mode === 'remind') {
    S.overlay = null;
  }
  const ids = new Set(list.map((t) => t.id));
  if (S.screen === 'thread' && S.open && ids.has(S.open.id)) {
    closeThread();
  }
  S.picked = new Set([...S.picked].filter((id) => !ids.has(id)));
  S.sel = Math.min(S.sel, Math.max(0, visible().length - 1));
  renderLayer();
  toast([`remind ${whenLabel(until)} `, 'Z', ' undo']);
}

export function openWhen(mode: 'remind' | 'later') {
  if (mode === 'remind' && !targets().length) {
    return;
  }
  openCmd(mode);
}

/** a new mail with this in it (a plan's step, or a command on the open conversation) */
export function composeNew(p: Partial<Pick<Composer, 'to' | 'cc' | 'bcc' | 'subject' | 'text'>>) {
  if (S.screen === 'compose' && S.composer) {
    throw new Error('mail open already. send or leave it first.'); // it would never open
  }
  startCompose('new', {
    mode: 'new',
    to: p.to || '',
    cc: p.cc || '',
    bcc: p.bcc || '',
    subject: p.subject || '',
    text: (p.text || '') + sigBlock(),
  });
}

// Files: picked with the system file picker, sent along as attachments (25 MB each at most).
export function attachFiles() {
  const c = S.composer;
  if (!c) {
    return;
  }
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.multiple = true;
  // each file is on the mail at once, still coming: a copy as it was in Drafts is changed from here, so leaving it
  // keeps it (C), and a file read after that is saved with the mail it's on
  inp.onchange = () => {
    for (const f of inp.files ?? []) {
      if (f.size > 25 * 1048576) {
        toast(`${f.name} too big. 25 mb max.`);
        continue;
      }
      change(() => {
        c.files = [
          ...(c.files || []),
          { name: f.name, type: f.type || 'application/octet-stream', size: f.size, data: '', loading: true },
        ];
      });
      const row = c.files?.at(-1) as OutFile; // the store's: found again by it, not by name
      const fr = new FileReader();
      fr.onload = () =>
        change(() => {
          const x = c.files?.find((y) => y === row); // ✕ took it off already
          if (x) {
            x.data = String(fr.result).split(',')[1] || '';
            x.loading = false;
            if (S.composer === c) {
              scheduleDraftSave();
            } else {
              void saveDraftNow(c); // left already: its saved copy lacks this file (not once sent or discarded)
            }
          }
        });
      fr.onerror = () => {
        change(() => {
          c.files = (c.files || []).filter((y) => y !== row);
        });
        toast(`file not come: ${f.name}.`);
      };
      fr.readAsDataURL(f);
    }
    if (S.composer === c) {
      scheduleDraftSave();
    }
  };
  inp.click();
}
