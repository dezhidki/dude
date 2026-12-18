// ---------- direct runs ----------
// What a plan step's commands share: the things its inputs name (a mail, a message, an event, a todo) found by id or
// refused, the inputs more than one screen takes, and the refusal. No command list: what reads a plan step's ids
// (the context builder, short ids) takes these alone.

import { bool, ref, schema, toTime } from '../../inputs.ts';
import { addrList, isAddr, splitList, toPerson } from '../../reply.ts';
import { normLabel, type Todo } from '../../todos.ts';
import { findEvent, theirs } from '../calendar.ts';
import { type CalItem, type Conv, now, S } from '../core.ts';
import { todoRefusal, todos } from '../todo.ts';

/** a plan step's refusal: the reason the key's path would toast, thrown ('' goes on) */
export function refuse(why: string) {
  if (why) {
    throw new Error(why);
  }
}

/** a plan step's mail, by id: the open one, then the loaded list. Never the selection. */
export function mailOf(id: string): Conv {
  const t = S.open?.id === id ? S.open : S.threads.find((x) => x.id === id);
  if (!t) {
    throw new Error('no such mail here.');
  }
  return t;
}

/** a plan step's message in the open conversation, by id: its index in S.msgs */
export function msgIndex(id: string): number {
  const i = S.screen === 'thread' ? S.msgs.findIndex((m) => m.id === id && !m.draft) : -1;
  if (i < 0) {
    throw new Error('no such message here.');
  }
  return i;
}

/** a time input that is still to come */
export function future(x: string): number {
  const at = toTime(x);
  if (at <= now()) {
    throw new Error('time gone. pick later.');
  }
  return at;
}

/** unsubscribe and intro read the open conversation's messages: a plan step must name that one */
export const OPEN = schema({ target: ref('mail', 'the open conversation') }, ['target']);

export function needOpen(v: { target: string }) {
  if (mailOf(v.target).id !== S.open?.id || S.screen !== 'thread') {
    throw new Error('no mail open.');
  }
}

/** a list input as the composer writes it: a string with one @ is one person, its name quoted by addrList (Doe, Jane
 * <j@x.fi> would split in two); one with more, or a list of addresses already, stays as it is (Send refuses what isn't
 * an address in it) */
export const addrs = (x: string[] = []) =>
  x.map((a) => (splitList(a).every(isAddr) || a.split('@').length !== 2 ? a : addrList([toPerson(a)]))).join(', ');

/** a plan step's event, by id: on the loaded days, or kept here. Never the selection. */
export function eventOf(id: string): CalItem {
  const x = findEvent(id);
  if (!x) {
    throw new Error('no such event here.');
  }
  return x;
}

/** a plan step's event of yours: someone else's meeting is answered, not changed */
export function mine(x: CalItem): CalItem {
  if (theirs(x)) {
    throw new Error('not your event. rsvp instead.');
  }
  return x;
}

/** a plan step's date of a series of yours: Edit Series and Delete Series act on the whole series */
export function seriesDate(id: string): CalItem {
  const x = eventOf(id);
  if (!x.series) {
    throw new Error('not a series.');
  }
  return mine(x);
}

/** a plan step's todo, by id: one kept here. Never the selection. */
export function todoOf(id: string): Todo {
  const t = todos().find((x) => x.id === id);
  if (!t) {
    throw new Error('no such todo here.');
  }
  return t;
}

/** a plan step's label names as todos wear them (saveTodo keeps the new ones) */
export function labelIds(names: string[]): string[] {
  const bad = names.find((n) => !normLabel(n));
  if (bad !== undefined) {
    throw new Error(`label? “${bad}”.`);
  }
  return [...new Set(names.map(normLabel))];
}

/** a plan step's todo name, trimmed: none, saveTodo's refusal */
export function named(title: string): string {
  const no = todoRefusal(title);
  if (no) {
    throw new Error(no);
  }
  return title.trim();
}

export const DONE = bool('true: done, false: not done');
