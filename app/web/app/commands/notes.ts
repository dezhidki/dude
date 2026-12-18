// The notes screen's commands (notes.ts).
import { S } from '../core.ts';
import { goNotes } from '../notes.ts';
import { table } from './command.ts';

export const NOTES = table([
  {
    id: 'open-notes',
    t: 'Open Notes',
    k: ['4'],
    a: ['notes', 'obsidian', 'knowledge'],
    when: () => S.screen !== 'notes',
    run: goNotes,
  },
]);
