// ---------- the todo board: state and actions (board.tsx draws it, ../todos.ts is the model) ----------
// Todos are kept here (settings key "todos"), like events kept here. The board's week is the
// calendar's (S.calDay), so the week's buttons and keys work on it too.

import { onSettled, snapshot } from 'solid-js';
import { midsOf } from '../../desktop/addresses.ts';
import type { Thread } from '../api.ts';
import {
  addLabel,
  dayWord,
  type EventMails,
  evCard,
  evIsDone,
  type Label,
  mailRef,
  moveDay,
  normLabel,
  normLabels,
  normTodo,
  sameAcct,
  sortDay,
  stepCard,
  type Todo,
  type TodoMail,
  todoTitle,
  whenText,
  whenToDay,
  withAcct,
  withEventMail,
  withoutEventMail,
} from '../todos.ts';
import { addDays, dayKey, dayStart, keyDay } from '../when.ts';
import { undo } from './actions.ts';
import {
  calToday,
  closeEvent,
  eventDialog,
  eventTimes,
  goCal,
  goMail,
  leaveMail,
  openEvent,
  weekMove,
} from './calendar.ts';
import { command } from './commands.ts';
import { B, type CalItem, type Conv, change, LS, M, now, root, S, type TodoForm, toast, todoShown } from './core.ts';
import { current } from './data.ts';
import { openCmd } from './layer.tsx';
import { goNotes } from './notes.ts';
import { openThread } from './thread.ts';
import { dayEvents, isAllDay, weekDays, weekStartOf } from './week.tsx';

const list = <T>(v: unknown): T[] => (Array.isArray(v) ? v : []);

export function todos(): Todo[] {
  return list(LS.get('todos', [])).flatMap((x) => normTodo(x) ?? []);
}

/** the label filter, while some todo still wears that label */
export function boardFilter(): string | null {
  const f = S.boardFilter;
  return f && todos().some((t) => t.labels.includes(f)) ? f : null;
}

export function labels(): Label[] {
  return normLabels(LS.get('todo:labels', []));
}

/** keeps the todos; Z brings back the ones before. A change ends the last one's arrival; Z itself (not undoable) doesn't. */
export function setTodos(next: Todo[], undoable = true) {
  const before = todos();
  LS.set('todos', next); // first: a full store throws here, and leaves no step for Z
  if (undoable) {
    M.undo.push({ todos: before });
    M.undo.splice(0, M.undo.length - 50); // the last 50 steps: the tray app runs for days
    S.todoFresh = null;
  }
}

export function toggleTodo(id: string) {
  const t = todos().find((x) => x.id === id);
  if (!t) {
    return;
  }
  setTodos(todos().map((x) => (x.id === id ? { ...x, done: !x.done } : x)));
  toast(t.done ? 'not done.' : ['done. ', 'Z', ' undo']);
}

/** to the end of that day, and the board follows it there */
export function moveTodo(id: string, day: string | null) {
  const t = todos().find((x) => x.id === id);
  if (!t || t.day === day) {
    return;
  }
  setTodos([...todos().filter((x) => x.id !== id), { ...t, day }]);
  S.boardDay = day;
  S.todoSel = id;
  if (S.todoForm?.id === id) {
    S.todoForm.orig = day; // the open form goes with it
    S.todoForm.when = whenText(day, new Date(now()));
  }
  toast([`moved to ${dayWord(day, new Date(now()))}. `, 'Z', ' undo']);
}

export function deleteTodo(id: string) {
  if (!todos().some((x) => x.id === id)) {
    return;
  }
  setTodos(todos().filter((x) => x.id !== id));
  if (S.todoForm?.id === id) {
    S.todoForm = null;
  }
  toast(['todo gone. ', 'Z', ' undo']);
}

/** a todo with nothing on it yet: t gives what it has */
const todo = <T extends Partial<Todo>>(t: T): Omit<Todo, 'id'> & T => ({
  title: '',
  day: null,
  done: false,
  labels: [],
  mails: [],
  tasks: [],
  notes: '',
  ...t,
});

