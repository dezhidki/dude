// What the notes screen's keys and commands do (notes.ts holds the folder, the open note and its saves): stepping
// through the list and the links, following a link, the title asked in place, rename, move and trash (each put back
// by Z), the search, the [[ suggestions and ticking a box.

import type { EditorView } from '@codemirror/view';
import type { NotesDiff } from '../api.ts';
import { diff } from '../editor.ts';
import { boxes, tick } from '../livemarks.ts';
import {
  byTitle,
  dirOf,
  dudeLink,
  findNotes,
  type Hit,
  inTrash,
  type Link,
  linksIn,
  linkTo,
  relink,
  resolve,
  titleError,
  titleOf,
} from '../notelinks.ts';
import type { Row } from './commands/command.ts';
import { change, fold, M, S, toast } from './core.ts';
import { linkText, openDude } from './dudelinks.tsx';
import { openCmd } from './layer.tsx';
import {
  appendToNote,
  applyDiff,
  edited,
  foldDir,
  follow,
  goNotes,
  linkedFrom,
  loadNotes,
  N,
  nm,
  noteErr,
  noteRows,
  openNote,
  paths,
  settled,
  startEdit,
  stopEdit,
  toastOther,
} from './notes.ts';
import { closeSugg, loadContacts, matchPeople, niceName } from './people.ts';

/** a path in dir (the top: '') */
const inDir = (dir: string, name: string) => (dir ? `${dir}/${name}.md` : `${name}.md`);
/** where a new note goes from the open one: its folder (from the trash, the top) */
const here = () => {
  const p = S.notes?.open;
  return p && !inTrash(p) ? dirOf(p) : '';
};
const taken = (path: string) => paths().some((p) => p.toLowerCase() === path.toLowerCase());

// ---------- the list ----------

/** the notes in the list's order (a folded folder's left out) */
const listed = () => noteRows().flatMap((r) => (r.dir ? [] : [r.path]));

/** J / K: the next or previous note in the list */
export function stepNote(d: 1 | -1) {
  const l = listed(),
    i = S.notes?.open ? l.indexOf(S.notes.open) : -1,
    to = l[i < 0 ? (d > 0 ? 0 : l.length - 1) : i + d];
  if (to) {
    openNote(to);
  }
}

/** ← / →: the open note's folder folded, or unfolded */
export function foldHere(on: boolean) {
  const p = S.notes?.open;
  if (p?.includes('/')) {
    foldDir(inTrash(p) ? '.trash' : dirOf(p), on);
  }
}

/** ↓ / ↑: the note scrolled */
export const scrollNote = (d: 1 | -1) => document.querySelector('.nt-body')?.scrollBy({ top: d * 72 });

// ---------- links ----------

type Pick = { at: { from: number; to: number }; link?: Link } | { from: string };
/** what Tab steps through: the open note's links and checkboxes in order, then the notes linked from */
export function picks(): Pick[] {
  const p = S.notes?.open;
  if (!p) {
    return [];
  }
  const inText = [
    ...linksIn(nm.text).map((link) => ({ at: link, link })),
    ...(nm.ed ? boxes(nm.ed.view) : []).map((at) => ({ at })),
  ].sort((a, b) => a.at.from - b.at.from);
  return [...inText, ...linkedFrom(p).map((from) => ({ from }))];
}

/** Tab / Shift Tab: the next or previous link or checkbox picked; past the last (or the first) none, and false: the
 * browser's Tab goes on to the buttons (the list's notes) */
export function stepLink(d: 1 | -1): boolean {
  const n = S.notes,
    all = picks().length;
  if (!n || !all) {
    return false;
  }
  const i = n.pick < 0 ? (d > 0 ? 0 : all - 1) : n.pick + d;
  n.pick = i < all ? i : -1;
  return n.pick >= 0;
}

/** Enter on the link picked: followed; on a checkbox: ticked or unticked, and still picked */
export function followPick() {
  const x = picks()[S.notes?.pick ?? -1];
  if (x && 'from' in x) {
    goTo(x.from);
  } else if (x?.link) {
    followLink(x.link);
  } else if (x && nm.ed) {
    tick(nm.ed.view, x.at.to - 2);
  }
}

