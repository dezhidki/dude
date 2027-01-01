// What an ai: command sends: what the window shows, as text with short ids (c1 a mail, m1 a message, a1 a file,
// e1 an event, t1 a todo, n1 the open note), what a read may get for each id, and the commands the model is offered.
// Only what is on screen: list rows and board cards are those that show in the window. Never other folders, weeks,
// accounts or settings.

import type { GivenIds, IdKind } from '../aiplan.ts';
import type { Person } from '../api.ts';
import { cut } from '../filetext.ts';
import { inTrash } from '../notelinks.ts';
import { DAYS, dayKey, keyDay } from '../when.ts';
import { B, type CalItem, fmtTime, now, S, spanText } from './core.ts';
import { visible } from './data.ts';
import { rowWho } from './list.tsx';
import { snip, splitQuote } from './message.tsx';
import { nm } from './notes.ts';
import { noteId, noteShut } from './notesteps.ts';
import { todos } from './todo.ts';
import { dayEvents, weekDays } from './week.tsx';

export interface Ctx {
  view: string;
  text: string;
  given: GivenIds;
  readers: Map<string, () => Promise<string>>;
}

const PREFIX: Record<IdKind, string> = { mail: 'c', message: 'm', attachment: 'a', event: 'e', todo: 't', note: 'n' };
const NO_TEXT = 'no text in it.';

const when = (t: number) => `${dayKey(t)} ${fmtTime(t)}`;
const who = (p: Person) => (p.name && p.name !== p.address ? `${p.name} <${p.address}>` : p.address);
const people = (ps: Person[] | undefined) => (ps || []).map(who).join(', ');
const line = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(' · ');
/** these elements, those that show in the window: not scrolled out of it, nor out of a box that clips them */
const onScreen = (els: Iterable<HTMLElement>) =>
  [...els].filter((el) => {
    const r = el.getBoundingClientRect();
    let [top, left, bottom, right] = [0, 0, innerHeight, innerWidth];
    if (!(r.height > 0 && r.bottom > top && r.top < bottom && r.right > left && r.left < right)) {
      return false; // out of the window: its boxes need no look
    }
    for (let p = el.parentElement; p; p = p.parentElement) {
      if (getComputedStyle(p).overflow !== 'visible') {
        const q = p.getBoundingClientRect();
        [top, left, bottom, right] = [
          Math.max(top, q.top),
          Math.max(left, q.left),
          Math.min(bottom, q.bottom),
          Math.min(right, q.right),
        ];
      }
    }
    return r.height > 0 && r.bottom > top && r.top < bottom && r.right > left && r.left < right;
  });

// The file reader (filetext-worker.ts): one worker, started at the first read and ended when no read waits. Reads go
// one at a time; each has 3 s from when the worker has it, not counting the worker's start. Past that it is killed
// and the read has no text; the next read starts a new one.
let reader: Promise<Worker | null> | null = null,
  queue: Promise<unknown> = Promise.resolve(),
  waiting = 0;

/** a worker that said it is ready; null when it failed to start, or took 10 s */
const startReader = () =>
  new Promise<Worker | null>((ok) => {
    const w = new Worker(new URL('../filetext-worker.ts', import.meta.url)),
      fail = () => {
        w.terminate();
        ok(null);
      },
      timer = setTimeout(fail, 10000);
    w.onmessage = () => {
      clearTimeout(timer);
      ok(w);
    };
    w.onerror = () => {
      clearTimeout(timer);
      fail();
    };
  });

