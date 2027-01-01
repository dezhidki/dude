// The notes screen's commands (notes.ts, noteacts.ts).
import type { EditorState, TransactionSpec } from '@codemirror/state';
import { ref, schema, str } from '../../inputs.ts';
import { cellHere } from '../../livetables.ts';
import { inTrash } from '../../notelinks.ts';
import {
  type At,
  addColumn,
  addRow,
  addTable,
  alignColumn,
  COLS,
  moveColumn,
  moveRow,
  removeColumn,
  removeRow,
  removeTable,
  type Table,
} from '../../tables.ts';
import { copy, MOD, S } from '../core.ts';
import { linkTarget, linkText } from '../dudelinks.tsx';
import { openCmd } from '../layer.tsx';
import { addToNote, askTitle, jumpNote, searchNotes, trashNote } from '../noteacts.ts';
import { canAddPicture, pickPictures } from '../noteimages.ts';
import { goNotes, N, nm, pickNotes, startEdit } from '../notes.ts';
import { addToEnd, changeNote, createNote, noteShut, readyAdd, readyChange, readyCreate } from '../notesteps.ts';
import { openHistory, syncNow } from '../sync.ts';
import { table, takes } from './command.ts';

/** the notes listed (a folder picked) */
const here = () => S.screen === 'notes' && !!S.notes?.dir;
/** a note open, not in the trash */
const live = () => here() && !!S.notes?.open && !inTrash(S.notes.open) && !S.notes.gone;

/** the note's box, while it is edited */
const box = () => (live() && S.notes?.edit ? nm.ed?.view : undefined);
/** shown with the caret in a table's cell, and where the command would do something */
const onCell =
  (ok: (t: Table, at: At) => boolean = () => true) =>
  () => {
    const v = box(),
      h = v && cellHere(v.state);
    return !!h && ok(...h);
  };
const change = (f: (s: EditorState, t: Table, at: At) => TransactionSpec | null) => () => {
  const v = box(),
    h = v && cellHere(v.state),
    tr = h && f(v.state, ...h);
  if (tr) {
    v.dispatch(tr);
  }
};

