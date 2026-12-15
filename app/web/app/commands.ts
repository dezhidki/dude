// ---------- commands ----------

import { onSettled, snapshot } from 'solid-js';
import type { Action, Answer, Folder, Repeat, ShowAs, Thread } from '../api.ts';
import { edOf } from '../editor.ts';
import {
  bool,
  oneOf,
  type Props,
  REPEAT,
  ref,
  repeatOf,
  type Schema,
  schema,
  schemaError,
  spanOf,
  str,
  strs,
  time,
  todoDay,
  toTime,
  type ValueOf,
  type Values,
  type ValuesOf,
  valuesError,
} from '../inputs.ts';
import { everyText, type Series } from '../repeat.ts';
import { splitList, toPeople } from '../reply.ts';
import { keepTicks, mailRef, normLabel, type Todo } from '../todos.ts';
import { addDays, dayKey, dayStart, parseWhen } from '../when.ts';
import { act, openSearch, pick, switchSplit, targets, toggle, toggleDone, undo } from './actions.ts';
import {
  answerEvent,
  answerInvite,
  calToday,
  connectCalendar,
  deleteEvent,
  deleteEventSeries,
  ensureCalDay,
  eventDialog,
  findEvent,
  formFor,
  goCal,
  goMail,
  invIdx,
  noEnd,
  openEvent,
  openSeries,
  saveEvent,
  seriesRefusal,
  setCalOpt,
  showChoices,
  takesMail,
  theirs,
  weekMove,
  whenChanged,
} from './calendar.ts';
import {
  discardComposer,
  filesLoading,
  focusComposer,
  meAddr,
  openWhen,
  remind,
  scheduleDraftSave,
  sendComposer,
  sendLater,
  showBcc,
  showCc,
  startCompose,
  toggleRta,
  whenOptions,
} from './compose.ts';
import {
  addrList,
  B,
  type CalItem,
  type Composer,
  type Conv,
  calOpt,
  change,
  DAY,
  DESKTOP,
  type EventForm,
  errText,
  FOLDERS,
  firstOf,
  fold,
  fullDate,
  isGmail,
  keyOf,
  LS,
  layer,
  listDate,
  M,
  type MailFolder,
  MOD,
  now,
  openFile,
  type PickerMode,
  plus,
  root,
  S,
  setBackend,
  setTheme,
  toast,
  VIEWS,
} from './core.ts';
import { addSplit, current, customSplits, load, removeSplit, setSnoozes, snoozes, visible } from './data.ts';
import type { ic } from './icons.tsx';
import { openCmd, openMenu, render, renderLayer } from './render.tsx';
import { openSettings, SET, setSetting, sigBlock } from './settings.tsx';
import {
  alwaysImages,
  closeThread,
  focusedMsg,
  imagesFrom,
  imagesOff,
  lastRealIndex,
  showImages,
  toggleMsg,
} from './thread.ts';
import {
  attachMail,
  boardCols,
  boardFilter,
  deleteTodo,
  eventMails,
  evOf,
  goBoard,
  isEvDone,
  labels,
  moveTodo,
  newTodo,
  newTodoHere,
  openForm,
  openTodo,
  saveTodo,
  shown,
  todoFormOf,
  todoFromEvent,
  todoFromMail,
  todos,
  toggleEvDone,
  toggleTodo,
} from './todo.ts';
import { isAllDay } from './week.tsx';

const inList = () => S.screen === 'list' && !!current();
const anyThread = () => (S.screen === 'thread' && !!S.open) || inList();
// a todo on screen: on the week shown, and through the filter
const onTodo = () =>
  S.screen === 'board' && todos().some((t) => t.id === S.todoSel && boardCols().includes(t.day) && shown(t));
const hasFiles = () => S.screen === 'thread' && S.msgs.some((m) => (m.attachments || []).length);

/** a plan step's mail, by id: the open one, then the loaded list. Never the selection. */
function mailOf(id: string): Conv {
  const t = S.open?.id === id ? S.open : S.threads.find((x) => x.id === id);
  if (!t) {
    throw new Error('no such mail here.');
  }
  return t;
}

/** what a mail command acts on: the mail a plan step names, or (from keys and the palette) the selection */
const mails = (v?: { target: string }): Conv[] => (v ? [mailOf(v.target)] : targets());

/** a plan step's message in the open conversation, by id: its index in S.msgs */
function msgIndex(id: string): number {
  const i = S.screen === 'thread' ? S.msgs.findIndex((m) => m.id === id && !m.draft) : -1;
  if (i < 0) {
    throw new Error('no such message here.');
  }
  return i;
}

/** a time input that is still to come */
function future(x: string): number {
  const at = toTime(x);
  if (at <= now()) {
    throw new Error('time gone. pick later.');
  }
  return at;
}

/** a list input as the composer writes it */
const addrs = (x: string[] = []) => x.join(', ');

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

/** a mail command's inputs: the conversation, then these; all of them needed */
const onMail = <P extends Props = Record<never, never>>(more = {} as P) =>
  schema({ target: ref('mail', 'the conversation'), ...more }, [
    'target',
    ...(Object.keys(more) as (keyof P & string)[]),
  ]);

/** unsubscribe and intro read the open conversation's messages: a plan step must name that one */
const OPEN = schema({ target: ref('mail', 'the open conversation') }, ['target']);
function needOpen(v?: { target: string }) {
  if (v && (mailOf(v.target).id !== S.open?.id || S.screen !== 'thread')) {
    throw new Error('no mail open.');
  }
}

/** the folders every account has, as Move offers them */
const BOXES: [string, Action][] = [
  ['Inbox', 'undone'],
  ['Done', 'done'],
  ['Spam', 'spam'],
  ['Trash', 'trash'],
];
const boxOf = (name: string) => BOXES.find(([l]) => fold(l) === fold(name))?.[1];

/** the three answers to an invitation: the palette's word, and other words it's found by */
const ANSWERS: [Answer, string, string[]][] = [
  ['yes', 'Yes', ['accept', 'going']],
  ['maybe', 'Maybe', ['tentative']],
  ['no', 'No', ['decline', 'not going']],
];

/** a plan step's event, by id: on the loaded days, or kept here. Never the selection. */
function eventOf(id: string): CalItem {
  const x = findEvent(id);
  if (!x) {
    throw new Error('no such event here.');
  }
  return x;
}

/** an event step that sends invites or cancellations: the event has guests, or guests are given */
function guestsMarked(v: { target?: string; guests?: string[] }): boolean {
  const x = v.target === undefined ? null : findEvent(v.target);
  return !!(x?.isMeeting || x?.guests?.length || v.guests?.length);
}

