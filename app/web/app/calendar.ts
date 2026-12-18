// ---------- calendar ----------
// Real calendar events (Microsoft 365 via EWS after "connect", Google directly), a day at a time,
// refreshed when older than 5 minutes; your local events show too.

import { onSettled } from 'solid-js';
import type { Answer, Backend, CalDetail, EventInput, Invite, Repeat, ShowAs } from '../api.ts';
import { calFail, errText, rsvpFail } from '../errors.ts';
import { everyText, isEvery, occurrences, parseEvery, type Series, strayDate, whenText } from '../repeat.ts';
import { dropsRoom, sameRoom } from '../rooms.ts';
import { type EventMails, type TodoMail, toSeries } from '../todos.ts';
import { addDays, dayEnd, dayKey, dayStart, keyDay, parseWhen, snapDay } from '../when.ts';
import { act } from './actions.ts';
import { leaveCompose, meAddr, stashReply } from './compose.ts';
import {
  B,
  type CAL_OPTS,
  type CalItem,
  type Conv,
  change,
  clock,
  DAY,
  type EventForm,
  isGmail,
  LS,
  M,
  type Mail1,
  minus,
  now,
  plus,
  root,
  S,
  ticks,
  toast,
  told,
} from './core.ts';
import { rememberRoom } from './rooms.ts';
import { SET } from './settings.tsx';
import { leaveTodoMail } from './thread.ts';
import { HPX, weekStartOf } from './week.tsx';

async function calStatus() {
  if (!S.cal.status) {
    let st: { connected: boolean; canConnect: boolean };
    try {
      st = await B.calStatus();
    } catch {
      st = { connected: false, canConnect: false };
    }
    change(() => {
      S.cal.status = st; // with no calendar, the "connect" prompt shows
    });
  }
  return S.cal.status;
}

// Days are fetched a range at a time (the week, or the day beside the mail) and kept 5 minutes.
export function ensureCalDay(force?: boolean) {
  return S.screen === 'calendar' || S.screen === 'board'
    ? ensureCalRange(weekStartOf(S.calDay), 7, force)
    : ensureCalRange(S.calDay, 1, force);
}

/** a reload's number (reloadCal): a load asked before it never lands */
let calGen = 0;

async function ensureCalRange(from: number, n: number, force?: boolean) {
  const st = await calStatus();
  if (!st?.connected) {
    return;
  }
  const days = Array.from({ length: n }, (_, i) => addDays(from, i));
  const need = days.filter((t) => {
    const k = dayKey(t),
      h = S.cal.days.get(k);
    return !S.cal.loading.has(k) && (force || !h || Date.now() - h.at > 5 * 60e3);
  });
  if (!need.length) {
    return;
  }
  change(() =>
    need.forEach((t) => {
      S.cal.loading = plus(S.cal.loading, dayKey(t));
    }),
  );
  const gen = calGen;
  let list: CalItem[] = [],
    failed: string | undefined;
  try {
    list = await B.calEvents(need[0] as number, dayEnd(need[need.length - 1] as number));
  } catch (e) {
    failed = String((e as Error).message || e);
  }
  if (gen !== calGen) {
    return; // asked before a reload, which asked its days again: what it has may be from before a change
  }
  // an all-day event sits on local midnights, whatever zone the server counted its dates in; a change on its way shows
  const snapped = list
    .flatMap((x) => pending(x) ?? [])
    .map((x) =>
      x.allDay ? { ...x, start: snapDay(x.start), end: Math.max(snapDay(x.end), addDays(snapDay(x.start), 1)) } : x,
    );
  change(() => {
    if (failed === undefined) {
      need.forEach((t) => {
        const e = dayEnd(t);
        S.cal.days = plus(S.cal.days, dayKey(t), {
          at: Date.now(),
          list: snapped.filter((x) => x.start < e && x.end > t),
        });
      });
      // mail kept on one date of a series, as before 2026-12-16, goes onto the series: once, as each date loads
      const had = LS.get<EventMails>('eventMails', {}),
        mails = toSeries(had, list);
      if (mails !== had) {
        try {
          LS.set('eventMails', mails);
        } catch {} // a full store: the next load tries again
      }
    } else if (/CAL_SIGNIN_NEEDED|CAL_NOT_CONNECTED/.test(failed)) {
      S.cal.status = { connected: false, canConnect: true };
    } else {
      // a day that failed keeps what it had, marked so the calendar says so; it is asked again in a minute (the
      // 5-minute rule) or by a refresh, not as the screen settles
      need.forEach((t) => {
        S.cal.days = plus(S.cal.days, dayKey(t), {
          at: Date.now() - 4 * 60e3,
          list: S.cal.days.get(dayKey(t))?.list ?? [],
          failed: true,
        });
      });
    }
    need.forEach((t) => {
      S.cal.loading = minus(S.cal.loading, dayKey(t));
    });
  });
}

