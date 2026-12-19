// Writing: the writing box (editor), the reply under a conversation, the compose page, and the address
// suggestions under a field.

import type { Extension } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { createEffect, createRenderEffect, For, onCleanup, Show, untrack } from 'solid-js';
import { type Ed, mountEditor, nl } from '../editor.ts';
import { oneLine } from '../reply.ts';
import { tip } from './commands.ts';
import { scheduleDraftSave } from './compose.ts';
import { change, type Composer as Draft, fileBits, on, S } from './core.ts';
import { press } from './events.ts';
import { ic } from './icons.tsx';
import { niceName, suggest, takeSugg } from './people.ts';
import { pills } from './pills.ts';

// A writing box (editor.ts) as a directive: ref={editor({ … })}. The view lives as long as its element, so a
// redraw keeps its caret and undo; a change to text() made elsewhere is pushed in, and a new key() (another
// composer) starts afresh. The placeholder is read once, when it mounts. Pushed in while drawing, as the
// textarea's value was: an onSettled after a change (a snippet's caret) finds the text in.
export function editor(o: {
  attrs: Record<string, string>;
  placeholder?: () => string;
  text: () => string;
  key?: () => unknown;
  set: (t: string, ed: Ed) => void; // called inside change()
  extensions?: Extension; // in place of the writing box's own: an address row's (pills.ts)
  end?: boolean; // the caret starts at the end
}) {
  let ed: Ed | undefined;
  createRenderEffect(
    () => [o.text(), o.key?.()] as const,
    ([text, key], prev) => {
      if (prev && key !== prev[1]) {
        ed?.reset(text);
      } else if (ed && nl(text) !== ed.text()) {
        ed.setText(text);
      }
    },
  );
  onCleanup(() => ed?.destroy());
  return (el: HTMLDivElement) => {
    ed = mountEditor(el, {
      doc: untrack(o.text),
      attrs: o.attrs,
      placeholder: untrack(() => o.placeholder?.()),
      onChange: (t) => change(() => o.set(t, ed as Ed)),
      extensions: o.extensions,
      end: o.end,
    });
  };
}

// the keys a row's open suggestions take before its box: ↑ ↓ pick, Enter and Tab take the picked one, Esc shuts
// (events.ts suggKey); with none picked, Enter and Tab are the box's
const held = (e: KeyboardEvent, v: EditorView) =>
  S.sugg?.el === v.contentDOM &&
  !e.ctrlKey &&
  !e.metaKey &&
  (/^(ArrowDown|ArrowUp|Escape)$/.test(e.key) ||
    (S.sugg.i >= 0 && (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey))));

// A To, Cc or Bcc row: the list as it goes out, each address a pill (pills.ts); people come up under it as it's typed
const row = (f: 'to' | 'cc' | 'bcc', label: string) =>
  editor({
    attrs: {
      'data-c': f,
      role: 'combobox',
      'aria-autocomplete': 'list',
      'aria-controls': `sugg-${f}`,
      'aria-expanded': 'false',
      'aria-label': label,
      spellcheck: 'false',
    },
    text: () => oneLine(S.composer?.[f] ?? ''),
    key: () => S.composer,
    set: (t, ed) => {
      if (S.composer) {
        S.composer[f] = t;
        scheduleDraftSave();
        suggest(ed.view.contentDOM);
      }
    },
    extensions: pills(held),
    end: true,
  });