/** "+ todo" under a day: Enter adds and stays open; Shift+Enter (open) adds and opens the todo */
export function quickAdd(day: string | null, title: string, open: boolean) {
  const id = `t${Date.now()}`;
  setTodos([...todos(), todo({ id, title, day, labels: boardFilter() ? [boardFilter() as string] : [] })]);
  S.todoFresh = id;
  S.todoSel = id;
  S.boardDay = day;
  if (open) {
    S.boardAdd = null;
    openTodo(id);
  }
}

// ---------- the todo open in the right pane (board.tsx's TodoPane), like the event form ----------

/** the day the form's "when" puts the todo on; an old todo keeps its day while "when" is as it was */
export const formWhen = (f: TodoForm) => whenToDay(f.when, new Date(now()), f.orig);

function openForm(f: TodoForm) {
  if (!formFree(f.id !== undefined && S.todoForm?.id === f.id)) {
    return;
  }
  if (S.eventForm) {
    closeEvent(); // one form in the pane at a time
  }
  S.todoForm = f;
  onSettled(() => {
    root.querySelector<HTMLInputElement>('[data-todo="title"]')?.focus();
    root.querySelector('.tb-card.draft, .tb-card.sel')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); // the form took its room
  });
}

/** a todo as the pane's form shows it (a new one: no id); orig, its day, holds while "when" reads as that day */
function todoFormOf({
  done: _done,
  day,
  ...rest
}: Omit<Todo, 'id' | 'done'> & { id?: string; done?: boolean }): TodoForm {
  return { ...rest, orig: day, when: whenText(day, new Date(now())), labelQ: '', taskQ: '', fresh: true };
}

/** the open todo form holds what its todo does not: a new one, or a field changed since it opened */
export function todoUnsaved(): boolean {
  const f = S.todoForm,
    t = f?.id && todos().find((x) => x.id === f.id);
  if (!f || !t) {
    return !!f;
  }
  const was = todoFormOf(t);
  return (['title', 'when', 'labels', 'mails', 'tasks', 'notes', 'labelQ', 'taskQ'] as const).some(
    (k) => JSON.stringify(f[k]) !== JSON.stringify(was[k]),
  );
}

export const UNSAVED = 'form open, not saved. save or close it first.';
/** the event form open has fields typed */
export const eventTyped = () => Object.values(S.eventForm?.typed ?? {}).some(Boolean);
/** a form open with typing a jump away would drop: a todo's, a new event, or one with fields typed */
export const formUnsaved = () => todoUnsaved() || S.eventForm?.kind === 'new' || eventTyped();
/** may a form open over the pane's? Not over one holding typing (said); same: the one asked for is that one, so it
 * stays as typed, unsaid. openForm, eventDialog and openEvent ask, so every way in does */
export function formFree(same: boolean): boolean {
  if (!formUnsaved()) {
    return true;
  }
  if (!same) {
    toast(UNSAVED);
  }
  return false;
}

export function openTodo(id: string) {
  const t = todos().find((x) => x.id === id);
  if (!t) {
    return;
  }
  S.todoSel = id;
  S.boardDay = t.day;
  openForm(todoFormOf(t));
}

// a todo in the pane: D and the board's + open one on the focused day (null: someday), else today
export const newTodoHere = () => newTodo(S.boardDay === undefined ? dayKey(now()) : S.boardDay);

// D on a mail: a todo with it (the one open, else the one picked in the list); no mail, a new todo
export function todoFromMail() {
  const t = S.screen === 'thread' ? S.open : current();
  if (t) {
    todoFromThread(t);
  } else {
    newTodo(dayKey(now()));
  }
}

export function todoFromEvent() {
  const f = S.eventForm;
  if (f) {
    newTodo(dayKey(eventTimes(f).start), { title: f.title });
  }
}

/** a new todo for that day (null: someday); one for a day gone by is for today */
export function newTodo(day: string | null, extra: Partial<TodoForm> = {}) {
  const today = dayKey(now()),
    f = S.screen === 'board' ? boardFilter() : null; // the filter only where it's seen
  openForm({
    ...todoFormOf(todo({ day: day !== null && day < today ? today : day, labels: f ? [f] : [] })),
    orig: undefined, // no day of its own yet: the board draws it dashed on its "when"'s day
    ...extra,
  });
}