export async function connectCalendar() {
  toast('sign-in window…');
  try {
    await (B.calConnect as NonNullable<Backend['calConnect']>)(); // only the desktop shows the button
    change(() => {
      S.cal.status = { connected: true, canConnect: true };
      S.cal.days = new Map();
    });
    toast('calendar connected.');
    void ensureCalDay(true);
  } catch (e) {
    toast(`calendar connect fail: ${errText(e)}`, 8000);
  }
}

/** events kept here (when no calendar is linked) */
export const events = () => LS.get<CalItem[]>('events', []);

export function eventDialog(at: { start?: number; end?: number } = {}) {
  const t = S.screen === 'thread' ? S.open : null;
  const guests = new Set<string>();
  if (t) {
    S.msgs.forEach((m) => {
      [m.from, ...(m.to || []), ...(m.cc || [])].forEach((p) => {
        if (p?.address && p.address.toLowerCase() !== meAddr()) {
          guests.add(p.address);
        }
      });
    });
  }
  S.todoForm = null; // one form in the pane at a time
  S.eventForm = {
    kind: 'new',
    title: t ? t.subject.replace(/^((re|fwd?|vs|aw|sv):\s*)+/i, '') : '',
    guests: [...guests].join(', '),
    when: '',
    where: '',
    notes: '',
    start: at.start,
    end: at.end,
    showAs: 'busy',
    fresh: true,
  };
  M.paneBefore = S.pane;
  if (S.screen !== 'calendar') {
    S.pane = 'calendar';
  }
  onSettled(() => {
    root.querySelector<HTMLInputElement>('[data-e="title"]')?.focus();
  });
}

// When the event is: the typed time, else the next half hour; 30 minutes unless a length is typed.
// "every …" is a series: its first time, and repeat.
type Times = { ok: boolean; start: number; end: number; allDay: boolean; repeat?: Repeat };

export function eventTimes(f: EventForm): Times {
  const kept = f.whole?.repeat;
  if (kept && f.start != null && !whenChanged(f)) {
    // Edit Series on a rule every … can't say: its first time and its rule, as loaded
    return { ok: true, start: f.start, end: f.end ?? f.start, allDay: !!f.allDay, repeat: kept };
  }
  if (isEvery(f.when)) {
    const s = parseEvery(f.when, new Date(now()));
    return s ? { ok: true, ...s } : { ...eventTimes({ ...f, when: '' }), ok: false };
  }
  if (!f.when.trim() && f.start) {
    return { ok: true, start: f.start, end: f.end || f.start + 30 * 60e3, allDay: !!f.allDay };
  }
  const p = f.when.trim() ? parseWhen(f.when, new Date(now()), 9) : null;
  if (p?.days) {
    return { ok: true, start: p.days.from, end: p.days.to, allDay: true };
  }
  if (p?.end) {
    return { ok: true, start: p.start, end: p.end, allDay: false };
  }
  const start = p
    ? p.start
    : (() => {
        const d = new Date(now());
        d.setMinutes(d.getMinutes() < 30 ? 30 : 60, 0, 0);
        return d.getTime();
      })();
  return { ok: !f.when.trim() || !!p, start, end: start + (p?.minutes || 30) * 60e3, allDay: false };
}

/** a rule with neither until nor a count */
export const noEnd = (r?: Repeat) => !!r && r.until == null && r.count == null;

/** why an event can't be saved, or '': it needs a name, and a room books no series with no end. The form's toast and
 * a plan step's error */
export const eventRefusal = (title: string, repeat?: Repeat, room?: boolean) =>
  !title.trim()
    ? 'event need name.'
    : room && noEnd(repeat)
      ? 'room no book a series with no end. give until or times.'
      : '';

/** why a rule can't be made a series, or '': Outlook and Google keep only until, so a count beside it would be lost,
 * and a series is made only in the linked calendar. The form's line under when and a plan step's error */
export const ruleRefusal = (r?: Repeat) =>
  r?.until != null && r.count != null
    ? 'until or times. not both.'
    : S.cal.status?.connected === true
      ? ''
      : 'repeat need calendar connected.';

/** a series' skip or move date that isn't one of its dates: refused before anything goes out, so no series, no invites */
function refuseStray(s: Series) {
  const t = strayDate(s);
  if (t !== null) {
    throw new Error(`series has no ${dayKey(t)}.`);
  }
}

