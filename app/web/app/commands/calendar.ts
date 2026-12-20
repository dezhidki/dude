// ---------- calendar commands ----------
// The week's and the day pane's commands, events and invitations.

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
import { everyText, occurrences, whenText } from '../../repeat.ts';
import { dayKey } from '../../when.ts';
import {
  answerEvent,
  calToday,
  changeEvent,
  connectCalendar,
  createEvent,
  dayMove,
  deleteEvent,
  ensureCalDay,
  eventDialog,
  eventRefusal,
  findEvent,
  goCal,
  guestsOf,
  lastDay,
  openEvent,
  openSeries,
  removeEvent,
  rsvpEvent,
  ruleRefusal,
  saveEvent,
  setCalOpt,
  showChoices,
  theirs,
  weekMove,
} from '../calendar.ts';
import { B, calOpt, change, type EventForm, LS, MOD, S, toast } from '../core.ts';
import { answerInvite, invIdx, inviteRefusal, invOf } from '../invites.ts';
import { openCmd } from '../layer.tsx';
import { SET, setSetting } from '../settings.tsx';
import { evOf, isEvDone, pickEvent, toggleEvDone, weekPick } from '../todo.ts';
import { isAllDay } from '../week.tsx';
import { table, takes } from './command.ts';
import { addrs, DONE, eventOf, mine, msgIndex, refuse, seriesDate } from './direct.ts';

/** the three answers to an invitation: the palette's word, and other words it's found by */
const ANSWERS: [Answer, string, string[]][] = [
  ['yes', 'Yes', ['accept', 'going']],
  ['maybe', 'Maybe', ['tentative']],
  ['no', 'No', ['decline', 'not going']],
];

/** who a change or a delete of an event in the linked calendar mails: its guests and the guests given (one kept here
 * mails no one). A meeting whose guests aren't loaded: "its guests" */
function guestsTold(v: { target: string; guests?: string[] }): string[] {
  const x = findEvent(v.target);
  if (!x?.server) {
    return [];
  }
  const had = x.guests?.length ? x.guests : x.isMeeting ? ['its guests'] : [];
  return [...new Set([...had, ...guestsOf(addrs(v.guests))])];
}

/** an RSVP mails its answer to the organizer */
const ANSWER = { what: 'answer', always: true } as const;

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
  const title = (v.title ?? x.title).trim(),
    no = eventRefusal(title);
  if (no) {
    throw new Error(no);
  }
  return {
    title,
    showAs: showAsOf(v) ?? x.showAs,
    where: v.where ?? x.where ?? '',
    notes: v.notes,
    guests: v.guests && guestsOf(addrs(v.guests)),
  };
}

/** a plan step's repeat as the rule of a series whose first date is s; a series is made only in the linked calendar */
function ruleOf(v: { repeat?: ValueOf<typeof REPEAT> }, s: Span): Repeat | undefined {
  if (v.repeat === undefined) {
    return undefined;
  }
  const r = repeatOf(v.repeat, s),
    no = ruleRefusal(r);
  if (no) {
    throw new Error(no);
  }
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
    mails: { what: 'invites', to: (v) => guestsOf(addrs(v.guests)) },
    t: 'Create Event',
    k: ['B'],
    a: ['calendar', 'meeting', 'invite', 'schedule'],
    inputs: schema({ ...EV, repeat: REPEAT }, ['title', 'start']),
    run: () => eventDialog(),
    // with guests and no send said: the form, filled, as a draft is; saving it sends the invites
    prepare: (v) => {
      const s = spanOf(v),
        repeat = ruleOf(v, s),
        when = repeat ? everyText({ ...s, repeat }) : whenText(s);
      if (when === null) {
        throw new Error('form no say this repeat. say send, or type it in form.');
      }
      eventDialog();
      Object.assign(S.eventForm as EventForm, {
        ...s,
        title: v.title,
        when,
        where: v.where ?? '',
        notes: v.notes ?? '',
        guests: guestsOf(addrs(v.guests)).join(', '),
        showAs: showAsOf(v) ?? 'busy',
      });
      toast('event ready. check it. save sends invites.');
    },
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
    when: () => !!S.eventForm && !S.todoForm, // an open event takes mail (a new one holds it till it is saved)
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
    mails: { what: 'cancellations', to: guestsTold },
    t: 'Delete Event',
    a: ['remove event', 'cancel event'],
    when: () => !!S.eventForm?.id && S.eventForm.kind !== 'theirs',
    inputs: schema({ target: ref('event', 'the event') }, ['target']),
    run: () => deleteEvent(),
    apply: (v) => removeEvent(mine(eventOf(v.target))),
  }),
  takes({
    id: 'edit-series',
    mails: { what: 'updates', to: guestsTold },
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
      const no = eventRefusal(
        upd.title,
        repeat,
        d.attendees?.some((a) => a.room),
      );
      if (no) {
        throw new Error(no);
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
    mails: { what: 'cancellations', to: guestsTold },
    t: 'Delete Series',
    a: ['remove series', 'cancel series', 'recurring'],
    when: () => !!S.eventForm?.series && S.eventForm.kind !== 'theirs',
    inputs: schema({ target: ref('event', 'any date of the series') }, ['target']),
    run: () => deleteEvent(true),
    apply: (v) => removeEvent(seriesDate(v.target), true),
  }),
  // its key is a hint: Enter is the board's own (todo.ts)
  takes({
    id: 'edit-event',
    mails: { what: 'updates', to: guestsTold },
    t: 'Edit Event',
    k: ['Enter'],
    a: ['open event', 'change event'],
    when: () => (S.screen === 'board' && !!evOf(S.todoSel)) || (S.screen === 'calendar' && !S.todoForm && !!weekPick()),
    inputs: schema({ target: ref('event', 'the event'), ...EV }, ['target']),
    run: () => void openEvent(String(evOf(S.todoSel)?.ev.id)),
    apply: async (v) => {
      const x = mine(eventOf(v.target)),
        upd = { ...eventChanges(v, x), ...spanOf(v, { start: x.start, end: x.end, allDay: !!x.allDay }) };
      // the calendar writes the guests back as given: those already asked keep their answers, as the form's do
      const d = v.guests && x.server ? await B.calDetail(x.id).catch(() => null) : undefined;
      if (d === null) {
        throw new Error('event no load.');
      }
      return change(() => changeEvent(x, { ...upd, attendees: d?.attendees }));
    },
  }),
  {
    id: 'toggle-calendar',
    t: 'Show or Hide Calendar',
    k: ['0'],
    a: ['calendar', 'agenda', 'open day', 'day view'],
    run: () => {
      if (S.screen === 'board') {
        S.boardSide = !S.boardSide; // the board's own pane, not the mail's day pane
        return;
      }
      S.pane = S.pane === 'calendar' ? 'contact' : 'calendar';
      LS.cache('pane', S.pane);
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
      mails: {
        ...ANSWER,
        to: (v) => [S.msgs.find((m) => m.id === v.target)?.invite?.organizer?.email || 'the organizer'],
      },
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
      mails: { ...ANSWER, to: (v) => [findEvent(v.target)?.organizer || 'the organizer'] },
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
