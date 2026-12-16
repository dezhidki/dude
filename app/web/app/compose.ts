// ---------- compose ----------

import { onSettled, snapshot } from 'solid-js';
import type { Msg, OutFile, OutMsg } from '../api.ts';
import {
  draftDelay,
  draftKeyOf,
  fit,
  inDrafts,
  type Kept,
  keepBeside,
  keptSaid,
  type Outgoing,
  ownCopy,
  sortKept,
  unsure,
} from '../draft.ts';
import { edOf } from '../editor.ts';
import { errText, fullStop } from '../errors.ts';
import { toHtml } from '../markdown.ts';
import { keptList, replyRecipients, rtaOf, rtaReplyTo, toPeople } from '../reply.ts';
import { parseWhen } from '../when.ts';
import { act, targets } from './actions.ts';
import { forgetCalendar } from './calendar.ts';
import {
  addrList,
  B,
  type Composer,
  type Conv,
  change,
  DAY,
  endEra,
  era,
  fullDate,
  keyOf,
  LS,
  layer,
  M,
  type Mail1,
  minus,
  nameOf,
  needSignIn,
  plus,
  root,
  S,
  type Scheduled,
  type ToastMsg,
  toast,
  type Undo,
} from './core.ts';
import { learnMyName, prefetch, setSnoozes, snapKey, visible } from './data.ts';
import { forgetFolders } from './folders.ts';
import { openCmd, renderLayer } from './layer.tsx';
import { forgetPeople } from './people.ts';
import { render } from './render.tsx';
import { SET, sigBlock } from './settings.tsx';
import { forgetPolls } from './start.ts';
import { closeThread, lastRealIndex, refetchSent } from './thread.ts';

export const meAddr = () => (S.account?.email || '').toLowerCase();

// A composer that r or f replaces goes the way Esc takes a reply: kept as a draft, or dropped if blank.
function leaveOld() {
  if (S.composer && S.screen !== 'compose') {
    stashReply();
  }
}

/** the kept mail C brought back last: left again while others are kept, it goes under them, so C gives the next */
let cycled: Composer | null = null;