/** Outlook (Exchange) puts a month without the series' day on its last day; Google skips it (occurrences' lastDay) */
export const lastDay = () => S.account?.provider === 'microsoft';

/** Edit Series without every … in when: the line under it, and the start of the refusal on save */
const NEED_EVERY = 'series need “every …”.';

/** Edit Series with when no longer as loaded: the time and rule go out, and single-date changes are lost */
export const whenChanged = (f: EventForm) => !!f.whole && f.when.trim() !== f.whole.whenWas.trim();

/** the day the view follows while the form is open: what's typed, or null to stay */
export function formDay(f: EventForm): number | null {
  if (f.kind === 'series' && !whenChanged(f)) {
    return null; // Edit Series as loaded: the date it was opened from stays, not the series' first
  }
  const t = eventTimes(f);
  return t.ok ? dayStart(t.start) : null;
}

/** why the form's "every …" can't be saved as a series, or '': the line under when and the toast on save */
export function seriesRefusal(f: EventForm): string {
  if (f.kind === 'series') {
    if (!whenChanged(f)) {
      return ''; // as loaded: the rule stays
    }
    if (!isEvery(f.when)) {
      return NEED_EVERY;
    }
  } else if (!isEvery(f.when)) {
    return '';
  } else if (f.id) {
    return '“every …” only on new event or Edit Series.'; // before parsing: one date, or an event that exists
  }
  const t = eventTimes(f);
  if (!t.ok) {
    return 'every? “every tue 13.30 until feb 2”';
  }
  return ruleRefusal(t.repeat);
}

/** makes a series in the linked calendar, then its skipped and moved dates */
async function createSeries(ev: EventInput & { repeat: Repeat }): Promise<{ id: string; series?: string }> {
  refuseStray({ ...ev, allDay: !!ev.allDay });
  return B.calCreate(ev);
}

const sent = (n: number) => (n ? ` ${n} invite${n > 1 ? 's' : ''} sent.` : '');

/** an open event can take mail: one there (a series' date, or Edit Series, takes the series'), or a new one, held till
 * it is saved (a new series' then goes on every date) */
export const takesMail = (f?: EventForm | null) => !!f;

export function closeEvent() {
  S.eventForm = null;
  M.invFor = null;
  if (S.screen !== 'calendar') {
    S.pane = M.paneBefore || S.pane;
  }
}

// the mail held on a new event, kept under its id now it has one (dude only: no B.cal*). On a full store the event is
// made all the same, and this gives the note its toast adds
function keepMails(id: string, mails?: TodoMail[]) {
  try {
    if (mails?.length) {
      LS.set('eventMails', { ...LS.get<EventMails>('eventMails', {}), [id]: mails });
    }
    return '';
  } catch {
    return ' storage full: mail not on it.';
  }
}

export async function saveEvent() {
  const f = S.eventForm;
  if (!f) {
    return;
  }
  const tm = eventTimes(f),
    unnamed = eventRefusal(f.title);
  if (unnamed) {
    toast(unnamed);
    root.querySelector<HTMLInputElement>('[data-e="title"]')?.focus();
    return;
  }
  const no = seriesRefusal(f);
  if (no) {
    toast(no === NEED_EVERY ? `${no} to stop it: Delete Series, or until.` : no);
    return;
  }
  if (!tm.ok) {
    toast(`time? like “fri ${clock(14)} 1 h” or “dec 9 - 11”`);
    return;
  }
  const ev: EventInput & { id: string } = {
    id: `ev${Date.now()}`,
    title: f.title.trim(),
    start: tm.start,
    end: tm.end,
    allDay: tm.allDay,
    ...(f.showAs ? { showAs: f.showAs } : {}),
    where: f.where,
    notes: f.notes,
    guests: guestsOf(f.guests),
  };
  const roomChanged = !sameRoom(f.room, f.roomWas),
    roomNo = eventRefusal(f.title, tm.repeat, !!f.room && (roomChanged || (!!f.roomWas && whenChanged(f))));
  if (roomNo) {
    toast(roomNo); // a new series or Edit Series: the form stays
    return;
  }
  if (f.room) {
    rememberRoom(f.room);
  }
  S.eventForm = null;
  S.calDay = formDay(f) ?? S.calDay;
  M.calScroll = undefined;
  if (S.screen !== 'calendar') {
    S.pane = 'calendar';
    LS.cache('pane', S.pane);
  }
  if (tm.repeat && f.kind !== 'series') {
    // a new series: back as typed if it fails
    return createEvent({ ...ev, repeat: tm.repeat, ...(f.room ? { room: f.room } : {}) }, f.mails).catch(() =>
      change(() => {
        S.eventForm = { ...f };
      }),
    );
  }
  if (f.kind === 'new') {
    return createEvent(f.room ? { ...ev, room: f.room } : ev, f.mails);
  }
  const x = { id: f.id as string, server: f.kind !== 'local', series: f.series };
  if (f.kind === 'local') {
    return changeEvent(x, ev);
  }
  const upd = {
    ...ev,
    notes: f.loaded || f.typed?.notes ? ev.notes : undefined, // never loaded (slow or failed): the server keeps its notes
    guests: f.typed?.guests ? ev.guests : undefined,
    attendees: f.attendees,
    room: roomChanged ? (f.room ?? null) : undefined,
  };
  if (f.kind !== 'series') {
    return changeEvent(x, upd);
  }
  // a series' time and rule only when the when text changed: a title or the like keeps the single-date changes
  const { id: _, start, end, allDay, ...keep } = upd;
  return changeEvent(x, whenChanged(f) ? { ...keep, start, end, allDay, repeat: tm.repeat } : keep, true);
}

