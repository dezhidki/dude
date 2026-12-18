// The notes screen: the folder's notes in a list on the left, the open note on the right (the writing box, read only
// till Enter), and the notes that link to it below. Its logic is notes.ts.

import { Compartment, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { createEffect, For, onCleanup, Show, untrack } from 'solid-js';
import { mountEditor, setup } from '../editor.ts';
import { inTrash, titleOf } from '../notelinks.ts';
import { change, on, S } from './core.ts';
import { caretOf, edited, foldDir, linkedFrom, nm, noteRows, openNote, pickNotes, useHomeNotes } from './notes.ts';

export function NotesPage() {
  return (
    <div class="nt">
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
      </header>
      <div class="nt-list">
        <For each={noteRows()} fallback={<p class="nt-quiet nt-none">no notes yet.</p>}>
          {(r) =>
            r.dir ? (
              <button
                class="nt-row nt-fold"
                style={{ '--d': r.depth }}
                data-dir={r.path}
                aria-expanded={S.notes?.folded.includes(r.path) ? 'false' : 'true'}
                onClick={on(() => foldDir(r.path))}
              >
                <span class="nt-tw" aria-hidden="true">
                  {S.notes?.folded.includes(r.path) ? '▸' : '▾'}
                </span>
                {r.name}
              </button>
            ) : (
              <div
                class={['nt-row', { on: S.notes?.open === r.path }]}
                style={{ '--d': r.depth }}
                data-note={r.path}
                aria-current={S.notes?.open === r.path ? 'true' : undefined}
                onClick={on(() => openNote(r.path))}
              >
                {titleOf(r.path)}
              </div>
            )
          }
        </For>
      </div>
    </aside>
  );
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
    return 'in trash. read only.';
  }
  return n.dirty || n.files[n.open] === null ? '' : 'saved.';
}

function OpenNote() {
  const open = () => S.notes?.open ?? null;
  const big = () => open() !== null && S.notes?.files[open() as string] === null;
  return (
    <section class="nt-note" aria-label="Note">
      {open() === null ? (
        <p class="nt-quiet nt-none">no note open.</p>
      ) : (
        <>
          <header class="nt-h">
            <h1>{titleOf(open() as string)}</h1>
            <span class="grow" />
            <span class={['nt-said', { gone: !!S.notes?.gone }]} role="status">
              {said()}
            </span>
          </header>
          <Show when={!big()} fallback={<p class="nt-quiet nt-big">too big. open in another app.</p>}>
            <NoteEditor />
          </Show>
          <LinkedFrom />
        </>
      )}
    </section>
  );
}

function LinkedFrom() {
  const from = () => (S.notes?.open ? linkedFrom(S.notes.open) : []);
  return (
    <Show when={from().length}>
      <footer class="nt-from">
        <span class="nt-quiet">linked from:</span>
        <For each={from()}>
          {(p) => (
            <button class="nt-back" data-from={p} onClick={on(() => openNote(p))}>
              {titleOf(p)}
            </button>
          )}
        </For>
      </footer>
    </Show>
  );
}

// the open note's writing box: one for the screen, its text swapped as notes open (notes.ts openNote); read only till
// Enter (editable), and typing in it goes to notes.ts edited
function NoteEditor() {
  const mode = new Compartment();
  const can = (yes: boolean) => [EditorView.editable.of(yes), EditorState.readOnly.of(!yes)];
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
        ed.focus(caretOf(p));
      } else if (ed.view.hasFocus) {
        ed.view.contentDOM.blur();
      }
    },
  );
  onCleanup(() => {
    nm.ed?.destroy();
    nm.ed = undefined;
  });
  return (
    <div
      class="nt-body editor"
      ref={(el) => {
        const ed = mountEditor(el, {
          doc: nm.text,
          attrs: { 'data-n': 'text', 'aria-label': 'Note text', 'aria-multiline': 'true' },
          onChange: (t) => change(() => edited(t)),
          extensions: [setup, mode.of(can(untrack(() => !!S.notes?.edit)))],
        });
        // another note's text: a fresh state (its own undo), editable as the screen says now
        nm.ed = {
          ...ed,
          reset: (t) => {
            ed.reset(t);
            ed.view.dispatch({ effects: mode.reconfigure(can(untrack(() => !!S.notes?.edit))) });
          },
        };
      }}
    />
  );
}
