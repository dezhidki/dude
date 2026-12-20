// ---------- compose commands ----------
// Replying, forwarding and writing mail, and what a plan step's reply and the mail's fields resolve to.

import { bool, ref, schema, str, strs, time, type Values } from '../../inputs.ts';
import { addrList, replyRecipients, splitList, toPerson } from '../../reply.ts';
import { targets } from '../actions.ts';
import {
  attachFiles,
  bccRefusal,
  composeNew,
  discardComposer,
  focusComposer,
  meAddr,
  newMail,
  openWhen,
  rtaRefusal,
  scheduleDraftSave,
  showBcc,
  showCc,
  startCompose,
  toggleRta,
} from '../compose.ts';
import { type Composer, type Conv, firstOf, MOD, S, toast } from '../core.ts';
import { openCmd } from '../layer.tsx';
import { sendComposer, sendLater, sendRefusal } from '../send.ts';
import { SET, setSetting, sigBlock } from '../settings.tsx';
import { snippetPick } from '../snippets.ts';
import { focusedMsg, lastRealIndex } from '../thread.ts';
import { type Before, table, takes } from './command.ts';
import { addrs, future, msgIndex, needOpen, OPEN, refuse } from './direct.ts';
import { anyThread, unsubTo } from './mail.ts';

/** the mail being written: the store's copy, which the boxes follow */
function needComposer(): Composer {
  if (!S.composer) {
    throw new Error('no draft open.');
  }
  return S.composer;
}

/** one field of the mail being written, as typed there: the box shows it, and the draft saves a moment later */
function setField(k: 'to' | 'cc' | 'bcc' | 'subject' | 'text', value: string) {
  needComposer()[k] = value;
  scheduleDraftSave();
}

/** the reply draft on this mail that a reply step's words go above: the one open, else the one left here
 * (startCompose resumes it). The plan shows its text, so a send after sends nothing unseen */
export function heldReply(): {
  open: boolean;
  mode: Composer['mode'];
  inReplyTo: string | undefined;
  text: string;
} | null {
  const c = S.composer?.mode === 'reply' || S.composer?.mode === 'replyall' ? S.composer : null;
  if (c) {
    return { open: true, mode: c.mode, inReplyTo: c.inReplyTo, text: c.text };
  }
  const row = S.msgs.find((m) => m.draft);
  return row
    ? {
        open: false,
        mode: row.local?.mode ?? 'reply',
        inReplyTo: row.local?.inReplyTo ?? row.inReplyTo,
        text: (row.local ?? row).text,
      }
    : null;
}

/** a plan step's reply, reply all or forward: its text goes above what's in the box. A reply written here already
 * takes it only when it is that reply, else the step refuses */
function replyWith(mode: 'reply' | 'replyall' | 'forward', v: { target?: string; to?: string[]; text?: string }) {
  if (S.screen !== 'thread' || !S.open) {
    throw new Error('no mail open.');
  }
  const i = v.target === undefined ? -1 : msgIndex(v.target),
    held = heldReply();
  // a reply written already takes the step's words only when it is the step's reply: its mode, to the mail asked
  if (mode !== 'forward' && held && (held.mode !== mode || (i >= 0 && S.msgs[i]?.messageId !== held.inReplyTo))) {
    throw new Error('reply draft here already. send or discard it first.');
  }
  if (mode === 'forward' || !held?.open) {
    if (i >= 0) {
      S.focus = i;
    }
    startCompose(mode);
  }
  const c = S.composer;
  if (!c) {
    throw new Error('no mail open.');
  }
  if (v.to) {
    setField('to', addrs(v.to));
  }
  const text = v.text;
  if (text) {
    setField('text', c.text === sigBlock() ? text + c.text : `${text}\n\n${c.text}`);
  }
}

/** a box's addresses (a name can say anything) */
const people = (box: string | undefined) => splitList(box).map((x) => toPerson(x).address);

/** who the draft goes to once the plan's steps before a send ran: the open draft as reply, forward, compose and the
 * change steps leave it. A guess: Send checks it again when it runs (runCommand), so a wrong one stops, never sends */
