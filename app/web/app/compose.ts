// ---------- compose ----------

import { onSettled } from 'solid-js';
import type { Msg, OutFile, OutMsg } from '../api.ts';
import { draftDelay } from '../draft.ts';
import { edOf } from '../editor.ts';
import { toHtml } from '../markdown.ts';
import { keptList, replyRecipients, rtaOf, rtaReplyTo, toPeople } from '../reply.ts';
import { parseWhen } from '../when.ts';
import { act, targets } from './actions.ts';
import {
  addrList,
  B,
  type Composer,
  type Conv,
  change,
  DAY,
  fullDate,
  keyOf,
  LS,
  layer,
  M,
  type Mail1,
  minus,
  nameOf,
  plus,
  root,
  S,
  type Scheduled,
  type ToastMsg,
  toast,
} from './core.ts';
import { learnMyName, setSnoozes, visible } from './data.ts';
import { openCmd, renderLayer } from './layer.tsx';
import { render } from './render.tsx';
import { SET, sigBlock } from './settings.tsx';
import { closeThread, lastRealIndex, refetchSent } from './thread.ts';

export const meAddr = () => (S.account?.email || '').toLowerCase();

// A composer that r or f replaces goes the way Esc takes a reply: kept as a draft, or dropped if blank.
function leaveOld() {
  if (S.composer && S.screen !== 'compose') {
    stashReply();
  }
}

