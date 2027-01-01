// The notes screen: the folder main reads and watches (desktop/notes.ts through window.notes, or
// the demo's in memory), the note open, its saves, and what another app changes in the folder.
//
// Only the open note holds text not saved yet. Its editor descends from `base`, the folder's text when it opened or
// last saved: a save sends both, and main keeps another app's text beside it when the folder's is neither. A note
// removed by another app is never written back unless typed in again, and text not saved is never dropped.

import { isolateHistory } from '@codemirror/commands';
import type { NoteFail, Notes, NotesDiff, NotesFolder } from '../api.ts';
import { DemoNotes } from '../demo.ts';
import { diff, type Ed } from '../editor.ts';
import { errText } from '../errors.ts';
import {
  byName,
  byTitle,
  type DudeKind,
  dirOf,
  inTrash,
  type Link,
  linksIn,
  low,
  notesLinking,
  resolve,
  titleOf,
} from '../notelinks.ts';
import { leaveMail } from './calendar.ts';
import { change, LS, M, type NotesState, S, toast } from './core.ts';
import { closeSugg } from './people.ts';

/** the folder's calls: main's, or the demo's in memory (notesFor: the desktop's demo too, never the user's folder) */
export let N: Notes = window.notes ?? DemoNotes;
/** a notes key in dude's store: the desktop's demo keeps its own, so its ~/Notes (shown with the same name as the
 * user's) never takes, clears or changes what the user's folder keeps there */
const key = (k: string) => (window.notes && N === DemoNotes ? `demo:${k}` : k);

/** what the notes screen keeps beside the store: the open note's text and base, its editor, and the saves */
export const nm = {
  /** the open note's text in the editor (the store gets it at each save) */
  text: '',
  /** the folder's text the open note's editor descends from; null: made, or made again */
  base: null as string | null,
  /** the open note's editor (notes.tsx) */
  ed: undefined as Ed | undefined,
  /** where the caret was in each note, for Enter */
  carets: new Map<string, number>(),
  timer: undefined as ReturnType<typeof setTimeout> | undefined,
  /** saves to send, oldest first: each note's latest text, and the folder's text it was written from */
  waiting: new Map<string, { text: string; base: string | null }>(),
  /** the save on its way (one at a time); moved: its note renamed or moved by another app since, its text with it
   * (the save fails) */
  flying: null as { path: string; text: string; base: string | null; moved?: true } | null,
  /** a save failed (a full disk, a folder not plugged in): the saves wait, and go again at this timer */
  retry: undefined as ReturnType<typeof setTimeout> | undefined,
  /** one more at each folder switch: a save sent before one is answered for nothing */
  epoch: 0,
  /** the open note removed by another app: its text then, matched for a few seconds against a note showing up
   * elsewhere (a rename or move) */
  goneText: null as string | null,
  goneTimer: undefined as ReturnType<typeof setTimeout> | undefined,
  /** each note's links, kept while its text is the same */
  links: new Map<string, { text: string; links: Link[] }>(),
  /** the notes followed, for Alt ← and Alt → */
  back: [] as string[],
  fwd: [] as string[],
  /** the folder as read (loadNotes) */
  ready: null as Promise<void> | null,
};

const SAVE_MS = 600;
/** how long the saves wait after one failed */
const RETRY_MS = 2000;
/** a save on its way this long is said (`saving.`): a quick one never flickers the header */
const SLOW_MS = 300;
/** how long after a note goes elsewhere one with its text counts as it, renamed or moved */
const MOVE_MS = 3000;