function draftPeople(before: Before): string[] {
  let to = S.composer ? people(S.composer.to) : [],
    cc = S.composer ? people(S.composer.cc) : [],
    bcc = S.composer ? people(S.composer.bcc) : [];
  for (const { command: id, inputs: v } of before) {
    const list = (k: string) => people(addrs(v[k] as string[] | undefined));
    if (id === 'reply' || id === 'reply-all') {
      // the reply held here takes the words (replyWith); else a new one to the mail's people
      if (heldReply()?.open) {
        continue;
      }
      const row = S.msgs.find((x) => x.draft);
      if (row?.local) {
        [to, cc, bcc] = [people(row.local.to), people(row.local.cc), people(row.local.bcc)];
        continue;
      }
      // the mail startCompose answers: the one named, else the one in focus, else the last
      const f = S.msgs.find((x) => x.id === v.target) ?? S.msgs[S.focus],
        msg = (f && !f.draft && f) || S.msgs[lastRealIndex(S.msgs)],
        r = row
          ? { to: row.to, cc: row.cc ?? [] }
          : msg && replyRecipients(msg, id === 'reply' ? 'reply' : 'replyall', meAddr());
      [to, cc, bcc] = [r?.to.map((x) => x.address) ?? [], r?.cc.map((x) => x.address) ?? [], []];
    } else if (id === 'forward' || id === 'compose') {
      [to, cc, bcc] = [list('to'), list('cc'), list('bcc')];
    } else if (id === 'change-to' || id === 'change-cc' || id === 'change-bcc') {
      const k = id.slice(7);
      [to, cc, bcc] = [k === 'to' ? list(k) : to, k === 'cc' ? list(k) : cc, k === 'bcc' ? list(k) : bcc];
    } else if (id === 'instant-intro') {
      // a reply all to the last mail, its sender moved to Bcc (instantIntro): the same people
      const m = S.msgs[lastRealIndex(S.msgs)],
        r = m && replyRecipients(m, 'replyall', meAddr());
      [to, cc, bcc] = [r?.to.map((x) => x.address) ?? [], r?.cc.map((x) => x.address) ?? [], m ? [m.from.address] : []];
    } else if (id === 'unsubscribe' || id === 'unsubscribe-and-mark-done') {
      const a = unsubTo(); // a mailto opens a new draft to it; a page leaves the draft as it was
      if (a !== null) {
        [to, cc, bcc] = [people(a), [], []];
      }
    }
  }
  return [...new Set([...to, ...cc, ...bcc])];
}

/** Send's mail: the draft's To, Cc and Bcc */
const DRAFT_MAIL = {
  what: 'mail',
  always: true,
  to: (_v: Values, before: Before = []) => draftPeople(before),
} as const;

const REPLY = schema({
  text: str('what to write above the quote'),
  target: ref('message', 'the mail to answer; default the one in focus'),
});

/** a field's new addresses */
const ADDRS = strs('all the addresses it should have; an empty list empties it');

function instantIntro() {
  const m = S.msgs[lastRealIndex(S.msgs)];
  if (!m) {
    return;
  }
  S.focus = lastRealIndex(S.msgs);
  startCompose('replyall');
  const c = S.composer;
  if (c?.mode !== 'replyall') {
    return;
  }
  const k = (m.from.address || '').toLowerCase(),
    drop = (s: unknown) =>
      splitList(s)
        .filter((x) => !x.toLowerCase().includes(k))
        .join(', ');
  c.to = drop(c.to);
  c.cc = drop(c.cc);
  if (!c.to && c.cc) {
    const [first, ...rest] = splitList(c.cc);
    c.to = first as string;
    c.cc = rest.join(', ');
  }
  c.bcc = addrList([m.from]);
  c.showBcc = true;
  c.text = `Thanks ${firstOf(m.from)} (to bcc)!\n\n${c.text}`;
  focusComposer(c.to ? 'text' : 'to');
}

