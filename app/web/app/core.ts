// dude: keyboard-first mail. inbox, reading, replies, command palette, reminders, calendar.
// The app is the modules in this folder; ../main.ts starts it. The screens are Solid components
// (the .tsx files: render.tsx puts them together) that read S, a Solid store; the rest changes S inside change().
// This one: state, settings storage, icons, helpers, attachments.

import { createSignal, createStore, flush, snapshot } from 'solid-js';
import type {
  Account,
  Action,
  Backend,
  CalEvent,
  Folder,
  Guest,
  IndexStatus,
  KeyStatus,
  Mail,
  Msg,
  NoteLock,
  OutFile,
  OutMsg,
  Person,
  Provider,
  Repeat,
  ShowAs,
  Thread,
} from '../api.ts';
import { DemoBackend } from '../demo.ts';
import { errText } from '../errors.ts';
import { esc, links } from '../links.ts';
import type { Hint } from '../search.ts';
import type { Todo, TodoMail, TodoTask } from '../todos.ts';
import { addDays, dayStart } from '../when.ts';

// ---------- the shapes of what's on screen ----------
/** a conversation as the screens keep it (the list's own, plus what they mark on it) */
export type Conv = Thread & {
  /** on its way out of the list (done, trash…) */
  _leaving?: boolean;
  /** a row of the Scheduled list: the mail waiting to be sent */
  sched?: Scheduled;
};

/** a mail to send later (kept in settings until it's due) */
export interface Scheduled {
  at: number;
  msg: OutMsg;
}

/** an inbox split: conversations matching a search */
export interface Split {
  id: string;
  name: string;
  q?: string;
}

/** an email as the screens keep it */
export type Mail1 = Msg & {
  /** being sent (you can still undo it) */
  pending?: boolean;
  /** the reply you're writing here, shown as a draft row */
  local?: Composer;
};

export interface Composer {
  mode: 'new' | 'reply' | 'replyall' | 'forward';
  to: string;
  cc?: string;
  bcc?: string;
  subject: string;
  text: string;
  inReplyTo?: string;
  references?: string;
  /** in the Message-ID of each of its saves in Drafts: a copy with it and another uid is an older one */
  draftKey?: string;
  /** the quoted text, a box you can edit (a reply's and a forward's only); what is in it goes out */
  quote?: string;
  /** the quote box is open under the writing box */
  showQuote?: boolean;
  files?: OutFile[];
  showCc?: boolean;
  showBcc?: boolean;
  /** replies go to everyone on the mail: Reply-To is set when it goes out */
  rta?: boolean;
  /** the mailing list's address: RTA keeps it even as the lone To */
  list?: string;
  /** where the text cursor goes when the box is drawn */
  caret?: number;
  /** the saved copy in Drafts */
  draftUid?: number | null;
  /** opened from Drafts and not changed since: that copy is as it is, so nothing saves or keeps this */
  asIs?: boolean;
  /** the uid of another app's copy in Drafts it was opened from: no save writes over it (dude's go beside), but a send or
   * a throw-away takes it out, as it does dude's */
  theirCopy?: number;
  /** its last save to Drafts failed: Drafts lacks its last words */
  unsaved?: boolean;
  /** the Message-IDs of its saves since the last whose uid came back: a start after a quit knows their copies by them */
  pendingIds?: string[];
  /** an old scheduled mail's: its account is not known, so it is saved to no Drafts until C resumes it */
  noAccount?: boolean;
  saving?: boolean;
  /** when the last draft save started */
  savedAt?: number;
  again?: boolean;
  sent?: boolean;
  discarded?: boolean;
}

/** an event in the week: the server's, or one kept here */
export type CalItem = CalEvent & {
  guests?: string[];
  /** column in the day when events overlap */
  _lane?: number;
  /** the invitation being read, shown in its day */
  invite?: boolean;
};

/** an event form's typed fields */
export type EventField = 'title' | 'when' | 'where' | 'notes' | 'guests';

