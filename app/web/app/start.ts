// ---------- start ----------
// Every minute: look for new inbox mail, notify about it (Settings: important / all / off),
// keep the tray's unread count right, and refresh the inbox on screen without moving you.

import { onSettled } from 'solid-js';
import type { Account } from '../api.ts';
import { leaveCompose, startCompose } from './compose.ts';
import {
  awayFromMail,
  B,
  type Conv,
  change,
  DESKTOP,
  keyOf,
  LS,
  M,
  type Mail1,
  nameOf,
  needSignIn,
  plus,
  root,
  S,
  toast,
  VIEWS,
} from './core.ts';
import { autoClear, current, load, mergeMsgs, related, reselect, snapKey, snoozed, splitOf } from './data.ts';
import { keysAtStart, openLock } from './keys.tsx';
import { loadNotes, saveAllNow } from './notes.ts';
import { loadContacts } from './people.ts';
import { showApp } from './render.tsx';
import { keepForLater, keptBack, sendDue } from './send.ts';
import { SET } from './settings.tsx';
import { readSync } from './sync.ts';
import { dropWide, openThread, takeServerCopies, tidyDrafts } from './thread.ts';
import { stampRefs } from './todo.ts';
import { startUpdates } from './updates.tsx';

const seenMail = new Set();
let pollReady = false;

let polling = false,
  pollAgain = false;

/** signed out: the next account's mail is new to it (its first check notifies none), and a check of the last one's
 * still on its way (it never answers) holds up none of its own */
export function forgetPolls() {
  seenMail.clear();
  pollReady = polling = pollAgain = false;
}

async function poll() {
  const mail = window.mail;
  if (B.demo || !S.account || !mail) {
    return;
  }
  if (polling) {
    pollAgain = true;
    return;
  } // a push while checking: check once more after
  polling = true;
  let list: Conv[];
  try {
    list = autoClear(await B.list('inbox'));
  } catch {
    return;
  } finally {
    polling = false;
    if (pollAgain) {
      pollAgain = false;
      setTimeout(poll, 300);
    }
  }
  M.cache.inbox = list;
  LS.cache(snapKey(), list.slice(0, 150));
  const mode = SET().notify || 'important',
    fresh: Conv[] = [],
    asleep = snoozed();
  for (const t of list) {
    let isNew = false;
    for (const u of t.uids || [t.id]) {
      const k = `${t.folder}:${u}`;
      if (!seenMail.has(k)) {
        seenMail.add(k);
        isNew = true;
      }
    }
    if (isNew && pollReady && t.unread && !asleep(t)) {
      fresh.push(t);
    }
  }
  pollReady = true;
  const wanted = fresh.filter((t) => mode === 'all' || (mode === 'important' && splitOf(t) !== 'other'));
  if (wanted.length > 3) {
    void mail.notify({
      title: `${wanted.length} new mail`,
      body: `${wanted
        .slice(0, 3)
        .map((t) => nameOf(t.from))
        .join(', ')}…`,
    });
  } else {
    wanted.forEach((t) => {
      void mail.notify({
        title: nameOf(t.from),
        body: (t.subject || '(no subject)') + (t.snippet ? ` — ${t.snippet.slice(0, 110)}` : ''),
        id: t.id,
      });
    });
  }
  void mail.setUnread(list.filter((t) => t.unread && splitOf(t) !== 'other').length);
  // on the calendar or board the list is hidden: refresh it too, so going back (1) shows the new mail
  const away = awayFromMail();
  if (S.view === 'inbox' && (away || (S.screen === 'list' && !S.overlay && !S.composer && !S.menu))) {
    change(() => {
      const selId = current()?.id;
      S.threads = list;
      reselect(selId);
    });
  }
}

// The timer is the backup (Settings → check mail); pushed changes from the server come at once.
let pollTimer: ReturnType<typeof setTimeout> | undefined;

export function schedulePoll() {
  clearTimeout(pollTimer);
  pollTimer = setTimeout(
    () => {
      schedulePoll(); // not after poll(): a check cut off by a sign-out never ends
      void poll();
    },
    (SET().pollSeconds || 60) * 1000,
  );
}

async function checkThread() {
  const t = S.open;
  if (S.screen !== 'thread' || !t || !S.msgs.length || M.checking) {
    return;
  }
  M.checking = true;
  try {
    let next = t;
    if (VIEWS[S.view] && S.view !== 'reminders') {
      // A new message gets a new number on the server: find this conversation's current group.
      const list = await B.list(S.view);
      const mine = new Set(t.uids || []);
      next = list.find((g) => (g.uids || []).some((u) => mine.has(u)) && g.folder === t.folder) || t;
      if (S.open !== t) {
        return;
      }
      change(() => {
        S.threads = list;
      });
    }
    const own = await B.thread(next),
      more = await related(next, own);
    if (S.open !== t) {
      return;
    }
    change(() => takeServerCopies(t, [...own, ...more])); // a mail you sent from here, on the server now
    const real = (l: Mail1[]) => l.filter((m) => !m.draft); // a draft isn't new mail
    const got = mergeMsgs(real(own), real(more));
    const have = new Set(S.msgs.map((m) => m.messageId || m.id));
    const fresh = got.filter((m) => !have.has(m.messageId || m.id));
    if (fresh.length) {
      change(() => {
        S.newer = { thread: next, msgs: got, count: fresh.length };
      });
    }
  } catch {
    /* offline for a moment: try again next time */
  } finally {
    M.checking = false;
  }
}