/** Alt Enter: the link at the caret followed */
export function followAtCaret() {
  const at = nm.ed?.caret() ?? -1;
  const l = linksIn(nm.text).find((x) => x.from <= at && at <= x.to);
  if (l) {
    followLink(l);
  }
}

/** what Obsidian keeps beside the notes and links to (pictures, sound, video, pdf, its canvas and bases): never a note */
const FILE = /\.(png|jpe?g|gif|bmp|svg|webp|avif|pdf|mp3|wav|m4a|ogg|flac|webm|mp4|ogv|mov|mkv|canvas|base)$/i;

/** a link followed: the note it reaches opens (Alt ← comes back); a web address opens in the browser; a dude link, its
 * mail, event, todo or person (dudelinks.tsx). A note not made yet is made in this note's folder, when the link's name
 * can be a title; a link to a file that's no note makes none */
export function followLink(l: Link) {
  const n = S.notes;
  if (!n?.open) {
    return;
  }
  if (l.dude) {
    stopEdit(); // saved now: the screen may change
    n.pick = -1; // back on the note (4), Enter edits again: never this link once more
    void openDude(l.dude, l.label);
    return;
  }
  if (l.url) {
    window.open(l.url, '_blank', 'noopener');
    return;
  }
  const name = l.target ?? '';
  if (FILE.test(name)) {
    return toast('not a note. open in another app.');
  }
  const to = resolve(l, n.open, paths());
  if (to) {
    return goTo(to);
  }
  const err = name.includes('/') ? 'no note there. only a name makes one.' : titleError(name);
  if (err) {
    return toast(err);
  }
  void makeNote(inDir(here(), name));
}

/** the note at to opens (at a place in its text, if given); the one open now is the way back */
export function goTo(to: string, at?: number) {
  const from = S.notes?.open;
  if (from && from !== to) {
    nm.back.push(from);
    nm.fwd = [];
  }
  openNote(to, at);
}

/** Alt ← / Alt →: back or on through the notes followed (one gone since is passed over) */
export function history(d: 1 | -1) {
  const n = S.notes,
    from = d < 0 ? nm.back : nm.fwd,
    to = d < 0 ? nm.fwd : nm.back;
  while (n && from.length) {
    const p = from.pop() as string;
    if (p in n.files) {
      if (n.open) {
        to.push(n.open);
      }
      return openNote(p);
    }
  }
}

// ---------- making, renaming, moving, trashing ----------

/** a new empty note at path (or the next free name), open and editing */
async function makeNote(path: string) {
  let d: NotesDiff;
  try {
    d = await N.create(path, '');
  } catch (e) {
    return toast(`note fail: ${noteErr(e)}`);
  }
  change(() => {
    applyDiff(d, false);
    goTo(d.files[0].path);
    startEdit();
  });
}

/** C / F2: the title asked in place (in this folder, or the open note's). Editing ends first (from the palette): the
 * keys after it read */
export function askTitle(kind: 'new' | 'rename') {
  const n = S.notes;
  if (!n?.dir || (kind === 'rename' && (!n.open || inTrash(n.open)))) {
    return;
  }
  stopEdit();
  n.ask = {
    kind,
    dir: kind === 'new' ? here() : dirOf(n.open as string),
    text: kind === 'new' ? '' : titleOf(n.open as string),
    err: '',
  };
}

/** Enter on the title asked: the note made, or renamed; a title files or links can't take is said under it */
export function takeTitle() {
  const n = S.notes,
    a = n?.ask;
  if (!n || !a) {
    return;
  }
  const t = a.text.trim(),
    path = inDir(a.dir, t),
    same = a.kind === 'rename' && path.toLowerCase() === n.open?.toLowerCase(); // another case of its own name
  a.err = titleError(t) ?? (!same && taken(path) ? 'name taken.' : '');
  if (a.err) {
    return;
  }
  n.ask = null;
  if (a.kind === 'new') {
    void makeNote(path);
  } else if (n.open && path !== n.open) {
    void relocate(n.open, path, 'renamed.');
  }
}

