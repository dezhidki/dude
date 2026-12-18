// What shows over the screen: the command palette, the file viewer and the keys sheet (#layer), and toasts
// (#toast).

import { createMemo, For, onSettled, Show } from 'solid-js';
import type { Row as PaletteRow } from './commands/command.ts';
import { keyRow, SHEET, tip } from './commands.ts';
import { glyph, layer, M, type Overlay, on, type PickerMode, S, toasts } from './core.ts';
import { press } from './events.ts';
import { ic } from './icons.tsx';
import { LockDialog } from './keys.tsx';
import { PICKERS, paletteItems } from './palette.ts';

export const Keys = (props: { k?: readonly string[] }) => (
  <For each={props.k || []}>{(x) => <span class="key">{glyph(x)}</span>}</For>
);

// ---------- toasts (#toast) ----------
export const Toasts = () => (
  <For each={toasts()}>
    {(t) => (
      <div>
        {Array.isArray(t.msg) ? (
          <>
            {t.msg[0]}
            <span class="key">{t.msg[1]}</span>
            {t.msg[2]}
          </>
        ) : (
          t.msg
        )}
      </div>
    )}
  </For>
);

// ---------- the layer over the screen: command palette, file viewer, keys ----------
// Close the layer; run a palette item (after closing it, so it can open another).
export function closeLayer() {
  S.overlay = null;
  renderLayer();
}
export function runCmd(c: PaletteRow | undefined) {
  closeLayer();
  c?.run();
}
// A command palette: the whole list, or one asking for something (mode: remind, move, split, …).
export function openCmd(mode: PickerMode | '' = '') {
  S.overlay = { kind: 'cmd', mode, q: '', i: 0 };
  renderLayer(true);
}
// renderLayer(fresh): show S.overlay. A new overlay (or fresh) gets a new dialog with the cursor in
// its box; the same one again only updates its list.
export function renderLayer(fresh?: boolean) {
  const o = S.overlay;
  if (o && !M.layerFrom) {
    M.layerFrom = document.activeElement as HTMLElement | null;
  } else if (!o && M.layerFrom) {
    // closed: focus goes back where it was, or the next letter typed in a reply runs a mail key
    if (M.layerFrom.isConnected) {
      M.layerFrom.focus();
    }
    M.layerFrom = null;
  }
  if (o && o.kind !== 'cmd') {
    // the keys sheet and the file viewer have no box: a key pressed under them must not land in a reply. The sheet
    // takes the focus, so ↓ ↑ and Page Down scroll it.
    (document.activeElement as HTMLElement | null)?.blur();
    if (o.kind === 'keys') {
      onSettled(() => {
        layer.querySelector<HTMLElement>('.keys')?.focus();
      });
    }
  }
  if (o?.kind !== 'file' && M.fileUrl) {
    URL.revokeObjectURL(M.fileUrl);
    M.fileUrl = null;
  }
  const had = !fresh && layer.querySelector('.cmd input');
  if (o?.kind !== 'cmd') {
    return;
  }
  if (had) {
    onSettled(() => {
      layer.querySelector('.cmd li.on')?.scrollIntoView({ block: 'nearest' });
    });
  } else {
    onSettled(() => {
      layer.querySelector<HTMLInputElement>('.cmd input')?.focus();
    });
  }
}

const cmd = () => (S.overlay?.kind === 'cmd' ? S.overlay : null);

