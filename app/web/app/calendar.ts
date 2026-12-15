// ---------- calendar ----------
// Real calendar events (Microsoft 365 via EWS after "connect", Google directly), a day at a time,
// refreshed when older than 5 minutes; your local events show too.

import { onSettled } from 'solid-js';
import type { Answer, Backend, CalDetail, EventInput, Invite, Ok, Person, Repeat, ShowAs } from '../api.ts';
import { errText } from '../errors.ts';
import { everyText, isEvery, occurrences, parseEvery, type Series, strayDate, whenText } from '../repeat.ts';
import { dropsRoom } from '../search.ts';
import { dayKey, type EventMails } from '../todos.ts';
import { parseWhen, snapDay } from '../when.ts';
import { act } from './actions.ts';
import { isGmail } from './commands.ts';
import { leaveCompose, meAddr, stashReply } from './compose.ts';
import {
  B,
  type CalItem,
  type Conv,
  change,
  DAY,
  dayStart,
  type EventForm,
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
} from './core.ts';
import { refreshCal, render } from './render.tsx';
import { SET } from './settings.tsx';
import { leaveTodoMail } from './thread.ts';
import { addDays, dayEnd, HPX, weekStartOf } from './week.tsx';

export const calKey = (t: number) => new Date(t).toDateString();

async function calStatus() {
  if (!B.calStatus) {
    return null;
  }
  if (!S.cal.status) {
    let st: { connected: boolean; canConnect: boolean };
    try {
      st = await B.calStatus();
    } catch {
      st = { connected: false, canConnect: false };
    }
    change(() => {
      S.cal.status = st;
    });
    if (!st.connected && st.canConnect && (S.pane === 'calendar' || S.eventForm)) {
      refreshCal(); // show the "connect" prompt
    }
  }
  return S.cal.status;
}

// Days are fetched a range at a time (the week, or the day beside the mail) and kept 5 minutes.
export function ensureCalDay(force?: boolean) {
  return S.screen === 'calendar' || S.screen === 'board'
    ? ensureCalRange(weekStartOf(S.calDay), 7, force)
    : ensureCalRange(S.calDay, 1, force);
}

async function ensureCalRange(from: number, n: number, force?: boolean) {
  const st = await calStatus();
  if (!st?.connected || !B.calEvents) {
    return;
  }
  const days = Array.from({ length: n }, (_, i) => addDays(from, i));
  const need = days.filter((t) => {
    const h = S.cal.days.get(calKey(t));
    return !S.cal.loading.has(calKey(t)) && (force || !h || Date.now() - h.at > 5 * 60e3);
  });
  if (!need.length) {
    return;
  }
  change(() =>
    need.forEach((t) => {
      S.cal.loading = plus(S.cal.loading, calKey(t));
    }),
  );
  let list: CalItem[] = [],
    failed: string | undefined;
  try {
    list = await B.calEvents(need[0] as number, dayEnd(need[need.length - 1] as number));
  } catch (e) {
    failed = String((e as Error).message || e);
  }
  // an all-day event sits on local midnights, whatever zone the server counted its dates in
  const snapped = list.map((x) =>
    x.allDay ? { ...x, start: snapDay(x.start), end: Math.max(snapDay(x.end), addDays(snapDay(x.start), 1)) } : x,
  );
  change(() => {
    if (failed === undefined) {
      need.forEach((t) => {
        const e = dayEnd(t);
        S.cal.days = plus(S.cal.days, calKey(t), {
          at: Date.now(),
          list: snapped.filter((x) => x.start < e && x.end > t),
        });
      });
      S.cal.error = null;
    } else if (/CAL_SIGNIN_NEEDED|CAL_NOT_CONNECTED/.test(failed)) {
      S.cal.status = { connected: false, canConnect: true };
      S.cal.error = 'calendar login gone. connect again.';
    } else {
      S.cal.error = 'calendar no load.';
    }
    need.forEach((t) => {
      S.cal.loading = minus(S.cal.loading, calKey(t));
    });
  });
  redrawCal();
}