export function showNewMessages() {
  const n = S.newer;
  if (!n) {
    return;
  }
  const have = new Set(S.msgs.map((m) => m.messageId || m.id));
  const merged = tidyDrafts(
    n.thread,
    mergeMsgs([...n.msgs, ...S.msgs.filter((m) => m.draft)], (S.open && M.sentIn[keyOf(S.open)]) || []),
  );
  S.open = n.thread;
  S.msgs = merged;
  S.newer = null;
  merged.forEach((m, i) => {
    if (!have.has(m.messageId || m.id)) {
      S.expanded = plus(S.expanded, i);
    }
  });
  S.focus = merged.findIndex((m) => !have.has(m.messageId || m.id));
  if (S.focus < 0) {
    S.focus = merged.length - 1;
  }
  onSettled(() => {
    root.querySelector('.msg.focus')?.scrollIntoView({ block: 'nearest' });
  });
}

/** a notification clicked: its conversation opens, from wherever you are */
function openNotified(id: string) {
  const t = [...S.threads, ...(M.cache.inbox || [])].find((x) => x.id === id);
  if (!t) {
    return;
  }
  change(() => {
    if (S.screen === 'compose') {
      leaveCompose(); // the mail being written is kept (C), as / keeps it
    }
    if (S.screen !== 'list' && S.screen !== 'thread') {
      S.screen = 'list';
    }
    void openThread(t);
  });
}

if (!DESKTOP) {
  // the smoke test clicks a notification, sends what's due, checks the inbox and signs in as the desktop does with these
  Object.assign(window, { __notified: openNotified, __sendDue: sendDue, __poll: poll, __opened: opened });
}

/** the first screen for these accounts: the inbox, or the sign-in screen */
export function opened(acc: Account[]) {
  const a = acc[0];
  if (!a) {
    return showApp();
  }
  change(() => {
    S.account = a;
    S.screen = 'list';
    void load('inbox');
    void keptBack();
    stampRefs();
  });
  showApp();
  setTimeout(loadContacts, 8000);
  setTimeout(() => loadNotes(true), 2000); // in notes: shows before the first 4
}

// Runs once every module has loaded (../main.js calls it): show the first screen, start the timers.
export function start() {
  dropWide();
  void (async () => {
    try {
      const k = DESKTOP ? await B.keyStatus?.() : null;
      if (k?.locked) {
        showApp();
        return openLock({ step: 'unlock' }); // the sign-in waits for its passphrase
      }
      keysAtStart(k);
      const acc = DESKTOP ? await B.accounts() : [];
      return opened(acc);
    } catch {}
    showApp();
  })();
  // Refresh the open folder (not the inbox: poll() below does that) every two minutes.
  setInterval(() => {
    if (S.screen === 'list' && S.view !== 'inbox' && !S.overlay && !S.composer && !S.search && !B.demo) {
      void load(S.view, true);
    }
  }, 120e3);
  schedulePoll();
  setTimeout(poll, 4000);
  if (window.mail?.onMail) {
    window.mail.onMail(() => {
      if (B.demo) {
        return;
      }
      void poll();
      if (S.screen === 'thread') {
        void checkThread();
      }
      if (S.screen === 'list' && S.view !== 'inbox' && !S.overlay) {
        void load(S.view, true);
      }
    });
  }
  startUpdates();
  void readSync(); // Sync Notes in the palette, and a stop toasted, before settings is ever opened
  const mail = window.mail;
  if (mail?.pushStatus) {
    setInterval(async () => {
      try {
        const live = (await mail.pushStatus()).live;
        if (live !== S.pushLive) {
          change(() => {
            S.pushLive = live;
          });
        }
      } catch {}
    }, 10e3);
  }
  if (window.mail?.onAuth) {
    window.mail.onAuth((info) => {
      if (!B.demo) {
        needSignIn(info);
      }
    });
  }
  // The app quits (or the page reloads): a send waiting out its undo stops, and what the server may lack is kept for the
  // next start. Only when the page really goes: a navigation the app stops never gets here
  addEventListener('pagehide', () => {
    saveAllNow(); // first: a note's last words, synchronously
    keepForLater('quit');
  });
  // localStorage full (a big send's journal can fill it for a while): what you did isn't kept, and says so. A failure
  // its toast told (core.ts told) needs nothing more
  const full = (e: Event, x: unknown) => {
    if ((x as Error)?.name === 'QuotaExceededError') {
      e.preventDefault();
      toast('storage full. not done.');
    } else if ((x as { told?: boolean })?.told) {
      e.preventDefault();
    }
  };
  addEventListener('error', (e) => full(e, e.error));
  addEventListener('unhandledrejection', (e) => full(e, e.reason));
  if (window.mail?.onOpen) {
    window.mail.onOpen(openNotified);
    window.mail.onDo((what) => {
      if (what === 'compose' && S.account) {
        change(() => startCompose('new'));
      }
    });
  }
  setInterval(checkThread, 30e3);
}