/** the folder's words (main's failures, and why a note is read only), said */
export const NOTE_SAYS: Record<NoteFail | 'ENOSPC' | 'EACCES' | 'EPERM' | 'EROFS' | 'ENAMETOOLONG', string> = {
  BAD_PATH: 'bad name.',
  GONE: 'gone elsewhere.',
  TAKEN: 'name taken.',
  TOO_BIG: 'too big. open in another app.',
  NO_FOLDER: 'folder not here.',
  NOT_UTF8: 'not utf-8. read only.',
  READ_ONLY: 'read only.',
  // the disk's, by code (main sends the code alone)
  ENOSPC: 'disk full.',
  EACCES: 'no access.',
  EPERM: 'no access.',
  EROFS: 'disk read only.',
  ENAMETOOLONG: 'name too long.',
};
/** a failure's code from the folder: main's (BAD_PATH…), or the disk's (ENOSPC) */
const noteCode = (e: unknown) => errText(e).replace(/^Error invoking remote method 'notes': (Error: )?/, '');
/** a failure's word from the folder, said */
export const noteErr = (e: unknown) => NOTE_SAYS[noteCode(e) as keyof typeof NOTE_SAYS] ?? noteCode(e);
/** the failures a save never gets past, however often tried */
const FINAL: string[] = [
  'READ_ONLY',
  'NOT_UTF8',
  'TOO_BIG',
  'BAD_PATH',
  'ENAMETOOLONG',
] satisfies (keyof typeof NOTE_SAYS)[];

/** the notes in the open folder, by path (none: no folder yet) */
export const paths = () => Object.keys(S.notes?.files ?? {});

/** a note's links, read once per text */
function linksOf(path: string, text: string): Link[] {
  let c = nm.links.get(path);
  if (c?.text !== text) {
    c = { text, links: linksIn(text) };
    nm.links.set(path, c);
  }
  return c.links;
}

/** the notes that link to path, by path: only a link whose name ends as its title can, so only those are resolved */
export function linkedFrom(path: string): string[] {
  const n = S.notes;
  if (!n) {
    return [];
  }
  const all = Object.keys(n.files),
    name = low(titleOf(path));
  return all
    .filter((p) => {
      const t = n.files[p];
      return (
        p !== path &&
        !inTrash(p) &&
        t != null &&
        linksOf(p, t).some(
          (l) =>
            low(l.target ?? '')
              .split('/')
              .at(-1) === name && resolve(l, p, all) === path,
        )
      );
    })
    .sort(byTitle);
}

/** the notes outside the trash that link to a mail, event, todo or person by one of ids (an empty one skipped), by
 * title (none: no notes) */
// ponytail: every note scanned per open mail; a Map index by key if thousands of notes lag
export function linkingTo(kind: DudeKind, ids: (string | undefined)[]): string[] {
  const f = S.notes?.files,
    some = ids.filter((i): i is string => !!i);
  return f && some.length ? notesLinking(f, { kind, ids: some }, linksOf) : [];
}

/** a row of the list: a folder (it folds) or a note, and how deep it sits */
type NoteRow = { dir: true; path: string; name: string; depth: number } | { dir: false; path: string; depth: number };

const nameOf = (p: string) => p.slice(p.lastIndexOf('/') + 1);
const add = (m: Map<string, string[]>, k: string, v: string) => {
  const l = m.get(k);
  if (l) {
    l.push(v);
  } else {
    m.set(k, [v]);
  }
};

/** the folders with their parents, the trash not one; a folder that holds pictures and no note is left out */
export function folders(n: NotesState): Set<string> {
  const dirs = new Set<string>(),
    pics = new Set<string>(),
    up = (p: string, to: Set<string>) => {
      for (let i = p.indexOf('/'); i > 0; i = p.indexOf('/', i + 1)) {
        to.add(p.slice(0, i));
      }
    };
  for (const p of Object.keys(n.files)) {
    if (!inTrash(p)) {
      up(p, dirs); // main may not have said it yet (made with a note in it)
    }
  }
  for (const p of Object.keys(n.images)) {
    up(p, pics);
  }
  for (const d of n.dirs) {
    if (!pics.has(d)) {
      up(`${d}/`, dirs);
    }
  }
  return dirs;
}

