// ---------- mail commands ----------
// The list's and an open conversation's commands.

import { bool, type Props, ref, schema, str, time } from '../../inputs.ts';
import { addrList } from '../../reply.ts';
import { act, openSearch, pick, searchFor, selectAll, switchSplit, targets, toggle, toggleDone } from '../actions.ts';
import { goMail } from '../calendar.ts';
import { composeNew, meAddr, openWhen, remind } from '../compose.ts';
import {
  awayFromMail,
  FOLDERS,
  fullDate,
  isGmail,
  keyOf,
  LS,
  type MailFolder,
  MOD,
  now,
  plus,
  root,
  S,
  toast,
} from '../core.ts';
import { current, load, snoozes, unRemind, visible } from '../data.ts';
import { boxOf, fileTo, goto, openFolderPick } from '../folders.ts';
import { openCmd, openFile } from '../layer.tsx';
import { openMenu } from '../menu.tsx';
import { paneItems, paneMail, searchDomain } from '../pane.tsx';
import {
  alwaysFrom,
  alwaysImages,
  expandAll,
  focusedMsg,
  imagesOff,
  plainAddr,
  showImages,
  toggleMsg,
} from '../thread.ts';
import { type Command, table, takes } from './command.ts';
import { future, mailOf, needOpen, OPEN } from './direct.ts';

const inList = () => S.screen === 'list' && !!current();

export const anyThread = () => (S.screen === 'thread' && !!S.open) || inList();

const hasFiles = () => S.screen === 'thread' && S.msgs.some((m) => (m.attachments || []).length);

/** a mail command's inputs: the conversation, then these; all of them needed */
const onMail = <P extends Props = Record<never, never>>(more = {} as P) =>
  schema({ target: ref('mail', 'the conversation'), ...more }, [
    'target',
    ...(Object.keys(more) as (keyof P & string)[]),
  ]);

// a folder's palette row: "Go to Sent" (G T)
const goTo = (f: MailFolder): Command => ({
  id: `go-to-${f.name.toLowerCase().replace(' ', '-')}`,
  t: `Go to ${f.name}`,
  ...(f.key && { k: ['G', f.key] }),
  ...(f.a && { a: f.a }),
  run: () => goto(f.view, f.split)(), // goto runs when the row does: folders.ts may load after the table
});

/** the focused message's first file, else the conversation's first */
function firstFile(mode: 'open' | 'save') {
  const m = focusedMsg()?.attachments.length ? focusedMsg() : S.msgs.find((x) => (x.attachments || []).length);
  const a = m?.attachments[0];
  if (m && a) {
    void openFile(m.folder, m.uid, a.filename, 0, mode, m.messageId);
  }
}

function copy(text: string, what: string) {
  navigator.clipboard.writeText(text).then(
    () => toast(`${what} copied.`),
    () => toast('copy no work.'),
  );
}

// Muted conversations and blocked senders are cleared out of the inbox whenever it loads (data.ts's autoClear).
const isMuted = () => {
  const t = targets()[0];
  return !!t && LS.get<string[]>('muted', []).includes(keyOf(t));
};

const isBlocked = () => {
  const t = targets()[0];
  return !!t && LS.get<string[]>('blocked', []).includes((t.from.address || '').toLowerCase());
};

function mute(on: boolean) {
  const keys = targets().map(keyOf),
    m = LS.get<string[]>('muted', []).filter((k) => !keys.includes(k));
  LS.set('muted', on ? [...m, ...keys].slice(-500) : m);
  if (on) {
    void act('done', targets(), true);
    toast('muted. new replies skip inbox.');
  } else {
    toast('unmuted.');
  }
}

function block(on: boolean) {
  const t = targets()[0];
  if (!t) {
    return;
  }
  const a = (t.from.address || '').toLowerCase(),
    b = LS.get<string[]>('blocked', []).filter((x) => x !== a);
  LS.set('blocked', on ? [...b, a] : b);
  if (on) {
    void act('trash', targets(), true);
    toast(`${a} blocked. mail go trash.`);
  } else {
    toast(`${a} unblocked.`);
  }
}

/** the open conversation's newest List-Unsubscribe */
const lastUnsub = () => [...S.msgs].reverse().find((x) => x.unsub)?.unsub;

const MAILTO = /^(?:mailto:)?([^?]+)(?:\?(.*))?$/i;

/** who an unsubscribe's mail goes to (null: it opens a page, no mail) */
export function unsubTo(): string | null {
  const u = lastUnsub(),
    mm = !u?.url && MAILTO.exec(u?.mail || '');
  return mm ? decodeURIComponent(mm[1] as string) : null;
}

