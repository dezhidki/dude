// The notes screen: the folder's notes in a list on the left (or the search's hits), the open note on the right (the
// writing box, read only till Enter), and the notes that link to it below. Its logic is notes.ts and noteacts.ts.

import { Compartment, EditorState, Prec, StateEffect, StateField } from '@codemirror/state';
import { Decoration, type DecorationSet, dropCursor, EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import { createEffect, For, onSettled, Show, untrack } from 'solid-js';
import { type Ed, mountEditor, setup } from '../editor.ts';
import { boxLive, liveMarks } from '../livemarks.ts';
import { clickPos, liveTables } from '../livetables.ts';
import { inTrash, linksIn, titleOf } from '../notelinks.ts';
import { tip } from './commands.ts';
import { held, Sugg } from './composer.tsx';
import { change, on, S } from './core.ts';
import { press } from './events.ts';
import { ic } from './icons.tsx';
import { followLink, hits, noteSuggest, openHit, picks } from './noteacts.ts';
import { pictures, picturesChanged } from './noteimages.ts';
import {
  edited,
  foldDir,
  linkedFrom,
  NOTE_SAYS,
  nm,
  noteRows,
  openNote,
  pickNotes,
  startEdit,
  useHomeNotes,
} from './notes.ts';

/** a button the mouse presses takes no focus: Enter stays the note's (events.ts lets a focused button have it) */
const noFocus = (e: MouseEvent) => e.preventDefault();

/** files dropped beside the writing box go nowhere: the browser would leave dude for the file */
const noDrop = (e: DragEvent) => {
  if (!e.defaultPrevented && e.dataTransfer?.types.includes('Files')) {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'none';
  }
};

export function NotesPage() {
  return (
    <div class="nt" onDragOver={noDrop} onDrop={noDrop}>
      {!S.notes ? null : S.notes.dir === null ? (
        <div class="nt-pick">
          <p>pick a folder for notes.</p>
          <p class="nt-quiet">plain .md files. other apps open them too.</p>
          <div class="nt-pick-b">
            <button class="cal-btn" data-a="notes-home" onClick={on(useHomeNotes)}>
              use ~/Notes
            </button>
            <button class="cal-btn" data-a="notes-pick" onClick={on(pickNotes)}>
              pick folder
            </button>
          </div>
        </div>
      ) : (
        <>
          <NoteList />
          <OpenNote />
        </>
      )}
    </div>
  );
}

function NoteList() {
  return (
    <aside class="nt-side" aria-label="Notes">
      <header class="nt-sh">
        <h1>notes</h1>
        <span class="nt-dir" title={S.notes?.dir ?? ''}>
          {S.notes?.dir}
        </span>
        <span class="grow" />
        <button
          class="ibtn"
          data-a="new-note"
          onMouseDown={noFocus}
          onClick={press('create-note')}
          title={tip('create-note')}
          aria-label={tip('create-note')}
        >
          <ic.pen />
        </button>
        <button
          class="ibtn"
          data-a="new-folder"
          onMouseDown={noFocus}
          onClick={press('create-folder')}
          title={tip('create-folder')}
          aria-label={tip('create-folder')}
        >
          <ic.folderPlus />
        </button>
      </header>
      {S.notes?.find ? <Find /> : <Rows />}
    </aside>
  );
}

function Rows() {
  // J / K with a note's row focused: the focus goes along to the note open
  createEffect(
    () => S.notes?.open,
    (p) => {
      const a = document.activeElement as HTMLElement | null;
      if (p && a?.dataset.note && a.dataset.note !== p) {
        document.querySelector<HTMLElement>(`[data-note="${CSS.escape(p)}"]`)?.focus();
      }
    },
  );
  return (
    <div class="nt-list">
      <For each={noteRows()} fallback={<p class="nt-quiet nt-none">no notes yet. C makes one.</p>}>
        {(r) =>
          r.dir ? (
            <button
              class="nt-row nt-fold"
              style={{ '--d': r.depth }}
              data-dir={r.path}
              aria-expanded={S.notes?.folded.includes(r.path) ? 'false' : 'true'}
              onMouseDown={noFocus}
              onClick={on(() => foldDir(r.path))}
            >
              <span class="nt-tw" aria-hidden="true">
                {S.notes?.folded.includes(r.path) ? <ic.right /> : <ic.down />}
              </span>
              {r.name}
            </button>
          ) : (
            <button
              class={['nt-row', { on: S.notes?.open === r.path }]}
              style={{ '--d': r.depth }}
              data-note={r.path}
              aria-current={S.notes?.open === r.path ? 'true' : undefined}
              onMouseDown={noFocus}
              onClick={on(() => openNote(r.path))}
            >
              {titleOf(r.path)}
            </button>
          )
        }
      </For>
    </div>
  );
}

// the search over all notes, in place of the list: its words, and its hits best first
function Find() {
  const q = () => S.notes?.find?.q ?? '';
  let el: HTMLInputElement | undefined;
  onSettled(() => el?.focus());
  return (
    <div class="nt-find">
      <input
        ref={el}
        class="nt-q"
        data-n="find"
        placeholder="words. all must be in."
        aria-label="Search Notes"
        role="combobox"
        aria-expanded="true"
        aria-controls="nt-hits"
        aria-activedescendant={hits().length ? `nt-hit-${S.notes?.find?.i ?? 0}` : undefined}
        value={q()}
        onInput={on((e: InputEvent) => {
          const f = S.notes?.find;
          if (f) {
            f.q = (e.currentTarget as HTMLInputElement).value;
            f.i = 0;
          }
        })}
      />
      <div class="nt-list" role="listbox" id="nt-hits" aria-label="Hits">
        <For each={hits()} fallback={q().trim() ? <p class="nt-quiet nt-none">nothing.</p> : null}>
          {(h, i) => (
            // biome-ignore lint/a11y/useFocusableInteractive: focus stays in the field; ↑ ↓ move the choice
            <div
              class={['nt-hit', { on: i() === S.notes?.find?.i }]}
              id={`nt-hit-${i()}`}
              data-hit={h.path}
              role="option"
              aria-selected={i() === S.notes?.find?.i ? 'true' : 'false'}
              onMouseDown={(e) => e.preventDefault()}
              onClick={on(() => openHit(i()))}
            >
              <b>{titleOf(h.path)}</b>
              <span>{marked(h.line, q())}</span>
            </div>
          )}
        </For>
      </div>
    </div>
  );
}

/** a hit's line, the words searched marked (as typed: a word found by its accents folded stays plain) */
function marked(line: string, q: string) {
  const words = q
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return words.length
    ? line.split(new RegExp(`(${words.join('|')})`, 'i')).map((p, i) => (i % 2 ? <mark>{p}</mark> : p))
    : line;
}

/** what the open note's header says of it */
function said(): string {
  const n = S.notes;
  if (!n?.open) {
    return '';
  }
  if (n.gone) {
    return 'gone elsewhere. type to keep it.';
  }
  if (inTrash(n.open)) {
    return 'in trash. read only. V moves out.';
  }
  if (n.locked[n.open]) {
    return NOTE_SAYS[n.locked[n.open]];
  }
  if (n.failed && n.dirty) {
    return `not saved. ${n.failed}`;
  }
  if (n.saving) {
    return 'saving.';
  }
  return n.dirty || n.files[n.open] === null ? '' : 'saved.';
}

/** the note at p starts with its own title as a heading (`# Title`, a BOM before it or not): the header's title would
 * say it twice */
function headed(p: string | null): boolean {
  const t = p ? S.notes?.files[p] : null,
    m = t ? /^\uFEFF?# +(.+?)[ #]*$/.exec(t.split('\n', 1)[0]) : null;
  return !!p && m?.[1].toLowerCase() === titleOf(p).toLowerCase();
}

function OpenNote() {
  const open = () => S.notes?.open ?? null;
  const big = () => open() !== null && S.notes?.files[open() as string] === null;
  return (
    <section class="nt-note" aria-label="Note">
      <Show
        when={open() !== null || !!S.notes?.ask}
        fallback={<p class="nt-quiet nt-none">no note open. C makes one.</p>}
      >
        <header class="nt-h">
          <Show when={S.notes?.ask} fallback={<h1 class={{ sr: headed(open()) }}>{titleOf(open() ?? '')}</h1>}>
            <Ask />
          </Show>
          <Show when={!S.notes?.ask}>
            <span class="grow" />
            <span
              class={['nt-said', { warn: !!S.notes?.gone || (!!S.notes?.failed && !!S.notes?.dirty) }]}
              role="status"
            >
              {said()}
            </span>
            <Show when={open() !== null && !inTrash(open() as string) && !S.notes?.gone}>
              <button
                class="ibtn"
                data-a="trash-note"
                onMouseDown={noFocus}
                onClick={(e) => {
                  e.currentTarget.blur(); // pressed by Tab and Space, it stays no more: the next key never trashes the next note
                  press('trash-note')(e);
                }}
                title={tip('trash-note')}
                aria-label={tip('trash-note')}
              >
                <ic.trash />
              </button>
            </Show>
          </Show>
        </header>
        <Show when={open() !== null && S.notes?.ask?.kind !== 'new'}>
          <Show when={!big()} fallback={<p class="nt-quiet nt-big">too big. open in another app.</p>}>
            <NoteEditor />
          </Show>
          <LinkedFrom />
        </Show>
      </Show>
    </section>
  );
}

// the title asked in place (C, F2): Enter takes it, Esc lets it go (events.ts NOTES_ASK)
function Ask() {
  const a = () => S.notes?.ask;
  let el: HTMLInputElement | undefined;
  onSettled(() => {
    el?.focus();
    el?.select();
  });
  return (
    <div class="nt-ask">
      <input
        ref={el}
        class="nt-title"
        data-n="ask"
        aria-label={a()?.kind === 'new' ? 'New Note' : 'Rename Note'}
        aria-describedby="nt-ask-say"
        placeholder="name."
        value={a()?.text ?? ''}
        onInput={on((e: InputEvent) => {
          const x = S.notes?.ask;
          if (x) {
            x.text = (e.currentTarget as HTMLInputElement).value;
            x.err = '';
          }
        })}
      />
      <span id="nt-ask-say" class={['nt-ask-say', { err: !!a()?.err }]} role="status">
        {a()?.err || (a()?.kind === 'new' ? (a()?.dir ? `in ${a()?.dir}.` : '') : 'links follow.')}
      </span>
    </div>
  );
}

function LinkedFrom() {
  const from = () => (S.notes?.open ? linkedFrom(S.notes.open) : []);
  const picked = () => {
    const x = picks()[S.notes?.pick ?? -1];
    return x && 'from' in x ? x.from : null;
  };
  return (
    <Show when={from().length}>
      <footer class="nt-from">
        <span class="nt-quiet">linked from:</span>
        <For each={from()}>
          {(p) => (
            <button
              class={['nt-back', { on: picked() === p }]}
              data-from={p}
              onMouseDown={noFocus}
              onClick={on(() => openNote(p))}
            >
              {titleOf(p)}
            </button>
          )}
        </For>
      </footer>
    </Show>
  );
}

// [[…]] and dude links in the box: drawn as links, a dude link's address dimmed; the one Tab picked, outlined
const WL = Decoration.mark({ class: 'cm-wl' }),
  ADDR = Decoration.mark({ class: 'cm-dude-addr' }),
  PICK = Decoration.mark({ class: 'cm-wl-on', inclusive: true }); // inclusive: it starts before a checkbox drawn there
const pickFx = StateEffect.define<{ from: number; to: number } | null>();
const picked = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(set, tr) {
    let out = set.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(pickFx)) {
        out = e.value ? Decoration.set([PICK.range(e.value.from, e.value.to)]) : Decoration.none;
      }
    }
    return out;
  },
  provide: (f) => EditorView.decorations.from(f),
});
const wikiLinks = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(v: EditorView) {
      this.decorations = this.links(v);
    }
    update(u: ViewUpdate) {
      if (u.docChanged) {
        this.decorations = this.links(u.view);
      }
    }
    // ponytail: the whole note read at each change; a note near the 5 MB limit would want the lines on screen only
    links(v: EditorView) {
      const doc = v.state.doc.toString();
      return Decoration.set(
        linksIn(doc).flatMap((x) =>
          x.addr !== undefined
            ? [WL.range(x.from, x.to), ADDR.range(x.addr, x.to)]
            : x.target && !x.md
              ? [WL.range(x.from, x.to)]
              : [],
        ),
        true,
      );
    }
  },
  { decorations: (p) => p.decorations },
);