export function closeTodo() {
  S.todoForm = null;
}

/** why a todo can't be saved, or '': the form's toast and a plan step's error */
export const todoRefusal = (title: string) => (title.trim() ? '' : 'todo need name.');

export function saveTodo() {
  const f = S.todoForm;
  if (!f) {
    return;
  }
  const w = formWhen(f);
  const unnamed = todoRefusal(f.title);
  if (unnamed) {
    toast(unnamed);
    root.querySelector<HTMLInputElement>('[data-todo="title"]')?.focus();
    return;
  }
  if (!w.ok) {
    toast('when? like “fri” or “someday”');
    return;
  }
  const d = snapshot(f),
    id = d.id ?? `t${Date.now()}`,
    t = putTodo({
      id,
      title: d.title.trim(),
      day: w.day,
      done: !!todos().find((x) => x.id === id)?.done,
      labels: d.labels,
      mails: d.mails,
      tasks: d.tasks,
      notes: d.notes,
    });
  if (!shown(t)) {
    S.boardFilter = null; // it lost the filter's label: show it
  }
  S.todoForm = null;
  S.todoFresh = id;
  S.todoSel = id;
  S.boardDay = t.day;
}

/** a todo kept, new or changed, with its new labels: the form's and a plan step's action. It moves no view */
export function putTodo(t: Todo): Todo {
  const old = todos().find((x) => x.id === t.id);
  // the same day keeps its place; another day gets it at the end, as a move does
  setTodos(
    old?.day === t.day ? todos().map((x) => (x.id === t.id ? t : x)) : [...todos().filter((x) => x.id !== t.id), t],
  );
  const known = labels(),
    all = t.labels.reduce(addLabel, known);
  if (all !== known) {
    LS.set('todo:labels', all); // a plan step's new labels; the form keeps its own as it takes them
  }
  const word = dayWord(t.day, new Date(now()));
  if (old) {
    toast(t.day !== old.day ? `saved. moved to ${word}.` : 'saved.');
  } else {
    toast(S.screen === 'board' ? `todo on ${word}.` : [`todo on ${word}. `, '3', ' board']);
  }
  return t;
}

// ---------- todos and mail ----------

/** D on a mail: a todo for today, named after it, with the mail on it */
function todoFromThread(t: Thread) {
  newTodo(dayKey(now()), {
    title: todoTitle(t.subject),
    mails: [mailRef(snapshot(t), S.account?.email)],
    fromMail: t.id,
  });
}

/** the mail picked in the palette (Ctrl+Shift+M) onto the open todo; once */
export function attachMail(t: Thread) {
  const f = S.todoForm,
    e = S.eventForm;
  if (f) {
    if (!f.mails.some((m) => m.id === t.id)) {
      f.mails = [...f.mails, mailRef(snapshot(t), S.account?.email)];
    }
    toast('mail on todo.');
  } else if (e?.id) {
    LS.set(
      'eventMails',
      withEventMail(LS.get<EventMails>('eventMails', {}), mailKey(e), mailRef(snapshot(t), S.account?.email)),
    ); // dude only: no B.cal*
    toast(e.series ? 'mail on every date.' : 'mail on event.');
  } else if (e) {
    if (!e.mails?.some((m) => m.id === t.id)) {
      e.mails = [...(e.mails ?? []), mailRef(snapshot(t), S.account?.email)]; // held until it is saved
    }
    toast('mail on event.');
  }
}

/** what an event's mail is kept by: a date of a series, the series (every date, and Edit Series, show it, and it stays
 * through a move of the series); else its own id */
const mailKey = (x: { id?: string; series?: string }) => (x.series || x.id) as string;

/** the mail on an event (not one taken off it: see withoutEventMail) */
export const eventMails = (x: { id?: string; series?: string }): TodoMail[] =>
  (LS.get<EventMails>('eventMails', {})[mailKey(x)] ?? []).filter((m) => !m.gone);