/** the addresses in a guests line */
export const guestsOf = (text: string) => text.match(/[^\s<>,;"]+@[^\s<>,;"]+/g) || [];

/** a new event in the linked calendar, which sends the invitations (with repeat: a series); with no calendar, one kept
 * here and invited by mail. mails: kept on it. The form's and a plan step's action: it moves no view, and a failure
 * throws (told) */
export async function createEvent(ev: EventInput & { id: string }, mails?: TodoMail[]): Promise<void> {
  const r = ev.repeat;
  if (r) {
    try {
      const made = await createSeries({ ...ev, repeat: r }),
        noMail = made.series ? keepMails(made.series, mails) : mails?.length ? ' mail not kept. attach again.' : '';
      void ensureCalDay(true);
      const n = noEnd(r) ? 0 : occurrences({ ...ev, allDay: !!ev.allDay, repeat: r }, Infinity, lastDay()).length;
      toast(
        `series in calendar. ${noEnd(r) ? 'no end.' : `${n} ${n === 1 ? 'time' : 'times'}.`}${sent(ev.guests.length)}${noMail}`,
      );
    } catch (e) {
      told(calFail('series fail', e), 8000);
    }
    return;
  }
  const st = await calStatus();
  if (st?.connected) {
    try {
      const made = await B.calCreate(ev),
        noMail = keepMails(made.id, mails);
      void ensureCalDay(true);
      toast(`event in calendar.${sent(ev.guests.length)}${noMail}`);
      return;
    } catch (e) {
      if (/CAL_SIGNIN_NEEDED/.test(String((e as Error).message))) {
        change(() => {
          S.cal.status = { connected: false, canConnect: true };
        });
      }
      toast('calendar no take it. sending invite by mail.');
    }
  }
  const { room: _room, ...here } = ev; // a room is booked only by the calendar
  LS.set('events', [...events(), here]);
  const noMail = keepMails(ev.id, mails);
  try {
    await B.invite(here);
    toast(
      (ev.guests.length
        ? `invite sent. ${ev.guests.length} ${ev.guests.length > 1 ? 'guests' : 'guest'}.`
        : 'event made. invite in your mail.') + noMail,
    );
  } catch (e) {
    told(`event kept. invite fail: ${errText(e)}${noMail}`);
  }
}

/** changes sent and not answered yet: one event's by its id, as saved; a whole series' by its series, each date with
 * its own times, or off the week when the times change (null: they come with the reload after the answer). The week
 * and a form opened again show them, so a save again never sends what was there before */
const saving = new Map<string, { as: Partial<CalItem> | null }>();

/** x as the changes on their way leave it; null: off the week for now */
const pending = (x: CalItem): CalItem | null => {
  const s = saving.get(x.id) ?? (x.series === undefined ? undefined : saving.get(x.series));
  return s ? s.as && { ...x, ...s.as } : x;
};

/** the loaded days with the changes on their way: each changed event in the days it now spans; inside change() */
function showSaving() {
  const moved = new Map<string, CalItem | null>();
  for (const d of S.cal.days.values()) {
    for (const x of d.list) {
      if (pending(x) !== x) {
        moved.set(x.id, pending(x));
      }
    }
  }
  S.cal.days = new Map(
    [...S.cal.days].map(([k, d]) => {
      const t = keyDay(k),
        e = dayEnd(t),
        here = [...moved.values()].filter((x): x is CalItem => !!x && x.start < e && x.end > t);
      return [k, { ...d, list: [...d.list.filter((x) => !moved.has(x.id)), ...here] }];
    }),
  );
}

/** an event of yours changed (whole: every date of the series x is a date of), as upd gives it: what it leaves out
 * stays, and a series' time and rule change only with start. The form's and a plan step's action: it moves no view, and
 * a failure throws (told). Inside change() */
