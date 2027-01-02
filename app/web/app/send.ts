// ---------- send ----------
// Sending, now or later, and what a quit or sign-out keeps. Each send goes in the account's outbox before it goes,
// so a mail the server may lack is kept at a quit (keepForLater) and given back at the account's next start (keptBack).

import { onSettled, snapshot } from 'solid-js';
import type { OutMsg } from '../api.ts';
import {
  fit,
  inDrafts,
  type Kept,
  keepBeside,
  keptHere,
  keptSaid,
  type Outgoing,
  ownCopy,
  sortKept,
  unsure,
} from '../draft.ts';
import { errText, fullStop } from '../errors.ts';
import { entries, isAddr, keptList, oneLine, toPeople } from '../reply.ts';
import { act, oldRecent } from './actions.ts';
import { forgetCalendar } from './calendar.ts';
import {
  blankDraft,
  discardDraft,
  draftTimer,
  dropComposer,
  dropCopies,
  filesLoading,
  focusComposer,
  keepUnsent,
  keptToast,
  leaveCompose,
  meAddr,
  newMessageId,
  outgoing,
  saveDraftNow,
  unkeep,
  whenLabel,
} from './compose.ts';
import {
  B,
  type Composer,
  change,
  endEra,
  era,
  keyOf,
  LS,
  M,
  type Mail1,
  minus,
  needSignIn,
  plus,
  root,
  S,
  type Scheduled,
  toast,
} from './core.ts';
import { learnMyName, prefetch, snapKey } from './data.ts';
import { forgetFolders } from './folders.ts';
import { forgetPeople } from './people.ts';
import { SET } from './settings.tsx';
import { forgetPolls } from './start.ts';
import { refetchSent } from './thread.ts';

/** the first entry of To, Cc or Bcc that isn't an address: its row, its text and where it ends there (as the row
 * shows it, on one line) */
function notAddr(c: Composer) {
  for (const f of ['to', 'cc', 'bcc'] as const) {
    const s = oneLine(c[f] || ''),
      e = entries(s).find((x) => !isAddr(s.slice(x.from, x.to)));
    if (e) {
      return { f, text: s.slice(e.from, e.to), at: e.to };
    }
  }
  return null;
}

/** why c can't go out now (later: at a set time), or '': the send keys' toast, and a plan step's refusal */
export function sendRefusal(c: Composer, later = false): string {
  if (!c.to.trim()) {
    return 'need who.';
  }
  const bad = notAddr(c)?.text;
  if (bad) {
    return `not an address: ${fullStop(bad.length > 60 ? `${[...bad].slice(0, 60).join('')}…` : bad)}`;
  }
  if (filesLoading(c)) {
    return 'files still coming. wait.';
  }
  return later && c.files?.length ? 'send later takes no files. send now.' : '';
}

function notReady(c: Composer, later?: boolean) {
  const no = sendRefusal(c, later);
  if (no) {
    toast(no);
    const bad = notAddr(c);
    if (!c.to.trim()) {
      focusComposer('to');
    } else if (bad) {
      focusComposer(bad.f, bad.at); // the caret at its end: it shows as its text, to put right
    }
  }
  return !!no;
}

/** sends the open draft once the undo wait is out. Settles then: kept by the server, or not sent (failed, Z, a quit
 * or a sign-out), which rejects in the words its toast says, so a plan step stops on it */
