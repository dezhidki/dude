// ---------- the whole calendar: a week ----------

import { For } from 'solid-js';
import type { Answer } from '../api.ts';
import { isEvery, type Series, seriesLine } from '../repeat.ts';
import { sameRoom } from '../rooms.ts';
import { evCard, type TodoMail } from '../todos.ts';
import { addDays, dayEnd, dayKey, dayStart } from '../when.ts';
import {
  answerEvent,
  eventDialog,
  events,
  eventTimes,
  lastDay,
  openEvent,
  seriesRefusal,
  whenChanged,
} from './calendar.ts';
import { tip } from './commands.ts';
import { Sugg } from './composer.tsx';
import {
  type CalItem,
  calOpt,
  change,
  chord,
  clock,
  DAY,
  type EventForm,
  firstOf,
  fmtTime,
  linkify,
  M,
  MOD,
  now,
  on,
  S,
  spanText,
} from './core.ts';
import { InNotes } from './dudelinks.tsx';
import { press } from './events.ts';
import { ic } from './icons.tsx';
import { invOf } from './invites.ts';
import { linkingTo } from './notes.ts';
import { detachMail, eventMails, openEventMail } from './todo.ts';

const ROOM_SAID: Record<string, string> = {
  ACCEPTED: 'room accepted.',
  DECLINED: 'room declined.',
  TENTATIVE: 'room maybe.',
};

export const HPX = 44; // one hour, in pixels

const hourLabel = (h: number) => clock(h).replace(':00 ', ' '); // 14:00, or 2 pm

const tzName = (t: number) =>
  new Intl.DateTimeFormat([], { timeZoneName: 'short' })
    .formatToParts(new Date(t))
    .find((x) => x.type === 'timeZoneName')?.value || '';

const weekStartsOn = () => (calOpt('monday') ? 1 : 0);

export const weekStartOf = (t: number) => {
  const d = new Date(dayStart(t));
  d.setDate(d.getDate() - ((d.getDay() - weekStartsOn() + 7) % 7));
  return d.getTime();
};

export const isAllDay = (x: CalItem) => !!x.allDay || x.end - x.start >= DAY;

export function weekDays() {
  const ws = weekStartOf(S.calDay),
    all = Array.from({ length: 7 }, (_, i) => addDays(ws, i));
  return calOpt('weekends')
    ? all
    : all.filter((t) => {
        const g = new Date(t).getDay();
        return g !== 0 && g !== 6;
      });
}

// What's on a day: your calendar, events kept here, and an invitation you're reading.
export function dayEvents(t: number): CalItem[] {
  const e = dayEnd(t),
    f = S.eventForm,
    declined = calOpt('declined');
  const server = S.cal.days.get(dayKey(t))?.list || [];
  const inv = invOf(),
    ghost =
      inv && !server.some((x) => Math.abs(x.start - (inv.start as number)) < 60e3 && x.title === inv.title)
        ? [
            {
              id: 'inv',
              title: inv.title as string,
              start: inv.start as number,
              end: inv.end as number,
              where: inv.where,
              allDay: inv.allDay,
              invite: true,
            } as CalItem,
          ]
        : [];
  return [...server, ...events(), ...ghost].filter(
    (x) =>
      x.start < e &&
      x.end > t &&
      !x.cancelled &&
      (declined || x.response !== 'Decline') &&
      !(f?.id && f.kind !== 'theirs' && x.id === f.id && S.screen !== 'board'), // the week draws it where it's going
  );
}

// the week's pick (j / k), as on the board
const picked = (t: number, x: CalItem) => S.screen === 'calendar' && S.todoSel === evCard(dayKey(t), x.id);

const Chip = (props: { x: CalItem; t: number }) => (
  <span
    class={['cal-chip', evCls(props.x), { sel: picked(props.t, props.x) }]}
    data-ev={props.x.id}
    tabindex="-1"
    title={props.x.title}
    onClick={on(() => openEvent(props.x.id))}
  >
    {props.x.title}
    <HasMail x={props.x} />
  </span>
);

// How an event is drawn: an invitation being read, kept here, waiting for your answer, declined.
export function evCls(x: CalItem) {
  const pend = x.isMeeting && !x.isOrganizer && /NoResponse|Unknown|Tentative/.test(x.response || '');
  return {
    inv: x.invite,
    local: !x.invite && !x.server,
    pending: !x.invite && x.server && pend,
    declined: x.response === 'Decline',
    free: x.showAs === 'free',
    maybe: x.showAs === 'maybe',
    away: x.showAs === 'away',
    elsewhere: x.showAs === 'elsewhere',
  };
}