/** the list as shown: in each folder its folders, then its notes, by name; a folded one's hidden; the trash last */
export function noteRows(): NoteRow[] {
  const n = S.notes;
  if (!n) {
    return [];
  }
  const kids = new Map<string, string[]>(),
    notes = new Map<string, string[]>(),
    trash: string[] = [];
  for (const p of Object.keys(n.files)) {
    if (inTrash(p)) {
      trash.push(p);
      continue;
    }
    add(notes, dirOf(p), p);
  }
  for (const d of folders(n)) {
    add(kids, dirOf(d), d);
  }
  const out: NoteRow[] = [],
    folded = new Set(n.folded);
  const walk = (dir: string, depth: number) => {
    for (const d of (kids.get(dir) ?? []).sort((a, b) => byName(nameOf(a), nameOf(b)))) {
      out.push({ dir: true, path: d, name: nameOf(d), depth });
      if (!folded.has(d)) {
        walk(d, depth + 1);
      }
    }
    for (const p of (notes.get(dir) ?? []).sort(byTitle)) {
      out.push({ dir: false, path: p, depth });
    }
  };
  walk('', 0);
  if (trash.length) {
    out.push({ dir: true, path: '.trash', name: 'trash', depth: 0 });
    if (!folded.has('.trash')) {
      for (const p of trash.sort(byTitle)) {
        out.push({ dir: false, path: p, depth: 1 });
      }
    }
  }
  return out;
}

/** a folder folded, or unfolded (kept for the next start) */
export function foldDir(dir: string, on = !S.notes?.folded.includes(dir)) {
  const n = S.notes;
  if (!n || n.folded.includes(dir) === on) {
    return;
  }
  n.folded = on ? [...n.folded, dir] : n.folded.filter((d) => d !== dir);
  LS.cache(key('notes:folded'), n.folded);
}

function fresh(f: NotesFolder): NotesState {
  return {
    dir: f.dir,
    files: Object.fromEntries(f.files.map((x) => [x.path, x.text])),
    locked: Object.fromEntries(f.files.flatMap((x) => (x.lock ? [[x.path, x.lock]] : []))),
    dirs: f.dirs,
    images: f.images,
    open: null,
    edit: false,
    dirty: false,
    gone: false,
    saving: false,
    failed: null,
    find: null,
    ask: null,
    pick: -1,
    folded: LS.get(key('notes:folded'), ['.trash']),
  };
}

/** a folder from main taken in: the note open last opens. quiet (the read at start): a failure only logged, unless the
 * notes are on screen */
async function take(f: Promise<NotesFolder | null>, quiet = false) {
  let got: NotesFolder | null;
  try {
    got = await f;
  } catch (e) {
    if (quiet && S.screen !== 'notes') {
      console.info('notes read at start failed', e); // said at the next 4, which reads again
    } else {
      toast(`notes fail: ${noteErr(e)}`);
    }
    return;
  }
  if (!got) {
    return; // the dialog closed with none
  }
  change(() => {
    const n = fresh(got),
      last = LS.get<string | null>(key('notes:last'), null);
    S.notes = n;
    M.undo = M.undo.filter((u) => !('note' in u)); // a rename's or a trash's Z holds the folder before's paths
    nm.links.clear();
    nm.carets.clear();
    openNote(last && last in n.files ? last : null);
  });
  if (got.dir !== null) {
    await keepHeld(got.dir);
  }
}

// ponytail: delete after 0.5.17 has started once: `dir?` (make it required) and `?? dir` below, for text held by dev
// builds of the notes before Held kept its folder
/** a note's text the folder refused, (kept) too, and the folder it is for (none: held before dude kept it) */
type Held = { path: string; text: string; dir?: string | null };

/** the text held, as it is now (a hold may come while one is kept) */
const heldNow = () => LS.get<Held[]>(key('notes:unsaved'), []);
const storeHeld = (l: Held[]) => {
  try {
    l.length ? LS.set(key('notes:unsaved'), l) : LS.del(key('notes:unsaved'));
  } catch {} // a full store: nothing more can hold it
};

/** text the folder refused, (kept) too: held in dude till its folder opens again (keepHeld) */
const hold = (path: string, text: string) => storeHeld([...heldNow(), { path, text, dir: S.notes?.dir }]);

/** text the folder at dir refused (held in dude): kept now as `Title (kept).md`. Text held for another folder (one
 * unplugged when another was picked) waits for that one */