export const NOTES = table([
  {
    id: 'open-notes',
    t: 'Open Notes',
    k: ['4'],
    a: ['notes', 'obsidian', 'knowledge'],
    when: () => S.screen !== 'notes',
    run: goNotes,
  },
  takes({
    id: 'create-note',
    creates: true,
    t: 'New Note',
    k: ['C'],
    a: ['note', 'page'],
    when: here,
    inputs: schema(
      {
        title: str('its name, no folder in it'),
        folder: str('a folder the user named; leave out for the top'),
        text: str('its text, markdown. no web pictures: link them. a mail, event or todo: say it in words'),
      },
      ['title', 'text'],
    ),
    run: () => askTitle('new'),
    ready: readyCreate,
    apply: createNote,
  }),
  { id: 'open-note', t: 'Open Note', k: [MOD, 'O'], a: ['jump to note', 'find note'], run: () => void jumpNote() },
  takes({
    id: 'change-note',
    t: 'Change Note',
    a: ['edit note', 'rewrite note'],
    when: () => here() && !noteShut(),
    inputs: schema(
      {
        target: ref('note', 'the open note'),
        text: str('the whole new text of the note: every line to keep is in it'),
      },
      ['target', 'text'],
    ),
    run: startEdit,
    ready: readyChange,
    apply: changeNote,
  }),
  { id: 'rename-note', t: 'Rename Note', k: ['F2'], a: ['note title'], when: live, run: () => askTitle('rename') },
  {
    id: 'move-note',
    t: 'Move Note',
    k: ['V'],
    a: ['note to folder'],
    when: () => here() && !!S.notes?.open,
    run: () => openCmd('notefolder'),
  },
  { id: 'trash-note', t: 'Trash Note', k: ['#'], a: ['delete note'], when: live, run: () => void trashNote() },
  {
    id: 'add-picture',
    t: 'Add Picture',
    a: ['image', 'photo', 'screenshot'],
    when: () => live() && canAddPicture(),
    run: pickPictures,
  },
  {
    id: 'add-table',
    t: 'Add Table',
    a: ['insert table', 'grid'],
    when: () => {
      const v = box();
      return !!v && !!addTable(v.state);
    },
    run: () => {
      const v = box(),
        tr = v && addTable(v.state);
      if (tr) {
        v.dispatch(tr);
      }
    },
  },
  { id: 'add-row', t: 'Add Row', a: ['insert row', 'table'], when: onCell(), run: change(addRow) },
  {
    id: 'add-column',
    t: 'Add Column',
    a: ['insert column', 'table'],
    when: onCell((t) => t.cols < COLS),
    run: change(addColumn),
  },
  {
    id: 'remove-row',
    t: 'Remove Row',
    a: ['delete row', 'table'],
    when: onCell((_, at) => at.row > 0), // a table keeps its header
    run: change(removeRow),
  },
  {
    id: 'remove-column',
    t: 'Remove Column',
    a: ['delete column', 'table'],
    when: onCell((t, at) => at.col > 0 || t.rows[0].cells.length > 1),
    run: change(removeColumn),
  },
  {
    id: 'move-row-up',
    t: 'Move Row Up',
    a: ['table'],
    when: onCell((_, at) => at.row > 1),
    run: change((s, t, at) => moveRow(s, t, at, -1)),
  },
  {
    id: 'move-row-down',
    t: 'Move Row Down',
    a: ['table'],
    when: onCell((t, at) => at.row > 0 && at.row < t.rows.length - 1),
    run: change((s, t, at) => moveRow(s, t, at, 1)),
  },
  {
    id: 'move-column-left',
    t: 'Move Column Left',
    a: ['table'],
    when: onCell((_, at) => at.col > 0),
    run: change((s, t, at) => moveColumn(s, t, at, -1)),
  },
  {
    id: 'move-column-right',
    t: 'Move Column Right',
    a: ['table'],
    when: onCell((t, at) => at.col < t.cols - 1),
    run: change((s, t, at) => moveColumn(s, t, at, 1)),
  },
  {
    id: 'align-column',
    t: 'Align Column',
    a: ['left center right', 'table'],
    when: onCell((t, at) => at.col < t.dashes.cells.length),
    run: change(alignColumn),
  },
  { id: 'remove-table', t: 'Remove Table', a: ['delete table'], when: onCell(), run: change(removeTable) },
  { id: 'search-notes', t: 'Search Notes', k: ['/'], a: ['find in notes'], when: here, run: searchNotes },
  { id: 'create-folder', t: 'New Folder', a: ['notes folder'], when: here, run: () => openCmd('newfolder') },
  {
    id: 'pick-notes-folder',
    t: 'Pick Notes Folder',
    a: ['vault', 'notes folder'],
    run: () => {
      goNotes();
      pickNotes();
    },
  },
  { id: 'sync-notes', t: 'Sync Notes', a: ['sync', 'webdav', 'copyparty'], when: () => !!S.sync?.on, run: syncNow },
  {
    id: 'note-history',
    t: 'Note History',
    a: ['versions', 'restore', 'undo note'],
    when: () => live() && !!N.noteHistory,
    run: () => void openHistory(),
  },
  // a link to the mail, event or todo on screen (dudelinks.tsx linkTarget), for a note
  {
    id: 'copy-link',
    t: 'Copy Link',
    a: ['dude link', 'link for note'],
    when: () => linkTarget() !== null,
    run: () => {
      const l = linkText();
      if (l) {
        copy(l, 'link');
      }
    },
  },
  takes({
    id: 'add-to-note',
    creates: true,
    t: 'Add to Note',
    a: ['link in note', 'note'],
    when: () => linkTarget() !== null,
    inputs: schema(
      {
        note: str('the name of a note there is already, as the user wrote it; it need not be on screen'),
        text: str('what goes at its end, markdown; a list line starts with -. no web pictures: link them'),
      },
      ['note', 'text'],
    ),
    run: () => void addToNote(),
    ready: readyAdd,
    apply: addToEnd,
  }),
]);