/** ✕ on an event's mail */
export const detachMail = (x: { id?: string; series?: string }, mailId: string) =>
  LS.set('eventMails', withoutEventMail(LS.get<EventMails>('eventMails', {}), mailKey(x), mailId, !!x.series));

/** a todo's or event's mail opens only if it is that mail: the conversation at its place holds one of its mids,
 * whatever case or alias of this account it was kept from. Else its uid names another mail (another account's, or one
 * the server numbered again), which isn't shown or acted on: said so. One kept with no mids (0.5.15, or from a search
 * row, whose Message-ID is the row's newest mail's: your reply in Sent) goes by this account, and gets them, once, from
 * its mails at its place, so it is checked by them from then on, and found by them once it moves */
async function isHere(m: TodoMail) {
  const ids = midsOf(m),
    other = !sameAcct(m.acct, S.account?.email),
    got = ids.length || !other ? await B.thread(m as Conv, { peek: true }).catch(() => null) : null, // null: not read now; openThread says why, and tries again
    ok = got && ids.length && (m.mids?.length || other) ? got.some((x) => ids.includes(x.messageId as string)) : !other;
  if (!ok) {
    toast(other ? `mail in ${m.acct}. sign in there to open.` : 'mail not here.');
  } else if (got && !m.mids?.length) {
    const mids = got.filter((x) => x.folder === m.folder && m.uids?.includes(x.uid as number)).map((x) => x.messageId);
    if (mids.some(Boolean)) {
      amend(m, { mids: mids.map((x) => x || '') });
    }
  }
  return ok;
}

/** every todo's and event's copy of mail m changed as to says */
function amend(m: TodoMail, to: Partial<TodoMail>) {
  const re = (x: TodoMail) => (x.id === m.id && sameAcct(x.acct, S.account?.email) ? { ...x, ...to } : x);
  setTodos(
    todos().map((x) => ({ ...x, mails: x.mails.map(re) })),
    false,
  );
  const ev = LS.get<EventMails>('eventMails', {});
  LS.set('eventMails', Object.fromEntries(Object.keys(ev).map((k) => [k, (ev[k] as TodoMail[]).map(re)])));
}

/** todo and event mail kept before each kept mail said which account it is from is this account's: once, at the first
 * start signed in */
// ponytail: delete after 0.5.17 has started once
export function stampRefs() {
  const a = S.account?.email;
  if (!a || LS.get('refsStamped', false)) {
    return;
  }
  try {
    setTodos(
      todos().map((t) => ({ ...t, mails: withAcct(t.mails, a) })),
      false,
    );
    const ev = LS.get<EventMails>('eventMails', {});
    LS.set('eventMails', Object.fromEntries(Object.entries(ev).map(([k, l]) => [k, withAcct(l, a)])));
    LS.set('refsStamped', true);
  } catch {} // storage full: tried again at the next start
}

/** a todo's mail, read as a conversation (whatever the list shows); Esc goes back to the board it was
 * opened from, with the todo open there (put away meanwhile: on a narrow window it would cover the mail). */
export async function openTodoMail(m: TodoMail) {
  if (!(await isHere(m))) {
    return;
  }
  if (S.screen === 'board') {
    M.threadFrom = { form: S.todoForm ? snapshot(S.todoForm) : null, screen: 'board' };
    change(() => {
      S.todoForm = null; // after isHere's await: outside the click's own change
    });
  }
  await openThread(m as Conv, true);
  follow(m);
}

/** A todo's or event's mail that moved since it was put there (done, here or elsewhere) came from where it is now, found
 * by its Message-IDs: E and # act there, and the todos and events with it follow it */
function follow(m: TodoMail) {
  const t = S.open;
  if (!t || t.id !== m.id || S.msgs.some((x) => x.folder === m.folder && m.uids?.includes(x.uid as number))) {
    return;
  }
  const ids = new Set(midsOf(m)),
    there = S.msgs.filter((x) => x.uid && x.folder && ids.has(x.messageId as string)),
    folder = there.at(-1)?.folder;
  if (!folder) {
    return; // gone (trashed, deleted elsewhere): nothing to point at
  }
  const uids = there.filter((x) => x.folder === folder).map((x) => x.uid as number),
    to = { folder, uids, id: `${folder}:${uids.join(',')}`, inbox: undefined };
  change(() => Object.assign(t, to));
  amend(m, to);
}