/** the links in other notes that reached from put right to reach to (was and now: the paths before and after); only
 * in notes given, if any. The notes changed, by path */
async function relinkAll(was: string[], from: string, to: string, only?: string[]): Promise<string[]> {
  const files = S.notes?.files ?? {},
    now = paths(),
    writes: Promise<[string, NotesDiff]>[] = [],
    changed: string[] = [];
  for (const p of only ?? now) {
    const t = files[p];
    if (p === to || inTrash(p) || t == null) {
      continue;
    }
    if (p === S.notes?.open) {
      // its text may not be saved yet: put right in the box, it saves as typing does (its box gone a moment, a title
      // asked over it: as typed, and the box shows it back)
      const fresh = relink(nm.text, p, was, now, from, to);
      if (fresh !== nm.text) {
        changed.push(p);
        const ed = nm.ed;
        ed ? ed.view.dispatch({ changes: diff(nm.text, fresh) }) : change(() => edited(fresh));
      }
      continue;
    }
    const fresh = relink(t, p, was, now, from, to);
    if (fresh !== t) {
      changed.push(p);
      writes.push(N.write(p, fresh, t).then((d) => [p, d]));
    }
  }
  const done = await Promise.allSettled(writes);
  change(() => {
    for (const r of done) {
      if (r.status === 'fulfilled') {
        applyDiff(r.value[1], false);
        toastOther(r.value[1], r.value[0]);
      }
    }
  });
  const failed = done.find((r) => r.status === 'rejected');
  if (failed) {
    toast(`links fail: ${noteErr((failed as PromiseRejectedResult).reason)}`, 7000);
  }
  return changed;
}

/** the open note renamed or moved (from may be in the trash), the links to it put right; Z puts both back, the links
 * by rewriting them, so an edit made since stays */
async function relocate(from: string, to: string, said: string) {
  await settled();
  const was = paths();
  let d: NotesDiff;
  try {
    d = await N.move(from, to);
  } catch (e) {
    return toast(noteErr(e) === 'name taken.' ? 'name taken there.' : `move fail: ${noteErr(e)}`);
  }
  change(() => {
    applyDiff(d, false);
    if (S.notes?.open === from) {
      follow(S.notes, from, to);
    }
  });
  const changed = await relinkAll(was, from, to);
  M.undo.push({
    note: async () => {
      await settled();
      const now = paths();
      let back: NotesDiff;
      try {
        // out of the trash: back in it (main moves nothing into the trash but by trash, under a free name there)
        back = await (inTrash(from) ? N.trash(to) : N.move(to, from));
      } catch (e) {
        return toast(`undo fail: ${noteErr(e)}`);
      }
      const at = back.files[0].path;
      change(() => {
        applyDiff(back, false);
        if (S.notes?.open === to) {
          follow(S.notes, to, at);
        }
      });
      await relinkAll(now, to, at, changed);
      toast('undone.');
    },
  });
  const n = changed.length;
  toast([`${said}${n ? ` ${n} note${n > 1 ? 's' : ''} relinked.` : ''} `, 'Z', ' undo']);
}

/** V's choice: the open note moved into dir (out of the trash too) */
function moveTo(dir: string) {
  const p = S.notes?.open;
  if (!p) {
    return;
  }
  const to = inDir(dir, titleOf(p));
  if (to !== p) {
    void relocate(p, to, `moved to ${dir || S.notes?.dir}.`);
  }
}

/** #: the open note into the trash folder; the next in the list opens. Z brings it back */
export async function trashNote() {
  const p = S.notes?.open;
  if (!p || inTrash(p) || S.notes?.gone) {
    return; // gone elsewhere: nothing to trash
  }
  const l = listed(),
    i = l.indexOf(p),
    next = l[i + 1] ?? l[i - 1] ?? null;
  await settled();
  let d: NotesDiff;
  try {
    d = await N.trash(p);
  } catch (e) {
    return toast(`trash fail: ${noteErr(e)}`);
  }
  const bin = d.files[0].path;
  change(() => {
    applyDiff(d, false);
    if (S.notes?.open === p) {
      openNote(next !== p && next && next in (S.notes?.files ?? {}) ? next : null);
    }
  });
  M.undo.push({
    note: async () => {
      let back: NotesDiff;
      try {
        back = await N.move(bin, p);
      } catch (e) {
        return toast(`undo fail: ${noteErr(e)}`);
      }
      change(() => {
        applyDiff(back, false);
        goTo(p);
      });
      toast('undone.');
    },
  });
  toast(['trashed. ', 'Z', ' undo']);
}