export const COMPOSE = table([
  takes({
    id: 'reply-all',
    t: 'Reply All',
    k: ['Enter'],
    when: () => S.screen === 'thread',
    inputs: REPLY,
    run: () => startCompose('replyall'),
    apply: (v) => replyWith('replyall', v),
  }),
  takes({
    id: 'reply',
    t: 'Reply',
    k: ['R'],
    when: () => S.screen === 'thread',
    inputs: REPLY,
    run: () => startCompose('reply'),
    apply: (v) => replyWith('reply', v),
  }),
  takes({
    id: 'forward',
    t: 'Forward',
    k: ['F'],
    when: () => S.screen === 'thread',
    inputs: schema({
      to: strs('addresses'),
      text: str('what to write above the forwarded mail'),
      target: ref('message', 'the mail to forward; default the one in focus'),
    }),
    run: () => startCompose('forward'),
    apply: (v) => replyWith('forward', v),
  }),
  takes({
    id: 'compose',
    creates: true,
    t: 'Compose',
    k: ['C'],
    a: ['new message', 'write'],
    inputs: schema({
      to: strs('who it goes to: addresses'),
      cc: strs('who gets a copy: addresses'),
      bcc: strs('who gets a hidden copy: addresses'),
      subject: str('the subject line'),
      text: str('the message'),
    }),
    run: () => startCompose('new'),
    apply: (v) => {
      composeNew({
        to: addrs(v.to),
        cc: addrs(v.cc),
        bcc: addrs(v.bcc),
        subject: v.subject,
        text: v.text,
      });
      scheduleDraftSave(); // in Drafts soon, as a typed one is: a reload doesn't lose it
    },
  }),
  // C gives a kept draft first; this is always a blank one
  {
    id: 'new-mail',
    t: 'New Mail',
    k: ['Shift', 'C'],
    a: ['blank mail'],
    run: () => newMail(),
  },
  takes({
    id: 'send-later',
    mails: DRAFT_MAIL,
    t: 'Send Later',
    k: [MOD, 'Shift', 'L'],
    a: ['schedule send'],
    when: () => !!S.composer,
    inputs: schema({ at: time('when it goes out') }, ['at']),
    run: () => openWhen('later'),
    apply: (v) => {
      refuse(sendRefusal(needComposer(), true));
      return sendLater(future(v.at));
    },
  }),
  // its key is a hint: Mod+Enter is the composer's own (events.ts)
  takes({
    id: 'send',
    mails: DRAFT_MAIL,
    t: 'Send',
    k: [MOD, 'Enter'],
    a: ['send now'],
    when: () => !!S.composer,
    inputs: schema({}), // the open draft
    run: () => sendComposer(),
    apply: () => {
      refuse(sendRefusal(needComposer()));
      return sendComposer();
    },
  }),
  takes({
    id: 'discard-draft',
    marked: true,
    t: 'Discard Draft',
    k: [MOD, 'Shift', 'D'],
    when: () => !!S.composer,
    inputs: schema({}), // the open draft
    run: () => discardComposer(),
    apply: () => {
      needComposer();
      return discardComposer();
    },
  }),
  {
    id: 'copy-to-new-draft',
    t: 'Copy Message to New Draft',
    a: ['duplicate message', 'resend'],
    when: () => S.screen === 'thread' && !!focusedMsg(),
    run: () => {
      const m = focusedMsg();
      if (!m) {
        return;
      }
      composeNew({
        to: addrList(m.to),
        cc: addrList(m.cc),
        subject: m.subject || S.open?.subject || '',
        text: m.text || '',
      });
    },
  },
  {
    id: 'compose-to-sender',
    get t() {
      const t = targets()[0];
      return `Compose to ${t?.from.address || ''}`;
    },
    a: ['email sender', 'write to'],
    when: () => anyThread() && !!targets()[0]?.from.address,
    run: () => composeNew({ to: addrList([(targets()[0] as Conv).from]) }), // shown only with a conversation
  },
  takes({
    id: 'instant-intro',
    t: 'Instant Intro',
    a: ['move sender to bcc', 'to bcc'],
    when: () => S.screen === 'thread' && S.msgs.length > 0,
    inputs: OPEN,
    run: () => instantIntro(),
    apply: (v) => {
      needOpen(v);
      if (S.msgs.some((m) => m.draft)) {
        // the palette resumes the draft as it was written, and stops there
        throw new Error('reply draft here already. send or discard it first.');
      }
      return instantIntro();
    },
  }),
  takes({
    id: 'send-and-mark-done',
    mails: DRAFT_MAIL,
    t: 'Send & Mark Done',
    a: ['send and archive'],
    when: () => !!S.composer && S.screen === 'thread',
    inputs: schema({}), // the open draft
    run: () => sendComposer(true),
    apply: () => {
      refuse(sendRefusal(needComposer()));
      return sendComposer(true);
    },
  }),
  {
    id: 'toggle-send-and-done',
    get t() {
      return `Send + Mark Done always: ${SET().sendAndDone ? 'turn off' : 'turn on'}`;
    },
    a: ['settings', 'send and done'],
    run: () => {
      setSetting('sendAndDone', !SET().sendAndDone);
      toast(SET().sendAndDone ? 'send then done.' : 'send only.');
    },
  },
  {
    id: 'attach-files',
    t: 'Attach',
    k: [MOD, 'Shift', 'A'],
    a: ['add attachment', 'file'],
    when: () => !!S.composer,
    run: () => attachFiles(),
  },
  takes({
    id: 'change-to',
    t: 'Change To',
    a: ['edit recipients'],
    when: () => !!S.composer,
    inputs: schema({ to: ADDRS }, ['to']),
    run: () => focusComposer('to'),
    apply: (v) => setField('to', addrs(v.to)),
  }),
  takes({
    id: 'replies-to-all',
    t: 'Replies to All',
    k: [MOD, 'Shift', 'E'],
    when: () => !!S.composer,
    inputs: schema({ on: bool('true: replies go to everyone on the mail') }, ['on']),
    run: () => toggleRta(),
    apply: (v) => {
      const c = needComposer();
      if (v.on) {
        refuse(rtaRefusal(c));
      }
      return !!c.rta === v.on ? undefined : toggleRta();
    },
  }),
  takes({
    id: 'change-cc',
    t: 'Change Cc',
    k: [MOD, 'Shift', 'C'],
    a: ['add cc'],
    when: () => !!S.composer,
    inputs: schema({ cc: ADDRS }, ['cc']),
    run: () => showCc(),
    apply: (v) => setField('cc', addrs(v.cc)),
  }),
  takes({
    id: 'change-bcc',
    t: 'Change Bcc',
    k: [MOD, 'Shift', 'B'],
    a: ['add bcc'],
    when: () => !!S.composer,
    inputs: schema({ bcc: ADDRS }, ['bcc']),
    run: () => showBcc(),
    apply: (v) => {
      const bcc = addrs(v.bcc);
      if (bcc) {
        refuse(bccRefusal(needComposer()));
      }
      return setField('bcc', bcc);
    },
  }),
  takes({
    id: 'change-subject',
    t: 'Change Subject',
    a: ['edit subject'],
    when: () => !!S.composer,
    inputs: schema({ subject: str('the new subject') }, ['subject']),
    run: () => focusComposer('subject'),
    apply: (v) => setField('subject', v.subject),
  }),
  takes({
    id: 'change-text',
    t: 'Change Text',
    a: ['edit text', 'body'],
    when: () => !!S.composer,
    inputs: schema({ text: str('the whole new text of the mail being written') }, ['text']),
    run: () => focusComposer('text'),
    apply: (v) => setField('text', v.text),
  }),
  {
    id: 'use-snippet',
    t: 'Use Snippet',
    k: [';'],
    a: ['template', 'canned response', 'insert snippet'],
    run: () => snippetPick(),
  },
  {
    id: 'create-snippet',
    t: 'Create Snippet from Draft',
    a: ['save template', 'new snippet'],
    when: () => !!S.composer && !!S.composer.text.trim(),
    run: () => {
      openCmd('snipname');
    },
  },
]);