export async function changeEvent(
  x: { id: string; server?: boolean; series?: string },
  upd: Partial<EventInput>,
  whole = false,
): Promise<void> {
  if (!x.server) {
    // kept here
    const given = Object.fromEntries(Object.entries(upd).filter(([, v]) => v !== undefined));
    LS.set(
      'events',
      events().map((e) => (e.id === x.id ? { ...e, ...given, id: e.id } : e)),
    );
    toast('event changed.');
    return;
  }
  if (whole && upd.repeat && upd.start !== undefined && upd.end !== undefined) {
    refuseStray({ start: upd.start, end: upd.end, allDay: !!upd.allDay, repeat: upd.repeat }); // as a new series
  }
  const key = whole ? (x.series as string) : x.id,
    { id: _id, attendees: _att, room: _room, repeat: _rep, ...shown } = upd, // what the week and the form show of it
    { start: _s, end: _e, allDay: _a, ...same } = shown, // what every date of a series shows the same
    as = whole ? (upd.start === undefined ? same : null) : shown,
    mine = { as: as && Object.fromEntries(Object.entries(as).filter(([, v]) => v !== undefined)) };
  saving.set(key, mine);
  showSaving();
  try {
    await (whole ? B.calUpdateSeries(x.id, upd) : B.calUpdate(x.id, upd as EventInput));
    toast(whole ? 'series changed.' : 'event changed.');
  } catch (e) {
    told(calFail('change fail', e), 8000);
  } finally {
    if (saving.get(key) === mine) {
      saving.delete(key); // a save again since: its own answer ends it
    }
    reloadCal();
  }
}

export function dayMove(d: number) {
  S.calDay = dayStart(S.calDay + d * DAY + 2 * 3600e3);
}

export function findEvent(id: string): CalItem | null {
  for (const d of S.cal.days.values()) {
    const x = (d.list || []).find((e) => e.id === id);
    if (x) {
      return x;
    }
  }
  return events().find((e) => e.id === id) || null;
}

const RESP: Record<string, Answer> = { Accept: 'yes', Tentative: 'maybe', Decline: 'no' };

// The show-as choices the form offers: Google has free and busy only.
export const showChoices = (): ShowAs[] =>
  isGmail() ? ['free', 'busy'] : ['free', 'maybe', 'busy', 'away', 'elsewhere'];

export function setShowAs(x: ShowAs) {
  if (S.eventForm) {
    S.eventForm.showAs = x;
  }
}

/** someone else's meeting: you answer it, not change it */
export const theirs = (x: CalItem) => !!(x.server && x.isMeeting && !x.isOrganizer);

/** the form for an event as the loaded list has it: what openEvent opens, and a plan step's change or delete */
export function formFor(x: CalItem): EventForm {
  return {
    kind: theirs(x) ? 'theirs' : x.server ? 'server' : 'local',
    id: x.id,
    series: x.series,
    title: x.title,
    when: '',
    start: x.start,
    end: x.end,
    allDay: !!x.allDay,
    showAs: x.showAs,
    where: x.where || '',
    notes: x.notes || '',
    guests: (x.guests || []).join(', '),
    organizer: x.organizer || '',
    response: x.response,
    said: RESP[x.response ?? ''] || '',
    fresh: true,
  };
}

// An event you click: yours open to change; other people's meetings show what they are, to answer.
export async function openEvent(id: string) {
  if (id === 'inv') {
    return; // the invitation's own box answers it
  }
  const x = findEvent(id);
  if (!x) {
    return;
  }
  const readOnly = theirs(x),
    was = saving.get(id)?.as;
  S.todoForm = null;
  S.eventForm = formFor(x);
  if (was) {
    // a change on its way: its notes and guests stay as sent when the server's (maybe older) details come in
    S.eventForm.typed = { notes: was.notes !== undefined, guests: was.guests !== undefined };
  }
  M.paneBefore = S.pane;
  if (S.screen !== 'calendar') {
    S.pane = 'calendar';
  }
  const f = S.eventForm,
    whereAt = f.where;
  if (!x.server) {
    return;
  }
  try {
    const d = await B.calDetail(f.id as string);
    if (S.eventForm !== f || !d) {
      return;
    }
    change(() => fillDetail(f, d, readOnly, whereAt));
  } catch (e) {
    if (S.eventForm === f) {
      toast(`event details no load: ${errText(e)}`); // its notes and guests aren't shown, and a save keeps the server's
    }
  }
}