async function keepHeld(dir: string) {
  const here = (h: Held) => (h.dir ?? dir) === dir;
  let said = false;
  for (const h of heldNow().filter(here)) {
    let d: NotesDiff;
    try {
      d = await N.create(kept(h.path), h.text);
    } catch (e) {
      // held still (the next start tries again); the text held after it is kept now
      if (!said) {
        said = true;
        toast(`keep fail: ${noteErr(e)}`, 7000);
      }
      continue;
    }
    const l = heldNow(),
      i = l.findIndex((x) => x.path === h.path && x.text === h.text && x.dir === h.dir);
    if (i >= 0) {
      l.splice(i, 1);
      storeHeld(l);
    }
    change(() => {
      applyDiff(d, false);
      toast(`text not saved last time kept in ${titleOf(d.files[0].path)}.`, 7000);
    });
  }
  const away = heldNow().find((h) => !here(h));
  if (away) {
    toast(`text not saved last time waits for ${away.dir}.`, 7000);
  }
}

/** 4: the notes, at the note open last. 4 on "pick a folder" reads again (the folder kept may be mounted now) */
export function goNotes() {
  if (S.screen !== 'notes') {
    leaveMail();
    S.screen = 'notes';
  }
  void loadNotes();
}

/** the folder read: 2 s after sign-in (start.ts, quiet), else at the first 4 or Add to Note. A read that failed or
 * found no folder (one not mounted yet) goes again at the next ask */
export function loadNotes(quiet = false) {
  if (!S.notes?.dir) {
    nm.ready ??= take(N.open(), quiet).then(() => {
      if (!S.notes?.dir) {
        nm.ready = null;
      }
    });
  }
  return nm.ready;
}

/** the note at path's text as dude has it: in its box, waiting for its save (one failed goes again), or the folder's */
export const textOf = (path: string) =>
  S.notes?.open === path ? nm.text : (nm.waiting.get(path)?.text ?? S.notes?.files[path] ?? '');

/** text put in the note at path in place of textOf(path) as it is now, one step for undo. The open note takes it through
 * its editor; another through the saves, after its own held one, so a note has one writer. Inside change() */
export function putText(path: string, text: string) {
  const was = textOf(path),
    v = nm.ed?.view;
  if (S.notes?.open !== path) {
    const held = nm.waiting.get(path);
    nm.waiting.set(path, { text, base: held ? held.base : was });
    pump();
  } else if (v) {
    // filter: none of a table's rules for what is typed (tables.ts guard). This is the whole text as it must be
    const changes = diff(was, text);
    v.dispatch({ changes, annotations: isolateHistory.of('full'), userEvent: 'input', filter: false });
  } else {
    edited(text);
  }
}

/** why the note at path takes no text: too big, or read only */
export const noteLock = (path: string) => (S.notes?.files[path] === null ? 'TOO_BIG' : S.notes?.locked[path]);

/** Add to Note: line put at the end of the note at path (made when not there), the screen left as it is */
export async function appendToNote(path: string, line: string) {
  await settled();
  const n = S.notes;
  if (!n) {
    return;
  }
  const lock = noteLock(path),
    text = textOf(path),
    tail = (text && !text.endsWith('\n') ? '\n' : '') + line;
  if (lock) {
    return toast(`note fail: ${NOTE_SAYS[lock]}`);
  }
  if (n.open === path) {
    return change(() => {
      putText(path, text + tail);
      toast(`added to ${titleOf(path)}.`);
    });
  }
  if (path in n.files) {
    change(() => putText(path, text + tail));
    await settled();
    // landed (pump said any other copy), or held with the note's text till the retry; else kept beside (said)
    if (nm.waiting.has(path)) {
      toast(`added to ${titleOf(path)}. not saved yet. trying again.`, 7000);
    } else if (S.notes?.files[path]?.endsWith(tail)) {
      toast(`added to ${titleOf(path)}.`);
    }
    return;
  }
  let d: NotesDiff;
  try {
    d = await N.create(path, line);
  } catch (e) {
    return toast(`note fail: ${noteErr(e)}`);
  }
  change(() => {
    applyDiff(d, false);
    toast(`added to ${titleOf(d.files[0].path)}.`); // the free name main gave it
  });
}

