// ---------- commands ----------

import { onSettled, snapshot } from 'solid-js';
import type { Action, Answer, Folder, Repeat, ShowAs, Thread } from '../api.ts';
import { edOf } from '../editor.ts';
import { errText } from '../errors.ts';
import {
  bool,
  type Input,
  oneOf,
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
  type Values,
  valuesError,
} from '../inputs.ts';
import { everyText, type Series } from '../repeat.ts';
import { addLabel, dayKey, keepTicks, mailRef, normLabel, type Todo } from '../todos.ts';
import { parseWhen } from '../when.ts';
import { act, openSearch, pick, switchSplit, targets, toggle, undo } from './actions.ts';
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
  filesLoading,
  focusComposer,
  forget,
  keepForLater,
  meAddr,
  openWhen,
  remind,
  scheduleDraftSave,
  sendComposer,
  sendLater,
  startCompose,
  whenOptions,
} from './compose.ts';
import {
  addrList,
  B,
  type CalItem,
  type Composer,
  type Conv,
  change,
  DAY,
  DESKTOP,
  dayStart,
  type EventForm,
  firstOf,
  fold,
  fullDate,
  keyOf,
  LS,
  layer,
  listDate,
  M,
  type Mail1,
  now,
  openFile,
  plus,
  root,
  S,
  setBackend,
  setTheme,
  splitList,
  toast,
  VIEWS,
} from './core.ts';
import { addSplit, current, customSplits, load, removeSplit, snoozes, visible } from './data.ts';
import { ACTIONS } from './events.ts';
import { openCmd, openMenu, render, renderLayer } from './render.tsx';
import { openSettings, SET, setSetting, sigBlock } from './settings.tsx';
import { closeThread, lastRealIndex, toggleMsg } from './thread.ts';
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
  openForm,
  openTodo,
  saveTodo,
  shown,
  todoFormOf,
  todos,
  toggleEvDone,
  toggleTodo,
} from './todo.ts';
import { addDays, isAllDay } from './week.tsx';

export const MOD = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';
const inList = () => S.screen === 'list' && !!current();
const anyThread = () => (S.screen === 'thread' && !!S.open) || inList();
// a todo on screen: on the week shown, and through the filter
const onTodo = () =>
  S.screen === 'board' && todos().some((t) => t.id === S.todoSel && boardCols().includes(t.day) && shown(t));
const hasFiles = () => S.screen === 'thread' && S.msgs.some((m) => (m.attachments || []).length);

/** a plan step's mail, by id: the open one, then the loaded list. Never the selection. */
function mailOf(id: unknown): Conv {
  const t = S.open?.id === id ? S.open : S.threads.find((x) => x.id === id);
  if (!t) {
    throw new Error('no such mail here.');
  }
  return t;
}

/** what a mail command acts on: the mail a plan step names, or (from keys and the palette) the selection */
const mails = (v?: Values): Conv[] => (v ? [mailOf(v.target)] : targets());

/** a plan step's message in the open conversation, by id: its index in S.msgs */
function msgOf(id: unknown): number {
  const i = S.screen === 'thread' ? S.msgs.findIndex((m) => m.id === id && !m.draft) : -1;
  if (i < 0) {
    throw new Error('no such message here.');
  }
  return i;
}

/** a time input that is still to come */
function future(x: unknown): number {
  const at = toTime(x as string);
  if (at <= now()) {
    throw new Error('time gone. pick later.');
  }
  return at;
}

