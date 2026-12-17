// ---------- calendar commands ----------
// The week's and the day pane's commands, events and invitations, and the event a plan step names.

import type { Answer, Repeat, ShowAs } from '../../api.ts';
import {
  bool,
  oneOf,
  REPEAT,
  ref,
  repeatOf,
  type Span,
  schema,
  spanOf,
  str,
  strs,
  time,
  type ValueOf,
} from '../../inputs.ts';
import { occurrences } from '../../repeat.ts';
import { dayKey } from '../../when.ts';
import {
  answerEvent,
  answerInvite,
  calToday,
  changeEvent,
  connectCalendar,
  createEvent,
  dayMove,
  deleteEvent,
  deleteEventSeries,
  ensureCalDay,
  eventDialog,
  findEvent,
  goCal,
  guestsOf,
  invIdx,
  inviteRefusal,
  invOf,
  lastDay,
  noEnd,
  openEvent,
  openSeries,
  removeEvent,
  rsvpEvent,
  saveEvent,
  setCalOpt,
  showChoices,
  takesMail,
  theirs,
  weekMove,
} from '../calendar.ts';
import { B, type CalItem, calOpt, change, LS, MOD, S, toast } from '../core.ts';
import { openCmd } from '../layer.tsx';
import { render } from '../render.tsx';
import { SET, setSetting } from '../settings.tsx';
import { evOf, isEvDone, pickEvent, toggleEvDone, weekPick } from '../todo.ts';
import { isAllDay } from '../week.tsx';
import { refuse, table, takes } from './command.ts';
import { addrs } from './compose.ts';
import { msgIndex } from './mail.ts';
import { DONE } from './todo.ts';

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

/** a plan step's event changes: what it gives, the rest as x has it; notes and guests only given (the loaded list has
 * no notes, nor always the guests: the server keeps its own) */