/** New Folder's choice: a folder, from the top (a / makes one in another) */
async function makeFolder(q: string) {
  const path = q.trim().replace(/^\/+|\/+$/g, ''),
    err = path.split('/').map(titleError).find(Boolean);
  if (err) {
    return toast(err);
  }
  try {
    const d = await N.mkdir(path);
    change(() => applyDiff(d, false));
    toast('folder made.');
  } catch (e) {
    toast(`folder fail: ${noteErr(e)}`);
  }
}

// ---------- the palette's pickers (palette.ts) ----------

const match = (q: string, ...s: string[]) => !q || s.some((x) => fold(x).includes(fold(q)));

/** the notes by name, and a name not there as a new one in this folder (made: true), each row running go */
function rowsFor(q: string, go: (path: string, made: boolean) => unknown): Row[] {
  const t = q.trim(),
    rows = paths()
      .filter((p) => !inTrash(p) && match(t, titleOf(p), p))
      .sort(byTitle)
      .map((p): Row => ({ t: titleOf(p), lbl: dirOf(p), run: () => go(p, false) }));
  if (t && !paths().some((p) => !inTrash(p) && titleOf(p).toLowerCase() === t.toLowerCase())) {
    rows.push({
      t: `New Note: ${t}`,
      lbl: here(),
      run: () => {
        const err = titleError(t);
        return err ? toast(err) : go(inDir(here(), t), true);
      },
    });
  }
  return rows;
}

/** Mod O: the note picked opens; a new one is made, open and editing */
export const noteRowsFor = (q: string) => rowsFor(q, (p, made) => (made ? makeNote(p) : goTo(p)));

/** Add to Note's line, waiting for its picker */
let adding = '';
/** Add to Note's picker: the line goes on the end of the note picked, or a new one */
export const addNoteRowsFor = (q: string) => rowsFor(q, (p) => appendToNote(p, adding));

/** Add to Note: the folder read first (no folder: said), then which note asked */
export async function addToNote() {
  const l = linkText();
  if (!l) {
    return;
  }
  await loadNotes();
  if (!S.notes) {
    return; // the read failed: loadNotes said so
  }
  if (!S.notes.dir) {
    return toast('no notes folder. 4 picks one.');
  }
  adding = `- ${l}\n`;
  change(() => openCmd('addnote'));
}

/** V: the folders to move the open note into, the top first; a new one as typed */
export function folderRowsFor(q: string): Row[] {
  const n = S.notes;
  const dirs = [
    ...new Set([...(n?.dirs ?? []), ...noteRows().flatMap((r) => (r.dir && r.path !== '.trash' ? [r.path] : []))]),
  ].sort();
  const rows: Row[] = ['', ...dirs]
    .filter((d) => match(q, d || (n?.dir ?? '')))
    .map((d) => ({ t: d || (n?.dir ?? ''), lbl: d ? '' : 'top', run: () => moveTo(d) }));
  const t = q.trim();
  if (t && !dirs.includes(t)) {
    rows.push({
      t: `New Folder: ${t}`,
      run: () => {
        void makeFolder(t).then(() => change(() => moveTo(t)));
      },
    });
  }
  return rows;
}

/** New Folder: the name typed */
export const newFolderRows = (q: string): Row[] =>
  q.trim() ? [{ t: `New Folder: ${q.trim()}`, run: () => void makeFolder(q) }] : [];

/** Mod O, from any screen: to the notes, then the notes by name */
export async function jumpNote() {
  goNotes();
  await nm.ready;
  if (S.notes?.dir) {
    change(() => openCmd('note'));
  }
}

// ---------- search ----------