/** another folder: the open note's text not saved goes first, synchronously, so none lands in the new one. The
 * folder has that text now: a save from it next (the dialog closed with none) starts from it */
function switchTo(call: () => Promise<NotesFolder | null>) {
  leaveFolder();
  void take(call());
}

/** the folder left: its text not saved saved now, and no answer from it heard after */
function leaveFolder() {
  const n = S.notes;
  for (const [path, text] of saveAllNow()) {
    if (n) {
      n.files[path] = text;
    }
    if (n?.open === path) {
      nm.base = text;
    }
  }
  nm.waiting.clear();
  nm.epoch++; // a save answered from now on was saved again here: its answer is old
  if (n) {
    n.dirty = false;
    ungone(n);
    n.failed = null;
  }
}

/** the demo started or left (the desktop's): the notes are the demo's in memory, or main's again. The folder before is
 * left as a switch leaves it, and the next 4 reads the other */
export function notesFor(demo: boolean) {
  const to = demo ? DemoNotes : (window.notes ?? DemoNotes);
  if (to !== N) {
    leaveFolder();
    N = to;
    S.notes = undefined;
    nm.ready = null;
  }
}
/** ~/Notes, made if missing (the first 4's offer) */
export const useHomeNotes = () =>
  switchTo(async () => {
    const f = await N.useHome();
    if (f.dir === null) {
      toast('notes folder not here now. mounted? or pick folder.'); // the folder picked is kept, never dropped for ~/Notes
    }
    return f;
  });
/** a folder from main's dialog */
export const pickNotes = () => switchTo(() => N.pick());

/** the note at path opens for reading (null: none), at a place in its text if given; the one open before saves first */
export function openNote(path: string | null, at?: number) {
  const n = S.notes;
  if (!n || (path !== null && !(path in n.files))) {
    return;
  }
  n.ask = null; // any note opened lets go the title asked (half a name is not worth keeping)
  if (n.open !== path) {
    notesAtLeave();
    n.open = path;
    nm.base = path ? n.files[path] : null;
    // its text on its way to the folder, or held after a failed save, shows: typing goes on from it
    const going = path
      ? (nm.waiting.get(path)?.text ?? (nm.flying?.path === path ? nm.flying.text : undefined))
      : undefined;
    nm.text = going ?? nm.base ?? '';
    n.dirty = going !== undefined && going !== nm.base;
    n.saving = false; // the note left's save, if slow, is no news here
    nm.ed?.reset(nm.text);
    LS.cache(key('notes:last'), path);
  }
  if (path && at !== undefined) {
    nm.carets.set(path, at);
    nm.ed?.view.dispatch({ selection: { anchor: Math.min(at, nm.text.length) }, scrollIntoView: true });
  }
  n.edit = false;
  n.pick = -1;
}

/** Enter: edit, the caret where it last was (at the end in a note not edited yet); the link Tab picked let go. A note
 * too big, read only or in the trash only reads */
export function startEdit() {
  const n = S.notes;
  if (!n?.open || n.files[n.open] === null || n.locked[n.open] || inTrash(n.open)) {
    return;
  }
  n.edit = true;
  n.pick = -1;
}

/** Esc: reading again, saved at once */
export function stopEdit() {
  const n = S.notes;
  if (!n?.edit) {
    return;
  }
  if (n.open && nm.ed) {
    nm.carets.set(n.open, nm.ed.caret());
  }
  n.edit = false;
  if (S.sugg?.el === nm.ed?.view.contentDOM) {
    closeSugg();
  }
  saveNote();
}

/** every save answered: a move or a trash goes after them */
export function settled(): Promise<void> {
  saveNote();
  return new Promise((ok) => {
    // saves held after a failure don't hold a move up: a note moved from under one is kept beside it (pump)
    const look = () => (nm.flying || (nm.waiting.size && !nm.retry) ? setTimeout(look, 20) : ok());
    look();
  });
}