function eventChanges(
  v: { title?: string; where?: string; notes?: string; guests?: string[]; showAs?: ShowAs },
  x: { title: string; where?: string; showAs?: ShowAs },
) {
  const title = (v.title ?? x.title).trim();
  if (!title) {
    throw new Error('event need name.');
  }
  return {
    title,
    showAs: showAsOf(v) ?? x.showAs,
    where: v.where ?? x.where ?? '',
    notes: v.notes,
    guests: v.guests && guestsOf(addrs(v.guests)),
  };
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

/** a plan step's repeat as the rule of a series whose first date is s; a series is made only in the linked calendar */
function ruleOf(v: { repeat?: ValueOf<typeof REPEAT> }, s: Span): Repeat | undefined {
  if (v.repeat === undefined) {
    return undefined;
  }
  if (S.cal.status?.connected !== true) {
    throw new Error('repeat need calendar connected.');
  }
  const r = repeatOf(v.repeat, s);
  if (!occurrences({ ...s, repeat: r }, 1, lastDay()).length) {
    throw new Error('repeat: no date fits.');
  }
  return r;
}

// the day beside the mail: the pane set to it, or the day of an invitation open
const dayBeside = () => (S.screen === 'list' || S.screen === 'thread') && (S.pane === 'calendar' || !!invOf());

export const CALENDAR = table([
  takes({
    id: 'create-event',
    creates: true,
    marked: guestsMarked,
    t: 'Create Event',
    k: ['B'],
    a: ['calendar', 'meeting', 'invite', 'schedule'],
    inputs: schema({ ...EV, repeat: REPEAT }, ['title', 'start']),
    run: () => eventDialog(),
    apply: (v) => {
      const s = spanOf(v),
        repeat = ruleOf(v, s);
      return createEvent({
        id: `ev${Date.now()}`,
        ...eventChanges(v, { title: v.title, showAs: 'busy' }),
        ...s,
        notes: v.notes ?? '',
        guests: guestsOf(addrs(v.guests)),
        ...(repeat && { repeat }),
      });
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
    id: 'attach-mail-to-event',
    t: 'Attach Mail to Event',
    k: [MOD, 'Shift', 'M'],
    when: () => takesMail(S.eventForm) && !S.todoForm,
    run: () => openCmd('attach'),
  },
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
    k: ['+'],
    when: () => S.screen === 'calendar' || S.screen === 'board',
    run: () => weekMove(1),
  },
  {
    id: 'next-event',
    t: 'Next Event',
    k: ['J'],
    when: () => S.screen === 'calendar',
    run: () => pickEvent(1),
  },
  {
    id: 'previous-event',
    t: 'Previous Event',
    k: ['K'],
    when: () => S.screen === 'calendar',
    run: () => pickEvent(-1),
  },
  {
    id: 'previous-week',
    t: 'Previous Week',
    k: ['-'],
    when: () => S.screen === 'calendar' || S.screen === 'board',
    run: () => weekMove(-1),
  },
  // the day beside the mail
  {
    id: 'next-day',
    t: 'Next Day',
    k: ['+'],
    when: dayBeside,
    run: () => dayMove(1),
  },
  {
    id: 'previous-day',
    t: 'Previous Day',
    k: ['-'],
    when: dayBeside,
    run: () => dayMove(-1),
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
    run: () => deleteEvent(),
    apply: (v) => removeEvent(mine(eventOf(v.target))),
  }),
  takes({
    id: 'edit-series',
    marked: guestsMarked,
    t: 'Edit Series',
    a: ['change series', 'repeat', 'recurring'],
    when: () => !!S.eventForm?.series && S.eventForm.kind !== 'series' && S.eventForm.kind !== 'theirs',
    inputs: schema(
      {
        target: ref('event', 'any date of the series'),
        ...EV,
        repeat: { ...REPEAT, description: 'a new rule for the series; leave out to keep its rule' },
      },
      ['target'],
    ),
    run: () => openSeries(),
    apply: async (v) => {
      const x = seriesDate(v.target);
      if (!v.repeat && [v.start, v.end, v.allDay].some((y) => y !== undefined)) {
        throw new Error('series time change needs repeat too.');
      }
      const d = await B.calSeries(x.id).catch(() => null),
        s = d?.series;
      if (!s) {
        throw new Error('series no load.');
      }
      // the series as the server has it (its stand-in for no title is none); given only a start, it keeps its length
      const upd = eventChanges(v, { ...s, title: s.title === '(no title)' ? '' : s.title }),
        span = v.repeat && spanOf(v, { start: s.start, end: s.end, allDay: s.allDay }),
        repeat = span && ruleOf(v, span);
      if (noEnd(repeat) && d.attendees?.some((a) => a.room)) {
        throw new Error('room no book a series with no end. give until or times.');
      }
      // the guests' answers kept; with a rule, the time and rule go out, and the single-date changes are lost
      return change(() =>
        changeEvent(x, { ...upd, attendees: d.attendees, ...(repeat && span && { ...span, repeat }) }, true),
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
    run: () => deleteEventSeries(),
    apply: (v) => removeEvent(seriesDate(v.target), true),
  }),
  // its key is a hint: Enter is the board's own (todo.ts)
  takes({
    id: 'edit-event',
    marked: guestsMarked,
    t: 'Edit Event',
    k: ['Enter'],
    a: ['open event', 'change event'],
    when: () => (S.screen === 'board' && !!evOf(S.todoSel)) || (S.screen === 'calendar' && !S.todoForm && !!weekPick()),
    inputs: schema({ target: ref('event', 'the event'), ...EV }, ['target']),
    run: () => void openEvent(String(evOf(S.todoSel)?.ev.id)),
    apply: (v) => {
      const x = mine(eventOf(v.target));
      return changeEvent(x, {
        ...eventChanges(v, x),
        ...spanOf(v, { start: x.start, end: x.end, allDay: !!x.allDay }),
      });
    },
  }),
  {
    id: 'toggle-calendar',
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
      run: () => answerInvite(invIdx(), x),
      apply: (v) => {
        const i = msgIndex(v.target),
          inv = S.msgs[i]?.invite;
        if (!inv) {
          throw new Error('no invite in that mail.');
        }
        refuse(inviteRefusal(inv));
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
      run: () => answerEvent(x),
      apply: (v) => {
        const e = eventOf(v.target);
        if (!theirs(e)) {
          throw new Error('own event. no rsvp.');
        }
        return rsvpEvent(e, x);
      },
    }),
  ),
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
    run: () => {
      const e = evOf(S.todoSel);
      return e && toggleEvDone(e.day, e.ev);
    },
    apply: (v) => {
      const x = eventOf(v.target);
      if (isAllDay(x)) {
        throw new Error('all-day event no tick.');
      }
      const day = dayKey(x.start);
      return isEvDone(day, x) === v.done ? undefined : toggleEvDone(day, x);
    },
  }),
  {
    id: 'refresh-calendar',
    t: 'Refresh Calendar',
    a: ['calendar sync'],
    run: () => {
      S.cal.days = new Map();
      void ensureCalDay(true);
    },
  },
]);
