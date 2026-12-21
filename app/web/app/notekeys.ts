// The notes screen's keys (events.ts asks them in its HANDLERS order): reading, the search's field, the title asked,
// the writing box's few, and Mod O from any screen. What they do is noteacts.ts and notes.ts.

import { undo } from './actions.ts';
import { goCal, goMail } from './calendar.ts';
import { command } from './commands.ts';
import { S } from './core.ts';
import { type Key, type KeyFn, typing } from './events.ts';
import { openCmd } from './layer.tsx';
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
import { startEdit, stopEdit } from './notes.ts';
import { goBoard } from './todo.ts';

/** a button the keyboard reached let go (a note's row stays: J and K take it along), so Enter is the note's again */
const letGo = (tgt: HTMLElement) => {
  if (tgt.tagName === 'BUTTON' && !tgt.dataset.note) {
    tgt.blur();
  }
};

/** the notes screen's keys, reading (notes.ts, noteacts.ts) */
export const NOTES_KEYS: Record<string, KeyFn> = {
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
      S.notes.find = null; // a search whose field was left: back to the list
      S.notes.ask = null; // the title asked, its field left (a click, Tab): Esc still lets it go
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
export function notesKey(x: Key): boolean {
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
export function noteChord({ e, k, mod }: Key): boolean {
  if (!(mod && !e.shiftKey && !e.altKey && k.toLowerCase() === 'o') || S.eventForm) {
    return false; // an open event would go with the screen (a todo stays, as at 4)
  }
  e.preventDefault();
  void jumpNote();
  return true;
}