export function startCompose(mode: Composer['mode']) {
  if (mode === 'new' && S.screen === 'compose' && S.composer) {
    M.draft = null; // this message is open already: C only brings you back to it
    focusComposer('text');
    return;
  }
  if (mode === 'new') {
    M.back = S.screen === 'compose' ? M.back : { screen: S.screen, open: S.open, msgs: S.msgs };
    const c = M.draft || { mode, to: '', cc: '', subject: '', text: sigBlock() };
    leaveOld();
    S.composer = c;
    M.draft = null;
    S.screen = 'compose';
    render();
    focusComposer(c.to ? 'text' : 'to');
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
  leaveOld();
  S.composer = c;
  if (mode === 'forward') {
    loadFiles(S.composer as Composer, m); // the store's copy: writes to `c` would not draw
  }
  render();
  focusComposer(mode === 'forward' ? 'to' : 'text');
}

// A forward, or a draft read back from the mailbox, carries the mail's files. Each shows in the file row at once
// and fills in when it arrives.
function loadFiles(c: Composer, m: Msg) {
  const atts = m.attachments || [];
  if (!atts.length) {
    return;
  }
  const folder = m.folder || '',
    uid = m.uid || 0, // the demo's mails have neither
    own = !!uid && uid === c.draftUid; // the draft this composer saves over
  c.files = atts.map((a) => ({ name: a.filename, type: a.type, size: a.size, data: '', loading: true }));
  const rows = [...c.files];
  atts.forEach(async (a, i) => {
    const row = rows[i] as OutFile;
    const r = await B.attachmentData(folder, uid, a.filename, i).catch(() => null);
    change(() => {
      if (r) {
        const f = c.files?.find((x) => x === row); // not by name: two files can share one
        if (f) {
          f.data = r.data;
          f.type = r.type || f.type;
          f.loading = false;
        }
      } else {
        c.files = (c.files || []).filter((x) => x !== row);
        if (own && c.draftUid === uid) {
          c.draftUid = null; // that copy keeps the file: saves go to a new draft, never over it
        }
      }
      if (S.composer === c) {
        if (c.draftUid) {
          scheduleDraftSave(); // reads S.composer: only when it is still this mail's
        }
      } else {
        void saveDraftNow(c); // left already: its saved copy lacks this file, or the save waited for it (not once sent or discarded)
      }
    });
    if (!r && S.composer === c) {
      toast(`file not come: ${a.filename}.`);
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
let draftTimer: ReturnType<typeof setTimeout> | undefined;

export function scheduleDraftSave() {
  clearTimeout(draftTimer);
  const c = S.composer;
  if (c) {
    const bytes = (c.files || []).reduce((n, f) => n + (f.size || 0), 0);
    draftTimer = setTimeout(() => saveDraftNow(c), draftDelay(bytes, Date.now() - (c.savedAt || 0)));
  }
}

async function saveDraftNow(c: Composer | null) {
  if (!c || !B.saveDraft || c.sent || c.discarded || blankDraft(c)) {
    return;
  }
  if (c.draftUid && filesLoading(c)) {
    return; // the copy it replaces may be where they come from: the last one in saves (loadFiles)
  }
  if (c.saving) {
    change(() => {
      c.again = true;
    });
    return;
  }
  change(() => {
    c.saving = true;
    c.savedAt = Date.now();
  });
  try {
    const r = await B.saveDraft({
      ...outgoing(c),
      files: (c.files || []).filter((f) => !f.loading),
      fromName: S.account?.name || '',
      replaceUid: c.draftUid,
    });
    change(() => {
      if (c.sent || c.discarded) {
        if (r?.uid) {
          B.deleteDraft?.(r.uid).catch(() => {});
        }
      } else if (r?.uid) {
        c.draftUid = r.uid;
      }
      if (!c.sent && !c.discarded && c.extraDrafts?.length) {
        const ex = c.extraDrafts;
        c.extraDrafts = [];
        ex.forEach((u) => {
          if (u !== c.draftUid) {
            B.deleteDraft?.(u).catch(() => {});
          }
        });
      }
    });
  } catch {
    /* kept here; saved again on the next change */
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
  if (c.draftUid && B.deleteDraft) {
    B.deleteDraft(c.draftUid).catch(() => {});
  }
  if (S.open && S.replyDrafts.get(keyOf(S.open)) === c) {
    S.replyDrafts = minus(S.replyDrafts, keyOf(S.open)); // only its own: a forward's discard keeps the reply kept here
  }
}

// Throws the reply or forward away: no draft stays, and no file that comes later saves one.
export function dropComposer() {
  discardDraft(S.composer);
  S.composer = null;
}

// A reply you leave behind stays with its conversation, as "Draft to …".
export function stashReply() {
  const c = S.composer;
  if (!c || !S.open || c.mode === 'new') {
    return;
  }
  if (blankDraft(c)) {
    discardDraft(c);
  } else {
    S.replyDrafts = plus(S.replyDrafts, keyOf(S.open), c);
    void saveDraftNow(c);
    clearTimeout(draftTimer); // the save above is the last one for this composer
  }
}

// A draft read back from the mailbox, as S.composer, with its files coming from it.
export function takeDraft(m: Msg, mode: Composer['mode']) {
  S.composer = {
    mode,
    to: addrList(m.to),
    cc: addrList(m.cc),
    bcc: addrList(m.bcc),
    subject: m.subject || '',
    text: m.text || '',
    inReplyTo: m.inReplyTo,
    references: m.references,
    draftUid: m.uid,
    rta: rtaOf(m, meAddr()),
    list: keptList(meAddr(), addrList(m.to), addrList(m.replyTo)),
  };
  loadFiles(S.composer, m);
  return S.composer;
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
  S.composer = m.local || null;
  const c = S.composer || takeDraft(m, 'reply');
  c.extraDrafts = [...(c.extraDrafts || []), ...(m.others || [])].filter((u) => u && u !== c.draftUid);
  render();
  focusComposer('text');
}

// Leaving a new message keeps it as a draft (C brings it back); an empty one is dropped.
export function leaveCompose(discard?: boolean) {
  if (discard) {
    discardDraft(S.composer);
  } else if (!blankDraft(S.composer)) {
    M.draft = S.composer;
    void saveDraftNow(S.composer);
    clearTimeout(draftTimer);
    toast(['draft kept. ', 'C', ' resume.']);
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

// Discard Draft: a new message is left with nothing kept; a reply or forward is thrown away
export function discardComposer() {
  if (S.screen === 'compose') {
    leaveCompose(true);
  } else {
    dropComposer();
    render();
  }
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
  const domain = meAddr().split('@')[1] || 'dude.local';
  const messageId = `<dude.${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 10)}@${domain}>`;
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
  if (S.open) {
    S.replyDrafts = minus(S.replyDrafts, keyOf(S.open));
  }
  const draft = c;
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
    unshow();
    return keepUnsent(draft, inThread, said);
  };
  const timer = setTimeout(async () => {
    M.undo = M.undo.filter((u) => !('send' in u) || u.send !== timer);
    try {
      await B.send(msg);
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
      if (draft.draftUid && B.deleteDraft) {
        B.deleteDraft(draft.draftUid).catch(() => {});
      }
    } catch (e) {
      change(() => {
        toast(stop(`not sent: ${(e as Error).message || e}.`));
        render();
      });
    }
  }, SET().undoSeconds * 1000);
  M.undo.push({ send: timer, stop });
  if (SET().undoSeconds) {
    toast(['sending… ', 'Z', ' undo'], SET().undoSeconds * 1000);
  }
  if ((done === true || SET().sendAndDone) && inThread) {
    void act('done', [inThread], true);
  }
}

/** a reply or mail that didn't go out, back where you'd look for it: its box if you're still in that conversation,
 * else that conversation's draft (a reply) or C (a new mail); saved to Drafts as leaving it would */
function keepUnsent(draft: Composer, inThread: Conv | null, said: string): ToastMsg {
  draft.sent = false;
  if (S.screen === 'thread' && S.open && inThread && keyOf(S.open) === keyOf(inThread) && !S.composer) {
    S.composer = draft;
    return said;
  }
  void saveDraftNow(draft);
  if (inThread) {
    S.replyDrafts = plus(S.replyDrafts, keyOf(inThread), draft);
    return `${said} reply kept as draft.`;
  }
  M.draft = draft;
  return [`${said} draft kept. `, 'C', ' resume.'];
}

// Send later: kept here and sent by the app when it's due (the app has to be open then).
export const scheduled = () => LS.get<Scheduled[]>('scheduled', []);

export function sendLater(at: number) {
  const c = S.composer;
  if (!c || notReady(c)) {
    return;
  }
  if ((c.files || []).length) {
    toast('files + later no work. send now.');
    return;
  }
  LS.set('scheduled', [...scheduled(), { at, msg: outgoing(c) }]);
  dropComposer(); // the mail waits here now, not in Drafts
  if (S.screen === 'compose') {
    leaveCompose(true);
  } else {
    render();
  }
  toast(`send ${whenLabel(at)}.`);
}

async function sendDue() {
  const now = Date.now(),
    list = scheduled(),
    due = list.filter((x) => x.at <= now);
  if (!due.length || !S.account) {
    return;
  }
  LS.set(
    'scheduled',
    list.filter((x) => x.at > now),
  );
  for (const d of due) {
    try {
      await B.send(d.msg);
      toast('scheduled mail sent.');
    } catch {
      LS.set('scheduled', [...scheduled(), d]);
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

export function composeNew(p: Partial<Pick<Composer, 'to' | 'cc' | 'bcc' | 'subject' | 'text'>>) {
  M.draft = {
    mode: 'new',
    to: p.to || '',
    cc: p.cc || '',
    bcc: p.bcc || '',
    subject: p.subject || '',
    text: (p.text || '') + sigBlock(),
  };
  startCompose('new');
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