/** a plan step's show as, if given: one this account offers */
function showAsOf(v: { showAs?: ShowAs }): ShowAs | undefined {
  const x = v.showAs;
  if (x && !showChoices().includes(x)) {
    throw new Error(`show as: one of ${showChoices().join(', ')}.`);
  }
  return x;
}

/** an event's inputs: Create Event, Edit Event and Edit Series */
const EV = {
  title: str('the event name'),
  start: time('when it starts; a day alone with no allDay makes an all-day event'),
  end: time('when it ends; for all-day, the last day'),
  allDay: bool('a whole-day event'),
  where: str('the place or link'),
  notes: str('notes on the event'),
  guests: strs('guest addresses; each gets an invite'),
  showAs: oneOf(['free', 'maybe', 'busy', 'away', 'elsewhere'], 'how the time shows on your calendar'),
};

/** a plan step's changes to an event's form, checked up front. Not given: as the form has it, and the server keeps its notes and guests (the loaded list has no notes, nor always the guests) */
function eventChanges(v: {
  title?: string;
  where?: string;
  notes?: string;
  guests?: string[];
  showAs?: ShowAs;
}): Partial<EventForm> {
  const { title, where, notes, guests } = v,
    showAs = showAsOf(v);
  named(title);
  return {
    ...(title !== undefined && { title }),
    ...(where !== undefined && { where }),
    ...(showAs && { showAs }),
    ...(notes !== undefined && { notes }),
    ...(guests && { guests: addrs(guests) }),
    typed: { ...(notes !== undefined && { notes: true }), ...(guests && { guests: true }) },
  };
}

/** what saving would only toast, thrown: an event with no name (undefined: the name is not changing) */
function named(title?: string) {
  if (title?.trim() === '') {
    throw new Error('event need name.');
  }
}

/** a plan step's event of yours: someone else's meeting is answered, not changed */
function mine(x: CalItem): CalItem {
  if (theirs(x)) {
    throw new Error('not your event. rsvp instead.');
  }
  return x;
}

/** a plan step's date of a series of yours: Edit Series and Delete Series act on the whole series */
function seriesDate(id: string): CalItem {
  const x = eventOf(id);
  if (!x.series) {
    throw new Error('not a series.');
  }
  return mine(x);
}

/** a plan step's repeat as a series' rule; a series is made only in the linked calendar */
function ruleOf(v: { repeat?: ValueOf<typeof REPEAT> }): Repeat | undefined {
  if (v.repeat === undefined) {
    return undefined;
  }
  if (S.cal.status?.connected !== true) {
    throw new Error('repeat need calendar linked.');
  }
  return repeatOf(v.repeat);
}

/** the rule from its first date as the form's when, every …: saving the form then makes or changes the series */
function everyWhen(repeat: Repeat, first: Omit<Series, 'repeat'>): string {
  const when = everyText({ ...first, repeat });
  if (when === null) {
    throw new Error('series of long events no go.');
  }
  // what saving would only toast, thrown: say an until before the first date
  const no = seriesRefusal({ kind: 'new', title: '', guests: '', where: '', notes: '', when });
  if (no) {
    throw new Error(no);
  }
  return when;
}

/** a plan step's todo, by id: one kept here. Never the selection. */
function todoOf(id: string): Todo {
  const t = todos().find((x) => x.id === id);
  if (!t) {
    throw new Error('no such todo here.');
  }
  return t;
}

/** what a todo command acts on: the todo a plan step names, or (from keys and the palette) the selected one */
const todoId = (v?: { target: string }) => (v ? todoOf(v.target).id : (S.todoSel as string));

/** a plan step's label names as todos wear them (saveTodo keeps the new ones) */
function labelIds(names: string[]): string[] {
  const bad = names.find((n) => !normLabel(n));
  if (bad !== undefined) {
    throw new Error(`label? “${bad}”.`);
  }
  return [...new Set(names.map(normLabel))];
}

/** a todo's inputs: New Todo and Edit Todo */
const TD = {
  title: str('the todo'),
  day: str('the day, or someday'),
  notes: str('notes on the todo'),
  tasks: strs('the steps, in order'),
  labels: strs('labels, like work'),
};
const ON_TODO = { target: ref('todo', 'the todo') };
const DONE = bool('true: done, false: not done');

/** jump to one of your own folders: the side menu's entry and the palette's `Go to` */
export function gotoFolder(f: Folder) {
  VIEWS[f.path] ||= f.name;
  goto(f.path)();
}

// a folder's palette row: "Go to Sent" (G T)
const goTo = (f: MailFolder): Command => ({
  id: `go-to-${f.name.toLowerCase().replace(' ', '-')}`,
  t: `Go to ${f.name}`,
  ...(f.key && { k: ['G', f.key] }),
  ...(f.a && { a: f.a }),
  run: goto(f.view, f.split),
});

export const goto = (view: string, split?: string) => () => {
  if (S.screen === 'thread') {
    closeThread(); // first: a mail opened from the board closes back to it
    if (S.screen === 'thread') {
      S.screen = 'list'; // the first mail it came back to is not the folder asked for
      S.open = null;
      S.msgs = [];
    }
  }
  if (S.screen === 'calendar' || S.screen === 'board') {
    S.screen = 'list';
    S.eventForm = null;
  }
  if (split) {
    S.split = split;
  }
  if (view !== S.view || split === undefined) {
    void load(view);
  } else {
    S.sel = 0;
    render();
  }
};

/** a line in the palette: its name, keys, other words it's found by, when it shows, what it does */
export interface Row {
  t: string;
  k?: readonly string[];
  a?: readonly (string | undefined)[];
  lbl?: string;
  when?: () => boolean;
  run: () => unknown;
}

/**
 * one of dude's actions, by a stable id. `run()` is the palette's path: it gathers what it needs as
 * before. `run(v)` runs it directly with these inputs (runCommand). An input named `target` with a
 * `ref` names the existing thing it acts on.
 */
export interface Command extends Row {
  id: string;
  /** none: never offered to an LLM, as it moves the view, reaches past it, is a setting or a picker */
  inputs?: Schema;
  /** makes something new, so it is offered in any view */
  creates?: true;
  /** outward or destructive; a function decides it from the inputs */
  marked?: true | ((v: Values) => boolean);
  run: (v?: Values) => unknown;
}

/** a command with inputs: its run and marked get them typed, as runCommand's valuesError checked them */
const takes = <const I extends string, P extends Props, R extends keyof P & string>(
  c: Omit<Command, 'inputs' | 'marked' | 'run'> & {
    id: I;
    inputs: Schema<P, R>;
    marked?: true | ((v: ValuesOf<P, R>) => boolean);
    run: (v?: ValuesOf<P, R>) => unknown;
  },
) => c as unknown as Command & { id: I };