function redrawCal() {
  if (S.screen === 'calendar' || S.screen === 'board' || S.pane === 'calendar' || S.eventForm || invOf()) {
    refreshCal();
  }
}

export async function connectCalendar() {
  toast('login window…');
  try {
    await (B.calConnect as NonNullable<Backend['calConnect']>)(); // only the desktop shows the button
    change(() => {
      S.cal.status = { connected: true, canConnect: true };
      S.cal.days = new Map();
      S.cal.error = null;
    });
    toast('calendar linked.');
    void ensureCalDay(true);
    render();
  } catch (e) {
    toast(`calendar link fail: ${errText(e)}`, 8000);
  }
}

/** events kept here (when no calendar is linked) */
export const events = () => LS.get<CalItem[]>('events', []);

/** rooms booked from here, newest first, per account: an empty where offers them */
export const recentRooms = () => LS.get<Person[]>(`rooms:${meAddr()}`, []);

function rememberRoom(r: Person) {
  const a = r.address.toLowerCase();
  LS.cache(`rooms:${meAddr()}`, [r, ...recentRooms().filter((x) => x.address.toLowerCase() !== a)].slice(0, 8));
}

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
  render();
  onSettled(() => {
    root.querySelector<HTMLInputElement>('[data-e="title"]')?.focus();
  });
}