/** what calDetail (or calSeries) told, into the form; inside change() */
function fillDetail(f: EventForm, d: CalDetail, readOnly: boolean, whereAt: string): void {
  const orgMail = String(d.organizer?.email || '').toLowerCase();
  const roomWas = (d.attendees || []).find((a) => a.room),
    room = roomWas && { name: roomWas.name, address: roomWas.email };
  const others = (d.attendees || []).filter(
    (a) =>
      !a.room && String(a.email).toLowerCase() !== meAddr() && (!readOnly || String(a.email).toLowerCase() !== orgMail),
  );
  if (!f.typed?.notes) {
    f.notes = d.notes || ''; // a change elsewhere (say show as) keeps the server's notes
  }
  f.attendees = d.attendees;
  f.loaded = true;
  f.roomWas = room && { ...room, status: roomWas.status };
  // where typed in before this came: keep the room only as an edit then would have
  if (f.room === undefined && room && (f.where === whereAt || !dropsRoom(whereAt, f.where, room))) {
    f.room = room;
  }
  if (!f.typed?.guests) {
    f.guests = readOnly ? others.map((a) => a.name || a.email).join(', ') : others.map((a) => a.email).join(', ');
  }
  if (d.organizer) {
    f.organizer = d.organizer.name || d.organizer.email;
  }
  f.fresh = false; // filled in: no sliding in again
}

// Edit Series: the form changes the whole series the open date belongs to, its rule as every … text.
export async function openSeries() {
  const f = S.eventForm;
  if (!f?.id || !f.series || f.kind === 'series' || f.kind === 'theirs') {
    return;
  }
  const { id, series } = f,
    d = await B.calSeries(id).catch(() => null),
    s = d?.series;
  if (S.eventForm !== f) {
    return;
  }
  if (!d || !s) {
    toast('series no load.');
    return;
  }
  change(() => {
    const every = s.repeat && everyText({ ...s, repeat: s.repeat });
    const when = every || whenText(s); // a rule every … can't say: its first time, and the rule stays as it is
    S.eventForm = {
      kind: 'series',
      id,
      series,
      whole: { whenWas: when, elsewhere: !every, repeat: (!every && s.repeat) || undefined },
      title: s.title === '(no title)' ? '' : s.title, // the server's stand-in for none: never saved as the title
      when,
      start: s.start,
      end: s.end,
      allDay: s.allDay,
      showAs: s.showAs,
      where: s.where,
      notes: '',
      guests: '',
    };
    fillDetail(S.eventForm, d, false, s.where);
  });
}

// Delete Event; whole: Delete Series, every date of the open date's series (Edit Series' delete button too).
export function deleteEvent(whole = S.eventForm?.kind === 'series') {
  const f = S.eventForm;
  if (!f?.id || f.kind === 'theirs' || (whole && !f.series)) {
    return;
  }
  S.eventForm = null;
  return removeEvent({ id: f.id, server: f.kind !== 'local', series: f.series }, whole);
}

/** an event of yours deleted (whole: its series); guests get a cancellation. The form's and a plan step's action: it
 * moves no view, and a failure throws (told). Inside change() */
export async function removeEvent(x: { id: string; server?: boolean; series?: string }, whole = false) {
  if (!x.server) {
    LS.set(
      'events',
      events().filter((e) => e.id !== x.id),
    );
    toast('event gone.');
    return;
  }
  const gone = (e: CalItem) => (whole ? e.series === x.series : e.id === x.id);
  S.cal.days = new Map([...S.cal.days].map(([k, d]) => [k, { ...d, list: (d.list || []).filter((e) => !gone(e)) }]));
  try {
    await (whole ? B.calDeleteSeries(x.id) : B.calDelete(x.id));
    toast(whole ? 'series gone.' : 'event gone.');
  } catch (e) {
    told(`delete fail: ${errText(e)}`, 8000);
  } finally {
    reloadCal();
  }
}

export const deleteEventSeries = () => deleteEvent(true);

/** the calendar asked again: every day shown is dropped and loads anew */
function reloadCal() {
  calGen++;
  change(() => {
    S.cal.days = new Map();
    S.cal.loading = new Set(); // asked again, not skipped as on their way
  });
  void ensureCalDay(true);
}

const SAID: Record<Answer, string> = { yes: 'going.', maybe: 'maybe.', no: 'not going.' };

/** the open meeting of someone else's answered */
export function answerEvent(ans: Answer) {
  const f = S.eventForm;
  if (f?.kind !== 'theirs') {
    return;
  }
  const before = f.said;
  f.said = ans; // the buttons follow it
  return rsvpEvent({ id: f.id as string, title: f.title }, ans).catch(() =>
    change(() => {
      f.said = before;
    }),
  );
}