/** the open note typed in (its editor's own edits only) */
export function edited(text: string) {
  const n = S.notes;
  if (!n?.open) {
    return;
  }
  nm.text = text;
  n.dirty = true;
  if (n.gone) {
    // typed in after another app removed it: the user wants it, so it comes back
    ungone(n);
    nm.base = null;
  }
  clearTimeout(nm.timer);
  nm.timer = setTimeout(() => change(saveNote), SAVE_MS);
}

/** where a removed note's text not saved is kept */
const kept = (path: string) => `${path.slice(0, -3)} (kept).md`;
/** the open note's text, to save next (from the text the save before leaves, if one waits) */
const saveWaiting = (path: string) =>
  nm.waiting.set(path, { text: nm.text, base: nm.waiting.get(path)?.base ?? nm.base });

/** the open note's text saved, if it has any not saved */
function saveNote() {
  const n = S.notes;
  clearTimeout(nm.timer);
  if (!n?.open || !n.dirty || n.gone) {
    return;
  }
  saveWaiting(n.open);
  pump();
}

/** a save of the note at path answered: another app's text, kept beside it, said */
export function toastOther(d: NotesDiff, path: string) {
  if (d.files.some((f) => f.path !== path)) {
    toast(`${titleOf(path)} changed elsewhere too. other copy kept.`, 6000);
  }
}

/** the next save sent, once the last is answered: each from the text the last one left in the folder */
function pump() {
  const next = !nm.flying && !nm.retry && nm.waiting.entries().next().value;
  if (!next) {
    return;
  }
  const [path, { text, base }] = next;
  nm.waiting.delete(path);
  const flight: NonNullable<typeof nm.flying> = { path, text, base };
  nm.flying = flight;
  const landed = (d: NotesDiff) => {
    const n = S.notes;
    const w = nm.waiting.get(path);
    if (w) {
      w.base = text;
    }
    if (n?.open === path) {
      nm.base = text;
      n.dirty = nm.text !== text;
    }
    applyDiff(d, false);
    toastOther(d, path);
    if (n && (path === n.open || !n.dirty)) {
      n.failed = null; // another note's landing leaves the open note's own not saved. (too big)
    }
  };
  const failed = (e: unknown) => {
    const n = S.notes,
      code = noteCode(e),
      open = n?.open === path && !n.gone;
    if (n && code === 'TOO_BIG' && open) {
      // it saves once cut down: the next typing tries again, and leaving or the quit keeps it beside
      nm.waiting.delete(path);
      if (!n.failed) {
        toast(`save fail: ${noteErr(e)}`, 7000);
      }
      n.failed = noteErr(e);
    } else if (n && FINAL.includes(code)) {
      // never saves here (read only, a bad name): its text kept beside at once; the open note shows the folder's again
      const w = nm.waiting.get(path);
      nm.waiting.delete(path);
      if (code === 'READ_ONLY' || code === 'NOT_UTF8') {
        n.locked[path] = code;
      }
      keepBeside(path, open ? nm.text : (w?.text ?? text), noteErr(e).replace(/\.$/, ''));
      if (open) {
        n.dirty = false;
        stopEdit();
        nm.base = n.files[path] ?? nm.base;
        nm.text = nm.base ?? '';
        nm.ed?.setText(nm.text);
      }
    } else if (code !== 'GONE') {
      // held, never dropped: the saves go again in a moment (a newer text of it waiting already has this one's base;
      // one moved by another app since went with its note, waiting at the new name)
      if (!flight.moved && !nm.waiting.has(path)) {
        nm.waiting.set(path, { text, base });
      }
      if (n && !n.failed) {
        toast(`save fail: ${noteErr(e).replace(/\.$/, '')}. trying again.`, 7000);
      }
      if (n) {
        n.failed = noteErr(e);
      }
      nm.retry = setTimeout(
        () =>
          change(() => {
            nm.retry = undefined;
            pump();
          }),
        RETRY_MS,
      );
    } else if (n?.open === path) {
      nm.waiting.delete(path);
      goneOpen(n, path, nm.base);
    } else if (!flight.moved) {
      // a note left, removed by another app before its last save: that text kept beside where it was (one moved: its
      // text went with it)
      const w = nm.waiting.get(path);
      nm.waiting.delete(path);
      keepBeside(path, w?.text ?? text);
    }
  };
  const epoch = nm.epoch,
    slow = setTimeout(
      () =>
        change(() => {
          if (S.notes && nm.flying?.path === S.notes.open) {
            S.notes.saving = true;
          }
        }),
      SLOW_MS,
    );
  const answered = () => {
    nm.flying = null;
    clearTimeout(slow);
    if (S.notes) {
      S.notes.saving = false;
    }
  };
  void N.write(path, text, base).then(
    (d) =>
      change(() => {
        answered();
        if (epoch === nm.epoch) {
          landed(d);
        }
        pump();
      }),
    (e) =>
      change(() => {
        answered();
        if (epoch === nm.epoch) {
          failed(e);
        }
        pump();
      }),
  );
}