export interface EventForm {
  /** new; kept here (local); in the linked calendar (server); someone else's meeting there (theirs); a whole series there */
  kind: 'new' | 'local' | 'server' | 'theirs' | 'series';
  id?: string;
  title: string;
  guests: string;
  when: string;
  where: string;
  notes: string;
  start?: number;
  end?: number;
  allDay?: boolean;
  showAs?: ShowAs;
  organizer?: string;
  response?: string;
  said?: string;
  /** just opened: it slides in once, till its animation ends or its details come */
  fresh?: boolean;
  /** the fields typed in since the form opened (a plan step's count): saving sends their notes and guests, and the event's details coming in keep them */
  typed?: Partial<Record<EventField, boolean>>;
  /** notes and guests came from the server */
  loaded?: boolean;
  attendees?: Guest[];
  /** the room picked or booked: saving books it (null: none, a booked one is freed) */
  room?: Person | null;
  /** the room the server has booked, with its answer */
  roomWas?: Person & { status: string };
  /** the series this occurrence belongs to */
  series?: string;
  /** the form changes the whole series: when as loaded; elsewhere: a rule every … can't say, kept as repeat */
  whole?: { whenWas: string; elsewhere: boolean; repeat?: Repeat };
  /** a new event's mail, held here until it is saved (an event that exists keeps its mail under its id) */
  mails?: TodoMail[];
}

/** a todo open in the right pane: what's typed, and the day it had (orig) when it was opened */
export interface TodoForm {
  id?: string;
  orig?: string | null;
  title: string;
  when: string;
  labels: string[];
  mails: TodoMail[];
  tasks: TodoTask[];
  notes: string;
  labelQ: string;
  taskQ: string;
  fromMail?: string;
  fresh?: boolean;
}

export type Overlay =
  | { kind: 'cmd'; mode: PickerMode | ''; q: string; i: number }
  | {
      kind: 'file';
      url: string;
      name: string;
      pdf: boolean;
      folder: string;
      uid: number;
      index: number;
      messageId?: string;
    }
  | { kind: 'keys' }
  | Lock;

/** how the sign-in is kept (keys.tsx): the start's question, a keyring's install, a new passphrase, or the one it waits
 * for */
export type Lock = {
  kind: 'lock';
  step: 'ask' | 'guide' | 'set' | 'unlock';
  lost?: boolean;
  err?: string;
  back?: 'ask';
};

/** the palette's pickers: commands that ask for one more thing (palette.ts's PICKERS) */
export type PickerMode =
  | 'note'
  | 'notefolder'
  | 'newfolder'
  | 'split'
  | 'move'
  | 'copy'
  | 'zero'
  | 'date'
  | 'snippet'
  | 'snipname'
  | 'attach'
  | 'remind'
  | 'later';

/** a hint in a list under a field; a room's carries the room, which taking it picks */
export type SuggHint = Hint & { room?: Person };
/** suggestions under the field being typed in */
export interface Sugg {
  el: HTMLElement; // an input, or an address row's box (pills.ts)
  start: number;
  end: number;
  items: (Person | SuggHint)[];
  i: number;
}

export interface CalState {
  status: { connected: boolean; canConnect: boolean } | null;
  /** a day (dayKey) -> its events, and when they were read (failed: its last load didn't, and it shows what it had) */
  days: Map<string, { at: number; list: CalItem[]; failed?: true }>;
  loading: Set<string>;
}