function Palette(props: { o: Extract<Overlay, { kind: 'cmd' }> }) {
  const head = (): [keyof typeof ic, string, string] =>
    props.o.mode ? PICKERS[props.o.mode].head : ['cmd', 'dude command', ''];

  return (
    <div class="scrim" data-a="close" onClick={on((e) => e.target === e.currentTarget && closeLayer())}>
      <div class="cmd" role="dialog" aria-label={head()[1]}>
        <div class="cmd-h">
          {ic[head()[0]]()}
          {` ${head()[1]}`}
        </div>
        <div class="cmd-in">
          <input
            placeholder={head()[2]}
            aria-label={head()[1]}
            data-a="cq"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded="true"
            aria-controls="cmd-rows"
            aria-activedescendant={paletteRows().length ? `cmd-row-${palettePick()}` : undefined}
          />
        </div>
        {/* biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the rows the field picks from (↑ ↓) */}
        <ul role="listbox" id="cmd-rows" aria-label={head()[1]}>
          <For each={paletteRows()} keyed={false}>
            {(c, i) => (
              // biome-ignore lint/a11y/useFocusableInteractive: focus stays in the field; ↑ ↓ move the choice
              <li
                class={{ on: i === palettePick() }}
                id={`cmd-row-${i}`}
                // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: a palette row is the field's option
                role="option"
                aria-selected={i === palettePick() ? 'true' : 'false'}
                data-ci={i}
                onClick={on(() => runCmd(c()))}
              >
                {props.o.mode ? null : <span class="ic" />}
                <span class="t">{c().t}</span>
                {c().lbl ? (
                  <span class="when">{c().lbl}</span>
                ) : (
                  <span class="ks">
                    <Keys k={c().k} />
                  </span>
                )}
              </li>
            )}
          </For>
        </ul>
      </div>
    </div>
  );
}

const Viewer = (props: { o: Extract<Overlay, { kind: 'file' }> }) => (
  <div class="viewer" role="dialog" aria-label={props.o.name}>
    <div class="vbar">
      <span class="vname">{props.o.name}</span>
      <button data-a="file-save" onClick={press('file-save')} title={tip('save-file')}>
        <ic.download /> save
      </button>
      <button data-a="file-close" onClick={press('file-close')} title="Close (Esc)" aria-label="Close (Esc)">
        ✕
      </button>
    </div>
    <div class="vbody">
      {props.o.pdf ? (
        <iframe src={`${props.o.url}#toolbar=1&view=FitH`} title={props.o.name} />
      ) : (
        <img src={props.o.url} alt={props.o.name} />
      )}
    </div>
  </div>
);

// a line of the keys sheet: a name and its keys. Rows of one name in a group share a line (Next Message: ↓ · N).
const sheet = () =>
  SHEET.map(([g, ids]) => {
    const lines = new Map<string, (readonly string[])[]>();
    for (const r of ids.map(keyRow)) {
      lines.set(r.t, [...(lines.get(r.t) ?? []), r.k ?? []]);
    }
    return [g, [...lines]] as const;
  });

const KeysDialog = () => (
  <div class="scrim dim" data-a="close" onClick={on((e) => e.target === e.currentTarget && closeLayer())}>
    <div class="dlg" role="dialog" aria-label="keys" style="width:720px">
      <h2>keys</h2>
      <div class="keys" tabindex="-1">
        <For each={sheet()}>
          {([g, lines]) => (
            <section>
              <h5>{g}</h5>
              <For each={lines}>
                {([t, chords]) => (
                  <div>
                    <span>{t}</span>
                    <span>
                      <For each={chords}>
                        {(k, i) => (
                          <>
                            {i() ? ' · ' : null}
                            <span class="ch">
                              <Keys k={k} />
                            </span>
                          </>
                        )}
                      </For>
                    </span>
                  </div>
                )}
              </For>
            </section>
          )}
        </For>
      </div>
    </div>
  </div>
);

// a new overlay object is a new dialog (keyed); changes to the same one update it
/** the open palette's rows, made once per change: the arrow keys, Enter and the view all read these. Layer makes the
 * list when it is drawn, not at load: paletteItems reads modules that load after this one */
let rows: () => PaletteRow[] = () => [];
export const paletteRows = () => rows();
/** the palette's pick: its row, or the last when rows went from under it (a when() turned false meanwhile). The
 * highlight, a screen reader, the arrows and Enter all go by it */
export const palettePick = () => Math.min(cmd()?.i ?? 0, rows().length - 1);

export const Layer = () => {
  rows = createMemo(() => (S.overlay?.kind === 'cmd' ? paletteItems(S.overlay.q) : []));
  return (
    <Show when={S.overlay} keyed>
      {(o) => (
        <>
          {o.kind === 'cmd' ? (
            <Palette o={o} />
          ) : o.kind === 'file' ? (
            <Viewer o={o} />
          ) : o.kind === 'keys' ? (
            <KeysDialog />
          ) : o.kind === 'lock' ? (
            <LockDialog o={o} />
          ) : null}
        </>
      )}
    </Show>
  );
};