/** the open note removed by another app: it stays on screen, gone; a note with its text showing up in a few seconds
 * is it moved, and it follows. Text not saved by then goes into `Title (kept).md` */
function goneOpen(n: NotesState, open: string, was: string | null) {
  n.gone = true;
  clearTimeout(nm.timer);
  nm.goneText = was;
  nm.waiting.delete(open); // its save would fail: typing brings it back
  clearTimeout(nm.goneTimer);
  nm.goneTimer = setTimeout(() => change(keepGone), MOVE_MS);
}

/** the open note not gone (any more): no note showing up elsewhere is it */
function ungone(n: NotesState) {
  n.gone = false;
  nm.goneText = null;
  clearTimeout(nm.goneTimer);
}

/** the gone note's text not saved, kept as `Title (kept).md` beside where it was */
function keepGone() {
  const n = S.notes;
  nm.goneText = null;
  if (!n?.open || !n.gone || !n.dirty) {
    return;
  }
  n.dirty = false;
  keepBeside(n.open, nm.text);
}

/** a note's text the folder won't take at path, kept beside it as `Title (kept).md`; refused that too, held in dude.
 * why: its save's failure, said with where the text went */
function keepBeside(path: string, text: string, why?: string) {
  void N.create(kept(path), text).then(
    (d) =>
      change(() => {
        applyDiff(d, false);
        if (why) {
          toast(`save fail: ${why}. text kept beside.`, 7000);
        }
      }),
    (e) =>
      change(() => {
        hold(path, text);
        toast(
          `${why ? `save fail: ${why}` : `keep fail: ${noteErr(e).replace(/\.$/, '')}`}. held till next start.`,
          7000,
        );
      }),
  );
}

/** the open note left (another opens, or the folder changes): its text saved now */
function notesAtLeave() {
  const n = S.notes;
  if (!n?.open) {
    return;
  }
  if (nm.ed && n.edit) {
    nm.carets.set(n.open, nm.ed.caret()); // only read: Enter there next still goes to the end
  }
  if (n.gone) {
    keepGone();
    ungone(n);
  } else {
    saveNote();
  }
  n.dirty = false; // its save carries its text from here
}

/** what changed in the folder: a save's or another app's (outside). Another app's change to the open note shows when
 * it holds nothing not saved; else a save at once keeps both (main puts theirs beside it) */