/** the notes screen (notes.ts): the folder as main read it, and the note open */
export interface NotesState {
  /** the folder as shown (`~/Notes`); null: none picked yet */
  dir: string | null;
  /** each note's text as the folder has it (null: too big to open), by its path in the folder */
  files: Record<string, string | null>;
  /** the notes that open read only, and why (main's word) */
  locked: Record<string, NoteLock>;
  dirs: string[];
  open: string | null;
  edit: boolean;
  /** the open note holds text not saved yet */
  dirty: boolean;
  /** the open note was removed by another app: on screen still, till typing brings it back */
  gone: boolean;
  /** the open note's save has been on its way a while (SLOW_MS): said */
  saving: boolean;
  /** the last save failed, and none has landed since: why (`disk full.`), said while the open note holds text not saved */
  failed: string | null;
  /** the search over all notes, and the hit picked */
  find: { q: string; i: number } | null;
  /** the title asked in place: of a new note in dir, or of the open note (rename) */
  ask: { kind: 'new' | 'rename'; dir: string; text: string; err: string } | null;
  /** the link picked with Tab in the open note (its place in linksIn), -1: none */
  pick: number;
  /** the folders folded in the list */
  folded: string[];
}

export interface State {
  screen: 'signin' | 'list' | 'thread' | 'compose' | 'search' | 'settings' | 'calendar' | 'board' | 'notes';
  notes?: NotesState | null;
  more: boolean;
  email?: string;
  account: Account | null;
  authNeeded?: { email: string; provider: Provider } | null;
  view: string;
  split: string;
  threads: Conv[];
  sel: number;
  picked: Set<string>;
  loading: boolean;
  loadError?: boolean;
  unreadOnly?: boolean;
  open: Conv | null;
  msgs: Mail1[];
  focus: number;
  expanded: Set<number>;
  quotes: Set<number>;
  /** mails of the open conversation whose remote images you showed once (by messageId, else id) */
  images: Set<string>;
  newer?: { thread: Conv; msgs: Mail1[]; count: number } | null;
  composer: Composer | null;
  replyDrafts: Map<string, Composer>;
  pane: string;
  calDay: number;
  mmMonth?: number | null;
  cal: CalState;
  eventForm?: EventForm | null;
  drag?: { day: number; start: number; end: number } | null;
  /** the board's focused column (a day key, null for someday) and the todo picked in it */
  boardDay?: string | null;
  todoSel?: string | null;
  /** the label the board shows only (null: all) */
  boardFilter?: string | null;
  /** the board's quick add, open under a day (null: someday), and its text */
  boardAdd?: { day: string | null; text: string } | null;
  /** the todo that just arrived (drawn sliding in) */
  todoFresh?: string | null;
  todoForm?: TodoForm | null;
  search: { q: string } | null;
  /** the local search index, as last read (desktop only) */
  index?: IndexStatus | null;
  /** how the sign-in is kept, as last read (desktop only) */
  keys?: KeyStatus | null;
  overlay: Overlay | null;
  sugg?: Sugg | null;
  menu: { sel: number } | null;
  folders: Folder[] | null;
  pushLive?: boolean;
  /** Chromium's sandbox, as read at start (desktop only): false where the system blocks it */
  sandboxed?: boolean;
}

/** a step Z takes back: a triage action, a send still waiting, a reminder, or the todos before a change */
export type Undo =
  /** threads: where the mail is once the server has answered; null if it failed */
  | { action: Action | undefined; threads: Promise<Conv[] | null>; reload: boolean }
  /** a send waiting out its undo: stop takes it back (Z); no settles its promise as not sent, in said's words */
  | {
      send: ReturnType<typeof setTimeout>;
      stop: (said: string) => ToastMsg;
      no: (said: string) => void;
      c: Composer;
      id: string;
    }
  /** a mail thrown away: its copies leave Drafts when away fires. back puts it back where it was */
  | { away: ReturnType<typeof setTimeout>; c: Composer; back: () => ToastMsg }
  | { snooze: string[] }
  | { todos: Todo[] }
  /** a note renamed, moved or trashed (noteacts.ts): note puts it back, and says so */
  | { note: () => Promise<void> };

