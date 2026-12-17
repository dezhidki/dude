// ---------- events ----------

import { onSettled } from 'solid-js';
import type { Answer, Provider, ShowAs } from '../api.ts';
import { DemoBackend } from '../demo.ts';
import { errText } from '../errors.ts';
import { dropsRoom } from '../rooms.ts';
import { dayKey, dayStart } from '../when.ts';
import {
  act,
  closeSearch,
  openSearch,
  pick,
  runSearch,
  selectAll,
  switchSplit,
  toggle,
  toggleDone,
  undo,
} from './actions.ts';
import {
  answerEvent,
  calToday,
  closeEvent,
  dayMove,
  eventDialog,
  goCal,
  goMail,
  openEvent,
  saveEvent,
  setShowAs,
  showChoices,
  takesMail,
  weekMove,
} from './calendar.ts';
import { type CommandId, command } from './commands.ts';
import {
  attachFiles,
  discardComposer,
  focusComposer,
  focusNow,
  leaveCompose,
  meAddr,
  openWhen,
  resumeDraft,
  scheduleDraftSave,
  showBcc,
  showCc,
  startCompose,
  toggleRta,
} from './compose.ts';
import { B, change, type EventField, FOLDERS, isGmail, LS, M, openFile, root, S, setBackend, toast } from './core.ts';
import { current, load, readIndex } from './data.ts';
import { goto, openFolderPick } from './folders.ts';
import { lockKey } from './keys.tsx';
import { closeLayer, openCmd, renderLayer, runCmd } from './layer.tsx';
import { closeMenu, menuItems, openMenu, runMenu } from './menu.tsx';
import { openPalette, paletteItems } from './palette.ts';
import { PANE, paneItems } from './pane.tsx';
import { closeSugg, srcOf, takeSugg } from './people.ts';
import { refreshCal, render, renderSignin } from './render.tsx';
import { keptBack, sendComposer } from './send.ts';
import { openSettings, type Prefs, setSetting } from './settings.tsx';
import { snippetPick } from './snippets.ts';
import { showNewMessages } from './start.ts';
import { closeThread, expandAll, moveFocus, openThread, showImages, step, toggleMsg } from './thread.ts';
import {
  boardKey,
  closeTodo,
  deleteTodo,
  goBoard,
  newTodo,
  pickEvent,
  quickAdd,
  stampRefs,
  todoFormKey,
  todoFromMail,
  weekPick,
} from './todo.ts';

async function signIn(provider: Exclude<Provider, 'demo'>) {
  const email = (S.email || '').trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    toast('type email first.');
    root.querySelector<HTMLInputElement>('[data-a="email"]')?.focus();
    return;
  }
  toast('sign-in window…');
  try {
    const acc = await B.signIn(provider, email);
    change(() => {
      S.account = acc;
      S.screen = 'list';
      void load('inbox');
      void keptBack();
      stampRefs();
    });
  } catch (e) {
    toast(`sign-in fail: ${errText(e)}`, 7000);
  }
}

// the month beside the week: one back or on
function monthMove(n: number) {
  const d = new Date(S.mmMonth ?? S.calDay);
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  S.mmMonth = d.getTime();
  render();
}

// A button's action (onClick={press('send')}): a command's id runs that command, as its key does; else what
// only that button does (ACTIONS). The click is the button's alone; a button in a row of the list acts on that row.
export const press = (name: CommandId | keyof typeof ACTIONS, row?: () => number) => (e: Event) => {
  e.stopPropagation();
  change(() => {
    if (row) {
      S.sel = row(); // the row's place now (rows move when others leave)
    }
    if (name in ACTIONS) {
      ACTIONS[name as keyof typeof ACTIONS]();
    } else {
      command(name as CommandId).run();
    }
  });
};

