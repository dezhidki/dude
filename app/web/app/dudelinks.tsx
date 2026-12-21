// A dude:// link in a note followed: the mail, event, todo or person it names, on its own screen. The screen is left
// by goMail, goCal or goBoard, as 1 2 3 leave it. And back: the notes linking to a mail, event or todo (in notes:).

import { For } from 'solid-js';
import type { Thread } from '../api.ts';
import { errText } from '../errors.ts';
import { type DudeRef, dudeLink, evKey, titleOf } from '../notelinks.ts';
import { addDays, dayKey, dayStart, keyDay } from '../when.ts';
import { searchFor } from './actions.ts';
import { ensureCalDay, events, goCal, goMail, openEvent, showTime } from './calendar.ts';
import { B, change, keyOf, M, S, toast, todoShown } from './core.ts';
import { goNotes, nm, openNote } from './notes.ts';
import { paneMail } from './pane.tsx';
import { focusedMsg, openThread, plainAddr } from './thread.ts';
import { formUnsaved, goBoard, openTodo, todos, UNSAVED } from './todo.ts';
import { weekStartOf } from './week.tsx';

/** the links followed: a late answer to one before the last is dropped */
let asks = 0;

/** r followed; label: the link's text (a person's name, its @ dropped) */
export async function openDude(r: DudeRef, label = '') {
  const ask = ++asks;
  if (r.kind === 'mail') {
    const mid = `<${r.id}>`,
      has = (t: Thread) => (t.mids?.length ? t.mids : [t.messageId]).includes(mid),
      row = S.threads.find(has) ?? Object.values(M.cache).flat().find(has);
    if (row) {
      return change(() => {
        goMail();
        void openThread(row);
      });
    }
    // not in a list read: main asks the server, the note stays till it answers
    const from = S.screen;
    toast('finding mail…');
    let got: Thread | null | 'unsure';
    try {
      got = await B.mailByMid(mid);
    } catch (e) {
      return void (ask === asks && toast(`mail find fail: ${errText(e)}`));
    }
    if (ask !== asks || S.screen !== from) {
      return; // gone elsewhere meanwhile: never pulled away
    }
    const found = got;
    return change(() => {
      if (!found || found === 'unsure') {
        return toast(found ? 'mail not here. some folders no answer.' : 'mail not here.');
      }
      goMail();
      void openThread(found);
    });
  }
  if ((r.kind === 'event' || r.kind === 'todo') && formUnsaved() && S.todoForm?.id !== r.id) {
    return toast(UNSAVED); // opening it would drop the form's typing
  }
  if (r.kind === 'event') {
    // the week of the link's day (no day: this week), the event looked for there, the link's day first
    change(() => {
      S.calDay = r.day ? keyDay(r.day) : dayStart(Date.now());
      goCal();
    });
    await ensureCalDay();
    const ws = weekStartOf(S.calDay),
      keys = Array.from({ length: 7 }, (_, i) => dayKey(addDays(ws, i))),
      still = () => ask === asks && S.screen === 'calendar' && weekStartOf(S.calDay) === ws; // not gone to another week
    // ponytail: polls a load asked before this one, so a load that never ends polls till the week is left; keep the
    // range's promise in ensureCalRange and await it if that matters
    while (still() && keys.some((k) => S.cal.loading.has(k))) {
      await new Promise((ok) => setTimeout(ok, 50));
    }
    if (!still()) {
      return;
    }
    const x = [...(r.day ? [r.day] : []), ...keys]
      .flatMap((k) => S.cal.days.get(k)?.list ?? [])
      .concat(events())
      .find((e) => evKey(e) === r.id);
    return change(() => {
      if (!x) {
        // ev and a number: an event kept here (no calendar), so on the computer it was made on alone
        return toast(
          /^ev\d+$/.test(r.id)
            ? 'event made on another computer. links to it work there only.'
            : 'event not there now. moved or gone.',
        );
      }
      showTime(x.start);
      void openEvent(x.id);
    });
  }
  if (r.kind === 'todo') {
    return change(() => {
      if (!todos().some((x) => x.id === r.id)) {
        return toast('todo not here. todos stay on one computer.');
      }
      goBoard();
      if (S.todoForm?.id !== r.id) {
        openTodo(r.id); // the one open already stays as typed
      }
    });
  }
  // a person: the mail screen, its side pane on them (over the day) till another mail is the pane's (pane.tsx); at 1200 px
  // or less there is no side pane, so their mail searched
  change(() => {
    goMail();
    if (matchMedia('(max-width: 1200px)').matches) {
      // the id comes from a note (synced in, maybe another's): only a plain address goes in a search
      return plainAddr(r.id) ? searchFor(`from:${r.id}`) : toast('odd address. not searched.');
    }
    const t = paneMail();
    S.person = { who: { name: label.replace(/^@/, '').trim(), address: r.id }, at: t ? keyOf(t) : '' };
  });
}

/** what Copy Link and Add to Note link: the mail in the reader, else the list's highlighted one, else the open event
 * (one saved), else the open todo, else the board's picked one. null: none, so both commands hide */
export function linkTarget(): { label: string; ref: DudeRef } | { error: string } | null {
  const m = focusedMsg() ?? (S.screen === 'list' || S.screen === 'thread' ? paneMail() : null);
  if (m) {
    const id = ('mids' in m ? m.mids?.at(-1) : undefined) ?? m.messageId; // a list's row: its newest mail's
    return id
      ? { label: m.subject || '(no subject)', ref: { kind: 'mail', id } }
      : { error: 'mail has no id. no link.' };
  }
  const f = S.eventForm;
  if (f?.id) {
    // just made on the server: its iCalUID comes with the week's next load
    return f.uid
      ? {
          label: f.title || '(no title)',
          ref: { kind: 'event', id: f.uid, ...(f.start !== undefined && { day: dayKey(f.start) }) },
        }
      : { error: 'event has no id yet. try again soon.' };
  }
  const id = todoShown()?.id ?? (S.screen === 'board' ? S.todoSel : null),
    t = id ? todos().find((x) => x.id === id) : null;
  return t ? { label: t.title || '(no title)', ref: { kind: 'todo', id: t.id } } : null;
}

/** the link's Markdown, or why there's none (said) */
export function linkText(): string | null {
  const t = linkTarget();
  if (t && 'error' in t) {
    toast(t.error);
  }
  return t && 'ref' in t ? dudeLink(t.label, t.ref) : null;
}

/** a backlink taken: the notes (4), that note open for reading. A todo form stays as typed, hidden till 1, 2 or 3 */
export async function openNoteFrom(path: string) {
  const f = S.eventForm;
  if (Object.values(f?.typed ?? {}).some(Boolean)) {
    return toast(UNSAVED); // the notes let the event form go
  }
  change(goNotes);
  await nm.ready;
  if (S.screen === 'notes') {
    change(() => openNote(path));
  }
}

/** in notes: the notes linking to what's shown, each a button that opens it; nothing when none */
export function InNotes(props: { paths: string[] }) {
  return (
    <>
      {props.paths.length ? (
        <div class="in-notes">
          <span class="nt-quiet">in notes:</span>
          <For each={props.paths}>
            {(p) => (
              <button class="nt-back" data-note={p} onClick={() => void openNoteFrom(p)}>
                {titleOf(p)}
              </button>
            )}
          </For>
        </div>
      ) : null}
    </>
  );
}