/** a file's text (filetext.ts), read in the worker; null when it has none, or took over 3 s */
function fileTextOff(name: string, type: string, data: string): Promise<string | null> {
  waiting++;
  const read = queue.then(async () => {
    reader ??= startReader();
    const w = await reader;
    if (!w) {
      reader = null;
      return null;
    }
    return new Promise<string | null>((done) => {
      const end = (text: string | null, kill: boolean) => {
        clearTimeout(timer);
        if (kill) {
          w.terminate();
          reader = null;
        }
        done(text);
      };
      const timer = setTimeout(() => end(null, true), 3000);
      w.onmessage = (e: MessageEvent<string | null>) => end(e.data, false);
      w.onerror = () => end(null, true);
      w.postMessage({ name, type, data });
    });
  });
  queue = read.finally(() => {
    if (!--waiting) {
      void reader?.then((w) => w?.terminate());
      reader = null;
    }
  });
  return read;
}

/** the screen as text, with the ids given out and what a read of each gets */
export function buildContext(): Ctx {
  const given: GivenIds = new Map(),
    readers = new Map<string, () => Promise<string>>(),
    seen = new Map<string, string>(),
    count: Partial<Record<IdKind, number>> = {},
    out: string[] = [];
  /** a short id for this thing, the same one each time it shows */
  const give = (kind: IdKind, id: string, label: string, read?: () => Promise<string>) => {
    const k = `${kind} ${id}`,
      had = seen.get(k);
    if (had) {
      return had;
    }
    count[kind] = (count[kind] ?? 0) + 1;
    const short = `${PREFIX[kind]}${count[kind]}`;
    seen.set(k, short);
    given.set(short, { kind, id, label });
    if (read) {
      readers.set(short, read);
    }
    return short;
  };
  const event = (x: CalItem) => {
    const read = async () => {
      const d = x.server ? await B.calDetail(x.id).catch(() => null) : null,
        notes = d ? d.notes : x.notes || '',
        guests = d ? d.attendees.map((g) => (g.name ? `${g.name} <${g.email}>` : g.email)) : x.guests || [];
      return `notes: ${notes || 'none.'}\nguests: ${guests.join(', ') || 'none.'}`;
    };
    const id = give('event', x.id, x.title, read);
    out.push(`${id}  ${line(x.title, spanText(x), x.where, x.showAs, x.series ? 'series' : 'single')}`);
  };
  const thread = () => {
    if (!S.open) {
      return;
    }
    out.push(`${give('mail', S.open.id, S.open.subject)}  ${S.open.subject}`);
    S.msgs.forEach((m, i) => {
      const id = give('message', m.id, m.subject, async () => cut(m.text)); // as a file is: its quoted history can be long
      out.push(
        `${id}  ${line(m.draft ? 'draft' : who(m.from), `to ${people(m.to)}`, m.cc?.length ? `cc ${people(m.cc)}` : '', when(m.date))}`,
      );
      if (m.draft) {
        out.push(snip(m.text, 160)); // what its row shows
      } else if (S.expanded.has(i)) {
        // its quoted history only when unfolded, as the window shows it
        out.push(cut(S.quotes.has(i) ? m.text : splitQuote(m.text)[0]));
      }
      m.attachments.forEach((a, j) => {
        const read = async () => {
          try {
            // the demo's mails have no folder nor uid
            const r = await B.attachmentData(m.folder || '', m.uid || 0, a.filename, j, m.messageId);
            return (await fileTextOff(r.name, r.type, r.data)) ?? NO_TEXT;
          } catch {
            return NO_TEXT;
          }
        };
        out.push(`  ${give('attachment', `${m.id}/${j}`, a.filename, read)}  ${line(a.filename, size(a.size))}`);
      });
    });
    if (document.querySelector('.cal-pane')) {
      // the day pane beside it
      out.push(`day beside it, ${dayKey(S.calDay)}:`);
      dayEvents(S.calDay).forEach(event);
    }
  };

  let view = 'nothing';
  const draft = S.composer && (S.screen === 'thread' || S.screen === 'compose') ? S.composer : null;
  if (draft) {
    view = S.screen === 'thread' ? 'your draft, this thread' : 'your draft';
    out.push(
      `draft: ${line(`to ${draft.to}`, draft.cc && `cc ${draft.cc}`, draft.bcc && `bcc ${draft.bcc}`, `subject ${draft.subject}`)}`,
      draft.text,
    );
  }
  if (S.screen === 'list' || S.screen === 'search') {
    const rows = visible(),
      shownRows = onScreen(document.querySelectorAll<HTMLElement>('.row[data-i]')).flatMap(
        (el) => rows[Number(el.dataset.i)] ?? [],
      );
    view = `${shownRows.length} rows`;
    for (const t of shownRows) {
      out.push(`${give('mail', t.id, t.subject)}  ${line(rowWho(t), t.subject, when(t.date), t.snippet)}`);
    }
  } else if (S.screen === 'thread') {
    view = draft ? view : 'this thread';
    thread();
  } else if (S.screen === 'calendar') {
    view = 'this week';
    for (const d of weekDays()) {
      out.push(`${day(d)}:`);
      dayEvents(d).forEach(event);
    }
  } else if (S.screen === 'board') {
    view = 'the board';
    const all = new Map(todos().map((t) => [t.id, t]));
    for (const col of onScreen(document.querySelectorAll<HTMLElement>('.tb-col[data-day]'))) {
      const k = col.dataset.day === 'someday' ? null : (col.dataset.day as string),
        cards = onScreen(col.querySelectorAll<HTMLElement>('[data-todo-id], [data-ev-id]'));
      out.push(`${k === null ? 'someday' : day(keyDay(k))}:`);
      // the cards in the window, not those scrolled out of the column
      if (k !== null) {
        const evs = new Set(cards.map((c) => c.dataset.evId));
        dayEvents(keyDay(k))
          .filter((x) => evs.has(x.id))
          .forEach(event);
      }
      for (const t of cards.flatMap((c) => all.get(c.dataset.todoId as string) ?? [])) {
        const read = async () =>
          `notes: ${t.notes || 'none.'}\ntasks:${t.tasks.map((x) => `\n[${x.done ? 'x' : ' '}] ${x.t}`).join('') || ' none.'}`;
        const done = t.tasks.filter((x) => x.done).length;
        out.push(
          `${give('todo', t.id, t.title, read)}  ${line(t.title, k ?? 'someday', t.labels.join(', '), t.tasks.length ? `tasks ${done}/${t.tasks.length}` : '', t.done ? 'done' : '')}`,
        );
      }
    }
  }
  if (S.screen === 'notes' && S.notes?.dir) {
    // the titles in the list (or the search's), less the trash's, then the open note whole, its text last
    const titles = onScreen(document.querySelectorAll<HTMLElement>('[data-note], [data-hit]')).flatMap(
        (el) => (el.dataset.note ?? el.dataset.hit)?.replace(/\.md$/, '') ?? [],
      ),
      shown = titles.filter((t) => !inTrash(t)),
      { open } = S.notes,
      why = noteShut();
    view = `${open === null ? '' : 'this note, '}${shown.length} note title${shown.length === 1 ? '' : 's'}`;
    out.push(`notes in the list, titles only: ${shown.join(' · ') || 'none.'}`);
    if (open !== null) {
      const name = open.replace(/\.md$/, '');
      out.push(
        why
          ? `open note, no change to it (${why}): ${name}`
          : `${give('note', noteId(open, nm.text), open)}  open note: ${name}`,
        'its text, to the end:',
        why ? cut(nm.text) : nm.text,
      );
    }
  }
  const n = now(),
    head = [
      `now: ${dayKey(n)} ${DAYS[new Date(n).getDay()]} ${new Date(n).toTimeString().slice(0, 5)}, zone ${Intl.DateTimeFormat().resolvedOptions().timeZone}`,
      `me: ${line(S.account?.name, S.account?.email)}`,
    ];
  return { view, text: [...head, ...out].join('\n'), given, readers };
}

const day = (t: number) => `${dayKey(t)} ${DAYS[new Date(t).getDay()]}`;
const size = (b: number) => (b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.ceil(b / 1e3)} kB`);