// The events of a day as blocks in their hours; ones at the same time share the width.
function blocks(t: number, list: CalItem[]) {
  const timed = list.filter((x) => !isAllDay(x)).sort((a, b) => a.start - b.start || b.end - a.end);
  const lanes: number[] = [];
  timed.forEach((x) => {
    let l = lanes.findIndex((v) => v <= x.start);
    if (l < 0) {
      l = lanes.length;
      lanes.push(0);
    }
    lanes[l] = x.end;
    x._lane = l;
  });
  return timed.map((x) => {
    const lane = x._lane as number,
      n = timed
        .filter((o) => o.start < x.end && o.end > x.start)
        .reduce((m, o) => Math.max(m, (o._lane as number) + 1), 1),
      w = 100 / n;
    const cls = { ...evCls(x), short: ((x.end - x.start) / 3600e3) * HPX < 30 };
    return {
      x,
      cls,
      style: `${pos(t, x.start, x.end)};left:calc(${lane * w}% + 2px);right:auto;width:calc(${w}% - 4px)`,
      title: `${x.title}${x.where ? ` · ${x.where}` : ''}${x.organizer ? ` · ${x.organizer}` : ''}`,
    };
  });
}

const pos = (t: number, a: number, b: number) =>
  `top:${Math.max(0, ((a - t) / 3600e3) * HPX)}px;height:${Math.max(15, ((Math.min(b, dayEnd(t)) - Math.max(a, t)) / 3600e3) * HPX - 2)}px`;

// a day's blocks, the event being written, and the line at now
function Blocks(props: { t: number; list: CalItem[] }) {
  const ft = () => {
    const f = S.eventForm;
    return f && f.kind !== 'theirs' ? eventTimes(f) : null;
  };
  const d = () => ft() as ReturnType<typeof eventTimes>; // read only where ft() is set
  return (
    <>
      <For each={blocks(props.t, props.list)}>
        {(b) => (
          <div
            class={['cal-ev', b.cls, { sel: picked(props.t, b.x) }]}
            data-ev={b.x.id}
            tabindex="-1"
            style={b.style}
            title={b.title}
            onClick={on(() => openEvent(b.x.id))}
          >
            <b>{b.x.title}</b>
            <HasMail x={b.x} />
            {` ${fmtTime(b.x.start)} – ${fmtTime(b.x.end)}${b.x.where ? ` · ${b.x.where}` : ''}`}
          </div>
        )}
      </For>
      {ft()?.ok && d().start < dayEnd(props.t) && d().end > props.t ? (
        <div
          class="cal-ev draft"
          style={`${pos(props.t, d().start, d().end)};left:2px;right:auto;width:calc(100% - 4px)`}
        >
          <b>{S.eventForm?.title || 'new event'}</b>
          {` ${fmtTime(d().start)} – ${fmtTime(d().end)}`}
        </div>
      ) : null}
      {now() >= props.t && now() < dayEnd(props.t) ? (
        <div class="cal-now" style={`top:${((now() - props.t) / 3600e3) * HPX}px`} />
      ) : null}
      {S.drag?.day === props.t ? (
        <div
          class="cal-ev draft"
          style={`${pos(props.t, S.drag.start, S.drag.end)};left:2px;right:auto;width:calc(100% - 4px)`}
        >
          <b>new event</b>
          {` ${fmtTime(S.drag.start)} – ${fmtTime(S.drag.end)}`}
        </div>
      ) : null}
    </>
  );
}