/** a plan step's unsubscribe: the open conversation has one that can be followed */
function needUnsub(v: { target: string }) {
  needOpen(v);
  const u = lastUnsub();
  if (!u) {
    throw new Error('no unsubscribe in that mail.');
  }
  if (!u.url && !MAILTO.test(u.mail || '')) {
    throw new Error('unsubscribe link no read.');
  }
}

function unsubscribe(andDone: boolean) {
  const u = lastUnsub(),
    t = S.open;
  if (!u) {
    return;
  }
  if (andDone && t) {
    void act('done', [t], true);
  }
  if (u.url) {
    window.open(u.url);
    toast('unsubscribe page open in browser.');
    return;
  }
  const mm = MAILTO.exec(u.mail || '');
  if (!mm) {
    return;
  }
  const qs = new URLSearchParams(mm[2] || '');
  composeNew({
    to: decodeURIComponent(mm[1] as string),
    subject: qs.get('subject') || 'unsubscribe',
    text: qs.get('body') || 'unsubscribe',
  });
  toast('unsubscribe mail ready. send it.');
}

/** the sender the side pane shows */
const sender = () => (paneMail()?.from.address || '').toLowerCase();

export const MAIL = table([
  takes({
    id: 'mark-done',
    t: 'Mark Done',
    k: ['E'],
    a: ['archive'],
    when: anyThread,
    inputs: onMail(),
    run: () => toggleDone(),
    apply: (v) => act('done', [mailOf(v.target)]),
  }),
  takes({
    id: 'remind-me',
    t: 'Remind Me',
    k: ['H'],
    a: ['snooze', 'later', 'boomerang'],
    when: anyThread,
    inputs: onMail({ at: time('when it comes back to the inbox') }),
    run: () => openWhen('remind'),
    apply: (v) => {
      const list = [mailOf(v.target)];
      return remind(future(v.at), list);
    },
  }),
  takes({
    id: 'star',
    t: 'Star or Unstar',
    k: ['S'],
    a: ['flag'],
    when: anyThread,
    inputs: onMail({ starred: bool('true to star, false to unstar') }),
    run: () => toggle('star'),
    apply: (v) => act(v.starred ? 'star' : 'unstar', [mailOf(v.target)]),
  }),
  takes({
    id: 'mark-read',
    t: 'Mark Read or Unread',
    k: ['U'],
    when: anyThread,
    inputs: onMail({ read: bool('true for read, false for unread') }),
    run: () => toggle('read'),
    apply: (v) => act(v.read ? 'read' : 'unread', [mailOf(v.target)]),
  }),
  takes({
    id: 'mark-not-done',
    t: 'Mark not Done',
    k: ['Shift', 'E'],
    a: ['move to inbox', 'unarchive'],
    when: anyThread,
    inputs: onMail(),
    run: () => act('undone', targets()),
    apply: (v) => act('undone', [mailOf(v.target)]),
  }),
  takes({
    id: 'trash',
    marked: true,
    t: 'Trash',
    k: ['#'],
    a: ['delete'],
    when: anyThread,
    inputs: onMail(),
    run: () => act('trash', targets()),
    apply: (v) => act('trash', [mailOf(v.target)]),
  }),
  takes({
    id: 'mark-spam',
    marked: true,
    t: 'Mark as Spam',
    k: ['!'],
    a: ['junk'],
    when: anyThread,
    inputs: onMail(),
    run: () => act('spam', targets()),
    apply: (v) => act('spam', [mailOf(v.target)]),
  }),
  { id: 'search', t: 'Search', k: ['/'], a: ['find'], run: () => openSearch() },
  // the side pane's searches, of the sender it shows: all from them., and its domain line (none for free mail or your own)
  {
    id: 'mail-from-sender',
    t: 'Mail From Sender',
    a: ['search sender', 'all from them'],
    when: () => anyThread() && plainAddr(sender()),
    run: () => searchFor(`from:${sender()}`),
  },
  {
    id: 'mail-from-sender-domain',
    t: 'Mail From Sender Domain',
    a: ['search domain'],
    when: () => anyThread() && !!searchDomain(sender()),
    run: () => searchFor(`domain:${searchDomain(sender())}`),
  },
  {
    id: 'back-to-mail',
    t: 'Back to Mail',
    k: ['1'],
    a: ['inbox', 'mail', 'close calendar'],
    when: awayFromMail,
    run: () => goMail(),
  },
  {
    id: 'next-split',
    t: 'Next Split Inbox',
    k: ['Tab'],
    when: () => S.view === 'inbox',
    run: () => switchSplit(),
  },
  {
    id: 'previous-split',
    t: 'Previous Split Inbox',
    k: ['Shift', 'Tab'],
    when: () => S.view === 'inbox',
    run: () => switchSplit(-1),
  },
  {
    id: 'new-split',
    t: 'New Split Inbox',
    a: ['add split', 'create split', 'filter'],
    run: () => {
      openCmd('split');
    },
  },
  ...FOLDERS.map(goTo),
  { id: 'select-conversation', t: 'Select Conversation', k: ['X'], when: inList, run: () => pick() },
  { id: 'refresh', t: 'Refresh', a: ['sync', 'reload'], run: () => load(S.view, true) },
  {
    id: 'go-to-folder',
    t: 'Go to Folder…',
    k: ['←'],
    a: ['folders', 'labels', 'menu'],
    run: () => openMenu(),
  },
  {
    id: 'go-to-side-pane',
    t: 'Go to Side Pane',
    k: ['→'],
    when: () => S.screen === 'list' || S.screen === 'thread',
    run: () => paneItems()[0]?.focus(),
  },
  takes({
    id: 'move',
    t: 'Move',
    k: ['V'],
    a: ['folder', 'file', 'move to folder'],
    when: anyThread,
    inputs: onMail({ folder: str('Inbox, Done, Spam, Trash, or one of your folders by name') }),
    marked: (v) => ['spam', 'trash'].includes(boxOf(v.folder) ?? ''),
    run: () => openFolderPick('move'),
    apply: (v) => {
      const list = [mailOf(v.target)],
        a = boxOf(v.folder);
      if (!a) {
        return fileTo(list, v.folder, 'move');
      }
      return act(a, list);
    },
  }),
  takes({
    id: 'label',
    t: 'Label',
    k: ['L'],
    a: ['add label', 'tag', 'copy to folder'],
    when: () => anyThread() && isGmail(),
    inputs: onMail({ label: str('one of your labels, by name') }),
    run: () => openFolderPick('copy'),
    apply: (v) => {
      if (!isGmail()) {
        throw new Error('label only on gmail.');
      }
      return fileTo([mailOf(v.target)], v.label, 'copy');
    },
  }),
  {
    id: 'mute',
    t: 'Mute',
    a: ['ignore conversation', 'silence'],
    when: () => anyThread() && !isMuted(),
    run: () => mute(true),
  },
  { id: 'unmute', t: 'Unmute', when: () => anyThread() && isMuted(), run: () => mute(false) },
  {
    id: 'block-sender',
    marked: true,
    get t() {
      const t = targets()[0];
      return `Block Sender: ${t?.from.address || ''}`;
    },
    a: ['block', 'spam sender'],
    when: () => anyThread() && !isBlocked(),
    run: () => block(true),
  },
  {
    id: 'unblock-sender',
    get t() {
      const t = targets()[0];
      return `Unblock Sender: ${t?.from.address || ''}`;
    },
    when: () => anyThread() && isBlocked(),
    run: () => block(false),
  },
  takes({
    id: 'remove-reminder',
    t: 'Remove Reminder',
    a: ['unsnooze', 'snooze'],
    when: () => anyThread() && targets().some((t) => snoozes()[keyOf(t)] > now()),
    inputs: onMail(),
    run: () => void unRemind(targets().map(keyOf)),
    apply: (v) => void unRemind([mailOf(v.target)].map(keyOf)),
  }),
  takes({
    id: 'unsubscribe',
    marked: true,
    t: 'Unsubscribe',
    a: ['newsletter', 'mailing list'],
    when: () => S.screen === 'thread' && S.msgs.some((m) => m.unsub),
    inputs: OPEN,
    run: () => unsubscribe(false),
    apply: (v) => {
      needUnsub(v);
      return unsubscribe(false);
    },
  }),
  takes({
    id: 'unsubscribe-and-mark-done',
    marked: true,
    t: 'Unsubscribe and Mark Done',
    a: ['newsletter', 'mailing list'],
    when: () => S.screen === 'thread' && S.msgs.some((m) => m.unsub),
    inputs: OPEN,
    run: () => unsubscribe(true),
    apply: (v) => {
      needUnsub(v); // before it is marked done
      return unsubscribe(true);
    },
  }),
  {
    id: 'get-me-to-zero',
    t: 'Get Me To Zero',
    a: ['bulk mark done', 'bulk archive', 'inbox zero', 'clean up my inbox'],
    when: () => S.screen === 'list' && S.view !== 'done' && visible().length > 0, // in Done all is done already
    run: () => {
      openCmd('zero');
    },
  },
  {
    id: 'toggle-unread-only',
    get t() {
      return S.unreadOnly ? 'Show All Conversations' : 'Filter Unread Conversations';
    },
    a: ['unread only', 'filter'],
    when: () => S.screen === 'list',
    run: () => {
      S.unreadOnly = !S.unreadOnly;
      S.sel = 0;
      toast(S.unreadOnly ? 'unread only.' : 'all mail.');
    },
  },
  {
    id: 'select-all',
    t: 'Select All',
    k: [MOD, 'A'],
    when: () => S.screen === 'list' && visible().length > 0,
    run: () => selectAll(false),
  },
  {
    id: 'select-all-from-here',
    t: 'Select All from Here',
    k: [MOD, 'Shift', 'A'],
    when: () => S.screen === 'list' && visible().length > 0,
    run: () => selectAll(true),
  },
  {
    id: 'expand-all',
    t: 'Expand / Collapse All Messages',
    k: ['Shift', 'O'],
    when: () => S.screen === 'thread',
    run: () => expandAll(),
  },
  {
    id: 'expand-message',
    t: 'Expand / Collapse Message',
    k: ['O'],
    when: () => S.screen === 'thread',
    run: () => toggleMsg(),
  },
  {
    id: 'show-all-people',
    t: 'Show All People',
    a: ['recipients', 'cc', 'everyone', 'expand people'],
    // offered while a row of the focused mail ends in +N more., which only its layout knows
    when: () => S.screen === 'thread' && !!root.querySelector(`.msg[data-m="${S.focus}"] [data-more]`),
    run: () => {
      S.allPeople = plus(S.allPeople, S.focus);
    },
  },
  {
    id: 'load-images',
    t: 'Load Images',
    k: ['I'],
    a: ['show images', 'remote images', 'pictures'],
    when: () => imagesOff(focusedMsg()),
    run: () => showImages(focusedMsg()),
  },
  ...['Sender', 'Domain'].map((w, j) => ({
    id: `always-load-images-${w.toLowerCase()}`,
    t: `Always Load Images from ${w}`,
    a: ['images', 'remote images', 'pictures'],
    when: () => imagesOff(focusedMsg()) && alwaysFrom(focusedMsg()).length > j,
    run: () => alwaysImages(alwaysFrom(focusedMsg())[j]),
  })),
  {
    id: 'copy-subject',
    t: 'Copy Subject',
    when: anyThread,
    run: () => copy(targets()[0]?.subject || '', 'subject'),
  },
  {
    id: 'copy-recipients',
    t: 'Copy Recipients',
    when: () => S.screen === 'thread' && !!focusedMsg(),
    run: () => {
      const m = focusedMsg();
      if (!m) {
        return;
      }
      copy(
        addrList(
          [m.from, ...(m.to || []), ...(m.cc || [])].filter((p) => p && (p.address || '').toLowerCase() !== meAddr()),
        ),
        'recipients',
      );
    },
  },
  {
    id: 'copy-message',
    t: 'Copy Message Contents',
    when: () => S.screen === 'thread' && !!focusedMsg(),
    run: () => copy(focusedMsg()?.text || '', 'message'),
  },
  {
    id: 'copy-conversation',
    t: 'Copy Conversation Contents',
    when: () => S.screen === 'thread' && S.msgs.length > 0,
    run: () =>
      copy(
        S.msgs
          .filter((m) => !m.draft)
          .map((m) => `From: ${addrList([m.from])}\nDate: ${fullDate(m.date)}\n\n${(m.text || '').trim()}`)
          .join('\n\n----\n\n'),
        'conversation',
      ),
  },
  {
    id: 'open-attachment',
    t: 'Open Attachment',
    a: ['open file', 'download'],
    when: hasFiles,
    run: () => firstFile('open'),
  },
  {
    id: 'print',
    t: 'Print',
    a: ['save as pdf', 'print to pdf', 'export to pdf'],
    when: () => S.screen === 'thread',
    run: () => setTimeout(() => window.print(), 50),
  },
  {
    id: 'save-attachment',
    t: 'Save Attachment',
    a: ['download', 'save file'],
    when: hasFiles,
    run: () => firstFile('save'),
  },
]);
