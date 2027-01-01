// The notes screen's commands (notes.ts, noteacts.ts).
import { ref, schema, str } from '../../inputs.ts';
import { inTrash } from '../../notelinks.ts';
import { copy, MOD, S } from '../core.ts';
import { linkTarget, linkText } from '../dudelinks.tsx';
import { openCmd } from '../layer.tsx';
import { addToNote, askTitle, jumpNote, searchNotes, trashNote } from '../noteacts.ts';
import { canAddPicture, pickPictures } from '../noteimages.ts';
import { goNotes, N, pickNotes, startEdit } from '../notes.ts';
import { addToEnd, changeNote, createNote, noteShut, readyAdd, readyChange, readyCreate } from '../notesteps.ts';
import { openHistory, syncNow } from '../sync.ts';
import { table, takes } from './command.ts';

/** the notes listed (a folder picked) */
const here = () => S.screen === 'notes' && !!S.notes?.dir;
/** a note open, not in the trash */
const live = () => here() && !!S.notes?.open && !inTrash(S.notes.open) && !S.notes.gone;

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