export function sendComposer(done?: boolean): Promise<void> | undefined {
  const c = S.composer;
  if (!c || notReady(c)) {
    return;
  }
  let went = () => {},
    notSent = (_said: string) => {};
  const result = new Promise<void>((ok, no) => {
    went = ok;
    notSent = (said) => no(Object.assign(new Error(said), { told: true }));
  });
  const messageId = newMessageId('');
  learnMyName(S.msgs.map((m) => ({ from: m.from, to: [...(m.to || []), ...(m.cc || [])] })));
  const out = outgoing(c);
  const msg: OutMsg = {
    ...out,
    html: '', // go() puts in its HTML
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
    html: '',
    references: [c.references, c.inReplyTo].filter(Boolean).join(' '),
    attachments: (c.files || []).map((f) => ({ filename: f.name, size: f.size as number, type: f.type })),
  };
  if (mine) {
    // shown as plain text till its HTML comes
    void out.html.then((h) =>
      change(() => {
        mine.html = h;
        for (const m of S.msgs) {
          if (m.messageId === messageId) {
            m.html = h;
          }
        }
      }),
    );
  }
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
    const s = keepUnsent(draft, inThread, said);
    notSent(typeof s === 'string' ? s : s.join(''));
    return s;
  };
  const go = async () => {
    msg.html = await out.html; // at most 1 s after the send
    if (!M.undo.some((u) => 'send' in u && u.send === timer)) {
      return; // Z, a quit or a sign-out came meanwhile: they took it back
    }
    clearTimeout(timer);
    M.undo = M.undo.filter((u) => !('send' in u) || u.send !== timer);
    onWire.add(messageId);
    try {
      await B.send(msg);
    } catch (e) {
      if (meAddr() !== me) {
        // signed out meanwhile, and not back: the account's next start says it didn't go, and C gives it
        outbox(me, (l) => l.map((x) => (x.id === messageId ? { ...x, why: 'fail' } : x)));
        notSent(`not sent: ${fullStop(errText(e))}`);
        return;
      }
      const why = errText(e),
        dead = /SIGNIN_NEEDED/.test(why); // toast() would say nothing but the bar: this toast says where the mail went
      change(() => {
        if (dead) {
          needSignIn();
        }
        toast(stop(`not sent: ${dead ? 'sign-in dead.' : fullStop(why)}`));
      });
      return;
    } finally {
      onWire.delete(messageId);
    }
    outbox(me, (l) => l.map((x) => (x.id === messageId ? { ...x, ok: true } : x)));
    went();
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
  M.undo.push({ send: timer, stop, no: notSent, c: draft, id: messageId });
  if (SET().undoSeconds) {
    toast(['sending… ', 'Z', ' undo'], SET().undoSeconds * 1000);
  }
  if ((done === true || SET().sendAndDone) && inThread) {
    void act('done', [inThread], true);
  }
  return result;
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
    // thrown away: its copies stay in Drafts. An answer still waiting: nobody is told, the invitation stays unanswered
    clearTimeout('send' in u ? u.send : 'away' in u ? u.away : 'answer' in u ? u.answer : undefined);
  }
  M.undo = M.undo.filter((u) => !('send' in u) && !('away' in u) && !('answer' in u));
  outbox(meAddr(), (l) => l.filter((x) => !stopped.some((u) => u.id === x.id))); // kept below, with why
  for (const u of stopped) {
    u.no(keptSaid([{ c: u.c, why }]).trim()); // a plan step waiting on it stops, in the words the next start says
  }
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
 * meanwhile (sent from the phone, or deleted). With Drafts not read, one kept only for its Bcc comes back unsaved, and
 * says so (keptHere). Scheduled mails from before they were kept per account never said their account: each is kept as
 * a draft, not scheduled, and saved to no Drafts until C resumes it */
export async function keptBack() {
  const me = meAddr(),
    k = `kept:${me}`,
    old = LS.get<Scheduled[]>('scheduled', []);
  // ponytail: delete after 0.5.17 has started once: old scheduled mail, with noAccount and its readers (core.ts,
  // draft.ts, compose.ts)
  if (old.length) {
    LS.set(k, [
      ...LS.get<Kept<Composer>[]>(k, []),
      ...old.map((x) => ({ c: { ...scheduledDraft(x.msg), noAccount: true } })),
    ]);
    LS.del('scheduled');
  }
  // ponytail: delete after 0.5.17 has started once
  oldRecent(); // what else an account's start takes from before lists were kept per account
  const unkept = LS.get<{ why: 'quit' | 'out'; subjects: string[] } | null>(`unkept:${me}`, null);
  if (unkept) {
    LS.del(`unkept:${me}`);
    const which = unkept.subjects.map((s) => (s.trim() ? `“${s.trim()}”` : 'a mail')).join(', ');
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
      spare = keepBeside(x, own, drafts),
      here = keptHere(x.c, drafts, spare);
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
    if (here) {
      x.here = true;
    }
    if (!spare && x.saved) {
      x.lost = [...(x.lost || []), ...x.saved]; // the copy that has them is replaced, or isn't dude's
      x.saved = undefined;
    }
    M.drafts.push(x.c);
    if (!here) {
      void saveDraftNow(x.c); // Drafts may hold older words of it, or none
    }
  }
  toast(keptToast(keptSaid(back)));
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
  if (!c || notReady(c, true)) {
    return;
  }
  const out = outgoing(c),
    k = schedKey(),
    sched = { at, msg: { ...out, html: '' } };
  setScheduled([...scheduled(), sched]);
  // its HTML, when it comes: with none (or no room for it) it goes as plain text
  void out.html.then((h) => {
    const same = JSON.stringify(sched);
    try {
      LS.set(
        k,
        LS.get<Scheduled[]>(k, []).map((x) => (JSON.stringify(x) === same ? { ...x, msg: { ...x.msg, html: h } } : x)),
      );
    } catch {}
  });
  dropComposer(); // the mail waits here now, not in Drafts
  if (S.screen === 'compose') {
    leaveCompose(true);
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