/** someone else's meeting answered; its organizer is told. The form's and a plan step's action: it moves no view, and a
 * failure throws (told) */
export async function rsvpEvent(x: { id: string; title: string }, ans: Answer) {
  toast('telling…');
  try {
    await B.rsvp(
      S.account && S.account.provider === 'google' ? { gid: x.id, title: x.title } : { ews: x.id, title: x.title },
      ans,
      S.account?.name || '',
    );
    toast(`${SAID[ans]} organizer told.`);
    reloadCal();
  } catch (e) {
    told(rsvpFail(e), 8000);
  }
}

// Mail, calendar and board (todo.ts): 1, 2 and 3, like the buttons on the left. From the board,
// 1 still goes back to the mail you came from.
export function goCal() {
  if (S.screen === 'calendar') {
    return;
  }
  leaveMail('board');
  S.mmMonth = null;
  M.calScroll = undefined;
  S.screen = 'calendar';
}

/** Leaving for the calendar or the board: a message being written is kept, and 1 comes back to the mail screen
 * left here. Coming from the other of the two (other) keeps the one it saved. */
export function leaveMail(other: 'calendar' | 'board') {
  if (S.screen === 'compose') {
    leaveCompose();
  }
  if (S.screen === 'thread') {
    stashReply();
  }
  leaveTodoMail(); // left by another way than Esc (or the mail was left before)
  if (S.screen !== other) {
    M.calFrom = { screen: S.screen === 'thread' ? 'thread' : 'list', open: S.open, msgs: S.msgs };
  }
  S.composer = null;
  S.eventForm = null;
}

export function goMail() {
  if (S.screen === 'settings') {
    S.screen = 'list'; // its Esc too
    return;
  }
  if (S.screen !== 'calendar' && S.screen !== 'board') {
    return;
  }
  const b = M.calFrom || { screen: 'list' };
  S.eventForm = null;
  S.screen = b.screen === 'thread' && b.open ? 'thread' : 'list';
  if (S.screen === 'thread') {
    S.open = b.open as Conv;
    S.msgs = b.msgs as Mail1[];
  }
}

/** the calendar on t's day, scrolled to an hour before t (an invitation's start) */
export function showTime(t: number) {
  S.calDay = dayStart(t);
  M.calScroll = Math.max(0, (new Date(t).getHours() - 1) * HPX);
}

export function weekMove(n: number) {
  S.calDay = addDays(weekStartOf(S.calDay), 7 * n);
  S.mmMonth = null;
}

export function calToday() {
  S.calDay = dayStart(Date.now());
  S.mmMonth = null;
  M.calScroll = undefined;
}

export function setCalOpt(k: keyof typeof CAL_OPTS, v: boolean) {
  LS.set(`cal:${k}`, v);
  S.mmMonth = null;
}

// Pressing on an empty spot of a day makes an event there; dragging sets how long (15-minute steps).
export function startDrag(e: MouseEvent, day: number) {
  if (e.button !== 0 || (e.target as Element).closest('.cal-ev')) {
    return;
  }
  const col = e.currentTarget as HTMLElement;
  e.preventDefault();
  const at = (y: number) => {
    const r = col.getBoundingClientRect(),
      m = Math.max(0, Math.min(24 * 60, Math.floor(((y - r.top) / HPX) * 4) * 15)),
      d = new Date(day);
    d.setMinutes(m);
    return d.getTime();
  };
  const a = at(e.clientY);
  let b = a + 30 * 60e3,
    moved = false;
  // the block being drawn: week.jsx shows S.drag in its day
  const draw = () =>
    change(() => {
      S.drag = { day, start: Math.min(a, b), end: Math.max(b, a + 15 * 60e3) };
    });
  draw();
  const move = (ev: MouseEvent) => {
    if (Math.abs(ev.clientY - e.clientY) > 4) {
      moved = true;
    }
    if (moved) {
      b = at(ev.clientY + HPX / 8);
      if (b <= a) {
        b = a + 15 * 60e3;
      }
      draw();
    }
  };
  const up = () => {
    document.removeEventListener('mousemove', move);
    document.removeEventListener('mouseup', up);
    change(() => {
      S.drag = null;
      eventDialog({ start: a, end: moved ? Math.max(b, a + 15 * 60e3) : a + 30 * 60e3 });
    });
  };
  document.addEventListener('mousemove', move);
  document.addEventListener('mouseup', up);
}

// ---------- invitations ----------
const ANS: Record<string, Answer> = { ACCEPTED: 'yes', TENTATIVE: 'maybe', DECLINED: 'no' };

