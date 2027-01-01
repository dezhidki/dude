// A plan's steps on notes: New Note, Add to Note, Change Note (commands/notes.ts). ready puts a step's inputs right
// before the plan shows it, so what shows is what is written; the run checks them again. A step never writes over
// text the model did not see, and Z takes it back unless the note changed since.

import type { NotesDiff } from '../api.ts';
import { nl } from '../editor.ts';
import { byName, inDir, inTrash, linkPictures, opensOn, staysOpen, titleError, titleOf } from '../notelinks.ts';
import type { Before } from './commands/command.ts';
import { change, M, S, toast } from './core.ts';
import {
  applyDiff,
  folders,
  loadNotes,
  N,
  NOTE_SAYS,
  nm,
  noteErr,
  noteLock,
  openNote,
  paths,
  putText,
  settled,
  textOf,
} from './notes.ts';

/** a note longer than this is not changed by a plan: the model would have to write all of it again */
const LONG = 60_000;

/** why a plan can't change the open note ('': it can) */
export function noteShut(): string {
  const n = S.notes,
    p = n?.open;
  if (!n || !p) {
    return 'no note open.';
  }
  const lock = noteLock(p);
  return n.gone
    ? NOTE_SAYS.GONE
    : inTrash(p)
      ? 'in trash. read only.'
      : lock
        ? NOTE_SAYS[lock]
        : nm.text.length > LONG
          ? 'too long for ai.'
          : '';
}

/** the open note's id in a run: its path, and its text as the model saw it (a change is made to that text only) */
export const noteId = (path: string, text: string) => `${path}\n${text}`;
export function noteSeen(id: string): { path: string; text: string } {
  const at = id.indexOf('\n');
  return { path: id.slice(0, at), text: id.slice(at + 1) };
}

/** the empty lines text starts with */
const HEAD = /^(?:[^\S\n]*\n)*/;
/** text with no empty lines around it */
const bare = (text: string) => nl(text).replace(HEAD, '').trimEnd();
/** the run's own look: text that did not come through ready */
function checkText(text: string, was = '') {
  if (linkPictures(nl(text), was) !== nl(text)) {
    throw new Error('web picture not in plan. stopped.');
  }
}

async function needFolder() {
  await loadNotes(true);
  if (!S.notes) {
    throw new Error('notes not read. 4 tries again.');
  }
  if (!S.notes.dir) {
    throw new Error('no notes folder. 4 picks one.');
  }
}

const low = (s: string) => s.normalize('NFC').toLowerCase();
/** the notes outside the trash, with those the plan's steps before make */
const all = (before: Before = []) => [
  ...paths().filter((p) => !inTrash(p)),
  ...before.flatMap((b) =>
    b.command === 'create-note' ? [inDir(String(b.inputs.folder ?? ''), String(b.inputs.title))] : [],
  ),
];

/** the note a name reaches, as the user says it: its title, or the end of its path, any case. A path with its .md
 * (ready's) is that note alone */
function noteNamed(name: string, before?: Before): string {
  const list = all(before);
  if (list.includes(name)) {
    return name;
  }
  const t = name.trim().replace(/^\[\[|\]\]$/g, ''),
    end = `/${low(t).replace(/^\/+|\.md$/g, '')}.md`,
    hits = list.filter((p) => `/${low(p)}`.endsWith(end)).sort(byName);
  if (hits.length !== 1) {
    throw new Error(hits.length ? `notes named “${t}”: ${hits.join(', ')}. say which.` : `no note “${t}”.`);
  }
  return hits[0];
}

function needOpen(path: string) {
  const lock = noteLock(path);
  if (lock) {
    throw new Error(`${titleOf(path)}: ${NOTE_SAYS[lock]}`);
  }
}

/** said, with Z where it takes this back: on the notes */
const say = (said: string) => toast(S.screen === 'notes' ? [`${said} `, 'Z', ' undo'] : said);

/** Z for a step that left the note at path with text now: back does it, unless the note changed since */
const undoable = (path: string, now: string, back: () => unknown) =>
  M.undo.push({
    note: async () => {
      await settled();
      if (!paths().includes(path) || noteLock(path) || textOf(path) !== now) {
        return toast('undo fail: note changed since.');
      }
      try {
        await back();
      } catch (e) {
        return toast(`undo fail: ${noteErr(e)}`);
      }
      toast('undone.');
    },
  });