// The mail engine: the desktop's (over IPC, which copies what it's given: snapshot() turns the store's
// objects back into plain ones) or the demo's. commands/app.ts and events.ts switch it.
const bridge = (m: Mail): Backend =>
  Object.fromEntries(
    Object.entries(m).map(([k, f]: [string, (...a: unknown[]) => unknown]) => [
      k,
      (...a: unknown[]) => f(...a.map((x) => snapshot(x))),
    ]),
  ) as unknown as Backend;

/** the signed-in account's time: a quit or sign-out ends it (keepForLater), and a new one starts */
export let era = 0;
export const endEra = () => {
  era++;
};
/** an answer that never comes: a new one each time, so what waits on it can be collected */
const never = () => new Promise<never>(() => {});
/** b, but the answer to a call asked in an era that has ended never comes. So nothing of an account that went (its
 * list, a mail, an error, an undo step) reaches the next one, and none of it runs while the page goes. Only send
 * answers still: go() and sendDue mark the outbox by it. A Proxy, so what the smoke test sets on B lands on b */
const guard = (b: Backend): Backend =>
  new Proxy(b, {
    get(t, k) {
      const f: unknown = Reflect.get(t, k);
      if (typeof f !== 'function' || k === 'send') {
        return f;
      }
      return (...a: unknown[]) => {
        const at = era,
          r = f.apply(t, a);
        return typeof r?.then === 'function'
          ? r.then(
              (v: unknown) => (era === at ? v : never()),
              (e: unknown) => (era === at ? Promise.reject(e) : never()),
            )
          : r;
      };
    },
  });
export let B: Backend = guard(window.mail ? bridge(window.mail) : DemoBackend);
export const setBackend = (b: Backend) => {
  B = guard(b === window.mail ? bridge(window.mail) : b);
};

export const DESKTOP = !!window.mail;
export const MOD = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';
/** a key as the OS writes it: on a Mac, Shift and Ctrl are ⇧ and ⌃ */
export const glyph = (k: string) => (MOD === '⌘' ? (({ Shift: '⇧', Ctrl: '⌃' } as Record<string, string>)[k] ?? k) : k);
/** a chord as the OS writes it: Ctrl+Shift+M, and on a Mac ⌘⇧M (a key after a key keeps its +, as G+D) */
export const chord = (k: readonly string[]) =>
  k
    .map(glyph)
    .join('+')
    .replace(/([⌘⇧⌃])\+/g, '$1');

/** render.tsx's redraws, handed over as it loads: core sits below every screen, so it imports none */
export const redraws = { renderLayer: () => {} };
export const root = document.getElementById('root') as HTMLElement;
export const layer = document.getElementById('layer') as HTMLElement;

// Settings are kept in localStorage: reading one subscribes to `stored`, writing one bumps it.
const [stored, setStored] = createSignal(0);

export const carbon = () => {
  stored(); // the theme is a class on <html>, saved with the settings
  return document.documentElement.classList.contains('carbon');
};

export const LS = {
  get: <T>(k: string, d: T): T => {
    stored();
    try {
      return JSON.parse(localStorage.getItem(`dude:${k}`) as string) ?? d;
    } catch {
      return d;
    }
  },
  set: (k: string, v: unknown) => {
    localStorage.setItem(`dude:${k}`, JSON.stringify(v));
    setStored((n) => n + 1);
  },
  del: (k: string) => {
    localStorage.removeItem(`dude:${k}`);
    setStored((n) => n + 1);
  },
  /** set, for what can go (a copy kept only to show at once, a recent list, the pane open): a full store drops it, and
   * nothing stops */
  cache: (k: string, v: unknown) => {
    try {
      LS.set(k, v);
    } catch {
      LS.del(k);
    }
  },
};

// The calendar options and their defaults.
export const CAL_OPTS = { weekends: true, declined: false, monday: false };
export const calOpt = (k: keyof typeof CAL_OPTS): boolean => LS.get(`cal:${k}`, CAL_OPTS[k]);

export const DAY = 864e5;