// When the event is: the typed time, else the next half hour; 30 minutes unless a length is typed.
// "every …" is a series: its first time, and repeat.
export function eventTimes(f: EventForm): {
  ok: boolean;
  start: number;
  end: number;
  allDay: boolean;
  repeat?: Repeat;
} {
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

/** Edit Series without every … in when: the line under it, and the start of the refusal on save */
export const NEED_EVERY = 'series need “every …”.';

/** Edit Series with when no longer as loaded: the time and rule go out, and single-date changes are lost */
export const whenChanged = (f: EventForm) => !!f.whole && f.when.trim() !== f.whole.whenWas.trim();

/** the day the view follows while the form is open: what's typed, or null to stay */
export function formDay(f: EventForm): number | null {
  if (f.whole && !whenChanged(f)) {
    return null; // Edit Series as loaded: the date it was opened from stays, not the series' first
  }
  const t = eventTimes(f);
  return t.ok ? dayStart(t.start) : null;
}

/** why the form's "every …" can't be saved as a series, or '': the line under when and the toast on save */
export function seriesRefusal(f: EventForm): string {
  if (f.whole) {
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
  if (!eventTimes(f).ok) {
    return 'every? “every tue 13.30 until feb 2”';
  }
  return S.cal.status?.connected === true ? '' : 'repeat need calendar linked.';
}

/** makes a series in the linked calendar: the action (typed input, no UI) the form calls, and later the palette and the LLM */
export async function createSeries(ev: EventInput & { repeat: Repeat }): Promise<{ id: string }> {
  const stray = strayDate({ ...ev, allDay: !!ev.allDay });
  if (stray != null) {
    throw new Error(`series has no ${dayKey(stray)}.`); // before anything is made: no series, no invites
  }
  return B.calCreate(ev);
}

/** changes a whole series from any of its dates: the action (typed input, no UI); start, end and allDay go only with repeat */
export async function updateSeries(occurrenceId: string, ev: Partial<EventInput>): Promise<Ok> {
  if (!B.calUpdateSeries) {
    throw new Error('no series here.');
  }
  return B.calUpdateSeries(occurrenceId, ev);
}

/** deletes a whole series from any of its dates: the action (typed input, no UI) */
export async function deleteSeries(occurrenceId: string): Promise<Ok> {
  if (!B.calDeleteSeries) {
    throw new Error('no series here.');
  }
  return B.calDeleteSeries(occurrenceId);
}

const sent = (n: number) => (n ? ` ${n} invite${n > 1 ? 's' : ''} sent.` : '');

/** an open event can take mail: not a whole series (the mail is one date's), nor a new event while it repeats */
export const takesMail = (f?: EventForm | null) => !!f && !f.whole && (!!f.id || !isEvery(f.when));

export function closeEvent() {
  S.eventForm = null;
  M.invFor = null;
  if (S.screen !== 'calendar') {
    S.pane = M.paneBefore || S.pane;
  }
  render();
}

// the mail held on a new event, kept under its id now it has one (dude only: no B.cal*). On a full store the event is
// made all the same, and this gives the note its toast adds
function keepMails(id: string, f: EventForm) {
  try {
    if (f.mails?.length) {
      LS.set('eventMails', { ...LS.get<EventMails>('eventMails', {}), [id]: f.mails });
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
  const tm = eventTimes(f);
  if (!f.title.trim()) {
    toast('event need name.');
    root.querySelector<HTMLInputElement>('[data-e="title"]')?.focus();
    return;
  }
  const no = seriesRefusal(f);
  if (no) {
    toast(no === NEED_EVERY ? `${no} to stop it: Delete Series, or until.` : no);
    return;
  }
  if (!tm.ok) {
    toast('time? like “fri 2 pm 1 h” or “dec 9 - 11”');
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
    guests: f.guests.match(/[^\s<>,;"]+@[^\s<>,;"]+/g) || [],
  };
  const roomChanged = (f.room?.address || '').toLowerCase() !== (f.roomWas?.email || '').toLowerCase();
  if (noEnd(tm.repeat) && f.room && (roomChanged || (f.roomWas && whenChanged(f)))) {
    toast('room no book a series with no end. give until or times.'); // a new series or Edit Series: the form stays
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
  if (tm.repeat && !f.whole) {
    render();
    try {
      await createSeries({ ...ev, repeat: tm.repeat, ...(f.room ? { room: f.room } : {}) });
      void ensureCalDay(true);
      const r = tm.repeat,
        n = noEnd(r) ? 0 : occurrences(tm as Series, Infinity).length;
      toast(
        `series in calendar. ${noEnd(r) ? 'no end.' : `${n} ${n === 1 ? 'time' : 'times'}.`}${sent(ev.guests.length)}`,
      );
    } catch (e) {
      toast(`series fail: ${errText(e)}`, 8000);
      change(() => {
        S.eventForm = { ...f }; // back as typed
      });
    }
    return;
  }
  if (f.id) {
    // a change to an event that exists
    if (!f.server) {
      LS.set(
        'events',
        events().map((x) => (x.id === f.id ? { ...x, ...ev, id: x.id } : x)),
      );
      toast('event changed.');
      return render();
    }
    render();
    const upd = {
      ...ev,
      notes: f.loaded || f.notesTouched ? ev.notes : undefined, // never loaded (slow or failed): the server keeps its notes
      guests: f.guestsTouched ? ev.guests : undefined,
      attendees: f.attendees,
      room: roomChanged ? (f.room ?? null) : undefined,
    };
    try {
      if (f.whole) {
        // its time and rule only when the when text changed: a title or the like keeps the single-date changes
        const { id: _, start, end, allDay, ...keep } = upd;
        await updateSeries(f.id, whenChanged(f) ? { ...keep, start, end, allDay, repeat: tm.repeat } : keep);
      } else {
        await B.calUpdate(f.id, upd);
      }
      toast(f.whole ? 'series changed.' : 'event changed.');
    } catch (e) {
      toast(`change fail: ${errText(e)}`, 8000);
    }
    change(() => {
      S.cal.days = new Map();
    });
    void ensureCalDay(true);
    return;
  }
  const st = await calStatus();
  if (st?.connected) {
    // straight into your real calendar; the calendar service sends the invitations
    render();
    try {
      const made = await B.calCreate(f.room ? { ...ev, room: f.room } : ev),
        noMail = keepMails(made.id, f);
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
  LS.set('events', [...events(), ev]);
  const noMail = keepMails(ev.id, f);
  render();
  try {
    await B.invite(ev);
    toast(
      (ev.guests.length
        ? `invite sent. ${ev.guests.length} ${ev.guests.length > 1 ? 'guests' : 'guest'}.`
        : 'event made. invite in your mail.') + noMail,
    );
  } catch (e) {
    toast(`event kept. invite fail: ${errText(e)}${noMail}`);
  }
}

export function dayMove(d: number) {
  S.calDay = dayStart(S.calDay + d * DAY + 2 * 3600e3);
  render();
}

export function findEvent(id: string): CalItem | null {
  for (const d of S.cal.days.values()) {
    const x = (d.list || []).find((e) => String(e.id) === id);
    if (x) {
      return x;
    }
  }
  return events().find((e) => String(e.id) === id) || null;
}

const RESP: Record<string, Answer> = { Accept: 'yes', Tentative: 'maybe', Decline: 'no' };

// The show-as choices the form offers: Google has free and busy only.
export const showChoices = (): ShowAs[] =>
  isGmail() ? ['free', 'busy'] : ['free', 'maybe', 'busy', 'away', 'elsewhere'];

export function setShowAs(x: ShowAs) {
  if (S.eventForm) {
    S.eventForm.showAs = x;
    S.eventForm.dirty = true;
  }
}

/** someone else's meeting: you answer it, not change it */
export const theirs = (x: CalItem) => !!(x.server && x.isMeeting && !x.isOrganizer);

/** the form for an event as the loaded list has it: what openEvent opens, and a plan step's change or delete */
export function formFor(x: CalItem): EventForm {
  return {
    id: String(x.id),
    server: !!x.server,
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
    readOnly: theirs(x),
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
  const readOnly = theirs(x);
  S.todoForm = null;
  S.eventForm = formFor(x);
  M.paneBefore = S.pane;
  if (S.screen !== 'calendar') {
    S.pane = 'calendar';
  }
  render();
  const f = S.eventForm,
    whereAt = f.where;
  if (!x.server || !B.calDetail) {
    return;
  }
  try {
    const d = await B.calDetail(f.id as string);
    if (S.eventForm !== f || !d) {
      return;
    }
    change(() => fillDetail(f, d, readOnly, whereAt));
  } catch {}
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
  if (!f.notesTouched) {
    f.notes = d.notes || ''; // a change elsewhere (say show as) keeps the server's notes
  }
  f.attendees = d.attendees;
  f.loaded = true;
  f.roomWas = roomWas;
  // where typed in before this came: keep the room only as an edit then would have
  if (f.room === undefined && room && (f.where === whereAt || !dropsRoom(whereAt, f.where, room))) {
    f.room = room;
  }
  if (!f.guestsTouched) {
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
  if (!f?.id || !f.series || f.whole || f.readOnly || !B.calSeries) {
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
      id,
      server: true,
      series,
      whole: { whenWas: when, elsewhere: !every },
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
  render();
}

// Delete Event; whole: Delete Series, every date of the open date's series (Edit Series' delete button too).
export async function deleteEvent(whole = !!S.eventForm?.whole) {
  const f = S.eventForm;
  if (!f?.id || f.readOnly || (whole && !f.series)) {
    return;
  }
  S.eventForm = null;
  if (!f.server) {
    LS.set(
      'events',
      events().filter((x) => x.id !== f.id),
    );
    toast('event gone.');
    return render();
  }
  const gone = (x: CalItem) => (whole ? x.series === f.series : String(x.id) === f.id);
  S.cal.days = new Map([...S.cal.days].map(([k, d]) => [k, { ...d, list: (d.list || []).filter((x) => !gone(x)) }]));
  render();
  try {
    await (whole ? deleteSeries(f.id) : B.calDelete(f.id));
    toast(whole ? 'series gone.' : 'event gone.');
  } catch (e) {
    toast(`delete fail: ${errText(e)}`, 8000);
  }
  change(() => {
    S.cal.days = new Map();
  });
  void ensureCalDay(true);
}

export const deleteEventSeries = () => deleteEvent(true);

export async function answerEvent(ans: Answer) {
  const f = S.eventForm;
  if (!f?.readOnly || !B.rsvp) {
    return;
  }
  const before = f.said;
  f.said = ans; // the buttons follow it
  toast('telling…');
  try {
    await B.rsvp(
      S.account && S.account.provider === 'google' ? { gid: f.id, title: f.title } : { ews: f.id, title: f.title },
      ans,
      S.account?.name || '',
    );
    toast(`${{ yes: 'going.', maybe: 'maybe.', no: 'not going.' }[ans]} organizer told.`);
    change(() => {
      S.cal.days = new Map();
    });
    void ensureCalDay(true);
  } catch (e) {
    change(() => {
      f.said = before;
    });
    toast(`rsvp fail: ${errText(e)}`, 8000);
  }
}

// Mail, calendar and board (todo.ts): 1, 2 and 3, like the buttons on the left. From the board,
// 1 still goes back to the mail you came from.
export function goCal() {
  if (S.screen === 'calendar') {
    return;
  }
  if (S.screen === 'compose') {
    leaveCompose();
  }
  if (S.screen === 'thread') {
    stashReply();
  }
  leaveTodoMail(); // left by another way than Esc (or the mail was left before)
  if (S.screen !== 'board') {
    M.calFrom = { screen: S.screen === 'thread' ? 'thread' : 'list', open: S.open, msgs: S.msgs };
  }
  S.composer = null;
  S.eventForm = null;
  S.mmMonth = null;
  M.calScroll = undefined;
  S.screen = 'calendar';
  render();
}

export function goMail() {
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
  render();
}

export function weekMove(n: number) {
  S.calDay = addDays(weekStartOf(S.calDay), 7 * n);
  S.mmMonth = null;
  render();
}

export function calToday() {
  S.calDay = dayStart(Date.now());
  S.mmMonth = null;
  M.calScroll = undefined;
  render();
}

export function setCalOpt(k: string, v: boolean) {
  LS.set(`cal:${k}`, v);
  S.mmMonth = null;
  render();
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
  S.cal.days = new Map();
  S.cal.loading = new Set();
  S.cal.status = null;
  S.cal.error = null;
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
      m.invite = got;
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
  if (S.screen === 'thread' && invOf()?.ews === id) {
    render(); // its day beside it
  }
}

// An Outlook invite on screen (in an open message) is read from the calendar: render() asks.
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

export async function answerInvite(i: number, ans: Answer) {
  // the button's message, or (if the conversation was reloaded meanwhile) the newest invitation in it
  let m = S.msgs[i];
  if (!m?.invite) {
    i = invIdx();
    m = S.msgs[i];
  }
  let v = m?.invite;
  if (!v) {
    return toast('no invite here.');
  }
  if (!B.rsvp) {
    return toast('no answer in this mode.');
  }
  if (v.cancelled) {
    return toast('event cancelled. nothing to answer.');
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
      return toast(`invite no read: ${errText(e)}`, 8000);
    }
    if (!v || v.pending) {
      return toast('invite no read. link calendar first.', 8000);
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
    toast(
      { yes: 'going.', maybe: 'maybe.', no: 'not going.' }[ans] +
        (r && r.via === 'calendar' ? ' calendar updated.' : ' organizer told.'),
    );
    if (SET().rsvpAndDone && S.open) {
      void act('done', [S.open], true);
    }
    change(() => {
      S.cal.days = new Map();
    });
    void ensureCalDay(true);
  } catch (e) {
    keep(before);
    toast(`rsvp fail: ${errText(e)}`, 8000);
  }
}