/** an event's mail, the same way: Esc goes back to the calendar with the event open (the week, or the day pane) */
export async function openEventMail(m: TodoMail) {
  if (!(await isHere(m))) {
    return;
  }
  if (S.eventForm) {
    // back to the week, or the list with the day pane (a mail read beside it comes back too); from anywhere else, the list
    const scr = S.screen === 'calendar' || S.screen === 'board' || S.screen === 'thread' ? S.screen : 'list';
    M.threadFrom = { event: snapshot(S.eventForm), screen: scr, open: S.open ?? undefined };
    change(() => {
      S.eventForm = null;
    });
  }
  await openThread(m as Conv, true);
  follow(m);
}

/** the todos with this mail on them */
export const todosOf = (threadId: string) =>
  todos().filter((t) => t.mails.some((m) => m.id === threadId && sameAcct(m.acct, S.account?.email)));

export function takeLabel(id: string) {
  const f = S.todoForm;
  if (!f) {
    return;
  }
  LS.set('todo:labels', addLabel(labels(), id));
  if (!f.labels.includes(id)) {
    f.labels = [...f.labels, id];
  }
  f.labelQ = '';
}

// The form's keys, asked before the typing check: true when the key was one of them.
export function todoFormKey(e: KeyboardEvent): boolean {
  const f = todoShown(),
    el = e.target as HTMLElement,
    k = e.key,
    field = el.dataset?.todo;
  if (!f || (!field && el.matches?.('input, textarea'))) {
    return false; // typing somewhere else (a reply, search): its own keys
  }
  if ((e.metaKey || e.ctrlKey) && k === 'Enter') {
    saveTodo();
  } else if ((e.metaKey || e.ctrlKey) && e.shiftKey && k.toLowerCase() === 'm') {
    openCmd('attach');
  } else if (k === 'Escape') {
    closeTodo();
  } else if (field === 'labelq' && (k === 'Enter' || k === ',')) {
    const id = normLabel(f.labelQ); // what's typed, existing or new
    if (id && !f.labels.includes(id)) {
      takeLabel(id);
    } else {
      f.labelQ = ''; // nothing, or already on it
    }
  } else if (field === 'labelq' && k === 'Backspace' && !f.labelQ && f.labels.length) {
    f.labels = f.labels.slice(0, -1);
  } else if (field === 'taskq' && k === 'Enter' && f.taskQ.trim()) {
    f.tasks = [...f.tasks, { t: f.taskQ.trim(), done: false }];
    f.taskQ = '';
  } else {
    return false;
  }
  return true;
}

// Events ticked off on the board, as "day|event id" (settings key "todo:evdone"); past ones
// count as done unless unticked (key "todo:evundone").
function evDone(): string[] {
  return list<string>(LS.get('todo:evdone', []));
}

const evUndone = () => list<string>(LS.get('todo:evundone', []));

export function isEvDone(day: string, ev: CalItem): boolean {
  return evIsDone(`${day}|${ev.id}`, ev.end, now(), evDone(), evUndone());
}

export function toggleEvDone(day: string, ev: CalItem) {
  const k = `${day}|${ev.id}`;
  if (ev.end <= now()) {
    LS.set('todo:evundone', isEvDone(day, ev) ? [...evUndone(), k] : evUndone().filter((x) => x !== k));
  } else {
    LS.set('todo:evdone', evDone().includes(k) ? evDone().filter((x) => x !== k) : [...evDone(), k]);
  }
}

/** a day's events in the order the board draws them: all-day first, then by start */
export const sortEvs = (evs: CalItem[]) =>
  [...evs].sort((a, b) => Number(isAllDay(b)) - Number(isAllDay(a)) || a.start - b.start);