// ---------- writing: the reply under a conversation, or the compose page ----------
export function Composer() {
  const c = (): Partial<Draft> => S.composer || {};
  return (
    <div class="composer">
      <div class="crow">
        <b>To</b>
        <div class="cin" ref={row('to', 'To')} />
        {c().cc || c().showCc ? null : (
          <button class="ccbtn" data-a="showcc" onClick={press('change-cc')} title={tip('change-cc')}>
            Cc
          </button>
        )}
        {c().bcc || c().showBcc || c().rta ? null : (
          <button class="ccbtn" data-a="showbcc" onClick={press('change-bcc')} title={tip('change-bcc')}>
            Bcc
          </button>
        )}
        <button
          class={c().rta ? 'ccbtn on' : 'ccbtn'}
          data-a="rta"
          onClick={press('replies-to-all')}
          onMouseDown={(e) => e.preventDefault()}
          aria-pressed={c().rta ? 'true' : 'false'}
          title={tip('replies-to-all')}
        >
          RTA
        </button>
        <Sugg field="to" />
      </div>
      {c().cc || c().showCc ? (
        <div class="crow">
          <b>Cc</b>
          <div class="cin" ref={row('cc', 'Cc')} />
          <Sugg field="cc" />
        </div>
      ) : null}
      {(c().bcc || c().showBcc) && !c().rta ? (
        <div class="crow">
          <b>Bcc</b>
          <div class="cin" ref={row('bcc', 'Bcc')} />
          <Sugg field="bcc" />
        </div>
      ) : null}
      <input class="csubj" data-c="subject" value={c().subject ?? ''} placeholder="subject" aria-label="Subject" />
      <div class={['editor', { q: c().showQuote }]}>
        <div
          ref={editor({
            attrs: { 'data-c': 'text', 'aria-label': 'Message' },
            placeholder: () => (c().mode === 'new' ? 'write.' : 'reply.'),
            text: () => c().text ?? '',
            key: () => S.composer,
            set: (t) => {
              if (S.composer) {
                S.composer.text = t;
                scheduleDraftSave();
              }
            },
          })}
        />
      </div>
      {c().quote !== undefined ? (
        <>
          <button
            class="dots"
            data-a="cquote"
            title={c().showQuote ? 'Hide Quoted Text' : tip('quoted-text')}
            aria-label={c().showQuote ? 'Hide Quoted Text' : tip('quoted-text')}
            onClick={on(() => {
              const d = S.composer;
              if (d) {
                d.showQuote = !d.showQuote;
              }
            })}
          >
            …
          </button>
          {c().showQuote ? (
            <div
              class="cquote"
              ref={editor({
                attrs: { 'data-c': 'quote', 'aria-label': 'Quoted text' },
                text: () => c().quote ?? '',
                key: () => S.composer,
                set: (t) => {
                  if (S.composer) {
                    S.composer.quote = t;
                    scheduleDraftSave();
                  }
                },
              })}
            />
          ) : null}
        </>
      ) : null}
      {(c().files || []).length ? (
        <div class="cfiles">
          <For each={c().files}>
            {(f, j) => (
              <span class="cfile">
                {`${f.name}${f.loading ? '…' : ''} `}
                <small>{fileBits(f.name, f.type).size(f.size)}</small>
                <button
                  data-rmfile={j()}
                  title="Remove"
                  aria-label={`Remove ${f.name}`}
                  onClick={on(() => {
                    S.composer?.files?.splice(j(), 1);
                    scheduleDraftSave();
                  })}
                >
                  ✕
                </button>
              </span>
            )}
          </For>
        </div>
      ) : null}
      <div class="cfoot">
        <button class="primary" data-a="send" onClick={press('send')} title={tip('send')}>
          send
        </button>
        <button data-a="later" onClick={press('send-later')} title={tip('send-later')}>
          later
        </button>
        <span class="chint">Enter: write. Esc: close.</span>
        <span class="grow" />
        <button class="ibtn" data-a="attach" onClick={press('attach-files')} title={tip('attach-files')}>
          <ic.clip />
        </button>
        <button
          class="ibtn"
          data-a="event"
          onClick={press('create-event')}
          title={S.screen === 'compose' ? 'Create Event' : tip('create-event')} // B is a letter on the compose page
        >
          <ic.cal />
        </button>
        <button class="ibtn" data-a="discard" onClick={press('discard-draft')} title={tip('discard-draft')}>
          <ic.trash />
        </button>
      </div>
    </div>
  );
}

// the people suggested under a To / Cc / Bcc / guests field (people.js fills S.sugg)
const suggOf = (field: string) => (S.sugg?.el.dataset.c || S.sugg?.el.dataset.e || S.sugg?.el.dataset.a) === field;

export const Sugg = (props: { field: string }) => (
  <Show when={suggOf(props.field)}>
    <SuggList field={props.field} />
  </Show>
);

// The open list tells its field (a combobox) which row is picked. Set on the field by hand: a binding there
// would re-run the field's value binding and drop what's typed but not yet taken.
function SuggList(props: { field: string }) {
  let el: HTMLElement | undefined;
  createRenderEffect(
    () => [S.sugg?.el, S.sugg?.i ?? -1] as const,
    ([f, i]) => {
      el = f;
      f?.setAttribute('aria-expanded', 'true');
      if (i >= 0) {
        f?.setAttribute('aria-activedescendant', `sugg-${props.field}-${i}`);
      } else {
        f?.removeAttribute('aria-activedescendant');
      }
    },
  );
  onCleanup(() => {
    el?.setAttribute('aria-expanded', 'false');
    el?.removeAttribute('aria-activedescendant');
  });
  // a list taller than its box (the model picker's) scrolls to keep the picked row in view
  let box: HTMLDivElement | undefined;
  createEffect(
    () => S.sugg?.i ?? -1,
    (i) => {
      const pick = box?.children[i] as HTMLElement | undefined;
      if (box && pick) {
        box.scrollTop = Math.min(
          pick.offsetTop,
          Math.max(box.scrollTop, pick.offsetTop + pick.offsetHeight - box.clientHeight),
        );
      }
    },
  );
  return (
    <div
      class="sugg"
      role="listbox"
      id={`sugg-${props.field}`}
      ref={(d) => {
        box = d;
      }}
    >
      <For each={S.sugg?.items}>
        {(p, i) => (
          // biome-ignore lint/a11y/useFocusableInteractive: focus stays in the field; ↑ ↓ move the choice
          <div
            class={['sg', { on: i() === S.sugg?.i }]}
            id={`sugg-${props.field}-${i()}`}
            data-sg={i()}
            onMouseDown={on((e) => {
              e.preventDefault(); // the field keeps the focus
              takeSugg(i());
            })}
            role="option"
            aria-selected={i() === S.sugg?.i ? 'true' : 'false'}
          >
            {'insert' in p ? (
              <>
                <b>{p.label}</b>
                <span>{p.hint}</span>
              </>
            ) : (
              <>
                <b>{niceName(p.name) || p.address}</b>
                <span>{p.address}</span>
              </>
            )}
          </div>
        )}
      </For>
    </div>
  );
}

export const ComposePage = () => (
  <div class="thread">
    <div class="thread-top">
      <button class="back" data-a="leave-compose" onClick={press('leave-compose')} title={tip('back')}>
        <ic.back />
      </button>
    </div>
    <div class="tcol">
      <div class="thead">
        <h1>{S.composer?.subject.trim() || 'new mail'}</h1>
      </div>
      <Composer />
    </div>
  </div>
);