// What's on screen: a Solid store. Read it anywhere; change it only inside change() (outside, a write
// is ignored), and when change() returns the page shows it. Event handlers and timers wrap their
// work in change(); code after an await is outside, so it wraps its own.
const [store, setStore] = createStore<State>({
  screen: 'signin',
  more: false,
  account: null,
  view: 'inbox',
  split: 'important',
  threads: [],
  sel: 0,
  picked: new Set<string>(),
  loading: false,
  open: null,
  msgs: [],
  focus: 0,
  quotes: new Set<number>(),
  images: new Set<string>(),
  expanded: new Set<number>(),
  composer: null,
  pane: LS.get('pane', 'contact'),
  calDay: dayStart(Date.now()),
  search: null,
  overlay: null,
  cal: {
    status: null,
    days: new Map<string, { at: number; list: CalItem[]; failed?: true }>(),
    loading: new Set<string>(),
  },
  replyDrafts: new Map<string, Composer>(),
  menu: null,
  folders: null,
});
export const S = store;
/** the screens that leave the mail behind: 1 goes back to it */
export const awayFromMail = () => S.screen === 'calendar' || S.screen === 'board' || S.screen === 'notes';
export const isGmail = () => !!(S.account && S.account.provider === 'google');
let changing = 0;
export function change<T>(fn: () => T): T {
  let out: T | undefined;
  changing++;
  try {
    setStore(() => {
      setTicks((n) => n + 1);
      out = fn();
    });
  } finally {
    changing--;
  }
  if (!changing) {
    flush(); // only the outermost: a flush inside a setter loses that change
  }
  return out as T;
}
// What isn't in the store but is shown (the clock; invitations read from the calendar) is looked
// at again after every change, as when every change redrew the screen: it reads ticks().
const [ticks, setTicks] = createSignal(0);

export { ticks };
export const now = () => {
  ticks();
  return Date.now();
};
// An event handler: its work is one change (onClick={on(() => …)}).
export const on =
  <E>(fn: (e: E) => unknown) =>
  (e: E) =>
    change(() => fn(e));
// A store sees assignments, not changes inside a Set or Map: these give a changed copy to assign.
export function plus<K, V>(c: Map<K, V>, k: K, v: V): Map<K, V>;
export function plus<K>(c: Set<K>, k: K): Set<K>;
export function plus<K, V>(c: Map<K, V> | Set<K>, k: K, v?: V) {
  return c instanceof Map ? new Map(c).set(k, v as V) : new Set(c).add(k);
}
export function minus<K, V>(c: Map<K, V>, k: K): Map<K, V>;
export function minus<K>(c: Set<K>, k: K): Set<K>;
export function minus<K, V>(c: Map<K, V> | Set<K>, k: K) {
  const n = c instanceof Map ? new Map(c) : new Set(c);
  n.delete(k);
  return n;
}

// What the app remembers that isn't on screen: a plain object, changed anywhere.
export interface Mem {
  back: { screen: State['screen']; open?: Conv | null; view?: string; msgs?: Mail1[]; sel?: number } | null;
  calFrom: { screen: State['screen']; open?: Conv | null; msgs?: Mail1[] } | null;
  threadFrom: {
    form?: TodoForm | null;
    event?: EventForm;
    screen: State['screen'];
    open?: Conv;
  } | null;
  drafts: Composer[];
  paneBefore: string | null;
  fileUrl: string | null;
  layerFrom: HTMLElement | null;
  checking: boolean;
  invFor: string | null;
  g: boolean;
  calScroll: number | undefined;
  calKept: number | undefined;
  undo: Undo[];
  cache: Record<string, Conv[]>;
  tcache: Map<string, Mail1[]>;
  sentIn: Record<string, Mail1[]>;
  sentDrafts: Set<number | string>;
}
export const M: Mem = {
  back: null, // where Esc goes from search / compose / settings
  calFrom: null, // where 1 goes back to from the week
  threadFrom: null, // the mail open was opened from the board or the calendar (the todo or event open there put away): Esc goes back
  drafts: [], // mails left behind, newest last (C brings back the newest)
  paneBefore: null,
  fileUrl: null,
  layerFrom: null, // what had focus when the palette, keys or a file opened: closing gives it back
  checking: false,
  invFor: null,
  g: false, // G pressed: the next key picks a folder
  calScroll: undefined, // the calendar's scroll, kept across redraws
  calKept: undefined, // calScroll as the calendar last had it: code that sets calScroll asks for a scroll
  undo: [],
  cache: {}, // folder lists
  tcache: new Map(), // conversations read ahead
  sentIn: {}, // your replies, until the server has them
  sentDrafts: new Set(), // the uids and keys of the drafts you sent: a copy of one is no draft, even if it shows up late
};