/** a day's cards in drawn order: events, open todos, done todos (the last two through the filter) */
function dayCards(k: string | null): string[] {
  const f = boardFilter(),
    ts = sortDay(todos().filter((t) => t.day === k && shown(t, f)));
  return [
    ...(k === null ? [] : sortEvs(dayEvents(keyDay(k)))).map((e) => evCard(k as string, e.id)),
    ...ts.map((t) => t.id),
  ];
}

// the week's events in reading order (day by day, all-day first, then by start), as board card keys
const weekCards = () => weekDays().map((t) => sortEvs(dayEvents(t)).map((x) => evCard(dayKey(t), x.id)));

/** the picked event, when it's on the week shown */
export const weekPick = () =>
  weekCards()
    .flat()
    .includes(S.todoSel as string)
    ? evOf(S.todoSel)
    : undefined;

/** j / k on the week: pick the next or previous event, the board's pick (a todo picked there gives the first) */
export function pickEvent(d: 1 | -1) {
  const all = weekCards().flat(),
    i = all.indexOf(S.todoSel as string);
  // none picked: the first (K: the last); at the week's ends it stops, as the board's and the side pane's do
  S.todoSel = all[i < 0 ? (d === 1 ? 0 : all.length - 1) : Math.max(0, Math.min(all.length - 1, i + d))] ?? S.todoSel;
  scrollSel();
}

// The event a card key names, with its day (undefined for a todo's key).
export function evOf(key: string | null | undefined) {
  const m = key?.match(/^ev:([^|]*)\|(.*)$/);
  const ev = m && dayEvents(keyDay(m[1])).find((x) => x.id === m[2]);
  return m && ev ? { day: m[1], ev } : undefined;
}

// the board's columns, and its pick when it's a todo on screen or an event
function boardHere() {
  const cols = boardCols(),
    f = boardFilter();
  return {
    cols,
    sel: todos().find((t) => t.id === S.todoSel && cols.includes(t.day) && shown(t, f)), // only a todo on screen
    selEv: evOf(S.todoSel),
  };
}

// ↓ ↑ J K: the next or previous card of the day
function pickCard(d: -1 | 1) {
  const l = dayCards(S.boardDay ?? null);
  if (l.length) {
    S.todoSel = l[Math.min(l.length - 1, Math.max(0, l.indexOf(S.todoSel as string) + d))];
    scrollSel();
  }
}

// ← →: the day before or after; with Shift, the todo goes there
function sideways(e: KeyboardEvent, d: -1 | 1) {
  const { cols, sel } = boardHere();
  if (e.shiftKey) {
    if (sel) {
      moveTodo(sel.id, moveDay(cols, sel.day, d));
    }
  } else {
    const i = cols.indexOf(S.boardDay as string | null); // -1 when unset or another week
    S.boardDay = i < 0 ? cols[0] : moveDay(cols, cols[i], d);
    S.todoSel = firstCard(S.boardDay ?? null);
    scrollSel();
  }
}

/** the board's keys; one that returns false didn't take it (a focused button's own Enter) */
export const BOARD_KEYS: Record<string, (e: KeyboardEvent) => unknown> = {
  Tab: (e) => {
    const { cols } = boardHere(),
      next = stepCard(cols.map(dayCards), S.todoSel, e.shiftKey ? -1 : 1);
    if (next) {
      S.todoSel = next;
      S.boardDay = cols.find((k) => dayCards(k).includes(next)) ?? S.boardDay;
      scrollSel();
    }
  },
  ArrowLeft: (e) => sideways(e, -1),
  ArrowRight: (e) => sideways(e, 1),
  ArrowDown: () => pickCard(1),
  j: () => pickCard(1),
  ArrowUp: () => pickCard(-1),
  k: () => pickCard(-1),
  Enter: () => {
    const { sel, selEv } = boardHere();
    if (selEv) {
      void openEvent(selEv.ev.id);
    } else if (sel) {
      openTodo(sel.id);
    } else {
      return false;
    }
    return undefined;
  },
  b: () => eventDialog(),
  B: () => eventDialog(),
  d: () => newTodoHere(),
  e: () => tickPick(),
  x: () => tickPick(),
  '#': () => {
    const { sel } = boardHere();
    if (sel) {
      deleteTodo(sel.id);
    }
  },
  t: calToday,
  T: calToday,
  '-': () => weekMove(-1),
  '=': () => weekMove(1),
  '+': () => weekMove(1),
  z: () => void undo(),
  Escape: () => {
    S.boardAdd = null; // a quick add left open
  },
  '?': () => void command('keyboard-shortcuts').run(),
  0: () => void command('toggle-calendar').run(),
  1: goMail,
  2: goCal,
  4: goNotes,
};

