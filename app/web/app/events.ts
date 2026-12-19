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
import { aiBusy, stopAi } from './ai.tsx';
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
  newMail,
  openWhen,
  resumeDraft,
  scheduleDraftSave,
  showBcc,
  showCc,
  startCompose,
  toggleRta,
  writeAgain,
} from './compose.ts';
import {
  B,
  change,
  chord,
  DESKTOP,
  type EventField,
  FOLDERS,
  isGmail,
  LS,
  M,
  MOD,
  root,
  S,
  setBackend,
  toast,
} from './core.ts';
import { current, load, readIndex } from './data.ts';
import { goto, openFolderPick } from './folders.ts';
import { lockKey } from './keys.tsx';
import { closeLayer, openCmd, openFile, palettePick, paletteRows, runCmd } from './layer.tsx';
import { closeMenu, menuItems, openMenu, runMenu } from './menu.tsx';
import {
  askTitle,
  foldHere,
  followAtCaret,
  followPick,
  history,
  jumpNote,
  openHit,
  scrollNote,
  searchNotes,
  stepHit,
  stepLink,
  stepNote,
  takeTitle,
  tickLine,
  trashNote,
} from './noteacts.ts';
import { goNotes, startEdit, stopEdit } from './notes.ts';
import { openPalette } from './palette.ts';
import { PANE, paneItems } from './pane.tsx';
import { closeSugg, PEOPLE, srcOf, takeSugg } from './people.ts';
import { keptBack, sendComposer } from './send.ts';
import { openSettings, type Prefs, setSetting } from './settings.tsx';
import { snippetPick } from './snippets.ts';
import { showNewMessages } from './start.ts';
import { closeThread, expandAll, moveFocus, openThread, showImages, step, toggleMsg } from './thread.ts';
import {
  BOARD_KEYS,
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

const ACTIONS = {
  start: () => {
    S.more = true;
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
  },
  'index-rebuild': () => {
    void B.indexRebuild?.()
      .then(readIndex)
      .then(() => toast('index gone. fill again.'));
  },
  'settings-new-split': () => {
    S.screen = 'list';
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
      setSetting(el.dataset.set as keyof Prefs, el.value as never); // ponytail: a typed field's text as it is, unchecked; parse it here if a typed setting is ever a number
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
  } else if (el.dataset.todo === 'quick' && S.boardAdd) {
    S.boardAdd.text = el.value;
  } else if (el.dataset.todo && S.todoForm) {
    const k = ({ labelq: 'labelQ', taskq: 'taskQ' } as Record<string, string>)[el.dataset.todo] ?? el.dataset.todo;
    S.todoForm[k as 'title' | 'when' | 'labelQ' | 'taskQ' | 'notes'] = el.value;
  } else if (el.dataset.a === 'cq' && S.overlay?.kind === 'cmd') {
    S.overlay.q = el.value;
    S.overlay.i = 0;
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
const railKey = (k: string) =>
  (({ 1: goMail, 2: goCal, 3: goBoard, 4: goNotes }) as Record<string, (() => void) | undefined>)[k];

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

/** a key press as each mode's handler reads it */
interface Key {
  e: KeyboardEvent;
  k: string;
  mod: boolean;
  tgt: HTMLElement;
}
/** a key's action in a mode's table; one that returns false didn't take it: the key is the browser's (a focused
 * button's own Enter) */
type KeyFn = (x: Key) => unknown;

// suggestions under a field: ↓ ↑ pick, Tab and Enter take, Esc closes; any other key is the field's
function suggKey({ e, k, mod, tgt }: Key): boolean {
  const sg = S.sugg;
  if (!sg || tgt !== sg.el) {
    return false;
  }
  if (k === 'ArrowDown' || k === 'ArrowUp') {
    e.preventDefault();
    const n = sg.items.length;
    sg.i = sg.i < 0 && k === 'ArrowUp' ? n - 1 : (sg.i + (k === 'ArrowDown' ? 1 : -1) + n) % n;
    return true;
  }
  const src = srcOf(sg.el),
    tab = src?.tab;
  if (k === 'Enter' && !mod && sg.i < 0 && src === PEOPLE) {
    closeSugg(); // a whole address typed, none picked (people.ts suggest): Enter keeps it, and the list goes
    return false;
  }
  if (k === 'Tab' && !e.shiftKey && tab === 'move-on') {
    takeSugg(); // the highlighted choice, and the cursor moves on
    return true;
  }
  if ((k === 'Enter' && !mod && sg.i >= 0) || (k === 'Tab' && !e.shiftKey && (sg.i >= 0 || tab !== 'picked'))) {
    e.preventDefault();
    takeSugg(Math.max(sg.i, 0), k === 'Enter');
    return true;
  }
  if (k === 'Escape') {
    e.preventDefault();
    closeSugg();
    return true;
  }
  return false;
}

// the lock (over the sign-in screen too) and the sign-in screen take every key; the rest waits
function lockedKey({ e, k, tgt }: Key): boolean {
  const o = S.overlay;
  if (o?.kind === 'lock') {
    lockKey(e, o);
    return true;
  }
  if (S.screen !== 'signin') {
    return false;
  }
  if (k === 'Enter' && tgt.dataset?.a === 'email') {
    e.preventDefault();
    void signIn(S.email && /gmail|googlemail/i.test(S.email) ? 'google' : 'microsoft');
  }
  return true;
}

function settingsChord({ e, k, mod }: Key): boolean {
  if (!(mod && k === ',')) {
    return false;
  }
  e.preventDefault();
  openSettings();
  return true;
}

// the folder menu takes every key while open
function menuKey({ e, k }: Key): boolean {
  const menu = S.menu;
  if (!menu || S.overlay) {
    return false;
  }
  const items = menuItems();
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
    return true;
  }
  e.preventDefault();
  return true;
}

// ⌃Tab steps through a form's fields (the composer has its own)
function fieldTabKey({ e, k, mod, tgt }: Key): boolean {
  if (!(k === 'Tab' && mod && typing(tgt) && !tgt.closest('.composer'))) {
    return false;
  }
  e.preventDefault();
  stepFocus(tgt, e.shiftKey ? -1 : 1);
  return true;
}

function settingsKey({ e, k, tgt }: Key): boolean {
  if (S.screen !== 'settings' || S.overlay) {
    return false;
  }
  const go = !typing(tgt) && railKey(k);
  if (k === 'Escape') {
    e.preventDefault();
    if (aiBusy()) {
      stopAi(); // a run first: Esc again leaves
    } else if (typing(tgt)) {
      tgt.blur();
    } else {
      goMail();
    }
  } else if (go) {
    e.preventDefault();
    go();
  }
  return true;
}

// ⌘K opens the palette, or closes it; over anything else open, the palette's own
function paletteChord({ e, k, mod }: Key): boolean {
  if (!(mod && k.toLowerCase() === 'k')) {
    return false;
  }
  e.preventDefault();
  if (S.overlay?.kind === 'cmd') {
    closeLayer();
  } else {
    openPalette();
  }
  return true;
}

// a layer open (the palette, a file, a picker) takes every key
function layerKey({ e, k }: Key): boolean {
  const o = S.overlay;
  if (!o) {
    return false;
  }
  if (k === 'Escape') {
    e.preventDefault();
    closeLayer();
  } else if (o.kind === 'file') {
    if (k === 's' || k === 'S') {
      e.preventDefault();
      ACTIONS['file-save']();
    }
  } else if (o.kind === 'cmd') {
    if (k === 'Backspace' && !o.q && o.mode === 'split') {
      openCmd();
      e.preventDefault();
      return true;
    }
    const items = paletteRows(),
      at = palettePick(); // past a row gone since: the last
    if (k === 'ArrowDown' || (k === 'Tab' && !e.shiftKey)) {
      e.preventDefault();
      o.i = (at + 1) % Math.max(1, items.length);
    } else if (k === 'ArrowUp' || (k === 'Tab' && e.shiftKey)) {
      e.preventDefault();
      o.i = (at - 1 + items.length) % Math.max(1, items.length);
    } else if (k === 'Enter') {
      e.preventDefault();
      runCmd(items[at]);
    }
  }
  return true;
}

/** a button the keyboard reached let go (a note's row stays: J and K take it along), so Enter is the note's again */
const letGo = (tgt: HTMLElement) => {
  if (tgt.tagName === 'BUTTON' && !tgt.dataset.note) {
    tgt.blur();
  }
};

/** the notes screen's keys, reading (notes.ts, noteacts.ts) */
const NOTES_KEYS: Record<string, KeyFn> = {
  j: ({ tgt }) => {
    letGo(tgt);
    stepNote(1);
  },
  k: ({ tgt }) => {
    letGo(tgt);
    stepNote(-1);
  },
  ArrowDown: () => scrollNote(1),
  ArrowUp: () => scrollNote(-1),
  ArrowLeft: () => foldHere(true),
  ArrowRight: () => foldHere(false),
  // a link picked with Tab is followed (over a button focused); the open note's row edits, another's opens (its own
  // Enter, as a folder's folds); any other button is pressed once and let go, so the next Enter edits (never a trash of
  // the note opening next)
  Enter: ({ tgt }) => {
    if ((S.notes?.pick ?? -1) >= 0) {
      return followPick();
    }
    if (tgt.tagName !== 'BUTTON' || tgt.dataset.note === S.notes?.open) {
      return startEdit();
    }
    if (tgt.dataset.note || tgt.dataset.dir) {
      return false;
    }
    tgt.click();
    tgt.blur();
  },
  // the note's links, then the browser's Tab (the buttons, the list's notes); from a button it's the browser's
  Tab: ({ e, tgt }) => tgt.tagName !== 'BUTTON' && stepLink(e.shiftKey ? -1 : 1),
  Escape: ({ tgt }) => {
    tgt.blur(); // a button or row the keyboard reached let go
    if (S.notes) {
      S.notes.pick = -1; // never out of the notes: Esc after editing is pressed twice often
    }
  },
  c: () => askTitle('new'),
  '/': searchNotes,
  v: () => {
    if (S.notes?.open) {
      openCmd('notefolder');
    }
  },
  F2: () => askTitle('rename'),
  '#': () => void trashNote(),
  z: () => void undo(),
  1: goMail,
  2: goCal,
  3: goBoard,
  '?': () => void command('keyboard-shortcuts').run(),
};

/** the search's field over the notes: ↓ ↑ (Tab) pick a hit, Enter opens it, Esc goes back to the list */
const NOTES_FIND: Record<string, KeyFn> = {
  ArrowDown: () => stepHit(1),
  ArrowUp: () => stepHit(-1),
  Tab: ({ e }) => stepHit(e.shiftKey ? -1 : 1),
  Enter: () => openHit(),
  Escape: ({ tgt }) => {
    tgt.blur();
    if (S.notes) {
      S.notes.find = null;
    }
  },
};

/** the title asked in place: Enter takes it, Esc lets it go */
const NOTES_ASK: Record<string, KeyFn> = {
  Enter: takeTitle,
  Escape: () => {
    if (S.notes) {
      S.notes.ask = null;
    }
  },
};

// the notes screen: its keys while reading; while editing, Esc, Mod Enter, Alt Enter and the writing box's own. Above
// the todo form's, which would take Esc from the note's box (a contenteditable, not an input)
function notesKey(x: Key): boolean {
  const { e, k, mod, tgt } = x;
  if (S.screen !== 'notes' || tgt.closest?.('.pane')) {
    return false;
  }
  if (tgt.closest?.('.nt-body')) {
    if (k === 'Escape') {
      stopEdit();
    } else if (k === 'Enter' && mod) {
      tickLine();
    } else if (k === 'Enter' && e.altKey) {
      followAtCaret();
    } else if (k !== 'Tab' || e.defaultPrevented) {
      return true; // the box's (Tab on a line that isn't a list's: nothing, the caret stays)
    }
    e.preventDefault();
    return true;
  }
  const field = tgt.dataset?.n === 'find' ? NOTES_FIND : tgt.dataset?.n === 'ask' ? NOTES_ASK : null;
  if (field || typing(tgt)) {
    const fn = !mod && !e.altKey ? field?.[k] : undefined;
    if (fn) {
      e.preventDefault();
      fn(x);
      return true;
    }
    return false; // typed into it
  }
  if (e.altKey && (k === 'ArrowLeft' || k === 'ArrowRight')) {
    e.preventDefault();
    history(k === 'ArrowLeft' ? -1 : 1);
    return true;
  }
  const fn = mod || e.altKey ? undefined : NOTES_KEYS[k];
  if (fn && fn(x) !== false) {
    e.preventDefault();
  }
  return true;
}

// Mod O, from any screen: a note by name
function noteChord({ e, k, mod }: Key): boolean {
  if (!(mod && !e.shiftKey && !e.altKey && k.toLowerCase() === 'o') || S.eventForm || S.todoForm) {
    return false; // an open event or todo would go with the screen
  }
  e.preventDefault();
  void jumpNote();
  return true;
}

// the board's quick add: Enter adds and stays, Shift+Enter adds to open it, Esc closes
function quickAddKey({ e, k, mod, tgt }: Key): boolean {
  const a = S.boardAdd;
  if (tgt.dataset?.todo !== 'quick' || !a) {
    return false;
  }
  const title = a.text.trim();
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
  return true;
}

function eventFormKey({ e, k, mod, tgt }: Key): boolean {
  const f = S.eventForm;
  if (!f) {
    return false;
  }
  if (mod && k === 'Enter') {
    e.preventDefault();
    if (f.kind !== 'theirs') {
      void saveEvent();
    }
  } else if (mod && e.shiftKey && k.toLowerCase() === 'm' && f) {
    e.preventDefault();
    openCmd('attach'); // a series' date's mail is not the series', nor a repeating new event's
  } else if (k === 'Escape') {
    e.preventDefault();
    closeEvent();
  } else if (f.kind === 'theirs' && !typing(tgt) && ['y', 'm', 'n'].includes(k)) {
    e.preventDefault();
    void answerEvent(({ y: 'yes', m: 'maybe', n: 'no' } as Record<string, Answer>)[k] as Answer);
  }
  return true;
}

function todoFormKeys({ e, tgt }: Key): boolean {
  if (todoFormKey(e)) {
    e.preventDefault();
    return true;
  }
  return !!(S.todoForm && tgt.closest?.('.todo-pane')); // the rest are its field's or button's (Enter on "save" clicks it), as in the event form
}

// 1 2 3 leave the compose page (it keeps the mail, as Esc does) and search
function railLeaveKey({ e, k, mod, tgt }: Key): boolean {
  const rail = (S.screen === 'compose' || S.screen === 'search') && !mod && !e.altKey && !typing(tgt) && railKey(k);
  if (!rail) {
    return false;
  }
  e.preventDefault();
  rail();
  return true;
}

/** the composer's ⌘⇧ chords, by letter */
const COMPOSER_CHORDS: Record<string, () => void> = {
  c: showCc,
  b: showBcc,
  e: toggleRta,
  a: attachFiles,
  l: () => openWhen('later'),
  d: discardComposer,
};

// Esc in a field leaves it, the mail open: the screen's keys work, as after a click outside. With no field focused,
// Enter writes again and Esc does what it did in the field (the composer's hint says so)
function composerKey({ e, k, mod, tgt }: Key): boolean {
  const c = S.composer;
  if (c && tgt === document.body && (S.screen === 'thread' || S.screen === 'compose')) {
    if (k === 'Enter' && !mod) {
      e.preventDefault();
      writeAgain();
      return true;
    }
    if (k === 'Escape' && S.screen === 'thread' && !c.text.trim() && !c.asIs) {
      e.preventDefault();
      discardComposer(); // an empty reply goes; a copy opened from Drafts and left as it was stays there
      return true;
    }
    if (['0', '-', '=', '+'].includes(k)) {
      return false; // the day beside the mail opens and moves, on the compose page too
    }
    if (k === 'C' && !mod) {
      return false; // Shift C: a blank new mail, this one kept, as everywhere (Ctrl Shift C stays the composer's cc)
    }
  }
  if (!c || !(typing(tgt) || S.screen === 'compose')) {
    return false;
  }
  const fn = mod && e.shiftKey ? COMPOSER_CHORDS[k.toLowerCase()] : undefined;
  if (mod && k === 'Enter') {
    e.preventDefault();
    void sendComposer();
  } else if (fn) {
    e.preventDefault();
    fn();
  } else if (k === 'Tab' && !e.shiftKey && !e.defaultPrevented && tgt.dataset?.c === 'text' && c.quote !== undefined) {
    e.preventDefault();
    c.showQuote = true;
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
    if (typing(tgt)) {
      M.left = tgt;
      tgt.blur();
    } else {
      leaveCompose(); // the compose page, no field focused
    }
  }
  return true;
}

function searchKey({ e, k }: Key): boolean {
  if (S.screen !== 'search') {
    return false;
  }
  if (k === 'Escape') {
    e.preventDefault();
    closeSearch();
  } else if (k === 'Enter') {
    e.preventDefault();
    runSearch(root.querySelector<HTMLInputElement>('.sq')?.value || '');
  }
  return true;
}

// what's left of a field, a file card and the chords the screens below don't take
function restKey({ e, k, mod, tgt }: Key): boolean {
  if (typing(tgt)) {
    return true;
  }
  // a file card (role=button) opens on Enter or Space, as a button would, not as the mail's Enter
  if ((k === 'Enter' || k === ' ') && tgt.getAttribute?.('role') === 'button') {
    e.preventDefault();
    tgt.click();
    return true;
  }
  if (mod && k.toLowerCase() === 'a' && S.screen === 'list') {
    e.preventDefault();
    selectAll(e.shiftKey);
    return true;
  }
  return e.altKey || (mod && k !== 'Enter');
}

// G then a folder's key
function folderKey({ e, k }: Key): boolean {
  if (!M.g) {
    return false;
  }
  M.g = false;
  const f = FOLDERS.find((x) => x.key?.toLowerCase() === k.toLowerCase());
  if (f) {
    e.preventDefault();
    goto(f.view, f.split)();
  }
  return true;
}

function boardKeys({ e }: Key): boolean {
  if (S.screen !== 'board') {
    return false;
  }
  if (boardKey(e)) {
    e.preventDefault();
  }
  return true; // the rest are the mail's (they'd act on a mail you can't see) or the browser's
}

/** the week's keys */
const CALENDAR_KEYS: Record<string, KeyFn> = {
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
  Enter: ({ tgt }) => {
    const picked = weekPick();
    if (!picked || S.todoForm || tgt.tagName === 'BUTTON') {
      return false;
    }
    void openEvent(picked.ev.id);
    return undefined;
  },
  t: calToday,
  T: calToday,
  b: () => eventDialog(),
  B: () => eventDialog(),
  d: () => newTodo(dayKey(S.calDay)), // for the day in view (one gone by: today)
  Escape: goMail,
  1: goMail,
  3: goBoard,
  4: goNotes,
  c: () => startCompose('new'),
  C: () => newMail(),
  '?': () => void command('keyboard-shortcuts').run(),
};

function calendarKey(x: Key): boolean {
  if (S.screen !== 'calendar') {
    return false;
  }
  const fn = CALENDAR_KEYS[x.k];
  if (fn && fn(x) !== false) {
    x.e.preventDefault();
  }
  return true;
}

// in the side pane (→ goes in): ↓ ↑ J K move, Enter opens, ← Esc go back; any other key is the mail's again
function paneKey({ e, k, tgt }: Key): boolean {
  if (!tgt.matches?.(PANE)) {
    return false;
  }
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
    return true;
  }
  tgt.blur();
  return false;
}

const inThread = () => S.screen === 'thread';

/** the list's and an open conversation's keys */
const MAIL_KEYS: Record<string, KeyFn> = {
  ArrowLeft: () => {
    if (!inThread()) {
      openMenu(); // ← opens the folder menu
    }
  },
  ArrowRight: () => paneItems()[0]?.focus(),
  j: () => step(1),
  k: () => step(-1),
  ArrowDown: () => (inThread() ? moveFocus(1) : step(1)),
  n: () => (inThread() ? moveFocus(1) : step(1)),
  ArrowUp: () => (inThread() ? moveFocus(-1) : step(-1)),
  p: () => (inThread() ? moveFocus(-1) : step(-1)),
  Enter: () => {
    if (!inThread()) {
      void openThread(current());
    } else if (S.msgs[S.focus]?.draft) {
      resumeDraft(S.focus);
    } else if (S.msgs.length && !S.expanded.has(S.focus)) {
      toggleMsg();
    } else {
      startCompose('replyall');
    }
  },
  Escape: () => {
    if (inThread()) {
      closeThread();
    } else if (S.picked.size) {
      S.picked = new Set();
    } else if (S.view === 'search') {
      closeSearch();
    }
  },
  e: () => void toggleDone(),
  E: () => void act('undone'),
  h: () => openWhen('remind'),
  s: () => toggle('star'),
  u: () => toggle('read'),
  '#': () => void act('trash'),
  '!': () => void act('spam'),
  x: () => {
    if (!inThread()) {
      pick();
    }
  },
  z: () => void undo(),
  r: () => {
    if (inThread()) {
      startCompose('reply');
    }
  },
  f: () => {
    if (inThread()) {
      startCompose('forward');
    }
  },
  c: () => startCompose('new'),
  C: () => newMail(),
  d: () => todoFromMail(),
  '/': () => openSearch(),
  g: () => {
    M.g = true;
    setTimeout(() => (M.g = false), 1500);
  },
  Tab: ({ e }) => switchSplit(e.shiftKey ? -1 : 1),
  0: () => void command('toggle-calendar').run(),
  2: goCal,
  3: goBoard,
  4: goNotes,
  b: () => eventDialog(),
  B: () => eventDialog(),
  '-': () => dayMove(-1),
  '=': () => dayMove(1),
  '+': () => dayMove(1),
  '?': () => void command('keyboard-shortcuts').run(),
  o: () => {
    if (inThread()) {
      toggleMsg();
    }
  },
  O: () => {
    if (inThread()) {
      expandAll();
    }
  },
  i: () => {
    if (inThread()) {
      showImages();
    }
  },
  v: () => void openFolderPick('move'),
  l: () => void openFolderPick(isGmail() ? 'copy' : 'move'),
  ';': () => snippetPick(),
  N: () => {
    if (inThread()) {
      showNewMessages();
    }
  },
};

function mailKey(x: Key): boolean {
  const fn = MAIL_KEYS[x.k];
  if (fn && fn(x) !== false) {
    x.e.preventDefault();
  }
  return true;
}

/** each mode's keys, asked in this order: the first that takes the key has it */
const HANDLERS = [
  suggKey,
  lockedKey,
  settingsChord,
  menuKey,
  fieldTabKey,
  settingsKey,
  paletteChord,
  layerKey,
  noteChord,
  notesKey,
  quickAddKey,
  eventFormKey,
  todoFormKeys,
  railLeaveKey,
  composerKey,
  searchKey,
  restKey,
  folderKey,
  boardKeys,
  calendarKey,
  paneKey,
  mailKey,
];

function onKey(e: KeyboardEvent) {
  const x: Key = { e, k: e.key, mod: e.metaKey || e.ctrlKey, tgt: e.target as HTMLElement };
  HANDLERS.some((h) => h(x));
}
document.addEventListener('keydown', (e) => change(() => onKey(e)));
if (!DESKTOP) {
  // the smoke's check that each key taken here is shown: in the keys sheet, so in a tooltip or the palette too
  Object.assign(window, {
    __keyTables: () => ({
      mod: MOD,
      mail: Object.keys(MAIL_KEYS),
      calendar: Object.keys(CALENDAR_KEYS),
      board: Object.keys(BOARD_KEYS),
      notes: Object.keys(NOTES_KEYS),
      composer: Object.keys(COMPOSER_CHORDS),
    }),
    __chord: chord,
  });
}