// ---------- New Note ----------

type Create = { title: string; text: string; folder?: string };

/** where a new note goes; a name that can't be one, or is taken, throws */
function newPath(v: Create, before?: Before) {
  const title = v.title.trim().replace(/\.md$/i, ''),
    asked = (v.folder ?? '').trim().replace(/^\/+|\/+$/g, ''),
    folder = asked && S.notes ? [...folders(S.notes)].find((d) => low(d) === low(asked)) : '',
    err = titleError(title);
  if (err) {
    throw new Error(err);
  }
  if (folder === undefined) {
    throw new Error(`no folder “${asked}”.`);
  }
  const path = inDir(folder, title);
  if (all(before).some((p) => low(p) === low(path))) {
    throw new Error(`name taken: ${title}.`);
  }
  return { title, folder: folder || undefined, path };
}

export async function readyCreate(v: Create, before: Before) {
  await needFolder();
  const { title, folder } = newPath(v, before);
  return { title, folder, text: linkPictures(bare(v.text)) };
}

export async function createNote(v: Create) {
  await needFolder();
  checkText(v.text);
  let d: NotesDiff;
  try {
    d = await N.create(newPath(v).path, `${nl(v.text)}\n`);
  } catch (e) {
    throw new Error(noteErr(e));
  }
  const { path } = d.files[0]; // another name when one just took this
  change(() => {
    applyDiff(d, false);
    undoable(path, textOf(path), async () => {
      const gone = await N.trash(path);
      change(() => {
        applyDiff(gone, false);
        if (S.notes?.open === path) {
          openNote(null);
        }
      });
    });
    say(`note made: ${titleOf(path)}.`);
  });
}

// ---------- Add to Note ----------

type Add = { note: string; text: string };

export async function readyAdd(v: Add, before: Before) {
  await needFolder();
  const note = noteNamed(v.note, before);
  needOpen(note);
  return { note, text: linkPictures(bare(v.text)) };
}

export async function addToEnd(v: Add) {
  await needFolder();
  checkText(v.text);
  await settled();
  const path = noteNamed(v.note);
  needOpen(path);
  const was = textOf(path),
    now = `${was}${was && !was.endsWith('\n') ? '\n' : ''}${opensOn(was) ? '\n' : ''}${nl(v.text)}\n`;
  if (staysOpen(was)) {
    checkText(now, was); // the two may be a picture only together
  }
  change(() => putText(path, now));
  if (S.notes?.open !== path) {
    await settled();
    if (!nm.waiting.has(path) && textOf(path) !== now) {
      throw new Error(`not in ${titleOf(path)}.`); // the save said where the text went
    }
  }
  undoable(path, now, () => change(() => putText(path, was)));
  change(() => say(`added to ${titleOf(path)}.${nm.waiting.has(path) ? ' not saved yet. trying again.' : ''}`));
}

// ---------- Change Note ----------

type Change = { target: string; text: string };

/** the open note's path and text, when they are still what the model saw */
function unchanged(target: string) {
  const seen = noteSeen(target),
    why = noteShut();
  if (S.notes?.open !== seen.path) {
    throw new Error('note not open.');
  }
  if (why) {
    throw new Error(why);
  }
  if (nm.text !== seen.text) {
    throw new Error('note changed since. ask again.');
  }
  return seen;
}

export function readyChange(v: Change, before: Before) {
  const { path, text: was } = unchanged(v.target);
  if (
    before.some((b) => b.command === 'change-note' || (b.command === 'add-to-note' && String(b.inputs.note) === path))
  ) {
    throw new Error('an earlier step changes that note. one change a plan.');
  }
  // the empty lines and line end the note had around its text stay: a model drops them unasked
  const head = HEAD.exec(was)?.[0] ?? '',
    tail = was.trim() ? was.slice(was.trimEnd().length) : '';
  return { text: linkPictures(head + bare(v.text) + tail, was) };
}

export function changeNote(v: Change) {
  const { path, text: was } = unchanged(v.target),
    now = nl(v.text);
  checkText(now, was);
  if (now === was) {
    return toast('no change.');
  }
  putText(path, now);
  undoable(path, now, () => change(() => putText(path, was)));
  say('note changed.');
}