document.documentElement.classList.toggle('carbon', LS.get('theme', 'carbon') === 'carbon');

// Open emails follow the theme: their pages (srcdoc in message.tsx) read carbon().
export function setTheme(dark: boolean) {
  document.documentElement.classList.toggle('carbon', dark);
  LS.cache('theme', dark ? 'carbon' : 'light');
}

/** the mail's own folders, in the side menu's order: its view (and split), G key, name and palette words */
export interface MailFolder {
  view: string;
  split?: string;
  key?: string;
  name: string;
  /** the side menu's row, when not the name; null: none */
  menu?: string | null;
  a?: string[];
}
export const FOLDERS: MailFolder[] = [
  { view: 'inbox', split: 'important', key: 'I', name: 'Important', menu: 'Important · Other', a: ['inbox'] },
  { view: 'inbox', split: 'other', key: 'O', name: 'Other', menu: null },
  { view: 'starred', key: 'S', name: 'Starred' },
  { view: 'drafts', key: 'D', name: 'Drafts' },
  { view: 'sent', key: 'T', name: 'Sent' },
  { view: 'done', key: 'E', name: 'Done', a: ['archive'] },
  { view: 'scheduled', name: 'Scheduled', a: ['send later'] },
  { view: 'reminders', key: 'H', name: 'Reminders', a: ['snoozed'] },
  { view: 'spam', key: '!', name: 'Spam', a: ['junk'] },
  { view: 'trash', key: '#', name: 'Trash', a: ['deleted'] },
  { view: 'all', key: 'A', name: 'All Mail' },
];

/** a view's title; your own folders join as they're opened */
export const VIEWS: Record<string, string> = Object.fromEntries([
  ['inbox', 'Inbox'],
  ...FOLDERS.filter((f) => !f.split).map((f) => [f.view, f.name]),
]);

// ---------- helpers ----------
export const fmtTime = (t: number) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

// Not Intl: a formatter made per call costs about 35 µs on every list row, and one made once keeps the
// time zone dude started in (a mail near a month's end shows the wrong month after you travel).
const MONTHS = 'January February March April May June July August September October November December'.split(' ');

