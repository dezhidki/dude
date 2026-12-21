// A dude:// link in a note followed: the mail, event, todo or person it names, on its own screen. The screen is left
// by goMail, goCal or goBoard, as 1 2 3 leave it.

import type { Thread } from '../api.ts';
import { errText } from '../errors.ts';
import { type DudeRef, evKey } from '../notelinks.ts';
import { addDays, dayKey, dayStart, keyDay } from '../when.ts';
import { ensureCalDay, events, goCal, goMail, openEvent, showTime } from './calendar.ts';
import { B, change, keyOf, M, S, toast } from './core.ts';
import { paneMail } from './pane.tsx';
import { openThread } from './thread.ts';
import { goBoard, openTodo, todos } from './todo.ts';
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
    let got: Thread | null;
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
      if (!found) {
        return toast('mail not here.');
      }
      goMail();
      void openThread(found);
    });
  }
  if (r.kind === 'event') {
    // the week of the link's day (no day: this week), the event looked for there, the link's day first
    change(() => {
      S.calDay = r.day ? keyDay(r.day) : dayStart(Date.now());
      goCal();
    });
    await ensureCalDay();
    const ws = weekStartOf(S.calDay),
      keys = Array.from({ length: 7 }, (_, i) => dayKey(addDays(ws, i)));
    while (ask === asks && S.screen === 'calendar' && keys.some((k) => S.cal.loading.has(k))) {
      await new Promise((ok) => setTimeout(ok, 50)); // a load asked before this one
    }
    if (ask !== asks || S.screen !== 'calendar') {
      return;
    }
    const x = [...(r.day ? [r.day] : []), ...keys]
      .flatMap((k) => S.cal.days.get(k)?.list ?? [])
      .concat(events())
      .find((e) => evKey(e) === r.id);
    return change(() => {
      if (!x) {
        return toast('event not there now. moved or gone.');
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
      openTodo(r.id);
    });
  }
  // a person: the mail screen, its side pane on them till another mail is the pane's
  change(() => {
    goMail();
    S.pane = 'contact'; // over the day beside the mail
    const t = paneMail();
    S.person = { who: { name: label.replace(/^@/, '').trim(), address: r.id }, at: t ? keyOf(t) : '' };
  });
}
