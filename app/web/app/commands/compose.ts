// ---------- compose commands ----------
// Replying, forwarding and writing mail, and what a plan step's reply and the mail's fields resolve to.

import { bool, ref, schema, str, strs, time } from '../../inputs.ts';
import { splitList } from '../../reply.ts';
import { targets } from '../actions.ts';
import {
  attachFiles,
  composeNew,
  discardComposer,
  filesLoading,
  focusComposer,
  openWhen,
  scheduleDraftSave,
  sendComposer,
  sendLater,
  showBcc,
  showCc,
  startCompose,
  toggleRta,
} from '../compose.ts';
import { addrList, type Composer, type Conv, firstOf, MOD, S, toast } from '../core.ts';
import { openCmd } from '../layer.tsx';
import { render } from '../render.tsx';
import { SET, setSetting, sigBlock } from '../settings.tsx';
import { snippetPick } from '../snippets.ts';
import { focusedMsg, lastRealIndex } from '../thread.ts';
import { table, takes } from './command.ts';
import { anyThread, future, msgIndex, needOpen, OPEN } from './mail.ts';

/** a list input as the composer writes it */
export const addrs = (x: string[] = []) => x.join(', ');

/** the mail being written: the store's copy, which the boxes follow */
function needComposer(): Composer {
  if (!S.composer) {
    throw new Error('no draft open.');
  }
  return S.composer;
}

/** the mail being written, ready to go out now: someone to send to, and its files all in */
function needWho(): Composer {
  const c = needComposer();
  if (!c.to.trim()) {
    throw new Error('need who.');
  }
  if (filesLoading(c)) {
    throw new Error('files still coming. wait.');
  }
  return c;
}

/** one field of the mail being written, as typed there: the box shows it, and the draft saves a moment later */
function setField(k: 'to' | 'cc' | 'bcc' | 'subject' | 'text', value: string) {
  needComposer()[k] = value;
  scheduleDraftSave();
  render();
}

/** a plan step's reply, reply all or forward: its text goes above what's in the box. A reply open here already takes it, whatever the target. */
function replyWith(mode: 'reply' | 'replyall' | 'forward', v: { target?: string; to?: string[]; text?: string }) {
  if (S.screen !== 'thread' || !S.open) {
    throw new Error('no mail open.');
  }
  const i = v.target === undefined ? -1 : msgIndex(v.target),
    was = S.composer?.mode;
  if (mode === 'forward' || (was !== 'reply' && was !== 'replyall')) {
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
  render();
  focusComposer(c.to ? 'text' : 'to');
}

export const COMPOSE = table([
  takes({
    id: 'reply-all',
    t: 'Reply All',
    k: ['Enter'],
    when: () => S.screen === 'thread',
    inputs: REPLY,
    run: (v) => (v ? replyWith('replyall', v) : startCompose('replyall')),
  }),
  takes({
    id: 'reply',
    t: 'Reply',
    k: ['R'],
    when: () => S.screen === 'thread',
    inputs: REPLY,
    run: (v) => (v ? replyWith('reply', v) : startCompose('reply')),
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
    run: (v) => (v ? replyWith('forward', v) : startCompose('forward')),
  }),
  takes({
    id: 'compose',
    creates: true,
    t: 'Compose',
    k: ['C'],
    a: ['new message', 'write'],
    inputs: schema({
      to: strs('addresses'),
      cc: strs('addresses'),
      bcc: strs('addresses'),
      subject: str('the subject line'),
      text: str('the message'),
    }),
    run: (v) => {
      if (!v) {
        return startCompose('new');
      }
      if (S.screen === 'compose' && S.composer) {
        throw new Error('mail open already. send or leave it first.');
      }
      return composeNew({
        to: addrs(v.to),
        cc: addrs(v.cc),
        bcc: addrs(v.bcc),
        subject: v.subject,
        text: v.text,
      });
    },
  }),
  takes({
    id: 'send-later',
    marked: true,
    t: 'Send Later',
    k: [MOD, 'Shift', 'L'],
    a: ['schedule send'],
    when: () => !!S.composer,
    inputs: schema({ at: time('when it goes out') }, ['at']),
    run: (v) => {
      if (!v) {
        return openWhen('later');
      }
      if (needWho().files?.length) {
        throw new Error('files + later no work. send now.');
      }
      return sendLater(future(v.at));
    },
  }),
  // its key is a hint: Mod+Enter is the composer's own (events.ts)
  takes({
    id: 'send',
    marked: true,
    t: 'Send',
    k: [MOD, 'Enter'],
    a: ['send now'],
    when: () => !!S.composer,
    inputs: schema({}), // the open draft
    run: (v) => {
      if (v) {
        needWho();
      }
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
    run: (v) => {
      if (v) {
        needComposer();
      }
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
    run: (v) => {
      needOpen(v);
      if (v && S.msgs.some((m) => m.draft)) {
        // the palette resumes the draft as it was written, and stops there
        throw new Error('reply draft here already. send or discard it first.');
      }
      return instantIntro();
    },
  }),
  takes({
    id: 'send-and-mark-done',
    marked: true,
    t: 'Send & Mark Done',
    a: ['send and archive'],
    when: () => !!S.composer && S.screen === 'thread',
    inputs: schema({}), // the open draft
    run: (v) => {
      if (v) {
        needWho();
      }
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
    run: (v) => (v ? setField('to', addrs(v.to)) : focusComposer('to')),
  }),
  takes({
    id: 'replies-to-all',
    t: 'Replies to All',
    k: [MOD, 'Shift', 'E'],
    when: () => !!S.composer,
    inputs: schema({ on: bool('true: replies go to everyone on the mail') }, ['on']),
    run: (v) => {
      if (!v) {
        return toggleRta();
      }
      const c = needComposer();
      if (v.on && !c.rta && c.bcc?.trim()) {
        throw new Error('rta no go with bcc. empty bcc first.');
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
    run: (v) => (v ? setField('cc', addrs(v.cc)) : showCc()),
  }),
  takes({
    id: 'change-bcc',
    t: 'Change Bcc',
    k: [MOD, 'Shift', 'B'],
    a: ['add bcc'],
    when: () => !!S.composer,
    inputs: schema({ bcc: ADDRS }, ['bcc']),
    run: (v) => {
      if (!v) {
        return showBcc();
      }
      const bcc = addrs(v.bcc);
      if (bcc && needComposer().rta) {
        throw new Error('bcc no go with rta. rta off first.');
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
    run: (v) => (v ? setField('subject', v.subject) : focusComposer('subject')),
  }),
  takes({
    id: 'change-text',
    t: 'Change Text',
    a: ['edit text', 'body'],
    when: () => !!S.composer,
    inputs: schema({ text: str('the whole new text of the mail being written') }, ['text']),
    run: (v) => (v ? setField('text', v.text) : focusComposer('text')),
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