// E X: the picked todo, or timed event, done or not
function tickPick() {
  const { sel, selEv } = boardHere();
  if (sel) {
    toggleTodo(sel.id);
  } else if (selEv && !isAllDay(selEv.ev)) {
    toggleEvDone(selEv.day, selEv.ev);
  }
}

// The board's keys, asked first when nothing is being typed: true when the key was one of them.
export function boardKey(e: KeyboardEvent): boolean {
  const fn = BOARD_KEYS[e.key];
  return !!fn && fn(e) !== false;
}

// the day's first open todo, else its first card (what a day opens on)
function firstCard(k: string | null): string | null {
  const f = boardFilter();
  return todos().find((t) => t.day === k && !t.done && shown(t, f))?.id ?? dayCards(k)[0] ?? null;
}

// after a key move, the selected card scrolls into view
function scrollSel() {
  onSettled(() => {
    root.querySelector('.tb .sel, .wk .sel')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
}

/** a todo the label filter lets through (f: the filter, read once for many todos) */
export const shown = (t: Todo, f = boardFilter()) => !f || t.labels.includes(f);

/** the board's columns: the week's days (weekends as the calendar shows them, or while a todo is on one), then someday */
export function boardCols(): (string | null)[] {
  const ws = weekStartOf(S.calDay),
    days = weekDays().map(dayKey),
    used = new Set(todos().map((t) => t.day));
  return [
    ...Array.from({ length: 7 }, (_, i) => dayKey(addDays(ws, i))).filter((k) => days.includes(k) || used.has(k)),
    null,
  ];
}

// The board is the third screen beside mail and the week: 3 (goCal / goMail in calendar.ts know it).
export function goBoard() {
  if (S.screen === 'board') {
    return;
  }
  leaveMail();
  S.screen = 'board';
  seedDemo();
  const today = dayKey(now());
  if (boardCols().includes(today)) {
    S.boardDay = today;
    S.todoSel = firstCard(today);
  }
  // narrow windows open on today, not on a past Sunday (only when it scrolls, and today is shown)
  onSettled(() => {
    const cols = root.querySelector<HTMLElement>('.tb-cols'),
      el = cols?.querySelector<HTMLElement>('.tb-col.today');
    if (cols && el && cols.scrollWidth + cols.scrollHeight > cols.clientWidth + cols.clientHeight) {
      cols.scrollLeft = el.offsetLeft - cols.offsetLeft;
      cols.scrollTop = el.offsetTop - cols.offsetTop;
    }
  });
}

// The demo's first look at the board: a few todos, two of them on mails in the demo inbox.
function seedDemo() {
  if (!B.demo || LS.get('todos', null) !== null) {
    return;
  }
  const mail = (subject: string) => {
    const t = S.threads.find((x) => x.subject === subject);
    return t ? [mailRef(t, S.account?.email)] : [];
  };
  const today = dayStart(now());
  LS.set('todo:labels', addLabel(addLabel(labels(), 'thesis'), 'poster'));
  LS.set('todos', [
    todo({
      id: 'demo1',
      title: 'Answer Maya on chapter 3',
      day: dayKey(today),
      labels: ['thesis'],
      mails: mail('Draft of the thesis chapter 3'),
      tasks: [
        { t: 'add the missing baseline', done: true },
        { t: 'rerun eval', done: false },
      ],
    }),
    todo({
      id: 'demo2',
      title: 'Print the poster',
      day: dayKey(addDays(today, 3)),
      labels: ['poster'],
      mails: mail('Re: Poster layout'),
    }),
    todo({ id: 'demo3', title: 'Try modal editing everywhere' }),
  ]);
}
