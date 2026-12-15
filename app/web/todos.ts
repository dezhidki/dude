// The todo board's model: days, typed "when", labels. Pure, no DOM.
import type { Thread } from './api.ts';
import { parseWhen } from './when.ts';

export type TodoMail = Omit<Thread, 'atts' | 'prevFolder'>;
export interface TodoTask {
  t: string;
  done: boolean;
}
export interface Todo {
  id: string;
  title: string;
  /** local YYYY-MM-DD, or null for someday */
  day: string | null;
  done: boolean;
  labels: string[];
  mails: TodoMail[];
  tasks: TodoTask[];
  notes: string;
}
export interface Label {
  id: string;
  hue: number;
}
export const HUES = 6;

const WEEK = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const pad = (n: number) => String(n).padStart(2, '0');

export function dayKey(t: number): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function keyDay(k: string): number {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
}

export function dayWord(k: string | null, now: Date): string {
  if (k === null) {
    return 'someday';
  }
  const diff = Math.round((keyDay(k) - keyDay(dayKey(now.getTime()))) / 864e5);
  if (diff === 0) {
    return 'today';
  }
  return diff === 1 ? 'tomorrow' : WEEK[new Date(keyDay(k)).getDay()];
}

export function whenText(k: string | null, now: Date): string {
  const w = dayWord(k, now);
  if (k === null || w === 'today' || w === 'tomorrow') {
    return w;
  }
  const d = new Date(keyDay(k));
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

export function whenToDay(text: string, now: Date, keep?: string | null): { ok: boolean; day: string | null } {
  const s = text.trim().toLowerCase();
  if (['', 'someday', 'no day', 'later'].includes(s)) {
    return { ok: true, day: null };
  }
  if (keep !== undefined && text.trim() === whenText(keep, now)) {
    return { ok: true, day: keep };
  }
  const r = parseWhen(text, now);
  return r ? { ok: true, day: dayKey(r.start) } : { ok: false, day: null };
}

// An event is done once it ended, unless unticked; a tick on a future one counts too.
export function evIsDone(k: string, end: number, now: number, done: string[], undone: string[]): boolean {
  return (done.includes(k) || end <= now) && !undone.includes(k);
}

/** open todos first in stored order, then done */
export function sortDay(list: Todo[]): Todo[] {
  return [...list.filter((x) => !x.done), ...list.filter((x) => x.done)];
}

/** a board card key for an event (a todo's is its id) */
export function evCard(day: string, id: string): string {
  return `ev:${day}|${id}`;
}

/** the next card key in reading order across days, wrapping; an unknown `sel` gives the first (last for -1) */
export function stepCard(days: string[][], sel: string | null | undefined, d: 1 | -1): string | null {
  const all = days.flat();
  if (!all.length) {
    return null;
  }
  const i = sel ? all.indexOf(sel) : -1;
  if (i < 0) {
    return d === 1 ? all[0] : all[all.length - 1];
  }
  return all[(i + d + all.length) % all.length];
}

/** steps by name, in the order given: each takes the tick of the next old step of that name (each old step once) */
export function keepTicks(old: TodoTask[], names: string[]): TodoTask[] {
  const left = [...old];
  return names.map((t) => {
    const i = left.findIndex((x) => x.t === t);
    return { t, done: i >= 0 && !!left.splice(i, 1)[0]?.done };
  });
}

export function normLabel(s: string): string {
  return s.trim().replace(/^#/, '').toLowerCase().replace(/\s+/g, '-').slice(0, 24);
}

export function addLabel(labels: Label[], name: string): Label[] {
  const id = normLabel(name);
  return !id || labels.some((l) => l.id === id) ? labels : [...labels, { id, hue: labels.length % HUES }];
}

/** the labels kept, without hand-edited junk: each has a name and a hue */
export function normLabels(x: unknown): Label[] {
  return (Array.isArray(x) ? x : []).filter((l) => typeof l?.id === 'string' && typeof l.hue === 'number');
}

/** labels offered for what's typed: it first (Enter takes it, existing or new), then the labels it starts; none taken */
export function labelChoices(labels: Label[], q: string, taken: string[]): string[] {
  const id = normLabel(q);
  return id
    ? [id, ...labels.map((l) => l.id).filter((x) => x.startsWith(id))].filter(
        (x, i, a) => !taken.includes(x) && a.indexOf(x) === i,
      )
    : [];
}

export function normTodo(x: unknown): Todo | null {
  const o = x as Record<string, unknown> | null;
  if (!o || typeof o !== 'object' || typeof o.id !== 'string' || !o.id) {
    return null;
  }
  const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
  const obj = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : null);
  const labels = arr(o.labels).flatMap((l) => (typeof l === 'string' ? [normLabel(l)] : []));
  return {
    id: o.id,
    title: typeof o.title === 'string' ? o.title : '',
    day: typeof o.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.day) ? o.day : null,
    done: o.done === true,
    labels: labels.filter((l, i) => l && labels.indexOf(l) === i),
    mails: arr(o.mails).filter(
      (m) => typeof obj(m)?.id === 'string' && typeof obj(m)?.folder === 'string',
    ) as TodoMail[],
    tasks: arr(o.tasks).flatMap((e) => {
      const r = obj(e);
      return r && typeof r.t === 'string' ? [{ t: r.t, done: !!r.done }] : [];
    }),
    notes: typeof o.notes === 'string' ? o.notes : '',
  };
}

/** the neighbouring column in direction d, staying put at the ends */
export function moveDay(cols: (string | null)[], day: string | null, d: -1 | 1): string | null {
  const i = cols.indexOf(day);
  return i < 0 ? day : cols[Math.min(cols.length - 1, Math.max(0, i + d))];
}

export function todoTitle(subject: string): string {
  return subject.replace(/^(\s*(re|fwd?)\s*:\s*)+/i, '').trim();
}

/** a mail as a todo keeps it: not a list row's own marks (a scheduled send, a row on its way out) */
export function mailRef(t: Thread): TodoMail {
  const {
    atts: _atts,
    prevFolder: _prev,
    sched: _sched,
    _leaving: _gone,
    ...rest
  } = t as Thread & { sched?: unknown; _leaving?: boolean };
  return rest;
}

/** mail on calendar events, by the event's id: kept in dude only, never sent to the server */
export type EventMails = Record<string, TodoMail[]>;

export function withEventMail(all: EventMails, id: string, m: TodoMail): EventMails {
  const have = all[id] ?? [];
  return have.some((x) => x.id === m.id) ? all : { ...all, [id]: [...have, m] };
}

/** a new event's held mails, written under the id the calendar gave it */
export const withEventMails = (all: EventMails, id: string, ms: TodoMail[]): EventMails =>
  ms.reduce((a, m) => withEventMail(a, id, m), all);

export function withoutEventMail(all: EventMails, id: string, mailId: string): EventMails {
  const { [id]: have = [], ...rest } = all;
  const left = have.filter((x) => x.id !== mailId);
  return left.length ? { ...rest, [id]: left } : rest;
}