function CalNote(props: { days: number[]; wide?: boolean }) {
  const k = () => dayKey(props.days[0] as number);
  const cls = () => ['cal-note', { 'wk-note': props.wide }];
  return (
    <>
      {S.cal.status?.canConnect && !S.cal.status.connected ? (
        <div class={cls()}>
          calendar not connected.{' '}
          <button data-a="cal-connect" onClick={press('connect-calendar')}>
            connect
          </button>
        </div>
      ) : props.days.some((t) => S.cal.days.get(dayKey(t))?.failed) ? (
        <div class={cls()}>
          calendar no load.{' '}
          <button data-a="cal-retry" onClick={press('refresh-calendar')} title={tip('refresh-calendar')}>
            retry
          </button>
        </div>
      ) : S.cal.loading.has(k()) && !S.cal.days.has(k()) ? (
        <div class={cls()}>loading…</div>
      ) : null}
    </>
  );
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
  // the block being drawn: its day shows S.drag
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

// the calendar's scroll is kept, so the hours you were at stay when it redraws (render.tsx sets it)
const keepScroll = (e: Event & { currentTarget: HTMLElement }) => {
  M.calScroll = M.calKept = e.currentTarget.scrollTop;
};

export function Week() {
  const days = () => weekDays();
  const today = () => dayStart(now());
  const lists = () => days().map(dayEvents);
  const title = () => {
    const a = new Date(days()[0]),
      b = new Date(days()[days().length - 1]);
    return a.getMonth() === b.getMonth()
      ? a.toLocaleDateString([], { month: 'long', year: 'numeric' })
      : `${a.toLocaleDateString([], { month: 'short' })} – ${b.toLocaleDateString([], { month: 'short', year: 'numeric' })}`;
  };
  return (
    <div class="wk" style={`--n:${days().length}`}>
      <header class="wk-h">
        <button class="cal-btn" data-a="cal-today" onClick={press('today')} title={tip('today')}>
          today
        </button>
        <button class="ibtn" data-a="wk-prev" onClick={press('previous-week')} title={tip('previous-week')}>
          <ic.left />
        </button>
        <button class="ibtn" data-a="wk-next" onClick={press('next-week')} title={tip('next-week')}>
          <ic.right />
        </button>
        <h1>{title()}</h1>
        <span class="grow" />
        <button
          class="ibtn"
          data-a="event"
          onClick={press('create-event')}
          title={tip('create-event')}
          aria-label={tip('create-event')}
        >
          +
        </button>
        <button class="ibtn" data-a="cmd" onClick={press('cmd')} title={tip('command')}>
          <ic.cmd />
        </button>
      </header>
      <CalNote days={days()} wide />
      <div class="wk-days">
        <span class="wk-tz">{tzName(days()[0])}</span>
        <For each={days()}>
          {(t) => (
            <div class={['wk-dh', { today: t === today() }]}>
              <span>{`${new Date(t).toLocaleDateString([], { weekday: 'short' })} ${new Date(t).getDate()}`}</span>
            </div>
          )}
        </For>
      </div>
      {lists().some((l) => l.some(isAllDay)) ? (
        <div class="wk-all">
          <span />
          <For each={lists()}>
            {(l, i) => (
              <div>
                <For each={l.filter(isAllDay)}>{(x) => <Chip x={x} t={days()[i()]} />}</For>
              </div>
            )}
          </For>
        </div>
      ) : null}
      <div class="cal-b wk-b" onScroll={keepScroll}>
        <div class="wk-g">
          <div class="wk-hrs">
            <For each={Array.from({ length: 23 }, (_, h) => h + 1)}>
              {(h) => <span style={`top:${h * HPX}px`}>{hourLabel(h)}</span>}
            </For>
          </div>
          <For each={days()}>
            {(t, i) => (
              <div class={['wk-col', { today: t === today() }]} data-day={t} onMouseDown={on((e) => startDrag(e, t))}>
                <Blocks t={t} list={lists()[i()]} />
              </div>
            )}
          </For>
        </div>
      </div>
    </div>
  );
}

// Beside the week: a month to jump around in and the calendar's options; or the event you're on.
export function CalSide() {
  const m0 = () => {
    const d = new Date(S.mmMonth ?? S.calDay);
    return new Date(d.getFullYear(), d.getMonth(), 1);
  };
  const cells = () => Array.from({ length: 42 }, (_, i) => new Date(addDays(weekStartOf(m0().getTime()), i)));
  return (
    <>
      {S.eventForm ? (
        <aside class="pane cal-pane cal-side with-form">
          <EvForm />
          <div class="grow" />
          <EvBtns />
        </aside>
      ) : (
        <aside
          class={[
            'pane cal-pane cal-side',
            { 'board-side': S.screen === 'board', asked: S.screen === 'board' && S.boardSide },
          ]}
        >
          <div class="mm">
            <div class="mm-h">
              <b>{m0().toLocaleDateString([], { month: 'long', year: 'numeric' })}</b>
              <span class="grow" />
              <button class="ibtn" data-a="mm-prev" onClick={press('mm-prev')} title="Previous Month">
                <ic.left />
              </button>
              <button class="ibtn" data-a="mm-next" onClick={press('mm-next')} title="Next Month">
                <ic.right />
              </button>
            </div>
            <div class="mm-g">
              <For each={[0, 1, 2, 3, 4, 5, 6]}>{(i) => <span>{'SMTWTFS'[(i + weekStartsOn()) % 7]}</span>}</For>
              <For each={cells()}>
                {(d) => (
                  <button
                    class={[
                      'mm-d',
                      {
                        o: d.getMonth() !== m0().getMonth(),
                        today: d.getTime() === dayStart(now()),
                        inwk: d.getTime() >= weekStartOf(S.calDay) && d.getTime() < addDays(weekStartOf(S.calDay), 7),
                      },
                    ]}
                    data-jump={d.getTime()}
                    onClick={on(() => {
                      S.calDay = d.getTime();
                      M.calScroll = undefined;
                    })}
                    aria-label={d.toDateString()}
                  >
                    <span>{d.getDate()}</span>
                  </button>
                )}
              </For>
            </div>
          </div>
          <div class="cal-sec">
            <div class="cal-sec-h">
              <ic.cal /> calendar
            </div>
            <div class="cal-acct">
              {`${S.account?.email || ''} `}
              <span>
                {S.cal.status?.connected ? (
                  'connected'
                ) : S.cal.status?.canConnect ? (
                  <button data-a="cal-connect" onClick={press('connect-calendar')}>
                    connect
                  </button>
                ) : (
                  'events made here only'
                )}
              </span>
            </div>
          </div>
          <div class="grow" />
          <div class="pane-foot">
            <b>{S.account?.email || ''}</b>
            <button
              class="ibtn"
              data-a="event"
              onClick={press('create-event')}
              title={tip('create-event')}
              aria-label={tip('create-event')}
            >
              +
            </button>
          </div>
        </aside>
      )}
    </>
  );
}

// The day beside the mail (0), or beside an invitation or the event being written.
export function DayPane() {
  const t = () => S.calDay;
  const list = () => dayEvents(t());
  return (
    <aside class={['pane cal-pane', { 'with-form': !!S.eventForm }]}>
      {S.eventForm ? <EvForm /> : null}
      {/* the arrows before the date, as on the week and the board: they stay put as its length changes */}
      <div class="cal-h">
        <button class="ibtn" data-a="day-prev" onClick={press('previous-day')} title={tip('previous-day')}>
          <ic.left />
        </button>
        <button class="ibtn" data-a="day-next" onClick={press('next-day')} title={tip('next-day')}>
          <ic.right />
        </button>
        <span class="d">
          {new Date(t()).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}
        </span>
        <span class="grow" />
        {t() !== dayStart(now()) ? (
          <button class="cal-btn" data-a="day-today" onClick={press('day-today')} title="Back to Today">
            today
          </button>
        ) : null}
        <button class="cal-btn" data-a="go-cal" onClick={press('open-week')} title={tip('open-week')}>
          week
        </button>
      </div>
      <CalNote days={[t()]} />
      {list().filter(isAllDay).length ? (
        <div class="cal-allday">
          <For each={list().filter(isAllDay)}>{(x) => <Chip x={x} t={t()} />}</For>
        </div>
      ) : null}
      <div class="cal-b" onScroll={keepScroll}>
        <div class="cal-g" data-day={t()} onMouseDown={on((e) => startDrag(e, t()))}>
          <span class="cal-tz">{tzName(t())}</span>
          <For each={Array.from({ length: 24 }, (_, h) => h)}>
            {(h) => <div class="cal-hr">{h ? <span>{hourLabel(h)}</span> : null}</div>}
          </For>
          <Blocks t={t()} list={list()} />
        </div>
      </div>
      {S.eventForm ? (
        <EvBtns />
      ) : (
        <div class="pane-foot">
          <b>{S.account?.email || ''}</b>
          <button
            class="ibtn"
            data-a="event"
            onClick={press('create-event')}
            title={tip('create-event')}
            aria-label={tip('create-event')}
          >
            +
          </button>
        </div>
      )}
    </aside>
  );
}

function evParsed(f: EventForm) {
  const no = seriesRefusal(f);
  if (no) {
    return no;
  }
  if (isEvery(f.when) && eventTimes(f).repeat) {
    const lost = whenChanged(f) ? ' moved or skipped dates lost on save.' : '';
    return seriesLine(eventTimes(f) as Series, new Date(now()), lastDay()) + lost;
  }
  return f.whole?.elsewhere ? `${timeLine(f)} · repeats as set elsewhere.` : timeLine(f);
}

function timeLine(f: EventForm) {
  const ft = eventTimes(f);
  return ft.ok ? spanText(ft) : `time? “fri ${clock(14)} 1 h” or “dec 9 - 11”`;
}

// a form's mail row (the todo's and the event's): the mails, ✕ on each, and the attach button. A mail's click opens
// it; its sender and subject are a button, so Tab reaches it and Enter (a click) opens it too
export function MailRow(props: {
  mails: TodoMail[];
  open: (m: TodoMail) => unknown;
  remove: (m: TodoMail) => void;
  attach: 'attach-mail-to-todo' | 'attach-mail-to-event';
  /** a series': ✕ takes it off every date */
  every?: boolean;
}) {
  return (
    <div class="evrow">
      <span>
        <ic.mail />
      </span>
      <div class="tb-row-body tb-mails">
        <For each={props.mails}>
          {(m) => (
            <div class="tb-mail" onClick={on(() => props.open(m))}>
              <button class="tb-go" title={tip('open-mail')}>
                <b>{firstOf(m.from)}</b>
                <span title={m.subject}>{m.subject}</span>
              </button>
              <button
                data-rmmail={m.id}
                title={props.every ? 'Remove from every date' : 'Remove'}
                aria-label={`Remove ${m.subject}${props.every ? ' from every date' : ''}`}
                onClick={on((e: MouseEvent) => {
                  e.stopPropagation();
                  props.remove(m);
                })}
              >
                ✕
              </button>
            </div>
          )}
        </For>
        <button class="tb-link" data-a="attach-mail" onClick={press(props.attach)} title={tip(props.attach)}>
          attach mail
        </button>
      </div>
    </div>
  );
}

// the mail on an open event, kept in dude: one there (a series' date, or Edit Series, takes the series'), or a new one,
// held till it is saved (a new series' then goes on every date)
const EvMail = () => (
  <>
    {S.eventForm ? (
      <MailRow
        attach="attach-mail-to-event"
        mails={S.eventForm?.id ? eventMails(S.eventForm) : (S.eventForm?.mails ?? [])}
        every={!!S.eventForm?.series}
        open={openEventMail}
        remove={(m) => {
          const f = S.eventForm;
          if (f?.id) {
            detachMail(f, m.id);
          } else if (f) {
            f.mails = (f.mails ?? []).filter((x) => x.id !== m.id);
          }
        }}
      />
    ) : null}
  </>
);

// the notes linking to an open event: its iCalUID, so every date of a series
const EvNotes = () => <InNotes paths={linkingTo('event', S.eventForm?.uid ? [S.eventForm.uid] : [])} />;

// a small ✉ on an event that has mail
const HasMail = (props: { x: CalItem }) => (
  <>
    {eventMails(props.x).length ? (
      <span role="img" aria-label="has mail">
        {' ✉'}
      </span>
    ) : null}
  </>
);

// show as, in a component of its own: the form's other fields share one render effect, and its rerun (any of them
// changed) writes each value back. Theirs follow their typing; this one keeps its choice, which would land over the
// half-typed text
const ShowField = (props: { value: string }) => (
  <input
    data-e="show"
    role="combobox"
    aria-autocomplete="list"
    aria-controls="sugg-show"
    aria-expanded="false"
    value={props.value}
    spellcheck="false" // a string: {false} drops the attribute, and Chromium checks spelling then
  />
);

// An event: yours to write or change, or someone else's meeting to see and answer.
function EvForm() {
  const f = (): Partial<EventForm> => S.eventForm || {};
  // it slides in once: drawn again (another screen), it stays put
  const slid = on((e: AnimationEvent) => {
    if (e.target === e.currentTarget && S.eventForm) {
      S.eventForm.fresh = false;
    }
  });
  return (
    <>
      {f().kind === 'theirs' ? (
        <div class={['evform evview', { fresh: !!f().fresh }]} onAnimationEnd={slid}>
          <div class="etitle-ro">{f().title}</div>
          <div class="evline">
            <ic.clock />
            <span>{spanText({ start: f().start as number, end: f().end as number, allDay: f().allDay })}</span>
          </div>
          {f().where ? (
            <div class="evline">
              <ic.pin />
              <span innerHTML={linkify(f().where)} />
            </div>
          ) : null}
          <EvMail />
          <EvNotes />
          {f().organizer || f().guests ? (
            <div class="evline">
              <ic.person />
              <span>{[f().organizer && `${f().organizer} (organizer)`, f().guests].filter(Boolean).join(', ')}</span>
            </div>
          ) : null}
          <div class="evline evrsvp">
            <span class="inv-q">rsvp</span>
            <span>
              <For each={['yes', 'maybe', 'no'] as Answer[]}>
                {(x) => (
                  <button
                    class={['inv-b', { on: f().said === x }]}
                    data-evrsvp={x}
                    onClick={on(() => answerEvent(x))}
                    title={tip(`rsvp-event-${x}`)}
                    aria-pressed={f().said === x ? 'true' : 'false'}
                  >
                    {x}
                  </button>
                )}
              </For>
            </span>
          </div>
          {f().notes ? <div class="evnotes" innerHTML={linkify(f().notes)} /> : null}
        </div>
      ) : (
        <div class={['evform', { fresh: !!f().fresh }]} onAnimationEnd={slid}>
          <input class="etitle" data-e="title" value={f().title ?? ''} placeholder="what" aria-label="Event title" />
          <label class="evrow">
            <span>
              <ic.person />
            </span>
            <input
              data-e="guests"
              aria-label="Guests"
              role="combobox"
              aria-autocomplete="list"
              aria-controls="sugg-guests"
              aria-expanded="false"
              value={f().guests ?? ''}
              placeholder="who"
              autocomplete="off"
            />
            <Sugg field="guests" />
          </label>
          <label class="evrow">
            <span>
              <ic.clock />
            </span>
            <input
              data-e="when"
              aria-label="When"
              value={f().when ?? ''}
              placeholder={f().start ? `change time: fri ${clock(15)} 1 h` : `tomorrow ${clock(14)} 30 min`}
            />
          </label>
          <div class="evparsed">{evParsed(f() as EventForm)}</div>
          <label class="evrow">
            <span>
              <ic.pin />
            </span>
            <input
              data-e="where"
              aria-label="Where"
              role="combobox"
              aria-autocomplete="list"
              aria-controls="sugg-where"
              aria-expanded="false"
              value={f().where ?? ''}
              placeholder="where"
            />
            <Sugg field="where" />
          </label>
          {f().room ? (
            <div class="evparsed evroom">
              {f().roomWas && sameRoom(f().room, f().roomWas)
                ? ROOM_SAID[f().roomWas?.status ?? ''] || 'room no answer yet.'
                : 'room books on save.'}
            </div>
          ) : null}
          <EvMail />
          <EvNotes />
          <label class="evrow evshow">
            <span>
              <ic.cal />
            </span>
            <span class="evshow-l">show as</span>
            <ShowField value={f().showAs ?? ''} />
            <Sugg field="show" />
          </label>
          <label class="evrow">
            <span>
              <ic.lines />
            </span>
            <input data-e="notes" value={f().notes ?? ''} placeholder="notes" aria-label="Notes" />
          </label>
        </div>
      )}
    </>
  );
}

const EvBtns = () => (
  <>
    {S.eventForm?.kind === 'theirs' ? (
      <div class="evbtns">
        <button data-a="cancel-event" onClick={press('cancel-event')}>
          close
        </button>
        <button data-a="event-todo" onClick={press('todo-from-event')} title={tip('todo-from-event')}>
          todo
        </button>
        <span>Esc</span>
      </div>
    ) : (
      <div class="evbtns">
        <button class="save" data-a="save-event" onClick={press('save-event')}>
          save
        </button>
        <button data-a="cancel-event" onClick={press('cancel-event')}>
          close
        </button>
        <button data-a="event-todo" onClick={press('todo-from-event')} title={tip('todo-from-event')}>
          todo
        </button>
        {S.eventForm?.id ? (
          <button data-a="delete-event" onClick={press('delete-event')} title={tip('delete-event')}>
            delete
          </button>
        ) : null}
        <span>{`${chord([MOD, 'Enter'])} · Esc`}</span>
      </div>
    )}
  </>
);