// reading: a click on a link follows it, a click elsewhere edits there (a drag selects, to copy)
const readClick = EditorView.domEventHandlers({
  click: (e, v) => {
    const p = S.notes?.open;
    if (!p || S.notes?.edit || !v.state.selection.main.empty) {
      return false;
    }
    const at = clickPos(v, e);
    if (at === null) {
      return false;
    }
    // the place nearest a click past a link's end is in its marks, hidden: only a click on its words follows it
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('.cm-wl, .md-link'),
      l = el && linksIn(nm.text).find((x) => x.from <= at && at < x.to);
    change(() => {
      if (l) {
        followLink(l);
      } else {
        nm.carets.set(p, at);
        startEdit();
      }
    });
    return true;
  },
});

// the open note's writing box: one for the screen, its text swapped as notes open (notes.ts openNote); read only till
// Enter (editable), and typing in it goes to notes.ts edited
function NoteEditor() {
  const mode = new Compartment();
  const can = (yes: boolean) => [EditorView.editable.of(yes), EditorState.readOnly.of(!yes), yes ? dropCursor() : []];
  const boxMode = new Compartment();
  const canTick = () => {
    const p = S.notes?.open;
    return !!p && !inTrash(p) && !S.notes?.gone && !S.notes?.locked[p];
  };
  createEffect(canTick, (yes) => nm.ed?.view.dispatch({ effects: boxMode.reconfigure(boxLive.of(yes)) }));
  createEffect(
    () => !!S.notes?.edit,
    (edit) => {
      const ed = nm.ed;
      if (!ed) {
        return;
      }
      ed.view.dispatch({ effects: mode.reconfigure(can(edit)) });
      const p = untrack(() => S.notes?.open);
      if (edit && p) {
        ed.focus(nm.carets.get(p) ?? nm.text.length); // where it last was; at the end in a note not edited yet
      } else if (document.activeElement === ed.view.contentDOM) {
        ed.view.contentDOM.blur();
      }
    },
  );
  // the folder's pictures changed, or the note moved: which file each picture is, found again
  createEffect(
    () => [S.notes?.images, S.notes?.open],
    () => {
      if (nm.ed) {
        picturesChanged(nm.ed.view);
      }
    },
  );
  // the link or checkbox Tab picked: outlined, and in view
  createEffect(
    () => S.notes?.pick ?? -1,
    (i) => {
      const x = untrack(picks)[i],
        l = x && 'at' in x ? x.at : null;
      nm.ed?.view.dispatch({
        effects: [pickFx.of(l), ...(l ? [EditorView.scrollIntoView(l.from, { y: 'center' })] : [])],
      });
    },
  );
  // the [[ suggestions, under the caret
  const at = () => {
    const sg = S.sugg,
      v = nm.ed?.view;
    if (!sg || !v || sg.el !== v.contentDOM) {
      return null;
    }
    const c = v.coordsAtPos(sg.start),
      box = v.dom.closest('.nt-note')?.getBoundingClientRect();
    return c && box ? { left: `${c.left - box.left}px`, top: `${c.bottom - box.top}px` } : null;
  };
  let mine: Ed | undefined;
  onSettled(() => () => {
    mine?.destroy();
    if (nm.ed === mine) {
      nm.ed = undefined;
    }
  });
  return (
    <>
      <div
        class="nt-body editor"
        ref={(el) => {
          const ed = mountEditor(el, {
            doc: nm.text,
            attrs: { 'data-n': 'text', 'data-a': 'note', 'aria-label': 'Note text' },
            onChange: (t) => change(() => edited(t)),
            extensions: [
              Prec.highest(EditorView.domEventHandlers({ keydown: held })),
              liveTables,
              setup,
              mode.of(can(untrack(() => !!S.notes?.edit))),
              boxMode.of(boxLive.of(untrack(canTick))),
              liveMarks,
              wikiLinks,
              pictures,
              picked, // after liveMarks: a checkbox goes inside the outline
              readClick,
              EditorView.updateListener.of((u) => {
                // typed, or the caret moved: what follows a [[ (untracked: the focus effect's dispatch lands here)
                if ((u.docChanged || u.selectionSet) && untrack(() => !!S.notes?.edit)) {
                  untrack(() => noteSuggest(u.view, u.docChanged));
                }
              }),
            ],
          });
          // another note's text: a fresh state (its own undo), editable as the screen says now
          mine = {
            ...ed,
            reset: (t) => {
              ed.reset(t);
              ed.view.dispatch({
                effects: [
                  mode.reconfigure(can(untrack(() => !!S.notes?.edit))),
                  boxMode.reconfigure(boxLive.of(untrack(canTick))),
                ],
              });
            },
          };
          nm.ed = mine;
        }}
      />
      <Show when={at()}>
        {(p) => (
          <div class="nt-sg" style={p()}>
            <Sugg field="note" />
          </div>
        )}
      </Show>
    </>
  );
}