export const ACTIONS = {
  start: () => {
    S.more = true;
    renderSignin();
    onSettled(() => {
      root.querySelector<HTMLInputElement>('[data-a="email"]')?.focus();
    });
  },
  'signin-ms': () => signIn('microsoft'),
  'signin-g': () => signIn('google'),
  demo: async () => {
    const D = DemoBackend;
    setBackend(D);
    const acc = (await D.accounts())[0];
    change(() => {
      S.account = acc;
      S.screen = 'list';
      void load('inbox');
      void keptBack();
    });
  },
  'go-inbox': () => {
    if (S.pane === 'calendar' && window.innerWidth <= 768) {
      S.pane = 'contact';
      LS.cache('pane', S.pane);
    }
    goto('inbox', S.split)();
  },
  menu: () => (S.menu ? closeMenu() : openMenu()),
  'close-menu': () => closeMenu(),
  'close-settings': () => {
    S.screen = 'list';
    render();
  },
  'index-rebuild': () => {
    void B.indexRebuild?.()
      .then(readIndex)
      .then(() => toast('index gone. fill again.'));
  },
  'settings-new-split': () => {
    S.screen = 'list';
    render();
    openCmd('split');
  },
  relogin: async () => {
    const a = S.authNeeded;
    if (!a) {
      return;
    }
    toast('sign-in window…');
    try {
      const acc = await B.signIn(a.provider as 'microsoft' | 'google', a.email); // only a real mailbox asks again
      change(() => {
        S.account = acc;
        S.authNeeded = null;
        toast('signed in.');
        void load(S.view === 'search' ? 'inbox' : S.view, true);
      });
    } catch (e) {
      toast(`sign-in fail: ${errText(e)}`, 7000);
    }
  },
  cmd: () => openPalette(),
  'file-close': () => closeLayer(),
  'file-save': () => {
    const o = S.overlay;
    if (o && o.kind === 'file') {
      void openFile(o.folder, o.uid, o.name, o.index, 'save', o.messageId);
    }
  },
  'leave-compose': () => leaveCompose(),
  'show-new': () => showNewMessages(),
  'close-search': () => closeSearch(),
  'cancel-event': () => closeEvent(),
  back: () => closeThread(),
  prev: () => step(-1),
  next: () => step(1),
  'day-today': () => {
    S.calDay = dayStart(Date.now());
    M.calScroll = undefined;
    render();
  },
  'mm-prev': () => monthMove(-1),
  'mm-next': () => monthMove(1),
  'close-todo': () => closeTodo(),
  'delete-open-todo': () => {
    if (S.todoForm?.id) {
      deleteTodo(S.todoForm.id);
    }
  },
} satisfies Record<string, () => unknown> & { [K in CommandId]?: never }; // a command's id means the command

function onInput(e: Event) {
  const el = e.target as HTMLInputElement;
  if (el.isContentEditable) {
    return; // a writing box (editor.ts): it reports its edits itself
  }
  if (el.dataset.set) {
    if (el.dataset.set === 'name') {
      if (S.account) {
        S.account.name = el.value.trim();
      }
      LS.set(`myname:${meAddr()}`, el.value.trim());
    } else {
      setSetting(el.dataset.set as keyof Prefs, el.value as never); // ponytail: a typed field's text, as before
    }
  }
  if (el.dataset.c && S.composer) {
    scheduleDraftSave();
    S.composer[el.dataset.c as 'to' | 'cc' | 'bcc' | 'subject' | 'text' | 'quote'] = el.value;
  } else if (el.dataset.e === 'show' && S.eventForm) {
    const cur = S.eventForm.showAs ?? '';
    if (cur && el.value.length > cur.length && el.value.startsWith(cur)) {
      el.value = el.value.slice(cur.length); // typed after the choice it showed: the typing replaces it
    }
    const x = el.value.trim().toLowerCase() as ShowAs;
    if (showChoices().includes(x)) {
      setShowAs(x); // typed in full, or taken from the list
    }
  } else if (el.dataset.e && S.eventForm) {
    const was = S.eventForm.where,
      k = el.dataset.e as EventField;
    S.eventForm[k] = el.value;
    S.eventForm.typed = { ...S.eventForm.typed, [k]: true };
    if (el.dataset.e === 'where' && S.eventForm.room && dropsRoom(was, el.value, S.eventForm.room)) {
      S.eventForm.room = null; // the where no longer names it, or is empty
    }
    if (el.dataset.e === 'when' || el.dataset.e === 'title') {
      refreshCal();
    }
  } else if (el.dataset.todo === 'quick' && S.boardAdd) {
    S.boardAdd.text = el.value;
  } else if (el.dataset.todo && S.todoForm) {
    const k = ({ labelq: 'labelQ', taskq: 'taskQ' } as Record<string, string>)[el.dataset.todo] ?? el.dataset.todo;
    S.todoForm[k as 'title' | 'when' | 'labelQ' | 'taskQ' | 'notes'] = el.value;
  } else if (el.dataset.a === 'cq' && S.overlay?.kind === 'cmd') {
    S.overlay.q = el.value;
    S.overlay.i = 0;
    renderLayer();
  } else if (el.dataset.a === 'sq' && S.search) {
    S.search.q = el.value;
  } else if (el.dataset.a === 'email') {
    S.email = el.value;
  }
  // only now: the list redraws, and a redraw puts the kept value back in the field
  srcOf(el)?.refresh(el);
}
document.addEventListener('input', (e) => change(() => onInput(e)));