const ord = (n: number) =>
  n + (n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th');

export function listDate(t: number) {
  if (t >= dayStart(now())) {
    return fmtTime(t);
  }
  const d = new Date(t);
  return (
    d.getDate() +
    ' ' +
    MONTHS[d.getMonth()].slice(0, 3) +
    (d.getFullYear() !== new Date(now()).getFullYear() ? ` ${d.getFullYear()}` : '')
  );
}

export function groupOf(t: number) {
  const today = dayStart(now()),
    days = Math.floor((today - dayStart(t)) / DAY);
  if (days <= 0) {
    return '';
  }
  if (days === 1) {
    return 'Yesterday';
  }
  const d = new Date(t);
  if (days === 2) {
    return `${MONTHS[d.getMonth()]} ${ord(d.getDate())}`;
  }
  if (days < 7) {
    return 'Last 7 days';
  }
  if (days < 30) {
    return 'Last 30 days';
  }
  return d.getFullYear() === new Date(now()).getFullYear() ? MONTHS[d.getMonth()] : String(d.getFullYear());
}

export const fullDate = (t: number, year?: 'numeric') =>
  new Date(t).toLocaleString([], {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year,
    hour: 'numeric',
    minute: '2-digit',
  });

/** when an event is, said one way by the event pane, its read-only view and an invitation: "Wed 17 Dec, 14:00 – 15:00"
 * in the user's locale; all day: its dates. Another year shows: "dec 11 - dec 9" runs into next year */
export function spanText(x: { start: number; end: number; allDay?: boolean }) {
  const last = x.allDay ? x.end - 1 : x.end,
    yr = new Date(now()).getFullYear(),
    year = [x.start, last].some((t) => new Date(t).getFullYear() !== yr) ? 'numeric' : undefined;
  if (x.allDay) {
    const d = (t: number) =>
      new Date(t).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year });
    return addDays(x.start, 1) >= x.end ? `${d(x.start)} · all day` : `${d(x.start)} – ${d(last)} · all day`;
  }
  return dayStart(x.start) === dayStart(x.end)
    ? `${fullDate(x.start, year)} – ${fmtTime(x.end)}`
    : `${fullDate(x.start, year)} – ${fullDate(x.end, year)}`;
}

/** a name or an address as shown: without the controls that reorder text (the mail engine takes them out of names) */
export const shown = (s: string | undefined) => String(s || '').replace(/[\u202a-\u202e\u2066-\u2069]/g, '');
export const nameOf = (p: Person | null | undefined) => (p && (shown(p.name) || shown(p.address))) || 'unknown';
/** a name that isn't its address: the real address shows beside it, whole, as a name can say anything (AM1) */
export const addrBeside = (p: Person | null | undefined) =>
  !!p?.name && !!p.address && p.name.replace(/^["']+|["']+$/g, '').toLowerCase() !== p.address.toLowerCase();

/** people as a To box holds them: a name that would split or misread is quoted, its " and \\ escaped, and a line
 * break in it (an encoded word can decode to one) is a space: the box is one line */
export const addrList = (a: Person[] | null | undefined) =>
  (a || [])
    .filter((p) => p.address) // someone with none (a Bcc'd mail's undisclosed-recipients) can't be written to
    .map(({ name, address }) => {
      const n = (name || '').replace(/[\r\n]+/g, ' ');
      return n
        ? `${/[,;"<>@()[\]:\\]|^\s|\s$/.test(n) ? `"${n.replace(/["\\]/g, '\\$&')}"` : n} <${address}>`
        : address;
    })
    .join(', ');

export { fold } from '../search.ts';