/** the search's hits, best first */
export const hits = (): Hit[] =>
  S.notes?.find
    ? findNotes(
        S.notes.find.q,
        Object.entries(S.notes.files).map(([path, text]) => ({ path, text })),
      )
    : [];

/** /: the search over all notes, in place of the list; one open already (its field left) takes the focus again */
export function searchNotes() {
  const n = S.notes;
  if (n?.dir) {
    n.find = { q: n.find?.q ?? '', i: 0 };
    document.querySelector<HTMLElement>('.nt-q')?.focus(); // a new one's field takes it as it shows
  }
}
export function stepHit(d: 1 | -1) {
  const f = S.notes?.find,
    all = hits().length;
  if (f && all) {
    f.i = (f.i + d + all) % all;
  }
}
/** Enter on a hit: its note opens at it */
export function openHit(i = S.notes?.find?.i ?? 0) {
  const h = hits()[i];
  if (h) {
    goTo(h.path, h.at);
  }
}

// ---------- writing ----------

/** [[ typed: the notes whose names hold what follows it, under the caret; taking one writes its link. @ at a word's
 * start: the people whose names or addresses start so (contacts and recent mail); taking one writes a dude link to
 * them, and none matching leaves it shut (@5pm, ann@aalto.fi). A caret moved keeps the list up to date, or closes it;
 * only typing opens it (a click into a link written opens none) */
export function noteSuggest(v: EditorView, typed: boolean) {
  const el = v.contentDOM,
    at = v.state.selection.main.head,
    line = v.state.doc.lineAt(at),
    before = v.state.selection.main.empty ? line.text.slice(0, at - line.from) : '',
    m = /\[\[([^[\]|#^]*)$/.exec(before),
    p = m ? null : /(?:^|[\s(])@([^@\n[\]()]{1,40})$/.exec(before),
    mine = S.sugg?.el === el;
  // a space right after the @ is no name begun, and one at its end a name done: Enter there is a new line, never a person
  if (!(m || (p && !/^\s|\s$/.test(p[1]))) || !(typed || mine)) {
    if (mine) {
      change(closeSugg);
    }
    return;
  }
  const items = m ? notesFor(m[1], line.text.slice(at - line.from).startsWith(']]')) : peopleFor(p?.[1] ?? '');
  if (!items.length && !mine) {
    return;
  }
  const start = m ? at - m[1].length : at - (p?.[1].length ?? 0) - 1; // @: the @ is written over too
  change(() => {
    if (!items.length) {
      return closeSugg();
    }
    const i = mine ? Math.min(Math.max(S.sugg?.i ?? 0, 0), items.length - 1) : 0;
    S.sugg = { el, start, end: at, items, i };
  });
}

/** [[q: the notes offered, the ones starting so first; closed: the ]] typed already */
function notesFor(q: string, closed: boolean) {
  const all = paths(),
    starts = (p: string) => Number(!fold(titleOf(p)).startsWith(fold(q)));
  return all
    .filter((p) => !inTrash(p) && p !== S.notes?.open && match(q, titleOf(p)))
    .sort((a, b) => starts(a) - starts(b) || byTitle(a, b))
    .slice(0, 8)
    .map((p) => ({ label: titleOf(p), hint: dirOf(p), insert: `${linkTo(p, all)}${closed ? '' : ']]'}` }));
}

/** @q: the people offered, a link to them each */
function peopleFor(q: string) {
  loadContacts();
  return matchPeople(q, 6).map((x) => {
    const name = niceName(x.name) || x.address; // Doe, Jane: Jane Doe, as the To field shows it
    return { label: name, hint: x.address, insert: dudeLink(`@${name}`, { kind: 'person', id: x.address }) };
  });
}

/** Mod Enter: the box on the caret's line ticked, or unticked */
export function tickLine() {
  const v = nm.ed?.view;
  if (!v) {
    return;
  }
  const line = v.state.doc.lineAt(v.state.selection.main.head),
    m = /^[\s>]*(?:[-*+]|\d+[.)])\s+\[(?=[ xX]\])/.exec(line.text); // in a quote too
  if (m) {
    tick(v, line.from + m[0].length);
  }
}