const typing = (el: HTMLElement | null) =>
  el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
/** the rail's keys, for the screens whose own keys take every other: 1 2 3 go to the mail, the week, the board */
const railKey = (k: string) => (({ 1: goMail, 2: goCal, 3: goBoard }) as Record<string, (() => void) | undefined>)[k];

// Focus the next or previous field or button in page order, no wrap.
function stepFocus(from: HTMLElement, dir: 1 | -1) {
  const all = [
    ...document.querySelectorAll<HTMLElement>(
      'input, textarea, select, button, a[href], [contenteditable="true"], [tabindex]:not([tabindex="-1"])',
    ),
  ].filter((el) => !(el as HTMLInputElement).disabled && el.getClientRects().length);
  const i = all.findIndex((el) => el === from || el.contains(from));
  if (i >= 0) {
    all[i + dir]?.focus();
  }
}

function onKey(e: KeyboardEvent) {
  const mod = e.metaKey || e.ctrlKey,
    k = e.key,
    o = S.overlay,
    tgt = e.target as HTMLElement;
  if (S.sugg && tgt === S.sugg.el) {
    const sg = S.sugg;
    if (k === 'ArrowDown' || k === 'ArrowUp') {
      e.preventDefault();
      const n = sg.items.length;
      sg.i = sg.i < 0 && k === 'ArrowUp' ? n - 1 : (sg.i + (k === 'ArrowDown' ? 1 : -1) + n) % n;
      return;
    }
    const tab = srcOf(sg.el)?.tab;
    if (k === 'Tab' && !e.shiftKey && tab === 'move-on') {
      takeSugg(); // the highlighted choice, and the cursor moves on
      return;
    }
    if ((k === 'Enter' && !mod && sg.i >= 0) || (k === 'Tab' && !e.shiftKey && (sg.i >= 0 || tab !== 'picked'))) {
      e.preventDefault();
      takeSugg(Math.max(sg.i, 0), k === 'Enter');
      return;
    }
    if (k === 'Escape') {
      e.preventDefault();
      closeSugg();
      return;
    }
  }
  if (o?.kind === 'lock') {
    lockKey(e, o); // over the sign-in screen too; the rest waits
    return;
  }
  if (S.screen === 'signin') {
    if (k === 'Enter' && tgt.dataset?.a === 'email') {
      e.preventDefault();
      void signIn(S.email && /gmail|googlemail/i.test(S.email) ? 'google' : 'microsoft');
    }
    return;
  }
  if (mod && k === ',') {
    e.preventDefault();
    openSettings();
    return;
  }
  if (S.menu && !o) {
    const items = menuItems();
    const menu = S.menu;
    const moveMenu = (d: number) => {
      menu.sel = (menu.sel + d + items.length) % items.length;
      onSettled(() => {
        root.querySelector('.sm-item.on')?.scrollIntoView({ block: 'nearest' });
      });
    };
    if (k === 'ArrowDown' || k === 'j') {
      moveMenu(1);
    } else if (k === 'ArrowUp' || k === 'k') {
      moveMenu(-1);
    } else if (k === 'Enter') {
      runMenu(menu.sel);
    } else if (k === 'Escape' || k === 'ArrowRight' || k === 'ArrowLeft') {
      closeMenu();
    } else {
      return;
    }
    e.preventDefault();
    return;
  }
  if (k === 'Tab' && mod && typing(tgt) && !tgt.closest('.composer')) {
    e.preventDefault();
    stepFocus(tgt, e.shiftKey ? -1 : 1);
    return;
  }
  if (S.screen === 'settings' && !o) {
    const go = !typing(tgt) && railKey(k);
    if (k === 'Escape') {
      e.preventDefault();
      if (typing(tgt)) {
        tgt.blur();
      } else {
        goMail();
      }
    } else if (go) {
      e.preventDefault();
      go();
    }
    return;
  }
  if (mod && k.toLowerCase() === 'k') {
    e.preventDefault();
    if (o && o.kind === 'cmd') {
      closeLayer();
    } else {
      openPalette();
    }
    return;
  }
  if (o) {
    if (k === 'Escape') {
      e.preventDefault();
      closeLayer();
      return;
    }
    if (o.kind === 'file') {
      if (k === 's' || k === 'S') {
        e.preventDefault();
        ACTIONS['file-save']();
      }
      return;
    }
    if (o.kind === 'cmd') {
      if (k === 'Backspace' && !o.q && o.mode === 'split') {
        openCmd();
        e.preventDefault();
        return;
      }
      const items = paletteItems(o.q);
      if (k === 'ArrowDown' || (k === 'Tab' && !e.shiftKey)) {
        e.preventDefault();
        o.i = (o.i + 1) % Math.max(1, items.length);
        renderLayer();
      } else if (k === 'ArrowUp' || (k === 'Tab' && e.shiftKey)) {
        e.preventDefault();
        o.i = (o.i - 1 + items.length) % Math.max(1, items.length);
        renderLayer();
      } else if (k === 'Enter') {
        e.preventDefault();
        runCmd(items[o.i]);
      }
      return;
    }
    return;
  }
  // the board's quick add: Enter adds and stays, Shift+Enter adds to open it, Esc closes
  if (tgt.dataset?.todo === 'quick' && S.boardAdd) {
    const a = S.boardAdd,
      title = a.text.trim();
    if (k === 'Enter' && !mod) {
      e.preventDefault();
      if (title) {
        a.text = '';
        (tgt as HTMLInputElement).value = ''; // the field isn't bound to the text (typing lives there)
        quickAdd(a.day, title, e.shiftKey);
      }
    } else if (k === 'Escape') {
      e.preventDefault();
      S.boardAdd = null;
    }
    return;
  }
  if (S.eventForm) {
    if (mod && k === 'Enter') {
      e.preventDefault();
      if (S.eventForm.kind !== 'theirs') {
        void saveEvent();
      }
    } else if (mod && e.shiftKey && k.toLowerCase() === 'm' && takesMail(S.eventForm)) {
      e.preventDefault();
      openCmd('attach'); // a series' date's mail is not the series', nor a repeating new event's
    } else if (k === 'Escape') {
      e.preventDefault();
      closeEvent();
    } else if (S.eventForm.kind === 'theirs' && !typing(tgt) && ['y', 'm', 'n'].includes(k)) {
      e.preventDefault();
      void answerEvent(({ y: 'yes', m: 'maybe', n: 'no' } as Record<string, Answer>)[k] as Answer);
    }
    return;
  }
  if (todoFormKey(e)) {
    e.preventDefault();
    return;
  }
  if (S.todoForm && tgt.closest?.('.todo-pane')) {
    return; // the rest are its field's or button's (Enter on "save" clicks it), as in the event form
  }
  const rail = (S.screen === 'compose' || S.screen === 'search') && !mod && !e.altKey && !typing(tgt) && railKey(k);
  if (rail) {
    e.preventDefault();
    rail(); // leaving the compose page keeps the mail, as Esc does
    return;
  }
  if (S.composer && (typing(tgt) || S.screen === 'compose')) {
    const kl = k.toLowerCase();
    if (mod && k === 'Enter') {
      e.preventDefault();
      void sendComposer();
    } else if (mod && e.shiftKey && kl === 'c') {
      e.preventDefault();
      showCc();
    } else if (mod && e.shiftKey && kl === 'b') {
      e.preventDefault();
      showBcc();
    } else if (mod && e.shiftKey && kl === 'e') {
      e.preventDefault();
      toggleRta();
    } else if (mod && e.shiftKey && kl === 'a') {
      e.preventDefault();
      attachFiles();
    } else if (mod && e.shiftKey && kl === 'l') {
      e.preventDefault();
      openWhen('later');
    } else if (mod && e.shiftKey && kl === 'd') {
      e.preventDefault();
      discardComposer();
    } else if (
      k === 'Tab' &&
      !e.shiftKey &&
      !e.defaultPrevented &&
      tgt.dataset?.c === 'text' &&
      S.composer.quote !== undefined
    ) {
      e.preventDefault();
      S.composer.showQuote = true;
      render();
      focusComposer('quote');
    } else if (k === 'Tab' && e.shiftKey && !e.defaultPrevented && tgt.dataset?.c === 'quote') {
      e.preventDefault();
      focusNow('text');
    } else if (k === 'Tab' && !e.shiftKey && !e.defaultPrevented && tgt.dataset?.c === 'subject') {
      e.preventDefault();
      focusNow('text');
    } else if (k === 'Tab' && mod) {
      e.preventDefault();
      stepFocus(tgt, e.shiftKey ? -1 : 1);
    } else if (k === 'Escape') {
      e.preventDefault();
      if (S.screen === 'compose') {
        leaveCompose();
      } else if (!S.composer.text.trim() && !S.composer.asIs) {
        discardComposer(); // an empty reply being written goes; a copy opened from Drafts and left as it was stays there
      } else {
        tgt.blur?.();
      }
    }
    return;
  }
  if (S.screen === 'search') {
    if (k === 'Escape') {
      e.preventDefault();
      closeSearch();
    } else if (k === 'Enter') {
      e.preventDefault();
      runSearch(root.querySelector<HTMLInputElement>('.sq')?.value || '');
    }
    return;
  }
  if (typing(tgt)) {
    return;
  }
  // a file card (role=button) opens on Enter or Space, as a button would, not as the mail's Enter
  if ((k === 'Enter' || k === ' ') && tgt.getAttribute?.('role') === 'button') {
    e.preventDefault();
    tgt.click();
    return;
  }
  if (mod && k.toLowerCase() === 'a' && S.screen === 'list') {
    e.preventDefault();
    selectAll(e.shiftKey);
    return;
  }
  if (e.altKey || (mod && k !== 'Enter')) {
    return;
  }

  if (M.g) {
    M.g = false;
    const f = FOLDERS.find((x) => x.key?.toLowerCase() === k.toLowerCase());
    if (f) {
      e.preventDefault();
      goto(f.view, f.split)();
    }
    return;
  }
  if (S.screen === 'board') {
    if (boardKey(e)) {
      e.preventDefault();
    }
    return; // the rest are the mail's (they'd act on a mail you can't see) or the browser's
  }
  if (S.screen === 'calendar') {
    const picked = weekPick();
    const fn = (
      {
        '-': () => weekMove(-1),
        '=': () => weekMove(1),
        '+': () => weekMove(1), // the plain key beside 0 on a Finnish keyboard
        ArrowLeft: () => weekMove(-1),
        ArrowRight: () => weekMove(1),
        j: () => pickEvent(1),
        ArrowDown: () => pickEvent(1),
        k: () => pickEvent(-1),
        ArrowUp: () => pickEvent(-1),
        // a focused button's own Enter stays its own, and a todo typed beside the week stays open
        Enter: picked && !S.todoForm && tgt.tagName !== 'BUTTON' && (() => openEvent(picked.ev.id)),
        t: calToday,
        T: calToday,
        b: () => eventDialog(),
        B: () => eventDialog(),
        d: () => newTodo(dayKey(S.calDay)), // for the day in view (one gone by: today)
        Escape: goMail,
        1: goMail,
        3: goBoard,
        c: () => startCompose('new'),
        '?': () => command('keyboard-shortcuts').run(),
      } as Record<string, (() => unknown) | undefined>
    )[k];
    if (fn) {
      e.preventDefault();
      fn();
    }
    return;
  }
  // in the side pane (→ goes in): ↓ ↑ J K move, Enter opens, ← Esc go back; any other key is the mail's again
  if (tgt.matches?.(PANE)) {
    const all = paneItems(),
      d = ({ ArrowDown: 1, j: 1, ArrowUp: -1, k: -1 } as Record<string, number | undefined>)[k];
    if (d || k === 'Enter' || k === 'ArrowLeft' || k === 'Escape') {
      e.preventDefault();
      if (d) {
        all[Math.max(0, Math.min(all.length - 1, all.indexOf(tgt) + d))]?.focus();
      } else {
        tgt.blur(); // and Enter opens it: its keys are the opened mail's or event's
        if (k === 'Enter') {
          tgt.click();
        }
      }
      return;
    }
    tgt.blur();
  }
  const thread = S.screen === 'thread';
  const handled = (() => {
    switch (k) {
      case 'ArrowLeft':
        if (!thread) {
          openMenu();
        }
        return true; // ← opens the folder menu
      case 'ArrowRight':
        paneItems()[0]?.focus();
        return true;
      case 'j':
        step(1);
        return true;
      case 'k':
        step(-1);
        return true;
      case 'ArrowDown':
      case 'n':
        thread ? moveFocus(1) : step(1);
        return true;
      case 'ArrowUp':
      case 'p':
        thread ? moveFocus(-1) : step(-1);
        return true;
      case 'Enter':
        if (!thread) {
          void openThread(current());
        } else if (S.msgs[S.focus]?.draft) {
          resumeDraft(S.focus);
        } else if (S.msgs.length && !S.expanded.has(S.focus)) {
          toggleMsg();
        } else {
          startCompose('replyall');
        }
        return true;
      case 'Escape':
        if (thread) {
          closeThread();
        } else if (S.picked.size) {
          S.picked = new Set();
          render();
        } else if (S.view === 'search') {
          closeSearch();
        }
        return true;
      case 'e':
        void toggleDone();
        return true;
      case 'E':
        void act('undone');
        return true;
      case 'h':
        openWhen('remind');
        return true;
      case 's':
        toggle('star');
        return true;
      case 'u':
        toggle('read');
        return true;
      case '#':
        void act('trash');
        return true;
      case '!':
        void act('spam');
        return true;
      case 'x':
        if (!thread) {
          pick();
        }
        return true;
      case 'z':
        void undo();
        return true;
      case 'r':
        if (thread) {
          startCompose('reply');
        }
        return true;
      case 'f':
        if (thread) {
          startCompose('forward');
        }
        return true;
      case 'c':
        startCompose('new');
        return true;
      case 'd':
        todoFromMail();
        return true;
      case '/':
        openSearch();
        return true;
      case 'g':
        M.g = true;
        setTimeout(() => (M.g = false), 1500);
        return true;
      case 'Tab':
        switchSplit(e.shiftKey ? -1 : 1);
        return true;
      case '0':
        command('toggle-calendar').run();
        return true;
      case '2':
        goCal();
        return true;
      case '3':
        goBoard();
        return true;
      case 'b':
      case 'B':
        eventDialog();
        return true;
      case '-':
        dayMove(-1);
        return true;
      case '=':
      case '+':
        dayMove(1);
        return true;
      case '?':
        command('keyboard-shortcuts').run();
        return true;
      case 'o':
        if (thread) {
          toggleMsg();
        }
        return true;
      case 'O':
        if (thread) {
          expandAll();
        }
        return true;
      case 'i':
        if (thread) {
          showImages();
        }
        return true;
      case 'v':
        void openFolderPick('move');
        return true;
      case 'l':
        void openFolderPick(isGmail() ? 'copy' : 'move');
        return true;
      case ';':
        snippetPick();
        return true;
      case 'N':
        if (thread) {
          showNewMessages();
        }
        return true;
    }
    return false;
  })();
  if (handled) {
    e.preventDefault();
  }
}
document.addEventListener('keydown', (e) => change(() => onKey(e)));