export const firstOf = (p: Person | null | undefined) => {
  const n = shown(p?.name).replace(/"/g, '').trim();
  const m = /^([^,]+),\s*([^\s,]+)/.exec(n); // "Virtanen, Matti, TkT" is Matti
  if (m) {
    return m[2];
  }
  if (n) {
    return n.split(/\s+/)[0];
  }
  const a = String(p?.address || '')
    .split('@')[0]
    .split(/[._-]/)[0];
  return a ? a[0].toUpperCase() + a.slice(1) : '';
};

export const keyOf = (t: Thread) => t.key || t.id;

export const linkify = (s: unknown) =>
  links(esc(s), (u) => `<a href="${u}" target="_blank" rel="noopener">${u}</a>`, true);

export function needSignIn(info?: { email?: string; provider?: Provider }) {
  if (!S.account) {
    return;
  }
  change(() => {
    S.authNeeded = {
      email: info?.email || (S.account as Account).email,
      provider: info?.provider || (S.account as Account).provider,
    };
  });
}

// A message at the bottom for a while: text, or [text, key, more] to show a key in it.
/** a toast's text, or [text, key, more] to show a key in it */
export type ToastMsg = string | [string, string, string?];
const [toasts, setToasts] = createSignal<{ msg: ToastMsg }[]>([]);

export { toasts };
export function toast(msg: ToastMsg, ms = 4000) {
  if (/\bSIGNIN_NEEDED/.test(String(msg))) {
    // the mail's sign-in (CAL_SIGNIN_NEEDED is the calendar's): the bar says it
    needSignIn();
    return;
  }
  const t = { msg };
  setToasts((l) => [...l, t]);
  setTimeout(() => setToasts((l) => l.filter((x) => x !== t)), ms);
}

/** a failure: toasted, and thrown so a plan step stops on it. A key's or button's run leaves it to the toast (start.ts) */
export function told(msg: string, ms?: number): never {
  toast(msg, ms);
  throw Object.assign(new Error(msg), { told: true });
}

// ---------- files ----------
export function fileBits(name0: unknown, type0: unknown) {
  const name = String(name0 || 'file');
  const type = String(type0 || '').toLowerCase();
  const dot = name.lastIndexOf('.'),
    ext = (dot > 0 ? name.slice(dot + 1) : type.split('/')[1] || 'file').toLowerCase().slice(0, 5);
  const base = dot > 0 ? name.slice(0, dot) : name;
  const kind =
    (
      [
        ['pdf', /pdf/.test(ext + type)],
        ['doc', /^(docx?|odt|rtf|pages)$/.test(ext)],
        ['sheet', /^(xlsx?|csv|ods|numbers)$/.test(ext)],
        ['slide', /^(pptx?|odp|key)$/.test(ext)],
        ['img', /^image\//.test(type) || /^(png|jpe?g|gif|webp|heic|svg)$/.test(ext)],
        ['zip', /^(zip|rar|7z|gz|tgz|tar)$/.test(ext)],
        ['cal', /^(ics|vcs)$/.test(ext)],
      ] as const
    ).find(([, hit]) => hit)?.[0] || 'file';
  const size = (b?: number) =>
    !b ? '' : b < 1024 ? `${b} b` : b < 1048576 ? `${Math.round(b / 1024)} kb` : `${(b / 1048576).toFixed(1)} mb`;
  return { base, ext, kind, size };
}

async function viewFile(folder: string, uid: number, name: string, index: number, messageId?: string) {
  toast('opening…', 1200);
  try {
    const r = await B.attachmentData(folder, uid, name, index, messageId);
    const bytes = Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0));
    const type = /\.pdf$/i.test(r.name) ? 'application/pdf' : r.type || 'application/octet-stream';
    if (M.fileUrl) {
      URL.revokeObjectURL(M.fileUrl);
    }
    const url = URL.createObjectURL(new Blob([bytes], { type }));
    M.fileUrl = url;
    change(() => {
      S.overlay = { kind: 'file', url, name: r.name, pdf: type === 'application/pdf', folder, uid, index, messageId };
      redraws.renderLayer();
    });
  } catch (e) {
    toast(`file no open: ${errText(e)}`);
  }
}

/** a file of a mail: messageId finds the mail if it moved since folder and uid were read */
export async function openFile(
  folder: string | undefined,
  uid: number | undefined,
  name: string,
  index: number,
  mode: 'open' | 'save',
  messageId?: string,
) {
  if (!B.attachment) {
    toast('demo. no real file.');
    return;
  }
  if (!folder || !uid) {
    toast('this copy no open. once sent, open it from Sent.'); // dude's copy of your mail, maybe still sending: the server's may never come here (Gmail splits off a new subject)
    return;
  }
  if (mode === 'open' && /\.(pdf|png|jpe?g|gif|webp|bmp)$/i.test(name)) {
    return viewFile(folder, uid, name, index, messageId);
  }
  toast(mode === 'save' ? 'saving…' : 'opening…', 1500);
  try {
    const r = await B.attachment(folder, uid, name, index, mode, messageId);
    if (mode === 'save') {
      toast(`saved: ${r.name}`);
    }
  } catch (e) {
    toast(/RUNS_CODE/.test(errText(e)) ? 'save only. file can run code.' : `file no open: ${errText(e)}`);
  }
}