/** fresh: a new mail with what's in it already (else C brings back the newest kept one, or a blank one) */
export function startCompose(mode: Composer['mode'], fresh?: Composer) {
  if (mode === 'new' && S.screen === 'compose' && S.composer) {
    focusComposer('text'); // this message is open already: C only brings you back to it
    return;
  }
  if (mode === 'new') {
    M.back = S.screen === 'compose' ? M.back : { screen: S.screen, open: S.open, msgs: S.msgs };
    const back = fresh ? undefined : M.drafts.pop(),
      c = fresh || back || { mode, to: '', cc: '', subject: '', text: sigBlock() };
    if (back) {
      delete back.noAccount; // resumed: a mail of the account you're in
    }
    leaveOld();
    S.composer = c;
    cycled = back ? S.composer : null;
    S.screen = 'compose';
    render();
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
    quoteOf: m,
    list: m.list,
    showQuote: mode === 'forward',
  };
  c.quote = quoteText(c);
  c.quoteOf = { ...m, text: '', html: null }; // read only for the quote above: the rest goes, so a kept reply stays small
  leaveOld();
  S.composer = c;
  if (mode === 'forward') {
    mailFiles(S.composer as Composer, m); // the store's copy: writes to `c` would not draw
  }
  render();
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
      const r = await B.attachmentData(folder, uid, a.filename, i);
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
const newMessageId = (kind: string) =>
  `<dude.${kind}${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 10)}@${meAddr().split('@')[1] || 'dude.local'}>`;
let draftTimer: ReturnType<typeof setTimeout> | undefined;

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

async function saveDraftNow(c: Composer | null) {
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
    files = (c.files || []).filter((f) => !f.loading);
  change(() => {
    c.saving = true;
    c.savedAt = Date.now();
    c.draftKey = key;
    // ponytail: the last 10. An older failed save that landed is taken for another app's copy: both stay
    c.pendingIds = [...(c.pendingIds || []), id].slice(-10);
  });
  try {
    const r = await B.saveDraft({
      ...outgoing(c),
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

function discardDraft(c: Composer | null) {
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
function dropCopies(c: Composer, uid = c.draftUid): Promise<boolean> {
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
function unkeep(c: Composer) {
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
      render();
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
  } else {
    render();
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
    toast(['draft kept. ', 'C', ' resume.']);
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
  render();
  focusComposer('text');
}

/** a copy in Drafts that dude doesn't hold, open to write on as it is there, files and all. Saved over only if dude
 * wrote it (its Message-ID has a draft key): another app's may hold what dude can't show (formatting, pictures), so
 * saves go beside it, and a send or a throw-away takes it out by its uid (theirCopy). Nothing saves it till it changes
 * (asIs) */
export function openCopy(m: Msg, mode: Composer['mode']) {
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
    text: m.text || '',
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
    toast(['draft kept. ', 'C', under ? ' for next.' : ' resume.']);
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
  render();
}

export function focusNow(f: string) {
  const el =
    root.querySelector<HTMLInputElement>(`[data-c="${f}"]`) || layer.querySelector<HTMLInputElement>(`[data-c="${f}"]`);
  const ed = edOf(el);
  if (ed) {
    ed.focus(f === 'text' ? 0 : undefined); // the message from its start, scrolled into view
  } else {
    el?.focus();
  }
}

export function focusComposer(f: string) {
  onSettled(() => focusNow(f));
}

export function showCc() {
  if (!S.composer) {
    return;
  }
  S.composer.showCc = true;
  render();
  focusComposer('cc');
}

export function showBcc() {
  if (!S.composer) {
    return;
  }
  if (S.composer.rta) {
    toast('bcc no go with rta. rta off first.');
    return;
  }
  S.composer.showBcc = true;
  render();
  focusComposer('bcc');
}

export function toggleRta() {
  if (!S.composer) {
    return;
  }
  if (!S.composer.rta && (S.composer.bcc || '').trim()) {
    toast('rta no go with bcc. empty bcc first.');
    return;
  }
  S.composer.rta = !S.composer.rta;
  toast(S.composer.rta ? 'replies go to all.' : 'replies go to you.');
  scheduleDraftSave();
  render();
}

// the quote as it first stands in the box
function quoteText(c: Composer) {
  const m = c.quoteOf;
  if (!m) {
    return '';
  }
  const body = (m.text || '').trim();
  if (c.mode === 'forward') {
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

// The mail as it goes out. A reply's quote is wrapped as Gmail wraps it, so mail apps fold it; your own > lines and a forward's part stay in view.
const outgoing = (c: Composer) => {
  const q = c.quote?.trim() ? `\n\n${c.quote}` : '', // the quote box as it is now: emptied, nothing
    qh = q ? toHtml(q) : '';
  return {
    to: c.to,
    cc: c.cc || '',
    bcc: c.bcc || '',
    subject: c.subject,
    text: c.text + q,
    html: toHtml(c.text) + (qh && c.mode !== 'forward' ? `<div class="gmail_quote">${qh}</div>` : qh),
    replyTo: rtaReplyTo(c.rta, meAddr(), c.to, c.cc || '', c.bcc || '', c.list),
    inReplyTo: c.inReplyTo,
    references: c.references,
  };
};

export const filesLoading = (c: Composer) => (c.files || []).some((f) => f.loading);

// Send and Send Later: no one to send to, or files still coming, says so instead.
function notReady(c: Composer) {
  if (!c.to.trim()) {
    toast('need who.');
    focusComposer('to');
    return true;
  }
  if (filesLoading(c)) {
    toast('files still coming. wait.');
    return true;
  }
  return false;
}

export function sendComposer(done?: boolean) {
  const c = S.composer;
  if (!c || notReady(c)) {
    return;
  }
  const messageId = newMessageId('');
  learnMyName(S.msgs.map((m) => ({ from: m.from, to: [...(m.to || []), ...(m.cc || [])] })));
  const out = outgoing(c);
  const msg: OutMsg = {
    ...out,
    files: c.files || [],
    messageId,
    fromName: S.account?.name || '',
  };
  c.sent = true;
  clearTimeout(draftTimer);
  unkeep(c);
  for (const x of [c.draftUid, c.draftKey, c.theirCopy]) {
    if (x) {
      M.sentDrafts.add(x);
    }
  }
  const draft = c,
    me = meAddr();
  // in the outbox from now, not only once it goes: a page that crashes in the undo wait leaves it for the next start
  journal(me, draft, messageId);
  const inThread = S.screen === 'thread' && S.open && c.mode !== 'new' ? S.open : null;
  const mine: Mail1 | null = inThread && {
    id: messageId,
    messageId,
    pending: true,
    from: { name: S.account?.name || '', address: meAddr() },
    to: toPeople(c.to),
    cc: toPeople(c.cc),
    date: Date.now(),
    subject: c.subject,
    text: out.text,
    html: out.html,
    references: [c.references, c.inReplyTo].filter(Boolean).join(' '),
    attachments: (c.files || []).map((f) => ({ filename: f.name, size: f.size as number, type: f.type })),
  };
  S.composer = null;
  if (mine && inThread) {
    const k = keyOf(inThread);
    const sent = M.sentIn[k] || [];
    M.sentIn[k] = sent;
    sent.push(mine);
    if (S.open === inThread) {
      S.msgs.push(mine);
      S.expanded = plus(S.expanded, S.msgs.length - 1);
      S.focus = S.msgs.length - 1;
    }
  }
  if (S.screen === 'compose') {
    leaveCompose(true);
  } else {
    render();
  }
  if (mine) {
    onSettled(() => {
      root.querySelector('.msg.focus')?.scrollIntoView({ block: 'nearest' });
    });
  }
  const unshow = () => {
    if (!mine || !inThread) {
      return;
    }
    const k = keyOf(inThread);
    M.sentIn[k] = (M.sentIn[k] || []).filter((m) => m !== mine);
    const kept = M.tcache.get(inThread.id); // left meanwhile: opened again, it shows no copy saying Sending…
    if (kept) {
      M.tcache.set(
        inThread.id,
        kept.filter((m) => m.messageId !== messageId),
      );
    }
    const i = S.msgs.findIndex((m) => m.messageId === messageId); // the store's copy of mine
    if (i >= 0) {
      S.msgs.splice(i, 1);
      S.expanded = minus(S.expanded, i);
      S.focus = Math.min(S.focus, S.msgs.length - 1);
    }
  };
  /** it didn't go out (failed, or Z): dude's copy goes, the reply or mail goes back. `said` and where it went */
  const stop = (said: string) => {
    outbox(me, (l) => l.filter((x) => x.id !== messageId));
    unshow();
    return keepUnsent(draft, inThread, said);
  };
  const go = async () => {
    clearTimeout(timer);
    M.undo = M.undo.filter((u) => !('send' in u) || u.send !== timer);
    onWire.add(messageId);
    try {
      await B.send(msg);
    } catch (e) {
      if (meAddr() !== me) {
        // signed out meanwhile, and not back: the account's next start says it didn't go, and C gives it
        outbox(me, (l) => l.map((x) => (x.id === messageId ? { ...x, why: 'fail' } : x)));
        return;
      }
      const why = errText(e),
        dead = /SIGNIN_NEEDED/.test(why); // toast() would say nothing but the bar: this toast says where the mail went
      change(() => {
        if (dead) {
          needSignIn();
        }
        toast(stop(`not sent: ${dead ? 'sign-in dead.' : fullStop(why)}`));
        render();
      });
      return;
    } finally {
      onWire.delete(messageId);
    }
    outbox(me, (l) => l.map((x) => (x.id === messageId ? { ...x, ok: true } : x)));
    if (meAddr() !== me) {
      return; // its copies leave Drafts at the account's next start
    }
    if (mine) {
      change(() => {
        mine.pending = false; // what M.sentIn brings back
        for (const m of S.msgs) {
          if (m.messageId === messageId) {
            m.pending = false; // what's on screen
          }
        }
        if (S.screen === 'thread') {
          render();
        }
      });
      if (inThread) {
        void refetchSent(inThread);
      }
    }
    toast('sent.');
    if ((await dropCopies(draft)) && !draft.saving) {
      outbox(me, (l) => l.filter((x) => x.id !== messageId)); // else its copies leave Drafts at the next start
    }
  };
  const timer = setTimeout(go, SET().undoSeconds * 1000);
  M.undo.push({ send: timer, stop, c: draft, id: messageId });
  if (SET().undoSeconds) {
    toast(['sending… ', 'Z', ' undo'], SET().undoSeconds * 1000);
  }
  if ((done === true || SET().sendAndDone) && inThread) {
    void act('done', [inThread], true);
  }
}

/** a reply or mail that didn't go out, back where you'd look for it: its box if you're still in that conversation,
 * else that conversation's draft (a reply or forward) or C (a new mail, or a reply whose conversation holds another
 * one already); saved to Drafts as leaving it would */
function keepUnsent(draft: Composer, inThread: Conv | null, said: string): ToastMsg {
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
  return [`${said} draft kept. `, 'C', ' resume.'];
}

/** what keptBack is still checking: a quit or sign-out meanwhile keeps it again */
let checking: Kept<Composer>[] = [];
/** the Message-IDs of the sends on the wire: signed out and back in meanwhile, the start leaves them to their send */
const onWire = new Set<string>();

/** kept under k, as much as fits (fit), leaving room if given; none: no key. What doesn't fit at first frees the inbox
 * list kept for the next start's first look, and is tried again. Gives the mails left out */
const keep = (k: string, list: Kept<Composer>[], room?: () => void, drop?: boolean) => {
  const put = () => fit(snapshot(list), (l) => (l.length ? LS.set(k, l) : LS.del(k)), room, drop),
    gone = put();
  if (!gone.length) {
    return gone;
  }
  LS.del(snapKey());
  return put();
};

/** throws unless localStorage has about 1M characters free (of about 49M in the desktop app): what a quit keeps
 * (keepForLater) needs them */
const roomLeft = () => {
  localStorage.setItem('dude:room', ' '.repeat(1 << 20));
  localStorage.removeItem('dude:room');
};

/** the account's outbox, changed by f; false if the change isn't kept. Read afresh: a send and keptBack can both
 * change it. A big send's files go from it before they'd leave a quit no room, and no send there goes for another: it
 * may be on the wire */
const outbox = (me: string, f: (l: Outgoing<Composer>[]) => Outgoing<Composer>[]) =>
  !keep(`outbox:${me}`, f(LS.get<Outgoing<Composer>[]>(`outbox:${me}`, [])), roomLeft, false).length;

/** a send goes into the outbox. With no room there it goes all the same (nothing in dude frees localStorage), and dude
 * says so: a quit before it's sent leaves no word of it */
const journal = (me: string, c: Composer, id: string) => {
  if (!outbox(me, (l) => [...l, { c, id }])) {
    toast('storage full: keep dude open till sent.', 8000);
  }
};

/** Quitting or signing out, all at once (a quit gives no time to wait): a send waiting out its undo stops and does not
 * go, and each mail the server may lack (a send that stopped, the one being written, one never saved or whose last save
 * failed or is on its way) is kept here for this account's next start (keptBack), which saves it to Drafts. No save
 * starts here: one whose copy lands with no word back would leave the start unsure which copy is dude's. The rest is in
 * Drafts, and a send on the wire is in the outbox already. Then the account's era ends: no answer to what it asked
 * comes now */
export function keepForLater(why: 'quit' | 'out') {
  if (!S.account) {
    return;
  }
  const stopped = M.undo.flatMap((u) => ('send' in u ? [u] : [])),
    open = S.composer; // read here: a write to the store inside a caller's change() shows only after it
  for (const u of M.undo) {
    clearTimeout('send' in u ? u.send : 'away' in u ? u.away : undefined); // thrown away: its copies stay in Drafts
  }
  M.undo = M.undo.filter((u) => !('send' in u) && !('away' in u));
  outbox(meAddr(), (l) => l.filter((x) => !stopped.some((u) => u.id === x.id))); // kept below, with why
  clearTimeout(draftTimer);
  if (open && !open.asIs && blankDraft(open)) {
    change(() => discardDraft(open)); // as leaving it does
  }
  const held = new Set(
    [open, ...S.replyDrafts.values(), ...M.drafts].filter(
      (c): c is Composer => !!c && !c.discarded && !c.asIs && !blankDraft(c), // asIs: as it is in Drafts
    ),
  );
  const k = `kept:${meAddr()}`,
    list = [
      ...checking,
      ...[...held].filter((c) => c === open || unsure(c)).map((c) => ({ c })), // the open one's last words: since its last save
      ...stopped.map((u) => ({ c: u.c, why })),
    ];
  const gone = keep(k, list); // what doesn't fit, the biggest first, is left out, and the next start says which
  if (gone.length) {
    // ponytail: with no inbox list to free and no room even for this, nothing is said. A send's journal leaves room
    // (roomLeft), so only the user's own data fills the store then, and each change says storage full. not done.
    LS.cache(`unkept:${meAddr()}`, { why, subjects: gone.map((x) => x.c.subject) });
  }
  endEra();
}

/** a scheduled mail as a mail to write again */
export const scheduledDraft = (m: OutMsg): Composer => ({
  mode: m.inReplyTo ? 'reply' : 'new',
  to: m.to,
  cc: m.cc || '',
  bcc: m.bcc || '',
  subject: m.subject || '',
  text: m.text || '',
  inReplyTo: m.inReplyTo,
  references: m.references,
  rta: !!m.replyTo,
  list: keptList(meAddr(), m.to, m.replyTo || ''),
});

/** At an account's start: what keepForLater kept and what its outbox holds come back for C, with word of why. A send the
 * server took (marked so, or in Sent) stays gone and its copies leave Drafts; so does a kept mail whose copy left Drafts
 * meanwhile (sent from the phone, or deleted). Scheduled mails from before they were kept per account never said their
 * account: each is kept as a draft, not scheduled, and saved to no Drafts until C resumes it */
export async function keptBack() {
  const me = meAddr(),
    k = `kept:${me}`,
    old = LS.get<Scheduled[]>('scheduled', []);
  if (old.length) {
    LS.set(k, [
      ...LS.get<Kept<Composer>[]>(k, []),
      ...old.map((x) => ({ c: { ...scheduledDraft(x.msg), noAccount: true } })),
    ]);
    LS.del('scheduled');
  }
  const unkept = LS.get<{ why: 'quit' | 'out'; subjects: string[] } | null>(`unkept:${me}`, null);
  if (unkept) {
    LS.del(`unkept:${me}`);
    const which = Array.isArray(unkept.subjects) // an older build kept a count
      ? unkept.subjects.map((s) => (s.trim() ? `“${s.trim()}”` : 'a mail')).join(', ')
      : 'mail';
    toast(`storage full at ${unkept.why === 'out' ? 'sign-out' : 'quit'}: ${which} not kept. check Drafts.`, 8000);
  }
  const kept = LS.get<Kept<Composer>[]>(k, []),
    out = LS.get<Outgoing<Composer>[]>(`outbox:${me}`, []).filter((x) => !onWire.has(x.id));
  if (!kept.length && !out.length) {
    return;
  }
  checking = kept;
  const list = (view: string, need: boolean) => (need ? B.list(view).catch(() => null) : null);
  const [inD, inS] = await Promise.all([
    list(
      'drafts',
      kept.some((x) => x.c.draftUid || x.c.draftKey),
    ),
    list(
      'sent',
      out.some((x) => !x.ok),
    ),
  ]);
  const { drafts, copies } = inDrafts(inD),
    // ponytail: Sent's list holds its newest 200 mails; a send further back comes back as maybe
    sent = inS && new Set(inS.flatMap((t) => [t.messageId, t.key, ...(t.mids || [])]).filter(Boolean));
  checking = []; // never got to if a quit or sign-out came first: it ended the era, and kept the list again
  LS.del(k);
  const { back, went } = sortKept(kept, out, drafts, sent);
  const gave = out.filter((x) => !went.includes(x)).map((x) => x.id);
  outbox(me, (l) => l.filter((x) => !gave.includes(x.id))); // back for C now
  for (const x of went) {
    void dropCopies(x.c).then((gone) => gone && outbox(me, (l) => l.filter((y) => y.id !== x.id)));
  }
  if (!back.length) {
    return;
  }
  for (const x of back) {
    // files still coming at the quit: an opened copy's are in that copy, a forward's in the mail it forwards
    const coming = (x.c.files || []).filter((f) => f.loading);
    x.lost = [...(x.lost || []), ...coming.filter((f) => !f.saved).map((f) => f.name)];
    x.saved = [...(x.saved || []), ...coming.filter((f) => f.saved).map((f) => f.name)];
    const own = ownCopy(x.c, drafts, copies.get(x.c.draftKey || '')),
      spare = keepBeside(x, own, drafts);
    if (x.c.draftUid && own.uid !== x.c.draftUid && drafts?.has(x.c.draftUid)) {
      void B.deleteDraft?.(x.c.draftUid)?.catch(() => {}); // a save on its way at the quit landed, its delete of the copy before didn't
    }
    Object.assign(x.c, {
      files: x.c.files?.filter((f) => !f.loading),
      saving: false,
      again: false,
      sent: false,
      draftUid: spare ? undefined : own.uid,
      // a copy another app changed, or one with files this lacks, isn't replaced: this goes on as a draft of its own,
      // under a new key
      ...(own.theirs || spare ? { draftKey: undefined } : {}),
    });
    if (own.theirs) {
      x.both = true;
    }
    if (!spare && x.saved) {
      x.lost = [...(x.lost || []), ...x.saved]; // the copy that has them is replaced, or isn't dude's
      x.saved = undefined;
    }
    M.drafts.push(x.c);
    void saveDraftNow(x.c); // Drafts may hold older words of it, or none
  }
  toast([keptSaid(back), 'C', ' resume.']);
}

/** signed out: what was kept is for that account alone (keepForLater kept it), so none of it reaches the next one; nor
 * does its list, the conversation open, its folders, contacts, calendar or sign-in bar, not even for a moment. Its era
 * ended in keepForLater: nothing it asked answers now, so whatever waited for an answer waits no more */
export function forget() {
  clearTimeout(draftTimer);
  checking = [];
  for (const c of [S.composer, ...M.drafts, ...S.replyDrafts.values()]) {
    if (c) {
      c.discarded = true;
    }
  }
  for (const u of M.undo) {
    if ('send' in u) {
      clearTimeout(u.send);
    }
  }
  M.drafts = [];
  M.undo = [];
  M.back = null;
  M.cache = {};
  M.tcache.clear();
  M.sentIn = {};
  M.sentDrafts.clear();
  M.checking = false;
  prefetch(undefined); // one about to go would ask for the last account's conversation
  S.composer = null;
  S.replyDrafts = new Map();
  S.threads = [];
  S.open = null;
  S.msgs = [];
  S.expanded = new Set();
  S.search = null;
  S.eventForm = null;
  S.authNeeded = null;
  forgetCalendar();
  forgetFolders();
  forgetPeople();
  forgetPolls();
}

// Send later: kept here for its account alone, and sent by the app when it's due (the app has to be open then, on that account).
const schedKey = () => `scheduled:${meAddr()}`;
export const scheduled = () => (S.account ? LS.get<Scheduled[]>(schedKey(), []) : []);
export const setScheduled = (list: Scheduled[]) => LS.set(schedKey(), list);

export function sendLater(at: number) {
  const c = S.composer;
  if (!c || notReady(c)) {
    return;
  }
  if ((c.files || []).length) {
    toast('files + later no work. send now.');
    return;
  }
  setScheduled([...scheduled(), { at, msg: outgoing(c) }]);
  dropComposer(); // the mail waits here now, not in Drafts
  if (S.screen === 'compose') {
    leaveCompose(true);
  } else {
    render();
  }
  toast(`send ${whenLabel(at)}.`);
}

/** What's due goes, one at a time. Each leaves the list only as it goes, into the outbox: a quit then finds it at the
 * account's next start, and the rest wait in the list. A quit or sign-out stops the run */
export async function sendDue() {
  const at = era,
    me = meAddr(),
    k = schedKey();
  for (;;) {
    const list = scheduled(),
      d = list.find((x) => x.at <= Date.now());
    if (!d || era !== at) {
      return;
    }
    const id = newMessageId('');
    setScheduled(list.filter((x) => x !== d));
    journal(me, scheduledDraft(d.msg), id);
    onWire.add(id);
    const went = await B.send({ ...d.msg, messageId: id }).then(
      () => true,
      () => false,
    );
    onWire.delete(id);
    if (!went) {
      try {
        LS.set(k, [...LS.get<Scheduled[]>(k, []), d]); // back on its account's list, whoever is in now: tried again later
      } catch {
        return; // no room: it stays in the outbox, and the account's next start gives it back for C
      }
    }
    outbox(me, (l) => l.filter((x) => x.id !== id));
    if (!went) {
      return;
    }
    if (era === at) {
      toast('scheduled mail sent.');
    }
  }
}

setInterval(sendDue, 30e3);

// ---------- reminders ----------
export const whenLabel = (t: number) =>
  new Date(t).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });

// Choices for the Remind me / Send later palette: what was typed (if it reads as a time), then presets.
/** [label, time, how it reads] */
type WhenOption = [string, number, string];

export function whenOptions(q0: string | undefined): WhenOption[] {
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
    .map(([l, t]): WhenOption => [l, t, l === 'someday' ? '¯\\_(ツ)_/¯' : whenLabel(t)]);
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
  S.overlay = null;
  if (S.screen === 'thread') {
    closeThread();
  }
  S.picked = new Set();
  S.sel = Math.min(S.sel, Math.max(0, visible().length - 1));
  render();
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
  inp.onchange = async () => {
    for (const f of inp.files ?? []) {
      if (f.size > 25 * 1048576) {
        toast(`${f.name} too big. 25 mb max.`);
        continue;
      }
      const data = await new Promise<string>((r) => {
        const fr = new FileReader();
        fr.onload = () => r(String(fr.result).split(',')[1] || '');
        fr.onerror = () => r('');
        fr.readAsDataURL(f);
      });
      change(() => {
        c.files = [
          ...(c.files || []),
          { name: f.name, type: f.type || 'application/octet-stream', size: f.size, data },
        ];
      });
    }
    if (S.composer === c) {
      render();
      scheduleDraftSave();
    }
  };
  inp.click();
}
