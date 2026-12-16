// ---------- todo commands ----------
// The board's todos (new, edit, done, move, delete), and the todo a plan step names.

import { snapshot } from 'solid-js';
import { bool, ref, schema, str, strs, todoDay } from '../../inputs.ts';
import { keepTicks, mailRef, normLabel, type Todo } from '../../todos.ts';
import { addDays, dayKey, dayStart } from '../../when.ts';
import { MOD, now, S } from '../core.ts';
import { openCmd } from '../layer.tsx';
import {
  boardCols,
  deleteTodo,
  goBoard,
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
  toggleTodo,
} from '../todo.ts';
import { table, takes } from './command.ts';
import { anyThread, mailOf } from './mail.ts';

// a todo on screen: on the week shown, and through the filter
const onTodo = () =>
  S.screen === 'board' && todos().some((t) => t.id === S.todoSel && boardCols().includes(t.day) && shown(t));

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

export const DONE = bool('true: done, false: not done');

export const TODO = table([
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
        refs = v.mail === undefined ? [] : [mailRef(snapshot(mailOf(v.mail)), S.account?.email)],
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
    k: [MOD, 'Shift', 'M'],
    when: () => !!S.todoForm,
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
]);