export function invIdx() {
  if (S.screen !== 'thread') {
    return -1;
  }
  for (let i = S.msgs.length - 1; i >= 0; i--) {
    const v = S.msgs[i]?.invite;
    if (v && !v.cancelled && !v.pending) {
      return i;
    }
  }
  return -1;
}

export const invOf = () => {
  const i = invIdx();
  return i < 0 ? null : (S.msgs[i]?.invite ?? null);
};

export function rsvpOf(v: Invite): Answer | '' {
  const said = LS.get<Record<string, Answer>>('rsvp', {})[(v.uid || v.ews) as string]; // as before: no id at all reads key "undefined"
  if (said) {
    return said;
  }
  const mine = (v.attendees || []).find((a) => String(a.email).toLowerCase() === meAddr());
  return ANS[v.my ?? ''] || (mine ? ANS[mine.status] || '' : '');
}

const meetings = new Map<string, Invite | 'busy' | 'fail'>(); // Outlook item id -> invitation read from the calendar

/** signed out: none of the account's calendar stays, nor a read of it still on its way (it never answers); inside change() */
export function forgetCalendar() {
  meetings.clear();
  saving.clear();
  S.cal.days = new Map();
  S.cal.loading = new Set();
  S.cal.status = null;
}

export const meetingOf = (id: string | undefined) => {
  ticks(); // filled in outside the store
  return meetings.get(id as string);
};

async function fillMeeting(m: Mail1) {
  const id = m.invite?.ews as string;
  if (meetings.has(id)) {
    const got = meetings.get(id);
    if (got && typeof got === 'object') {
      change(() => {
        m.invite = got; // read already: no longer pending
      });
    }
    return;
  }
  // the conversation may have been reloaded meanwhile: find its message by the invite's id
  const redraw = () =>
    change(() => {
      for (const x of S.msgs) {
        const got = meetings.get(id);
        if (x.invite?.ews === id && got && typeof got === 'object') {
          x.invite = got;
        }
      }
    });
  const st = await calStatus();
  if (!st?.connected || !B.meeting) {
    return redraw(); // shows "connect"
  }
  meetings.set(id, 'busy');
  try {
    const got = await B.meeting(id);
    meetings.set(id, got || 'fail');
  } catch {
    meetings.set(id, 'fail');
  }
  redraw();
}

// An Outlook invite on screen (in an open message) is read from the calendar: asked after each change (settle).
export function readInvites() {
  if (S.screen !== 'thread') {
    return;
  }
  const st = S.cal.status;
  S.msgs.forEach((m, i) => {
    if (m.draft || !S.expanded.has(i) || !m.invite?.pending) {
      return;
    }
    if (!(st && !st.connected) && meetings.get(m.invite.ews as string) !== 'fail') {
      void fillMeeting(m);
    }
  });
}

/** why an invitation can't be answered, or '' */
export const inviteRefusal = (v: Invite) => (v.cancelled ? 'event cancelled. nothing to rsvp.' : '');

export async function answerInvite(i: number, ans: Answer) {
  // the button's message, or (if the conversation was reloaded meanwhile) the newest invitation in it
  let m = S.msgs[i];
  if (!m?.invite) {
    i = invIdx();
    m = S.msgs[i];
  }
  let v = m?.invite;
  if (!v) {
    told('no invite here.');
  }
  const no = inviteRefusal(v);
  if (no) {
    told(no);
  }
  if (v.pending) {
    // an Outlook invite still being read: read it now
    try {
      const id = v.ews as string;
      const got = await (B.meeting as NonNullable<Backend['meeting']>)(id);
      if (got) {
        meetings.set(id, got);
        change(() => {
          m.invite = got;
        });
        v = m.invite;
      }
    } catch (e) {
      told(`invite no read: ${errText(e)}`, 8000);
    }
    if (!v || v.pending) {
      told('invite no read. connect calendar first.', 8000);
    }
  }
  const key = (v.uid || v.ews) as string;
  const before = LS.get<Record<string, Answer>>('rsvp', {})[key];
  const keep = (x: Answer | undefined) => {
    const map = LS.get<Record<string, Answer>>('rsvp', {});
    if (x) {
      map[key] = x;
    } else {
      delete map[key];
    }
    LS.set('rsvp', map);
  };
  keep(ans); // the buttons follow what's kept

  toast('telling…');
  try {
    const r = await B.rsvp(v, ans, S.account?.name || '');
    toast(SAID[ans] + (r && r.via === 'calendar' ? ' calendar updated.' : ' organizer told.'));
    if (SET().rsvpAndDone && S.open) {
      void act('done', [S.open], true);
    }
    reloadCal();
  } catch (e) {
    keep(before);
    told(rsvpFail(e), 8000);
  }
}