export function applyDiff(d: NotesDiff, outside: boolean) {
  const n = S.notes;
  if (!n) {
    return;
  }
  const was = n.open !== null ? n.files[n.open] : undefined;
  for (const p of d.gone) {
    delete n.files[p];
    delete n.locked[p];
  }
  for (const f of d.files) {
    n.files[f.path] = f.text;
    if (f.lock) {
      n.locked[f.path] = f.lock;
    } else {
      delete n.locked[f.path];
    }
  }
  if (d.dirs) {
    n.dirs = d.dirs;
  }
  if (d.images) {
    n.images = d.images;
  }
  if (n.open && n.locked[n.open]) {
    n.edit = false; // made read only while typed in: its text not saved (a save at once, below) goes beside
  }
  if (!outside || !n.open) {
    return;
  }
  const open = n.open,
    busy = n.dirty || nm.flying?.path === open || nm.waiting.has(open);
  if (n.gone && d.files.some((f) => f.path === open)) {
    ungone(n); // back at its own path (its folder not readable a moment): itself again, its text not saved kept on it below
  }
  // gone from here, its text there: renamed or moved, and the open note follows (its text not saved goes there). Never
  // into the trash: a note trashed elsewhere is gone, as main writes nothing there
  const lost = d.gone.includes(open) ? (was ?? null) : n.gone ? nm.goneText : undefined;
  if (lost !== undefined) {
    const to = d.files.find((f) => f.text === lost && f.text !== null && f.path !== open && !inTrash(f.path))?.path;
    if (to) {
      follow(n, open, to);
    } else if (d.gone.includes(open)) {
      goneOpen(n, open, lost);
    }
    return;
  }
  const mine = d.files.find((f) => f.path === open);
  if (!mine || mine.text === nm.text) {
    if (mine) {
      nm.base = mine.text;
    }
    return;
  }
  if (busy) {
    saveNote(); // both changed: dude's stays, theirs goes beside it
  } else if (mine.text !== null) {
    nm.base = mine.text;
    nm.text = mine.text;
    nm.ed?.setText(mine.text);
    n.pick = -1; // the link Tab picked may be another one in their text
  }
}

/** the open note renamed or moved (here or elsewhere): it follows, caret and all */
export function follow(n: NotesState, from: string, to: string) {
  n.open = to;
  if (nm.flying?.path === from) {
    nm.flying.moved = true;
  }
  nm.back = nm.back.map((p) => (p === from ? to : p));
  nm.fwd = nm.fwd.map((p) => (p === from ? to : p));
  const w = nm.waiting.get(from);
  if (w) {
    nm.waiting.delete(from);
    nm.waiting.set(to, w);
  }
  ungone(n);
  const c = nm.carets.get(from);
  if (c !== undefined) {
    nm.carets.set(to, c);
  }
  LS.cache(key('notes:last'), to);
  if (n.dirty) {
    saveNote();
  }
}

/** every text not saved goes now, synchronously, at the quit (pagehide) and as a folder is left; a save on its way
 * reaches main first (in order). Text the folder refuses goes beside its note as (kept); refused that too, it's held in
 * dude till the next start. The notes saved, with their text */
export function saveAllNow(): Map<string, string> {
  const n = S.notes,
    saved = new Map<string, string>();
  clearTimeout(nm.timer);
  clearTimeout(nm.retry);
  nm.retry = undefined;
  const keep = (path: string, text: string) => {
    if (N.saveNow(kept(path), text, null) !== 'ok') {
      hold(path, text);
    }
  };
  const save = (path: string, text: string, base: string | null) => {
    if (N.saveNow(path, text, base) === 'ok') {
      saved.set(path, text);
    } else {
      keep(path, text);
    }
  };
  if (n?.open && n.dirty) {
    if (n.gone) {
      keep(n.open, nm.text);
    } else {
      saveWaiting(n.open);
    }
  }
  // the save on its way may land or fail, its answer too late (a quit) or dropped (a switch): saved again first, so the
  // folder holds its text either way and a newer text of the note goes on from it. One to a note another app renamed
  // since: its text went with the note, saved at the new name below
  const f = nm.flying;
  if (f && !f.moved) {
    if (nm.waiting.has(f.path)) {
      N.saveNow(f.path, f.text, f.base); // the newer text below is kept beside if this fails
    } else {
      save(f.path, f.text, f.base);
    }
  }
  for (const [path, w] of nm.waiting) {
    save(path, w.text, f?.path === path ? f.text : w.base);
  }
  return saved;
}
// another app's changes, as main sees them (the demo's: the smoke's); heard only from the notes in use
for (const x of new Set([N, DemoNotes])) {
  // no folder here yet, one in main now (sync opened it once mounted): read whole, so the screen and its links agree
  x.onChange((d) => x === N && (S.notes?.dir === null ? void loadNotes(true) : change(() => applyDiff(d, true))));
}