/** a list input as the composer writes it */
const addrs = (x: unknown) => ((x as string[] | undefined) ?? []).join(', ');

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
function replyWith(mode: 'reply' | 'replyall' | 'forward', v: Values) {
  if (S.screen !== 'thread' || !S.open) {
    throw new Error('no mail open.');
  }
  const i = v.target === undefined ? -1 : msgOf(v.target),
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
  const text = v.text as string | undefined;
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
const onMail = (more: Record<string, Input> = {}) =>
  schema({ target: ref('mail', 'the conversation'), ...more }, ['target', ...Object.keys(more)]);

/** unsubscribe and intro read the open conversation's messages: a plan step must name that one */
const OPEN = schema({ target: ref('mail', 'the open conversation') }, ['target']);
function needOpen(v?: Values) {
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
const boxOf = (name: unknown) => BOXES.find(([l]) => fold(l) === fold(name))?.[1];

/** the three answers to an invitation: the palette's word, and other words it's found by */
const ANSWERS: [Answer, string, string[]][] = [
  ['yes', 'Yes', ['accept', 'going']],
  ['maybe', 'Maybe', ['tentative']],
  ['no', 'No', ['decline', 'not going']],
];

/** a plan step's event, by id: on the loaded days, or kept here. Never the selection. */
function eventOf(id: unknown): CalItem {
  const x = findEvent(String(id));
  if (!x) {
    throw new Error('no such event here.');
  }
  return x;
}

/** an event step that sends invites or cancellations: the event has guests, or guests are given */
function guestsMarked(v: Values): boolean {
  const x = typeof v.target === 'string' ? findEvent(v.target) : null;
  return !!(x?.isMeeting || x?.guests?.length || (v.guests as string[] | undefined)?.length);
}

/** a plan step's show as, if given: one this account offers */
function showAsOf(v: Values): ShowAs | undefined {
  const x = v.showAs as ShowAs | undefined;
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
function eventChanges(v: Values): Partial<EventForm> {
  const { title, where, notes, guests } = v as { title?: string; where?: string; notes?: string; guests?: string[] },
    showAs = showAsOf(v);
  if (title !== undefined && !title.trim()) {
    throw new Error('event need name.'); // saving would only toast it
  }
  return {
    ...(title !== undefined && { title }),
    ...(where !== undefined && { where }),
    ...(showAs && { showAs }),
    ...(notes !== undefined && { notes, notesTouched: true }),
    ...(guests && { guests: addrs(guests), guestsTouched: true }),
  };
}

/** a plan step's date of a series of yours: Edit Series and Delete Series act on the whole series */
function seriesDate(id: unknown): CalItem {
  const x = eventOf(id);
  if (!x.series) {
    throw new Error('not a series.');
  }
  if (theirs(x)) {
    throw new Error('not your event. rsvp instead.');
  }
  return x;
}

/** a plan step's repeat as a series' rule; a series is made only in the linked calendar */
function ruleOf(v: Values): Repeat | undefined {
  if (v.repeat === undefined) {
    return undefined;
  }
  if (S.cal.status?.connected !== true) {
    throw new Error('repeat need calendar linked.');
  }
  return repeatOf(v.repeat as Values);
}

/** the rule from its first date as the form's when, every …: saving the form then makes or changes the series */
function everyWhen(repeat: Repeat, first: Omit<Series, 'repeat'>): string {
  const when = everyText({ ...first, repeat });
  if (when === null) {
    throw new Error('series of long events no go.');
  }
  // what saving would only toast, thrown: say an until before the first date
  const no = seriesRefusal({ title: '', guests: '', where: '', notes: '', when });
  if (no) {
    throw new Error(no);
  }
  return when;
}

/** a plan step's todo, by id: one kept here. Never the selection. */
function todoOf(id: unknown): Todo {
  const t = todos().find((x) => x.id === id);
  if (!t) {
    throw new Error('no such todo here.');
  }
  return t;
}

/** what a todo command acts on: the todo a plan step names, or (from keys and the palette) the selected one */
const todoId = (v?: Values) => (v ? todoOf(v.target).id : (S.todoSel as string));

/** a plan step's label names as todos wear them; new ones join the labels kept. It writes: call it after every check. */
function labelIds(names: string[]): string[] {
  const bad = names.find((n) => !normLabel(n));
  if (bad !== undefined) {
    throw new Error(`label? “${bad}”.`);
  }
  LS.set('todo:labels', names.reduce(addLabel, labels()));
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
  k?: string[];
  a?: (string | undefined)[];
  lbl?: string;
  when?: () => boolean;
  run: () => unknown;
}

/**
 * one of dude's actions, by a stable id. `run()` is the palette's path: it gathers what it needs as
 * before. `run(v)` runs it directly with these inputs (runCommand). An input named `target` with a
 * `ref` names the existing thing it acts on.
 * Phase 3 offers an LLM: `!never && (creates || when?.() !== false || a target shown in the view)`.
 */
export interface Command extends Row {
  id: string;
  inputs?: Schema;
  /** makes something new, so it is offered in any view */
  creates?: true;
  /** never offered to an LLM: it moves the view, reaches past it, is a setting or a picker. Takes no inputs. */
  never?: true;
  /** outward or destructive; a function decides it from the inputs */
  marked?: true | ((v: Values) => boolean);
  /** new to the palette: it lists this after every other row, folders too, so a typed word + Enter runs what it ran before */
  late?: true;
  run: (v?: Values) => unknown;
}

export const COMMANDS: Command[] = [
  {
    id: 'mark-done',
    t: 'Mark Done',
    k: ['E'],
    a: ['archive'],
    when: anyThread,
    inputs: onMail(),
    run: (v) => {
      const list = mails(v);
      // a plan step in the Done view: it is done already, and act would flip it back
      return v && S.view === 'done' ? undefined : act('done', list);
    },
  },
  {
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
  },
  {
    id: 'star',
    t: 'Star or Unstar',
    k: ['S'],
    a: ['flag'],
    when: anyThread,
    inputs: onMail({ starred: bool('true to star, false to unstar') }),
    run: (v) => (v ? act(v.starred ? 'star' : 'unstar', mails(v)) : toggle('star')),
  },
  {
    id: 'mark-read',
    t: 'Mark Read or Unread',
    k: ['U'],
    when: anyThread,
    inputs: onMail({ read: bool('true for read, false for unread') }),
    run: (v) => (v ? act(v.read ? 'read' : 'unread', mails(v)) : toggle('read')),
  },
  {
    id: 'mark-not-done',
    t: 'Mark not Done',
    k: ['Shift', 'E'],
    a: ['move to inbox', 'unarchive'],
    when: anyThread,
    inputs: onMail(),
    run: (v) => act('undone', mails(v)),
  },
  {
    id: 'trash',
    marked: true,
    t: 'Trash',
    k: ['#'],
    a: ['delete'],
    when: anyThread,
    inputs: onMail(),
    run: (v) => act('trash', mails(v)),
  },
  {
    id: 'mark-spam',
    marked: true,
    t: 'Mark as Spam',
    k: ['!'],
    a: ['junk'],
    when: anyThread,
    inputs: onMail(),
    run: (v) => act('spam', mails(v)),
  },
  {
    id: 'reply-all',
    t: 'Reply All',
    k: ['Enter'],
    when: () => S.screen === 'thread',
    inputs: REPLY,
    run: (v) => (v ? replyWith('replyall', v) : startCompose('replyall')),
  },
  {
    id: 'reply',
    t: 'Reply',
    k: ['R'],
    when: () => S.screen === 'thread',
    inputs: REPLY,
    run: (v) => (v ? replyWith('reply', v) : startCompose('reply')),
  },
  {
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
  },
  {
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
      return composeNew({
        to: addrs(v.to),
        cc: addrs(v.cc),
        bcc: addrs(v.bcc),
        subject: v.subject as string | undefined,
        text: v.text as string | undefined,
      });
    },
  },
  { id: 'search', never: true, t: 'Search', k: ['/'], a: ['find'], run: () => openSearch() },
  {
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
        title: v.title as string,
        guests: addrs(v.guests),
        when: rule ? everyWhen(rule, s) : '', // every …: saveEvent makes the series, with the form's toasts and refusals
        where: (v.where as string | undefined) ?? '',
        notes: (v.notes as string | undefined) ?? '',
        ...s,
        showAs,
      };
      return saveEvent();
    },
  },
  {
    id: 'open-week',
    never: true,
    t: 'Open Week',
    k: ['2'],
    a: ['calendar', 'see my week', 'week view', 'open calendar'],
    when: () => S.screen !== 'calendar',
    run: () => goCal(),
  },
  {
    id: 'back-to-mail',
    never: true,
    t: 'Back to Mail',
    k: ['1'],
    a: ['inbox', 'mail', 'close calendar'],
    when: () => S.screen === 'calendar' || S.screen === 'board',
    run: () => goMail(),
  },
  {
    id: 'open-board',
    never: true,
    t: 'Open Board',
    k: ['3'],
    a: ['todo', 'tasks', 'kanban'],
    when: () => S.screen !== 'board',
    run: goBoard,
  },
  {
    id: 'create-todo',
    creates: true,
    t: 'New Todo',
    k: ['D'],
    a: ['add todo', 'task'],
    when: () => !anyThread(),
    inputs: schema({ ...TD, mail: ref('mail', 'a conversation to keep on the todo') }, ['title']),
    run: (v) => {
      if (!v) {
        return ACTIONS['new-todo']();
      }
      const day = v.day ? todoDay(v.day as string) : dayKey(now()),
        refs = v.mail === undefined ? [] : [mailRef(snapshot(mailOf(v.mail)))],
        ids = labelIds((v.labels as string[] | undefined) ?? []); // the last check: it keeps new labels
      newTodo(day, {
        title: v.title as string,
        mails: refs,
        tasks: keepTicks([], (v.tasks as string[] | undefined) ?? []),
        notes: (v.notes as string | undefined) ?? '',
        labels: ids,
        orig: day, // kept while "when" reads it ("dec 20" is any year's); a day gone by reads "today"
      });
      return saveTodo();
    },
  },
  {
    id: 'todo-from-mail',
    never: true,
    t: 'Make Todo from Mail',
    k: ['D'],
    a: ['new todo', 'add todo', 'task'],
    when: anyThread,
    run: () => ACTIONS.todo(),
  },
  {
    id: 'attach-mail-to-todo',
    never: true,
    t: 'Attach Mail to Todo',
    k: ['Ctrl', 'Shift', 'M'],
    when: () => !!S.todoForm,
    run: () => openCmd('attach'),
  },
  {
    id: 'attach-mail-to-event',
    never: true,
    t: 'Attach Mail to Event',
    k: ['Ctrl', 'Shift', 'M'],
    when: () => takesMail(S.eventForm) && !S.todoForm,
    run: () => openCmd('attach'),
  },
  {
    id: 'mark-todo-done',
    t: 'Mark Todo Done',
    k: ['E'],
    when: onTodo,
    inputs: schema({ ...ON_TODO, done: DONE }, ['target', 'done']),
    run: (v) => {
      if (!v) {
        return toggleTodo(S.todoSel as string);
      }
      const t = todoOf(v.target);
      return t.done === v.done ? undefined : toggleTodo(t.id);
    },
  },
  {
    id: 'move-todo-to-tomorrow',
    t: 'Move Todo to Tomorrow',
    when: onTodo,
    inputs: schema(ON_TODO, ['target']),
    run: (v) => moveTodo(todoId(v), dayKey(addDays(dayStart(now()), 1))),
  },
  {
    id: 'move-todo-to-someday',
    t: 'Move Todo to Someday',
    when: onTodo,
    inputs: schema(ON_TODO, ['target']),
    run: (v) => moveTodo(todoId(v), null),
  },
  {
    id: 'delete-todo',
    marked: true,
    t: 'Delete Todo',
    k: ['#'],
    when: onTodo,
    inputs: schema(ON_TODO, ['target']),
    run: (v) => deleteTodo(todoId(v)),
  },
  {
    id: 'today',
    never: true,
    t: 'Today',
    k: ['T'],
    a: ['calendar today'],
    when: () => S.screen === 'calendar',
    run: () => calToday(),
  },
  {
    id: 'next-week',
    never: true,
    t: 'Next Week',
    k: ['='],
    when: () => S.screen === 'calendar',
    run: () => weekMove(1),
  },
  {
    id: 'previous-week',
    never: true,
    t: 'Previous Week',
    k: ['-'],
    when: () => S.screen === 'calendar',
    run: () => weekMove(-1),
  },
  {
    id: 'toggle-weekends',
    never: true,
    get t() {
      return LS.get('cal:weekends', true) ? 'Hide Weekends' : 'Show Weekends';
    },
    k: [],
    a: ['weekends', 'calendar'],
    run: () => setCalOpt('weekends', !LS.get('cal:weekends', true)),
  },
  {
    id: 'toggle-declined',
    never: true,
    get t() {
      return LS.get('cal:declined', false) ? 'Hide Declined Events' : 'Show Declined Events';
    },
    k: [],
    a: ['declined', 'calendar'],
    run: () => setCalOpt('declined', !LS.get('cal:declined', false)),
  },
  {
    id: 'toggle-week-start',
    never: true,
    get t() {
      return LS.get('cal:monday', false) ? 'Start Week on Sunday' : 'Start Week on Monday';
    },
    k: [],
    a: ['week start', 'calendar'],
    run: () => setCalOpt('monday', !LS.get('cal:monday', false)),
  },
  {
    id: 'delete-event',
    marked: true,
    t: 'Delete Event',
    k: [],
    a: ['remove event', 'cancel event'],
    when: () => !!(S.eventForm?.id && !S.eventForm.readOnly),
    inputs: schema({ target: ref('event', 'the event') }, ['target']),
    run: (v) => {
      if (v) {
        const x = eventOf(v.target);
        if (theirs(x)) {
          throw new Error('not your event. rsvp instead.');
        }
        S.eventForm = formFor(x);
      }
      return deleteEvent();
    },
  },
  {
    id: 'edit-series',
    marked: guestsMarked,
    t: 'Edit Series',
    k: [],
    a: ['change series', 'repeat', 'recurring'],
    when: () => !!(S.eventForm?.series && !S.eventForm.whole && !S.eventForm.readOnly && B.calSeries),
    inputs: schema({ target: ref('event', 'any date of the series'), ...EV, repeat: REPEAT }, ['target']),
    run: (v) => {
      if (!v) {
        return openSeries();
      }
      const x = seriesDate(v.target);
      if (!v.repeat && ['start', 'end', 'allDay'].some((k) => v[k] !== undefined)) {
        throw new Error('series time change needs repeat too.');
      }
      const rule = ruleOf(v),
        changes = eventChanges(v);
      void openEvent(String(x.id));
      return openSeries().then(() =>
        change(() => {
          const f = S.eventForm;
          if (!f?.whole || f.id !== String(x.id)) {
            throw new Error('series no load.');
          }
          // from the series' own first date: given only a start, it keeps its length
          const first = { start: f.start as number, end: f.end as number, allDay: !!f.allDay },
            g = { ...f, ...changes, when: rule ? everyWhen(rule, spanOf(v, first)) : f.when };
          // what saving would only toast, thrown: a series the server has untitled, a kept room on a series with no end
          if (!g.title.trim()) {
            throw new Error('event need name.');
          }
          if (noEnd(rule) && g.room && whenChanged(g)) {
            throw new Error('room no book a series with no end. give until or times.');
          }
          S.eventForm = g;
          return saveEvent();
        }),
      );
    },
  },
  {
    id: 'delete-series',
    marked: true,
    t: 'Delete Series',
    k: [],
    a: ['remove series', 'cancel series', 'recurring'],
    when: () => !!(S.eventForm?.series && !S.eventForm.readOnly && B.calDeleteSeries),
    inputs: schema({ target: ref('event', 'any date of the series') }, ['target']),
    run: (v) => {
      if (v) {
        void openEvent(String(seriesDate(v.target).id));
      }
      return deleteEventSeries();
    },
  },
  // its key is a hint: Enter is the board's own (todo.ts)
  {
    id: 'edit-event',
    late: true,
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
      const x = eventOf(v.target);
      if (theirs(x)) {
        throw new Error('not your event. rsvp instead.');
      }
      S.eventForm = {
        ...formFor(x),
        ...eventChanges(v),
        ...spanOf(v, { start: x.start, end: x.end, allDay: !!x.allDay }),
      };
      return saveEvent();
    },
  },
  {
    id: 'toggle-calendar',
    never: true,
    t: 'Show or Hide Calendar',
    k: ['0'],
    a: ['calendar', 'agenda', 'open day', 'day view'],
    run: () => {
      S.pane = S.pane === 'calendar' ? 'contact' : 'calendar';
      LS.cache('pane', S.pane);
      render();
    },
  },
  {
    id: 'next-split',
    never: true,
    t: 'Next Split Inbox',
    k: ['Tab'],
    when: () => S.view === 'inbox',
    run: () => switchSplit(),
  },
  {
    id: 'previous-split',
    never: true,
    t: 'Previous Split Inbox',
    k: ['Shift', 'Tab'],
    when: () => S.view === 'inbox',
    run: () => switchSplit(-1),
  },
  {
    id: 'new-split',
    never: true,
    t: 'New Split Inbox',
    k: [],
    a: ['add split', 'create split', 'filter'],
    run: () => {
      openCmd('split');
    },
  },
  {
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
  },
  // its key is a hint: Mod+Enter is the composer's own (events.ts)
  {
    id: 'send',
    late: true,
    marked: true,
    t: 'Send',
    k: [MOD, 'Enter'],
    a: ['send now'],
    when: () => !!S.composer,
    run: (v) => {
      if (v) {
        needWho();
      }
      return sendComposer();
    },
  },
  {
    id: 'discard-draft',
    marked: true,
    t: 'Discard Draft',
    k: [MOD, 'Shift', 'D'],
    when: () => !!S.composer,
    run: (v) => {
      if (v) {
        needComposer();
      }
      return ACTIONS.discard();
    },
  },
  {
    id: 'go-to-important',
    never: true,
    t: 'Go to Important',
    k: ['G', 'I'],
    a: ['inbox'],
    run: goto('inbox', 'important'),
  },
  { id: 'go-to-other', never: true, t: 'Go to Other', k: ['G', 'O'], run: goto('inbox', 'other') },
  { id: 'go-to-starred', never: true, t: 'Go to Starred', k: ['G', 'S'], run: goto('starred') },
  { id: 'go-to-drafts', never: true, t: 'Go to Drafts', k: ['G', 'D'], run: goto('drafts') },
  { id: 'go-to-sent', never: true, t: 'Go to Sent', k: ['G', 'T'], run: goto('sent') },
  { id: 'go-to-done', never: true, t: 'Go to Done', k: ['G', 'E'], a: ['archive'], run: goto('done') },
  { id: 'go-to-reminders', never: true, t: 'Go to Reminders', k: ['G', 'H'], a: ['snoozed'], run: goto('reminders') },
  { id: 'go-to-spam', never: true, t: 'Go to Spam', k: ['G', '!'], a: ['junk'], run: goto('spam') },
  { id: 'go-to-trash', never: true, t: 'Go to Trash', k: ['G', '#'], a: ['deleted'], run: goto('trash') },
  { id: 'go-to-all-mail', never: true, t: 'Go to All Mail', k: ['G', 'A'], run: goto('all') },
  { id: 'select-conversation', never: true, t: 'Select Conversation', k: ['X'], when: inList, run: () => pick() },
  { id: 'undo', never: true, t: 'Undo', k: ['Z'], run: () => undo() },
  { id: 'refresh', never: true, t: 'Refresh', k: [], a: ['sync', 'reload'], run: () => load(S.view, true) },
  {
    id: 'switch-theme',
    never: true,
    t: 'Switch Theme',
    k: [],
    a: ['dark', 'light', 'carbon', 'appearance'],
    run: () => setTheme(!document.documentElement.classList.contains('carbon')),
  },
  {
    id: 'settings',
    never: true,
    t: 'Settings',
    k: [MOD, ','],
    a: ['preferences', 'signature', 'signatures', 'undo send', 'theme'],
    run: () => openSettings(),
  },
  {
    id: 'go-to-folder',
    never: true,
    t: 'Go to Folder…',
    k: ['←'],
    a: ['folders', 'labels', 'menu'],
    run: () => openMenu(),
  },
  { id: 'go-to-scheduled', never: true, t: 'Go to Scheduled', k: [], a: ['send later'], run: goto('scheduled') },
  {
    id: 'connect-calendar',
    never: true,
    t: 'Connect Calendar',
    k: [],
    a: ['calendar sync', 'link calendar', 'outlook calendar', 'exchange'],
    when: () => !!B.calConnect && !S.cal.status?.connected,
    run: () => connectCalendar(),
  },
  ...ANSWERS.map(([x, w, al]) => ({
    id: `rsvp-${x}`,
    marked: true as const,
    get t() {
      return `RSVP: ${w}${SET().rsvpAndDone ? ' and Mark Done' : ''}`;
    },
    k: [],
    a: ['invite', ...al],
    when: () => invIdx() >= 0 && !!B.rsvp,
    inputs: schema({ target: ref('message', 'the invitation mail in the open conversation') }, ['target']),
    run: (v?: Values) => {
      if (!v) {
        return answerInvite(invIdx(), x);
      }
      const i = msgOf(v.target),
        inv = S.msgs[i]?.invite;
      if (!inv) {
        throw new Error('no invite in that mail.');
      }
      if (inv.cancelled) {
        throw new Error('event cancelled. nothing to answer.'); // answerInvite's toast, as a refusal
      }
      return answerInvite(i, x);
    },
  })),
  {
    id: 'toggle-rsvp-and-done',
    never: true,
    get t() {
      return `RSVP + Mark Done: ${SET().rsvpAndDone ? 'turn off' : 'turn on'}`;
    },
    k: [],
    a: ['settings', 'invite'],
    run: () => {
      setSetting('rsvpAndDone', !SET().rsvpAndDone);
      toast(SET().rsvpAndDone ? 'rsvp then done.' : 'rsvp only.');
    },
  },
  // the keys are hints: Y, M and N are the event form's own (events.ts)
  ...ANSWERS.map(([x, w, al]) => ({
    id: `rsvp-event-${x}`,
    late: true as const,
    marked: true as const,
    t: `RSVP Event: ${w}`,
    k: [w.charAt(0)],
    a: ['invite', ...al],
    when: () => !!S.eventForm?.readOnly && !!B.rsvp,
    inputs: schema({ target: ref('event', 'an event you are invited to') }, ['target']),
    run: (v?: Values) => {
      if (v) {
        const e = eventOf(v.target);
        if (!theirs(e)) {
          throw new Error('own event. no rsvp.');
        }
        void openEvent(String(e.id)); // its form is set before it waits
      }
      return answerEvent(x);
    },
  })),
  {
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
        return fileTo(list, v.folder as string, 'move');
      }
      return a === 'done' && S.view === 'done' ? undefined : act(a, list); // as Mark Done
    },
  },
  {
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
      return fileTo(mails(v), v.label as string, 'copy');
    },
  },
  {
    id: 'mute',
    never: true,
    t: 'Mute',
    k: [],
    a: ['ignore conversation', 'silence'],
    when: () => anyThread() && !isMuted(),
    run: () => mute(true),
  },
  { id: 'unmute', never: true, t: 'Unmute', k: [], when: () => anyThread() && isMuted(), run: () => mute(false) },
  {
    id: 'block-sender',
    never: true,
    marked: true,
    get t() {
      const t = targets()[0];
      return `Block Sender: ${t?.from.address || ''}`;
    },
    k: [],
    a: ['block', 'spam sender'],
    when: () => anyThread() && !isBlocked(),
    run: () => block(true),
  },
  {
    id: 'unblock-sender',
    never: true,
    get t() {
      const t = targets()[0];
      return `Unblock Sender: ${t?.from.address || ''}`;
    },
    k: [],
    when: () => anyThread() && isBlocked(),
    run: () => block(false),
  },
  {
    id: 'remove-reminder',
    t: 'Remove Reminder',
    k: [],
    a: ['unsnooze', 'snooze'],
    when: () => anyThread() && targets().some((t) => snoozes()[keyOf(t)] > now()),
    inputs: onMail(),
    run: (v) => unRemind(mails(v)),
  },
  {
    id: 'unsubscribe',
    marked: true,
    t: 'Unsubscribe',
    k: [],
    a: ['newsletter', 'mailing list'],
    when: () => S.screen === 'thread' && S.msgs.some((m) => m.unsub),
    inputs: OPEN,
    run: (v) => {
      if (v) {
        needUnsub(v);
      }
      return unsubscribe(false);
    },
  },
  {
    id: 'unsubscribe-and-mark-done',
    marked: true,
    t: 'Unsubscribe and Mark Done',
    k: [],
    a: ['newsletter', 'mailing list'],
    when: () => S.screen === 'thread' && S.msgs.some((m) => m.unsub),
    inputs: OPEN,
    run: (v) => {
      if (v) {
        needUnsub(v); // before it is marked done
      }
      return unsubscribe(true);
    },
  },
  {
    id: 'get-me-to-zero',
    never: true,
    t: 'Get Me To Zero',
    k: [],
    a: ['bulk mark done', 'bulk archive', 'inbox zero', 'clean up my inbox'],
    when: () => S.screen === 'list' && visible().length > 0,
    run: () => {
      openCmd('zero');
    },
  },
  {
    id: 'toggle-unread-only',
    never: true,
    get t() {
      return S.unreadOnly ? 'Show All Conversations' : 'Filter Unread Conversations';
    },
    k: [],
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
    never: true,
    t: 'Select All',
    k: [MOD, 'A'],
    when: () => S.screen === 'list' && visible().length > 0,
    run: () => selectAll(false),
  },
  {
    id: 'select-all-from-here',
    never: true,
    t: 'Select All From Here',
    k: [MOD, 'Shift', 'A'],
    when: () => S.screen === 'list' && visible().length > 0,
    run: () => selectAll(true),
  },
  {
    id: 'expand-all',
    never: true,
    t: 'Expand / Collapse All Messages',
    k: ['Shift', 'O'],
    when: () => S.screen === 'thread',
    run: () => expandAll(),
  },
  {
    id: 'expand-message',
    never: true,
    t: 'Expand / Collapse Message',
    k: ['O'],
    when: () => S.screen === 'thread',
    run: () => toggleMsg(),
  },
  {
    id: 'copy-subject',
    never: true,
    t: 'Copy Subject',
    k: [],
    when: anyThread,
    run: () => copy(targets()[0]?.subject || '', 'subject'),
  },
  {
    id: 'copy-recipients',
    never: true,
    t: 'Copy Recipients',
    k: [],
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
    never: true,
    t: 'Copy Message Contents',
    k: [],
    when: () => S.screen === 'thread' && !!focusedMsg(),
    run: () => copy(focusedMsg()?.text || '', 'message'),
  },
  {
    id: 'copy-conversation',
    never: true,
    t: 'Copy Conversation Contents',
    k: [],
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
    never: true,
    t: 'Copy Message to New Draft',
    k: [],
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
    never: true,
    t: 'Open Attachment',
    k: [],
    a: ['open file', 'download'],
    when: hasFiles,
    run: () => firstFile('open'),
  },
  {
    id: 'print',
    never: true,
    t: 'Print',
    k: [],
    a: ['save as pdf', 'print to pdf', 'export to pdf'],
    when: () => S.screen === 'thread',
    run: () => setTimeout(() => window.print(), 50),
  },
  {
    id: 'save-attachment',
    late: true,
    never: true,
    t: 'Save Attachment',
    k: [],
    a: ['download', 'save file'],
    when: hasFiles,
    run: () => firstFile('save'),
  },
  {
    id: 'compose-to-sender',
    never: true,
    get t() {
      const t = targets()[0];
      return `Compose to ${t?.from.address || ''}`;
    },
    k: [],
    a: ['email sender', 'write to'],
    when: () => anyThread() && !!targets()[0]?.from.address,
    run: () => composeNew({ to: addrList([(targets()[0] as Conv).from]) }), // shown only with a conversation
  },
  {
    id: 'instant-intro',
    t: 'Instant Intro',
    k: [],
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
  },
  {
    id: 'send-and-mark-done',
    marked: true,
    t: 'Send & Mark Done',
    k: [],
    a: ['send and archive'],
    when: () => !!S.composer && S.screen === 'thread',
    run: (v) => {
      if (v) {
        needWho();
      }
      return sendComposer(true);
    },
  },
  {
    id: 'toggle-send-and-done',
    never: true,
    get t() {
      return `Send + Mark Done always: ${SET().sendAndDone ? 'turn off' : 'turn on'}`;
    },
    k: [],
    a: ['settings', 'send and done'],
    run: () => {
      setSetting('sendAndDone', !SET().sendAndDone);
      toast(SET().sendAndDone ? 'send then done.' : 'send only.');
    },
  },
  {
    id: 'attach-files',
    never: true,
    t: 'Attach',
    k: [MOD, 'Shift', 'A'],
    a: ['add attachment', 'file'],
    when: () => !!S.composer,
    run: () => attachFiles(),
  },
  {
    id: 'change-to',
    t: 'Change To',
    k: [],
    a: ['edit recipients'],
    when: () => !!S.composer,
    inputs: schema({ to: ADDRS }, ['to']),
    run: (v) => (v ? setField('to', addrs(v.to)) : focusComposer('to')),
  },
  {
    id: 'replies-to-all',
    t: 'Replies To All',
    k: [MOD, 'Shift', 'E'],
    when: () => !!S.composer,
    inputs: schema({ on: bool('true: replies go to everyone on the mail') }, ['on']),
    run: (v) => {
      if (!v) {
        return ACTIONS.rta();
      }
      const c = needComposer();
      if (v.on && !c.rta && c.bcc?.trim()) {
        throw new Error('rta no go with bcc. empty bcc first.');
      }
      return !!c.rta === v.on ? undefined : ACTIONS.rta();
    },
  },
  {
    id: 'change-cc',
    t: 'Change CC',
    k: [MOD, 'Shift', 'C'],
    a: ['add cc'],
    when: () => !!S.composer,
    inputs: schema({ cc: ADDRS }, ['cc']),
    run: (v) => (v ? setField('cc', addrs(v.cc)) : ACTIONS.showcc()),
  },
  {
    id: 'change-bcc',
    t: 'Change BCC',
    k: [MOD, 'Shift', 'B'],
    a: ['add bcc'],
    when: () => !!S.composer,
    inputs: schema({ bcc: ADDRS }, ['bcc']),
    run: (v) => {
      if (!v) {
        return ACTIONS.showbcc();
      }
      const bcc = addrs(v.bcc);
      if (bcc && needComposer().rta) {
        throw new Error('bcc no go with rta. rta off first.');
      }
      return setField('bcc', bcc);
    },
  },
  {
    id: 'change-subject',
    t: 'Change Subject',
    k: [],
    a: ['edit subject'],
    when: () => !!S.composer,
    inputs: schema({ subject: str('the new subject') }, ['subject']),
    run: (v) => (v ? setField('subject', v.subject as string) : focusComposer('subject')),
  },
  {
    id: 'change-text',
    late: true,
    t: 'Change Text',
    k: [],
    a: ['edit text', 'body'],
    when: () => !!S.composer,
    inputs: schema({ text: str('the whole new text of the mail being written') }, ['text']),
    run: (v) => (v ? setField('text', v.text as string) : focusComposer('text')),
  },
  {
    id: 'use-snippet',
    never: true,
    t: 'Use Snippet',
    k: [';'],
    a: ['template', 'canned response', 'insert snippet'],
    run: () => snippetPick(),
  },
  {
    id: 'create-snippet',
    never: true,
    t: 'Create Snippet from Draft',
    k: [],
    a: ['save template', 'new snippet'],
    when: () => !!S.composer && !!S.composer.text.trim(),
    run: () => {
      openCmd('snipname');
    },
  },
  // its key is a hint: Mod+Enter is the event form's own (events.ts)
  {
    id: 'save-event',
    late: true,
    never: true,
    t: 'Save Event',
    k: [MOD, 'Enter'],
    when: () => !!S.eventForm && !S.eventForm.readOnly,
    run: () => saveEvent(),
  },
  {
    id: 'jump-to-date',
    never: true,
    t: 'Jump to Date',
    k: [],
    a: ['go to date', 'calendar day', 'open day'],
    run: () => {
      openCmd('date');
    },
  },
  // the keys are hints: Enter and E are the board's own (todo.ts), Mod+Enter the todo form's
  {
    id: 'edit-todo',
    late: true,
    t: 'Edit Todo',
    k: ['Enter'],
    a: ['open todo', 'change todo'],
    when: onTodo,
    inputs: schema({ ...ON_TODO, ...TD }, ['target']),
    run: (v) => {
      if (!v) {
        return openTodo(S.todoSel as string);
      }
      const t = todoOf(v.target),
        title = (v.title as string | undefined) ?? t.title,
        day = v.day === undefined ? t.day : todoDay(v.day as string),
        names = v.labels as string[] | undefined;
      if (!title.trim()) {
        throw new Error('todo need name.'); // saveTodo's refusal, before anything is written
      }
      openForm(
        todoFormOf({
          ...t,
          title,
          day,
          notes: (v.notes as string | undefined) ?? t.notes,
          tasks: v.tasks ? keepTicks(t.tasks, v.tasks as string[]) : t.tasks,
          labels: names ? labelIds(names) : t.labels, // the last check: it keeps new labels
        }),
      );
      return saveTodo();
    },
  },
  {
    id: 'mark-event-done',
    late: true,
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
  },
  {
    id: 'todo-from-event',
    late: true,
    never: true,
    t: 'Make Todo from Event',
    k: [],
    a: ['task'],
    when: () => !!S.eventForm,
    run: () => ACTIONS['event-todo'](),
  },
  {
    id: 'save-todo',
    late: true,
    never: true,
    t: 'Save Todo',
    k: [MOD, 'Enter'],
    when: () => !!S.todoForm,
    run: () => saveTodo(),
  },
  {
    id: 'close-calendar',
    never: true,
    t: 'Close Calendar',
    k: ['0'],
    when: () => S.pane === 'calendar' && !S.eventForm,
    run: () => {
      S.pane = 'contact';
      LS.cache('pane', S.pane);
      render();
    },
  },
  {
    id: 'theme-carbon',
    never: true,
    t: 'Set Theme: Carbon',
    k: [],
    a: ['dark theme', 'dark mode'],
    run: () => setTheme(true),
  },
  {
    id: 'theme-light',
    never: true,
    t: 'Set Theme: Light',
    k: [],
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
    never: true as const,
    t: `Notifications: ${l}`,
    k: [],
    a: ['notification settings', 'alerts'],
    when: () => (SET().notify || 'important') !== v,
    run: () => {
      setSetting('notify', v);
      toast(`notifications ${v}.`);
    },
  })),
  {
    id: 'refresh-calendar',
    never: true,
    t: 'Refresh Calendar',
    k: [],
    a: ['calendar sync'],
    when: () => !!B.calEvents,
    run: () => {
      S.cal.days = new Map();
      void ensureCalDay(true);
    },
  },
  {
    id: 'keyboard-shortcuts',
    never: true,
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
    never: true,
    t: 'Sign Out',
    k: [],
    a: ['logout', 'account'],
    when: () => !B.demo,
    run: async () => {
      const email = S.account?.email ?? '';
      keepForLater('out'); // all at once with what follows: no send goes and nothing is written meanwhile
      change(() => {
        forget();
        S.account = null;
        S.screen = 'signin';
        S.more = false;
        render();
      });
      await B.signOut(email);
    },
  },
  {
    id: 'leave-demo',
    never: true,
    t: 'Leave Demo',
    k: [],
    when: () => !!B.demo,
    run: () => {
      keepForLater('out');
      change(() => {
        if (window.mail) {
          setBackend(window.mail);
        }
        forget();
        S.account = null;
        S.screen = 'signin';
        S.more = false;
        render();
      });
    },
  },
];