// written out in full (not the rows made from folders and the like): their ids are CommandId
const table = <const T extends readonly Command[]>(t: T) => t;
const TABLE = table([
  takes({
    id: 'mark-done',
    t: 'Mark Done',
    k: ['E'],
    a: ['archive'],
    when: anyThread,
    inputs: onMail(),
    run: (v) => (v ? act('done', mails(v)) : toggleDone()),
  }),
  takes({
    id: 'remind-me',
    t: 'Remind Me',
    k: ['H'],
    a: ['snooze', 'later', 'boomerang'],
    when: anyThread,
    inputs: onMail({ at: time('when it comes back to the inbox') }),
    run: (v) => {
      if (!v) {
        return openWhen('remind');
      }
      const list = mails(v);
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
    run: (v) => (v ? act(v.starred ? 'star' : 'unstar', mails(v)) : toggle('star')),
  }),
  takes({
    id: 'mark-read',
    t: 'Mark Read or Unread',
    k: ['U'],
    when: anyThread,
    inputs: onMail({ read: bool('true for read, false for unread') }),
    run: (v) => (v ? act(v.read ? 'read' : 'unread', mails(v)) : toggle('read')),
  }),
  takes({
    id: 'mark-not-done',
    t: 'Mark not Done',
    k: ['Shift', 'E'],
    a: ['move to inbox', 'unarchive'],
    when: anyThread,
    inputs: onMail(),
    run: (v) => act('undone', mails(v)),
  }),
  takes({
    id: 'trash',
    marked: true,
    t: 'Trash',
    k: ['#'],
    a: ['delete'],
    when: anyThread,
    inputs: onMail(),
    run: (v) => act('trash', mails(v)),
  }),
  takes({
    id: 'mark-spam',
    marked: true,
    t: 'Mark as Spam',
    k: ['!'],
    a: ['junk'],
    when: anyThread,
    inputs: onMail(),
    run: (v) => act('spam', mails(v)),
  }),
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
  { id: 'search', t: 'Search', k: ['/'], a: ['find'], run: () => openSearch() },
  takes({
    id: 'create-event',
    creates: true,
    marked: guestsMarked,
    t: 'Create Event',
    k: ['B'],
    a: ['calendar', 'meeting', 'invite', 'schedule'],
    inputs: schema({ ...EV, repeat: REPEAT }, ['title', 'start']),
    run: (v) => {
      if (!v) {
        return eventDialog();
      }
      const rule = ruleOf(v),
        s = spanOf(v),
        showAs = showAsOf(v) ?? 'busy';
      S.eventForm = {
        kind: 'new',
        title: v.title,
        guests: addrs(v.guests),
        when: rule ? everyWhen(rule, s) : '', // every …: saveEvent makes the series, with the form's toasts and refusals
        where: v.where ?? '',
        notes: v.notes ?? '',
        ...s,
        showAs,
      };
      return saveEvent();
    },
  }),
  {
    id: 'open-week',
    t: 'Open Week',
    k: ['2'],
    a: ['calendar', 'see my week', 'week view', 'open calendar'],
    when: () => S.screen !== 'calendar',
    run: () => goCal(),
  },
  {
    id: 'back-to-mail',
    t: 'Back to Mail',
    k: ['1'],
    a: ['inbox', 'mail', 'close calendar'],
    when: () => S.screen === 'calendar' || S.screen === 'board',
    run: () => goMail(),
  },
  {
    id: 'open-board',
    t: 'Open Board',
    k: ['3'],
    a: ['todo', 'tasks', 'kanban'],
    when: () => S.screen !== 'board',
    run: goBoard,
  },
  takes({
    id: 'create-todo',
    creates: true,
    t: 'New Todo',
    k: ['D'],
    a: ['add todo', 'task'],
    when: () => !anyThread(),
    inputs: schema({ ...TD, mail: ref('mail', 'a conversation to keep on the todo') }, ['title']),
    run: (v) => {
      if (!v) {
        return newTodoHere();
      }
      const day = v.day ? todoDay(v.day) : dayKey(now()),
        refs = v.mail === undefined ? [] : [mailRef(snapshot(mailOf(v.mail)))],
        ids = labelIds(v.labels ?? []);
      newTodo(day, {
        title: v.title,
        mails: refs,
        tasks: keepTicks([], v.tasks ?? []),
        notes: v.notes ?? '',
        labels: ids,
        orig: day, // kept while "when" reads it ("dec 20" is any year's); a day gone by reads "today"
      });
      return saveTodo();
    },
  }),
  {
    id: 'todo-from-mail',
    t: 'Make Todo from Mail',
    k: ['D'],
    a: ['new todo', 'add todo', 'task'],
    when: anyThread,
    run: () => todoFromMail(),
  },
  {
    id: 'attach-mail-to-todo',
    t: 'Attach Mail to Todo',
    k: ['Ctrl', 'Shift', 'M'],
    when: () => !!S.todoForm,
    run: () => openCmd('attach'),
  },
  {
    id: 'attach-mail-to-event',
    t: 'Attach Mail to Event',
    k: ['Ctrl', 'Shift', 'M'],
    when: () => takesMail(S.eventForm) && !S.todoForm,
    run: () => openCmd('attach'),
  },
  takes({
    id: 'mark-todo-done',
    t: 'Mark Todo Done',
    k: ['E'],
    when: onTodo,
    inputs: schema({ ...ON_TODO, done: DONE }, ['target', 'done']),
    run: (v) => {
      if (!v) {
        return toggleTodo(todoId());
      }
      const t = todoOf(v.target);
      return t.done === v.done ? undefined : toggleTodo(t.id);
    },
  }),
  takes({
    id: 'move-todo-to-tomorrow',
    t: 'Move Todo to Tomorrow',
    when: onTodo,
    inputs: schema(ON_TODO, ['target']),
    run: (v) => moveTodo(todoId(v), dayKey(addDays(dayStart(now()), 1))),
  }),
  takes({
    id: 'move-todo-to-someday',
    t: 'Move Todo to Someday',
    when: onTodo,
    inputs: schema(ON_TODO, ['target']),
    run: (v) => moveTodo(todoId(v), null),
  }),
  takes({
    id: 'delete-todo',
    marked: true,
    t: 'Delete Todo',
    k: ['#'],
    when: onTodo,
    inputs: schema(ON_TODO, ['target']),
    run: (v) => deleteTodo(todoId(v)),
  }),
  {
    id: 'today',
    t: 'Today',
    k: ['T'],
    a: ['calendar today'],
    when: () => S.screen === 'calendar',
    run: () => calToday(),
  },
  {
    id: 'next-week',
    t: 'Next Week',
    k: ['='],
    when: () => S.screen === 'calendar',
    run: () => weekMove(1),
  },
  {
    id: 'previous-week',
    t: 'Previous Week',
    k: ['-'],
    when: () => S.screen === 'calendar',
    run: () => weekMove(-1),
  },
  {
    id: 'toggle-weekends',
    get t() {
      return calOpt('weekends') ? 'Hide Weekends' : 'Show Weekends';
    },
    a: ['weekends', 'calendar'],
    run: () => setCalOpt('weekends', !calOpt('weekends')),
  },
  {
    id: 'toggle-declined',
    get t() {
      return calOpt('declined') ? 'Hide Declined Events' : 'Show Declined Events';
    },
    a: ['declined', 'calendar'],
    run: () => setCalOpt('declined', !calOpt('declined')),
  },
  {
    id: 'toggle-week-start',
    get t() {
      return calOpt('monday') ? 'Start Week on Sunday' : 'Start Week on Monday';
    },
    a: ['week start', 'calendar'],
    run: () => setCalOpt('monday', !calOpt('monday')),
  },
  takes({
    id: 'delete-event',
    marked: true,
    t: 'Delete Event',
    a: ['remove event', 'cancel event'],
    when: () => !!S.eventForm?.id && S.eventForm.kind !== 'theirs',
    inputs: schema({ target: ref('event', 'the event') }, ['target']),
    run: (v) => {
      if (v) {
        S.eventForm = formFor(mine(eventOf(v.target)));
      }
      return deleteEvent();
    },
  }),
  takes({
    id: 'edit-series',
    marked: guestsMarked,
    t: 'Edit Series',
    a: ['change series', 'repeat', 'recurring'],
    when: () => !!S.eventForm?.series && S.eventForm.kind !== 'series' && S.eventForm.kind !== 'theirs',
    inputs: schema({ target: ref('event', 'any date of the series'), ...EV, repeat: REPEAT }, ['target']),
    run: (v) => {
      if (!v) {
        return openSeries();
      }
      const x = seriesDate(v.target);
      if (!v.repeat && [v.start, v.end, v.allDay].some((y) => y !== undefined)) {
        throw new Error('series time change needs repeat too.');
      }
      const rule = ruleOf(v),
        changes = eventChanges(v);
      void openEvent(x.id);
      return openSeries().then(() =>
        change(() => {
          const f = S.eventForm;
          if (f?.kind !== 'series' || f.id !== x.id) {
            throw new Error('series no load.');
          }
          // from the series' own first date: given only a start, it keeps its length
          const first = { start: f.start as number, end: f.end as number, allDay: !!f.allDay },
            g = { ...f, ...changes, when: rule ? everyWhen(rule, spanOf(v, first)) : f.when };
          // what saving would only toast, thrown: a series the server has untitled, a kept room on a series with no end
          named(g.title);
          if (noEnd(rule) && g.room && whenChanged(g)) {
            throw new Error('room no book a series with no end. give until or times.');
          }
          S.eventForm = g;
          return saveEvent();
        }),
      );
    },
  }),
  takes({
    id: 'delete-series',
    marked: true,
    t: 'Delete Series',
    a: ['remove series', 'cancel series', 'recurring'],
    when: () => !!S.eventForm?.series && S.eventForm.kind !== 'theirs',
    inputs: schema({ target: ref('event', 'any date of the series') }, ['target']),
    run: (v) => {
      if (v) {
        void openEvent(seriesDate(v.target).id);
      }
      return deleteEventSeries();
    },
  }),
  // its key is a hint: Enter is the board's own (todo.ts)
  takes({
    id: 'edit-event',
    marked: guestsMarked,
    t: 'Edit Event',
    k: ['Enter'],
    a: ['open event', 'change event'],
    when: () => S.screen === 'board' && !!evOf(S.todoSel),
    inputs: schema({ target: ref('event', 'the event'), ...EV }, ['target']),
    run: (v) => {
      if (!v) {
        return void openEvent(String(evOf(S.todoSel)?.ev.id));
      }
      const x = mine(eventOf(v.target));
      S.eventForm = {
        ...formFor(x),
        ...eventChanges(v),
        ...spanOf(v, { start: x.start, end: x.end, allDay: !!x.allDay }),
      };
      return saveEvent();
    },
  }),
  {
    id: 'toggle-calendar',
    t: 'Show or Hide Calendar',
    k: ['0'],
    a: ['calendar', 'agenda', 'open day', 'day view'],
    run: () => {
      S.pane = S.pane === 'calendar' ? 'contact' : 'calendar';
      LS.set('pane', S.pane);
      render();
    },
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
  ...FOLDERS.filter((f) => f.key).map(goTo),
  { id: 'select-conversation', t: 'Select Conversation', k: ['X'], when: inList, run: () => pick() },
  { id: 'undo', t: 'Undo', k: ['Z'], run: () => undo() },
  { id: 'refresh', t: 'Refresh', a: ['sync', 'reload'], run: () => load(S.view, true) },
  {
    id: 'switch-theme',
    t: 'Switch Theme',
    a: ['dark', 'light', 'carbon', 'appearance'],
    run: () => setTheme(!document.documentElement.classList.contains('carbon')),
  },
  {
    id: 'settings',
    t: 'Settings',
    k: [MOD, ','],
    a: ['preferences', 'signature', 'signatures', 'undo send', 'theme'],
    run: () => openSettings(),
  },
  {
    id: 'go-to-folder',
    t: 'Go to Folder…',
    k: ['←'],
    a: ['folders', 'labels', 'menu'],
    run: () => openMenu(),
  },
  ...FOLDERS.filter((f) => !f.key).map(goTo), // Scheduled: no G key, so here, where it always was
  {
    id: 'connect-calendar',
    t: 'Connect Calendar',
    a: ['calendar sync', 'link calendar', 'outlook calendar', 'exchange'],
    when: () => !!B.calConnect && !S.cal.status?.connected,
    run: () => connectCalendar(),
  },
  ...ANSWERS.map(([x, w, al]) =>
    takes({
      id: `rsvp-${x}`,
      marked: true as const,
      get t() {
        return `RSVP: ${w}${SET().rsvpAndDone ? ' and Mark Done' : ''}`;
      },
      a: ['invite', ...al],
      when: () => invIdx() >= 0,
      inputs: schema({ target: ref('message', 'the invitation mail in the open conversation') }, ['target']),
      run: (v) => {
        if (!v) {
          return answerInvite(invIdx(), x);
        }
        const i = msgIndex(v.target),
          inv = S.msgs[i]?.invite;
        if (!inv) {
          throw new Error('no invite in that mail.');
        }
        if (inv.cancelled) {
          throw new Error('event cancelled. nothing to answer.'); // answerInvite's toast, as a refusal
        }
        return answerInvite(i, x);
      },
    }),
  ),
  {
    id: 'toggle-rsvp-and-done',
    get t() {
      return `RSVP + Mark Done: ${SET().rsvpAndDone ? 'turn off' : 'turn on'}`;
    },
    a: ['settings', 'invite'],
    run: () => {
      setSetting('rsvpAndDone', !SET().rsvpAndDone);
      toast(SET().rsvpAndDone ? 'rsvp then done.' : 'rsvp only.');
    },
  },
  // the keys are hints: Y, M and N are the event form's own (events.ts)
  ...ANSWERS.map(([x, w, al]) =>
    takes({
      id: `rsvp-event-${x}`,
      marked: true as const,
      t: `RSVP Event: ${w}`,
      k: [w.charAt(0)],
      a: ['invite', ...al],
      when: () => S.eventForm?.kind === 'theirs',
      inputs: schema({ target: ref('event', 'an event you are invited to') }, ['target']),
      run: (v) => {
        if (v) {
          const e = eventOf(v.target);
          if (!theirs(e)) {
            throw new Error('own event. no rsvp.');
          }
          void openEvent(e.id); // its form is set before it waits
        }
        return answerEvent(x);
      },
    }),
  ),
  takes({
    id: 'move',
    t: 'Move',
    k: ['V'],
    a: ['folder', 'file', 'move to folder'],
    when: anyThread,
    inputs: onMail({ folder: str('Inbox, Done, Spam, Trash, or one of your folders by name') }),
    marked: (v) => ['spam', 'trash'].includes(boxOf(v.folder) ?? ''),
    run: (v) => {
      if (!v) {
        return openFolderPick('move');
      }
      const list = mails(v),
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
    run: (v) => {
      if (!v) {
        return openFolderPick('copy');
      }
      if (!isGmail()) {
        throw new Error('label only on gmail.');
      }
      return fileTo(mails(v), v.label, 'copy');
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
    run: (v) => void unRemind(mails(v).map(keyOf)),
  }),
  takes({
    id: 'unsubscribe',
    marked: true,
    t: 'Unsubscribe',
    a: ['newsletter', 'mailing list'],
    when: () => S.screen === 'thread' && S.msgs.some((m) => m.unsub),
    inputs: OPEN,
    run: (v) => {
      if (v) {
        needUnsub(v);
      }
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
    run: (v) => {
      if (v) {
        needUnsub(v); // before it is marked done
      }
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
      render();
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
    t: 'Select All From Here',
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
    when: () => imagesOff(focusedMsg()) && imagesFrom(focusedMsg()).length > 0,
    run: () => alwaysImages(imagesFrom(focusedMsg())[j]),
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
    t: 'Replies To All',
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
    t: 'Change CC',
    k: [MOD, 'Shift', 'C'],
    a: ['add cc'],
    when: () => !!S.composer,
    inputs: schema({ cc: ADDRS }, ['cc']),
    run: (v) => (v ? setField('cc', addrs(v.cc)) : showCc()),
  }),
  takes({
    id: 'change-bcc',
    t: 'Change BCC',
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
  // its key is a hint: Mod+Enter is the event form's own (events.ts)
  {
    id: 'save-event',
    t: 'Save Event',
    k: [MOD, 'Enter'],
    when: () => !!S.eventForm && S.eventForm.kind !== 'theirs',
    run: () => saveEvent(),
  },
  {
    id: 'jump-to-date',
    t: 'Jump to Date',
    a: ['go to date', 'calendar day', 'open day'],
    run: () => {
      openCmd('date');
    },
  },
  // the keys are hints: Enter and E are the board's own (todo.ts), Mod+Enter the todo form's
  takes({
    id: 'edit-todo',
    t: 'Edit Todo',
    k: ['Enter'],
    a: ['open todo', 'change todo'],
    when: onTodo,
    inputs: schema({ ...ON_TODO, ...TD }, ['target']),
    run: (v) => {
      if (!v) {
        return openTodo(todoId());
      }
      const t = todoOf(v.target),
        title = v.title ?? t.title,
        day = v.day === undefined ? t.day : todoDay(v.day),
        names = v.labels;
      if (!title.trim()) {
        throw new Error('todo need name.'); // saveTodo's refusal, before anything is written
      }
      openForm(
        todoFormOf({
          ...t,
          title,
          day,
          notes: v.notes ?? t.notes,
          tasks: v.tasks ? keepTicks(t.tasks, v.tasks) : t.tasks,
          labels: names ? labelIds(names) : t.labels,
        }),
      );
      return saveTodo();
    },
  }),
  takes({
    id: 'mark-event-done',
    t: 'Mark Event Done',
    k: ['E'],
    a: ['tick event'],
    when: () => {
      const e = S.screen === 'board' && evOf(S.todoSel);
      return !!e && !isAllDay(e.ev);
    },
    inputs: schema({ target: ref('event', 'a timed event'), done: DONE }, ['target', 'done']),
    run: (v) => {
      if (!v) {
        const e = evOf(S.todoSel);
        return e && toggleEvDone(e.day, e.ev);
      }
      const x = eventOf(v.target);
      if (isAllDay(x)) {
        throw new Error('all-day event no tick.');
      }
      const day = dayKey(x.start);
      return isEvDone(day, x) === v.done ? undefined : toggleEvDone(day, x);
    },
  }),
  {
    id: 'todo-from-event',
    t: 'Make Todo from Event',
    a: ['task'],
    when: () => !!S.eventForm,
    run: () => todoFromEvent(),
  },
  {
    id: 'save-todo',
    t: 'Save Todo',
    k: [MOD, 'Enter'],
    when: () => !!S.todoForm,
    run: () => saveTodo(),
  },
  {
    id: 'close-calendar',
    t: 'Close Calendar',
    k: ['0'],
    when: () => S.pane === 'calendar' && !S.eventForm,
    run: () => {
      S.pane = 'contact';
      LS.set('pane', S.pane);
      render();
    },
  },
  {
    id: 'theme-carbon',
    t: 'Set Theme: Carbon',
    a: ['dark theme', 'dark mode'],
    run: () => setTheme(true),
  },
  {
    id: 'theme-light',
    t: 'Set Theme: Light',
    a: ['light theme', 'light mode', 'snow'],
    run: () => setTheme(false),
  },
  ...(
    [
      ['important', 'Important Only'],
      ['all', 'All Mail'],
      ['off', 'Off'],
    ] as const
  ).map(([v, l]) => ({
    id: `notifications-${v}`,
    t: `Notifications: ${l}`,
    a: ['notification settings', 'alerts'],
    when: () => (SET().notify || 'important') !== v,
    run: () => {
      setSetting('notify', v);
      toast(`notifications ${v}.`);
    },
  })),
  {
    id: 'refresh-calendar',
    t: 'Refresh Calendar',
    a: ['calendar sync'],
    run: () => {
      S.cal.days = new Map();
      void ensureCalDay(true);
    },
  },
  {
    id: 'keyboard-shortcuts',
    t: 'Keyboard Shortcuts',
    k: ['?'],
    a: ['help', 'keys'],
    run: () => {
      S.overlay = { kind: 'keys' };
      renderLayer();
    },
  },
  {
    id: 'sign-out',
    t: 'Sign Out',
    a: ['logout', 'account'],
    when: () => !B.demo,
    run: async () => {
      await B.signOut(S.account?.email ?? '');
      change(() => {
        S.account = null;
        S.screen = 'signin';
        S.more = false;
        render();
      });
    },
  },
  {
    id: 'leave-demo',
    t: 'Leave Demo',
    when: () => !!B.demo,
    run: () => {
      if (window.mail) {
        setBackend(window.mail);
      }
      S.account = null;
      S.screen = 'signin';
      S.more = false;
      render();
    },
  },
]);
export const COMMANDS: readonly Command[] = TABLE;
type OwnId<C> = C extends { id: infer I } ? (string extends I ? never : I) : never;
export type CommandId = OwnId<(typeof TABLE)[number]>;
export const command = (id: CommandId) => COMMANDS.find((c) => c.id === id) as Command;

/** Move's and Label's rows: the folders, then a new one named as typed */
function folderRows(q: string, mode: 'move' | 'copy'): Row[] {
  const base: Row[] = mode === 'copy' ? [] : BOXES.map(([l, a]) => ({ t: l, run: () => act(a) }));
  const own = (S.folders || []).map((f) => ({
    t: f.name,
    lbl: f.path !== f.name ? f.path : '',
    run: () => moveTo(f, mode),
  }));
  const all = [...base, ...own],
    ql = fold(q);
  if (!S.folders) {
    all.push({ t: 'folders loading…', run: () => {} });
  }
  const hit = ql ? all.filter((x) => fold(`${x.t} ${x.lbl || ''}`).includes(ql)) : all;
  if (q && !all.some((x) => fold(x.t) === ql)) {
    hit.push({ t: `${mode === 'copy' ? 'New Label' : 'New Folder'}: ${q}`, run: () => makeFolder(q, mode) });
  }
  return hit;
}

/** Remind Me's and Send Later's rows: the times offered for what's typed */
function whenRows(q: string, then: (at: number) => unknown): Row[] {
  return whenOptions(q).map(([l, at, label]) => ({
    t: l,
    lbl: label,
    run: () => then(at),
  }));
}
/** the palette's pickers: what heads each (icon, title, placeholder) and its rows for the typed words */
export const PICKERS: Record<PickerMode, { head: [keyof typeof ic, string, string]; items: (q: string) => Row[] }> = {
  split: {
    head: ['cmd', 'new split', 'words. like from:github.com'],
    items: (q) => {
      const t = current() || S.open,
        out: Row[] = [];
      if (q) {
        out.push({ t: `New Split Inbox with: ${q}`, run: () => addSplit(q, q) });
      }
      if (t) {
        const a = (t.from.address || '').toLowerCase(),
          dom = a.split('@')[1];
        out.push({ t: `New Split Inbox with sender: ${a}`, run: () => addSplit(t.from.name || a, `from:${a}`) });
        if (dom) {
          out.push({ t: `New Split Inbox with domain: ${dom}`, run: () => addSplit(dom, `domain:${dom}`) });
        }
        (t.to || []).slice(0, 1).forEach((p) => {
          out.push({
            t: `New Split Inbox with recipient: ${p.address}`,
            run: () => addSplit(p.address, `to:${p.address}`),
          });
        });
        if (t.subject) {
          out.push({
            t: `New Split Inbox with subject: ${t.subject}`,
            run: () => addSplit(t.subject.slice(0, 30), `subject:"${t.subject.replace(/"/g, '')}"`),
          });
        }
      }
      return out;
    },
  },
  move: {
    head: ['cmd', 'move to', 'folder?'],
    items: (q) => folderRows(q, 'move'),
  },
  copy: {
    head: ['cmd', 'label', 'label?'],
    items: (q) => folderRows(q, 'copy'),
  },
  zero: {
    head: ['check', 'get me to zero', 'how old?'],
    items: (q) =>
      (
        [
          ['older than 1 day', 1],
          ['older than 1 week', 7],
          ['older than 2 weeks', 14],
          ['older than 1 month', 30],
          ['all of this split', 0],
        ] as [string, number][]
      )
        .map(([l, d]) => {
          const list = visible().filter((t) => !d || t.date < Date.now() - d * DAY);
          return {
            t: `Mark Done: ${l}`,
            lbl: `${list.length} conversation${list.length === 1 ? '' : 's'}`,
            run: () => {
              if (list.length) {
                void act('done', list);
              }
            },
          };
        })
        .filter((x) => !q || x.t.toLowerCase().includes(q.toLowerCase())),
  },
  date: {
    head: ['cal', 'jump to date', 'when? friday, dec 3, next week'],
    items: (q) => {
      const today = new Date(now()),
        opts: [string, number][] = [
          ['today', today.getTime()],
          ['tomorrow', today.getTime() + DAY],
          ['next week', (parseWhen('next week', today) as { start: number }).start],
        ];
      const typed = q ? parseWhen(q, today, 9) : null;
      if (typed) {
        opts.unshift([q, typed.start]);
      }
      return opts
        .filter(([l], i) => !q || (typed && i === 0) || l.startsWith(q.toLowerCase()))
        .map(([l, at]) => ({
          t: l,
          lbl: new Date(at).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }),
          run: () => {
            S.calDay = dayStart(at);
            M.calScroll = undefined;
            S.pane = 'calendar';
            LS.set('pane', S.pane);
            render();
          },
        }));
    },
  },
  snippet: {
    head: ['pen', 'use snippet', 'which?'],
    items: (q) => {
      const all = snippets().map((sn) => ({
        t: sn.name,
        lbl: sn.text.replace(/\s+/g, ' ').slice(0, 40),
        run: () => useSnippet(sn),
      }));
      const ql = fold(q),
        hit = ql ? all.filter((x) => fold(`${x.t} ${x.lbl}`).includes(ql)) : all;
      return hit.length
        ? hit
        : [
            {
              t: snippets().length
                ? 'no snippet like that.'
                : 'no snippets yet. write a draft, then “Create Snippet from Draft”.',
              run: () => {},
            },
          ];
    },
  },
  snipname: {
    head: ['pen', 'new snippet', 'name?'],
    items: (q) => [
      {
        t: q ? `Save snippet: ${q}` : 'type a name, then Enter',
        run: () => {
          if (q) {
            saveSnippet(q);
          }
        },
      },
    ],
  },
  attach: {
    head: ['mail', 'attach mail', 'which? maya, poster, grant'],
    items: (q) => {
      // ponytail: only the loaded folder's conversations; search the mailbox when that's too few.
      const ql = fold(q),
        have = S.todoForm?.mails ?? (S.eventForm?.id ? eventMails(S.eventForm.id) : (S.eventForm?.mails ?? []));
      return S.threads
        .filter(
          (t) =>
            !have.some((m) => m.id === t.id) && fold(`${t.subject} ${t.from?.name} ${t.from?.address}`).includes(ql),
        )
        .map((t) => ({
          t: t.subject || '(no subject)',
          lbl: `${firstOf(t.from)} · ${listDate(t.date)}`,
          run: () => attachMail(t),
        }));
    },
  },
  remind: {
    head: ['clock', 'remind when', 'when? 8 am, 3 days, aug 7'],
    items: (q) => whenRows(q, remind),
  },
  later: {
    head: ['clock', 'send when', 'when? 8 am, 3 days, aug 7'],
    items: (q) => whenRows(q, sendLater),
  },
};

/** where the palette puts the rows made from your splits, snippets, folders and board labels */
const DYN = '…dyn';
/**
 * The palette's rows, top to bottom, by id. A typed word and Enter run the first row that has the word, so a new
 * command takes its place here on purpose: after DYN, below every other row, when it must not take over a word
 * that an older row (a folder's too) answers.
 */
const ORDER = `
  mark-done remind-me star mark-read mark-not-done trash mark-spam reply-all reply forward compose search
  create-event open-week back-to-mail open-board create-todo todo-from-mail attach-mail-to-todo
  attach-mail-to-event mark-todo-done move-todo-to-tomorrow move-todo-to-someday delete-todo today next-week
  previous-week toggle-weekends toggle-declined toggle-week-start delete-event edit-series delete-series
  toggle-calendar next-split previous-split new-split send-later discard-draft go-to-important go-to-other
  go-to-starred go-to-drafts go-to-sent go-to-done go-to-reminders go-to-spam go-to-trash go-to-all-mail
  select-conversation undo refresh switch-theme settings go-to-folder go-to-scheduled connect-calendar rsvp-yes
  rsvp-maybe rsvp-no toggle-rsvp-and-done move label mute unmute block-sender unblock-sender remove-reminder
  unsubscribe unsubscribe-and-mark-done get-me-to-zero toggle-unread-only select-all select-all-from-here
  expand-all expand-message copy-subject copy-recipients copy-message copy-conversation copy-to-new-draft
  open-attachment print compose-to-sender instant-intro send-and-mark-done toggle-send-and-done attach-files
  change-to replies-to-all change-cc change-bcc change-subject use-snippet create-snippet jump-to-date
  close-calendar theme-carbon theme-light notifications-important notifications-all notifications-off
  refresh-calendar keyboard-shortcuts sign-out leave-demo
  ${DYN}
  edit-event send rsvp-event-yes rsvp-event-maybe rsvp-event-no load-images always-load-images-sender
  always-load-images-domain save-attachment change-text save-event edit-todo mark-event-done todo-from-event
  save-todo`
  .trim()
  .split(/\s+/);
// each command once: one left out would never show in the palette
if (ORDER.length !== COMMANDS.length + 1 || !ORDER.includes(DYN) || COMMANDS.some((c) => !ORDER.includes(c.id))) {
  throw new Error('ORDER: each command once, and DYN.');
}

export function paletteItems(q0: string | undefined): Row[] {
  const ov = S.overlay,
    mode = ov?.kind === 'cmd' ? ov.mode : '';
  let q = (q0 || '').trim();
  if (mode) {
    return PICKERS[mode].items(q);
  }
  q = q.toLowerCase();
  const dyn: Row[] = [
    ...customSplits().map((sp) => ({
      t: `Remove Split Inbox: ${sp.name}`,
      a: ['delete split', sp.q],
      run: () => removeSplit(sp.id),
    })),
    ...snippets().map((sn) => ({
      t: `Delete Snippet: ${sn.name}`,
      a: ['remove snippet', 'template'],
      run: () => {
        LS.set(
          'snippets',
          snippets().filter((x) => x.id !== sn.id),
        );
        toast('snippet gone.');
      },
    })),
  ];
  dyn.push(...(S.folders || []).map((f) => ({ t: `Go to ${f.path}`, run: () => gotoFolder(f) }))); // nested: Work/Archive
  if (S.screen === 'board') {
    const used = labels().filter((l) => todos().some((t) => t.labels.includes(l.id)));
    dyn.push(
      ...used.map((l) => ({
        t: `Filter Board: ${l.id}`,
        a: ['label', 'only'],
        run: () => {
          S.boardFilter = l.id;
        },
      })),
    );
    if (boardFilter()) {
      dyn.push({
        t: 'Show All Todos',
        a: ['clear filter', 'label'],
        run: () => {
          S.boardFilter = null;
        },
      });
    }
  }
  const ok = ORDER.flatMap((id) => (id === DYN ? dyn : [COMMANDS.find((c) => c.id === id) as Command])).filter(
    (c) => !c.when || c.when(),
  );
  if (!q) {
    return ok;
  }
  return ok.filter((c) => `${c.t} ${(c.a || []).join(' ')}`.toLowerCase().includes(q));
}

/** run a command by its id with these inputs, as a plan step does: bad inputs throw before it runs */
export function runCommand(id: string, v: Values = {}): unknown {
  const c = COMMANDS.find((x) => x.id === id);
  if (!c) {
    throw new Error(`no command “${id}”.`);
  }
  const err = valuesError(c.inputs ?? schema({}), v);
  if (err) {
    throw new Error(err);
  }
  return change(() => c.run(v));
}

export function openPalette() {
  rememberCaret();
  openCmd();
  void ensureFolders();
}

// ---------- more commands ----------

/** the focused message's first file, else the conversation's first */
function firstFile(mode: 'open' | 'save') {
  const m = focusedMsg()?.attachments.length ? focusedMsg() : S.msgs.find((x) => (x.attachments || []).length);
  const a = m?.attachments[0];
  if (m && a) {
    void openFile(m.folder, m.uid, a.filename, 0, mode);
  }
}

function copy(text: string, what: string) {
  navigator.clipboard.writeText(text).then(
    () => toast(`${what} copied.`),
    () => toast('copy no work.'),
  );
}

export function expandAll() {
  const all = S.msgs.every((_, i) => S.expanded.has(i));
  S.expanded = all ? new Set([S.focus]) : new Set(S.msgs.map((_, i) => i));
  render();
}

export function selectAll(fromHere: boolean) {
  const v = visible();
  (fromHere ? v.slice(S.sel) : v).forEach((t) => {
    S.picked = plus(S.picked, t.id);
  });
  render();
  toast(`${S.picked.size} picked.`);
}

let foldersLoading: Promise<void> | null = null;

/** your own folders, asked for once at a time; a failed ask leaves them unknown, so the next need asks again */
export function ensureFolders(): Promise<void> {
  if (S.folders) {
    return Promise.resolve();
  }
  foldersLoading ||= (async () => {
    try {
      const f = (await B.folders()) ?? [];
      change(() => {
        S.folders = f;
        if (S.overlay?.kind === 'cmd') {
          renderLayer();
        }
      });
    } catch {
      // offline: S.folders stays null
    } finally {
      foldersLoading = null;
    }
  })();
  return foldersLoading;
}

export async function openFolderPick(mode: 'move' | 'copy') {
  if (!targets().length) {
    return;
  }
  openCmd(mode);
  await ensureFolders();
}

async function makeFolder(path: string, mode: 'move' | 'copy') {
  try {
    const f = await B.folderCreate(path);
    change(() => {
      S.folders = null;
    });
    await moveTo(f, mode);
  } catch (e) {
    toast(`folder no make: ${errText(e)}`);
  }
}

async function moveTo(f: Folder, mode: string | undefined, list = targets()) {
  if (!list.length) {
    return;
  }
  if (mode === 'copy') {
    try {
      await Promise.all(list.map((t) => B.act(t, 'copy', f.path)));
      toast(`label ${f.name}.`);
    } catch (e) {
      toast(`no work: ${(e as Error).message || e}`);
    }
    return;
  }
  if (list.every((t) => t.folder === f.path)) {
    return toast('already there.');
  }
  void act('move', list, true, f.path);
  toast([`moved to ${f.name}. `, 'Z', ' undo']);
}

/** a plan step's move or label: the folder by its name or path, once the folder list is known */
async function fileTo(list: Conv[], name: string, mode: 'move' | 'copy') {
  await ensureFolders();
  const f = S.folders?.find((x) => fold(name) === fold(x.name) || fold(name) === fold(x.path));
  if (!f) {
    throw new Error(mode === 'copy' ? `no label “${name}”.` : `no folder “${name}”.`);
  }
  return change(() => moveTo(f, mode, list));
}

/** the reminders with these keys dropped, so they show in the inbox again */
export function unRemind(keys: string[]) {
  setSnoozes(keys, null);
  toast('remind gone.');
  return load(S.view, true);
}

// Muted conversations and blocked senders are cleared out of the inbox whenever it loads.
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

export function autoClear<T extends Thread>(list: T[]): T[] {
  const bl = new Set(LS.get<string[]>('blocked', [])),
    mu = new Set(LS.get<string[]>('muted', []));
  if (!bl.size && !mu.size) {
    return list;
  }
  return list.filter((t) => {
    const b = bl.has((t.from.address || '').toLowerCase()),
      m = mu.has(keyOf(t));
    if (b || m) {
      B.act(t, b ? 'trash' : 'done').catch(() => {});
    }
    return !b && !m;
  });
}

function composeNew(p: Partial<Pick<Composer, 'to' | 'cc' | 'bcc' | 'subject' | 'text'>>) {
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

/** the open conversation's newest List-Unsubscribe */
const lastUnsub = () => [...S.msgs].reverse().find((x) => x.unsub)?.unsub;
const MAILTO = /^(?:mailto:)?([^?]+)(?:\?(.*))?$/i;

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

// Snippets: saved bits of text; {first_name} becomes the first person's first name.
/** a saved bit of text */
interface Snippet {
  id: string;
  name: string;
  text: string;
  subject?: string;
}

const snippets = () => LS.get<Snippet[]>('snippets', []);

const textBox = () => edOf(root.querySelector('[data-c="text"]') || layer.querySelector('[data-c="text"]'));

function rememberCaret() {
  const at = textBox()?.caret();
  if (S.composer && at !== undefined) {
    S.composer.caret = at;
  }
}

export function snippetPick() {
  rememberCaret();
  openCmd('snippet');
}

function saveSnippet(name: string) {
  const c = S.composer;
  if (!c) {
    return;
  }
  const sig = sigBlock().trim();
  let text = c.text;
  if (sig && text.includes(sig)) {
    text = text.slice(0, text.lastIndexOf(sig));
  }
  LS.set('snippets', [
    ...snippets().filter((x) => x.name !== name),
    { id: `sn${Date.now()}`, name, text: text.trim(), subject: c.mode === 'new' ? c.subject : '' },
  ]);
  toast([`snippet “${name}” saved. `, ';', ' use.']);
}

function useSnippet(sn: Snippet) {
  if (!S.composer) {
    if (S.screen === 'thread' && S.msgs.length) {
      startCompose('reply');
    } else {
      startCompose('new');
    }
  }
  const c = S.composer;
  if (!c) {
    return;
  }
  const body = sn.text.replace(/\{first_?name\}/gi, firstOf(toPeople(c.to)[0]));
  const at = Math.min(c.caret ?? 0, c.text.length);
  c.text = c.text.slice(0, at) + body + c.text.slice(at);
  if (!c.subject && sn.subject) {
    c.subject = sn.subject;
  }
  render();
  scheduleDraftSave();
  onSettled(() => {
    const ed = textBox();
    if (ed) {
      ed.focus(at + body.length); // the box has the text: editor() pushes it in while drawing
      change(() => {
        c.caret = at + body.length;
      });
    }
  });
}

// the smoke test runs commands by id with these (tests/ui/smoke.ts)
if (!DESKTOP) {
  Object.assign(window, {
    __run: runCommand,
    __S: S,
    __B: B,
    __commands: () =>
      COMMANDS.map((c) => ({
        id: c.id,
        t: c.t,
        err: c.inputs ? schemaError(c.inputs) : null,
        inputs: !!c.inputs,
        creates: !!c.creates,
        marked: !!c.marked,
        target: (c.inputs?.properties.target as { ref?: string } | undefined)?.ref ?? null,
      })),
  });
}