export function paletteItems(q0: string | undefined): Row[] {
  const ov = S.overlay;
  const o = ov?.kind === 'cmd' ? ov : { mode: undefined };
  let q = (q0 || '').trim();
  if (o.mode === 'split') {
    const t = current() || S.open,
      out: Row[] = [];
    if (q) {
      out.push({ t: `New Split Inbox with: ${q}`, k: [], run: () => addSplit(q, q) });
    }
    if (t) {
      const a = (t.from.address || '').toLowerCase(),
        dom = a.split('@')[1];
      out.push({ t: `New Split Inbox with sender: ${a}`, k: [], run: () => addSplit(t.from.name || a, `from:${a}`) });
      if (dom) {
        out.push({ t: `New Split Inbox with domain: ${dom}`, k: [], run: () => addSplit(dom, `domain:${dom}`) });
      }
      (t.to || []).slice(0, 1).forEach((p) => {
        out.push({
          t: `New Split Inbox with recipient: ${p.address}`,
          k: [],
          run: () => addSplit(p.address, `to:${p.address}`),
        });
      });
      if (t.subject) {
        out.push({
          t: `New Split Inbox with subject: ${t.subject}`,
          k: [],
          run: () => addSplit(t.subject.slice(0, 30), `subject:"${t.subject.replace(/"/g, '')}"`),
        });
      }
    }
    return out;
  }
  if (o.mode === 'move' || o.mode === 'copy') {
    const mode = o.mode;
    const base: Row[] = mode === 'copy' ? [] : BOXES.map(([l, a]) => ({ t: l, k: [], run: () => act(a) }));
    const own = (S.folders || []).map((f) => ({
      t: f.name,
      lbl: f.path !== f.name ? f.path : '',
      k: [],
      run: () => moveTo(f, mode),
    }));
    const all = [...base, ...own],
      ql = fold(q);
    if (!S.folders) {
      all.push({ t: 'folders loading…', k: [], run: () => {} });
    }
    const hit = ql ? all.filter((x) => fold(`${x.t} ${x.lbl || ''}`).includes(ql)) : all;
    if (q && !all.some((x) => fold(x.t) === ql)) {
      hit.push({ t: `${mode === 'copy' ? 'New Label' : 'New Folder'}: ${q}`, k: [], run: () => makeFolder(q, mode) });
    }
    return hit;
  }
  if (o.mode === 'zero') {
    return (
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
      .filter((x) => !q || x.t.toLowerCase().includes(q.toLowerCase()));
  }
  if (o.mode === 'date') {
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
          LS.cache('pane', S.pane);
          render();
        },
      }));
  }
  if (o.mode === 'snippet') {
    const all = snippets().map((sn) => ({
      t: sn.name,
      lbl: sn.text.replace(/\s+/g, ' ').slice(0, 40),
      k: [],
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
            k: [],
            run: () => {},
          },
        ];
  }
  if (o.mode === 'snipname') {
    return [
      {
        t: q ? `Save snippet: ${q}` : 'type a name, then Enter',
        k: [],
        run: () => {
          if (q) {
            saveSnippet(q);
          }
        },
      },
    ];
  }
  if (o.mode === 'attach') {
    // ponytail: only the loaded folder's conversations; search the mailbox when that's too few.
    const ql = fold(q),
      have = S.todoForm?.mails ?? (S.eventForm?.id ? eventMails(S.eventForm.id) : (S.eventForm?.mails ?? []));
    return S.threads
      .filter(
        (t) => !have.some((m) => m.id === t.id) && fold(`${t.subject} ${t.from?.name} ${t.from?.address}`).includes(ql),
      )
      .map((t) => ({
        t: t.subject || '(no subject)',
        lbl: `${firstOf(t.from)} · ${listDate(t.date)}`,
        run: () => attachMail(t),
      }));
  }
  if (o.mode === 'remind' || o.mode === 'later') {
    return whenOptions(q).map(([l, at, label]) => ({
      t: l,
      lbl: label,
      run: () => (o.mode === 'remind' ? remind(at) : sendLater(at)),
    }));
  }
  q = q.toLowerCase();
  const dyn: Row[] = [
    ...customSplits().map((sp) => ({
      t: `Remove Split Inbox: ${sp.name}`,
      k: [],
      a: ['delete split', sp.q],
      run: () => removeSplit(sp.id),
    })),
    ...snippets().map((sn) => ({
      t: `Delete Snippet: ${sn.name}`,
      k: [],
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
  dyn.push(...(S.folders || []).map((f) => ({ t: `Go to ${f.path}`, k: [], run: () => gotoFolder(f) }))); // nested: Work/Archive
  if (S.screen === 'board') {
    const used = labels().filter((l) => todos().some((t) => t.labels.includes(l.id)));
    dyn.push(
      ...used.map((l) => ({
        t: `Filter Board: ${l.id}`,
        k: [],
        a: ['label', 'only'],
        run: () => {
          S.boardFilter = l.id;
        },
      })),
    );
    if (boardFilter()) {
      dyn.push({
        t: 'Show All Todos',
        k: [],
        a: ['clear filter', 'label'],
        run: () => {
          S.boardFilter = null;
        },
      });
    }
  }
  const ok = [...COMMANDS.filter((c) => !c.late), ...dyn, ...COMMANDS.filter((c) => c.late)].filter(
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
export const isGmail = () => !!(S.account && S.account.provider === 'google');

const focusedMsg = (): Mail1 | null | undefined =>
  S.screen === 'thread'
    ? S.msgs[S.focus] && !S.msgs[S.focus]?.draft
      ? S.msgs[S.focus]
      : S.msgs[lastRealIndex(S.msgs)]
    : null;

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

/** signed out: the next account asks for its own folders, even while the last one's ask never answers */
export function forgetFolders() {
  S.folders = null;
  foldersLoading = null;
}

/** your own folders, asked for once at a time; a failed ask leaves them unknown, so the next need asks again */
export function ensureFolders(): Promise<void> {
  if (S.folders) {
    return Promise.resolve();
  }
  foldersLoading ||= (async () => {
    try {
      const f = (await B.folders?.()) ?? [];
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
      toast(`no work: ${errText(e)}`);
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

function unRemind(list: Conv[]) {
  const sn = snoozes();
  list.forEach((t) => {
    delete sn[keyOf(t)];
  });
  LS.set('snooze', sn);
  toast('remind gone.');
  void load(S.view, true);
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

/** a new mail with this in it (a plan's step, or a command on the open conversation) */
function composeNew(p: Partial<Pick<Composer, 'to' | 'cc' | 'bcc' | 'subject' | 'text'>>) {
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

/** the open conversation's newest List-Unsubscribe */
const lastUnsub = () => [...S.msgs].reverse().find((x) => x.unsub)?.unsub;
const MAILTO = /^(?:mailto:)?([^?]+)(?:\?(.*))?$/i;

/** a plan step's unsubscribe: the open conversation has one that can be followed */
function needUnsub(v: Values) {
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
  const who = splitList(c.to)[0] || '',
    m = /^(.*?)\s*<([^>]+)>$/.exec(who);
  const body = sn.text.replace(
    /\{first_?name\}/gi,
    firstOf(m ? { name: m[1] as string, address: m[2] as string } : { name: '', address: who }),
  );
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
        never: !!c.never,
        marked: !!c.marked,
        target: c.inputs?.properties.target?.ref ?? null,
      })),
  });
}
