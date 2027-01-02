// What shows over the screen: the command palette, the file viewer and the keys sheet (#layer), and toasts
// (#toast).

import { createEffect, createMemo, For, Show } from 'solid-js';
import { errText } from '../errors.ts';
import { stopAi } from './ai.tsx';
import { AiPlan } from './aiview.tsx';
import type { Row as PaletteRow } from './commands/command.ts';
import { keyRow, SHEET, tip } from './commands.ts';
import { B, change, glyph, layer, M, type Overlay, on, type PickerMode, S, toast, toasts } from './core.ts';
import { press } from './events.ts';
import { ic } from './icons.tsx';
import { LockDialog } from './keys.tsx';
import { PICKERS, paletteItems } from './palette.ts';
import { UpdateDialog } from './updates.tsx';

export const Keys = (props: { k?: readonly string[] }) => (
  <For each={props.k || []}>{(x) => <span class="key">{glyph(x)}</span>}</For>
);

// ---------- toasts (#toast) ----------
export const Toasts = () => (
  <For each={toasts()}>
    {(t) => <div>{Array.isArray(t.msg) ? t.msg.map((x, i) => (i % 2 ? <span class="key">{x}</span> : x)) : t.msg}</div>}
  </For>
);

// ---------- the layer over the screen: command palette, file viewer, keys ----------
// Close the layer; run a palette item (after closing it, so it can open another).
export function closeLayer() {
  S.overlay = null;
}
export function runCmd(c: PaletteRow | undefined) {
  closeLayer();
  c?.run();
}
// A command palette: the whole list, or one asking for something (mode: remind, move, split, …).
export function openCmd(mode: PickerMode | '' = '') {
  S.overlay = { kind: 'cmd', mode, q: '', i: 0 };
}

// A mail's file: a PDF or a picture opens in the viewer here, the rest in its own app or saved.
async function viewFile(folder: string, uid: number, name: string, index: number, messageId?: string) {
  toast('opening…', 1200);
  try {
    const r = await B.attachmentData(folder, uid, name, index, messageId);
    const bytes = Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0));
    const type = /\.pdf$/i.test(r.name) ? 'application/pdf' : r.type || 'application/octet-stream';
    if (M.fileUrl) {
      URL.revokeObjectURL(M.fileUrl);
    }
    const url = URL.createObjectURL(new Blob([bytes], { type }));
    M.fileUrl = url;
    change(() => {
      S.overlay = { kind: 'file', url, name: r.name, pdf: type === 'application/pdf', folder, uid, index, messageId };
    });
  } catch (e) {
    toast(`cannot open file: ${errText(e)}`);
  }
}

/** a file of a mail: messageId finds the mail if it moved since folder and uid were read */
export async function openFile(
  folder: string | undefined,
  uid: number | undefined,
  name: string,
  index: number,
  mode: 'open' | 'save',
  messageId?: string,
) {
  if (!B.attachment) {
    toast('demo. no real file.');
    return;
  }
  if (!folder || !uid) {
    toast('cannot open this copy. once sent, open it from Sent.'); // dude's copy of your mail, maybe still sending: the server's may never come here (Gmail splits off a new subject)
    return;
  }
  if (mode === 'open' && /\.(pdf|png|jpe?g|gif|webp|bmp)$/i.test(name)) {
    return viewFile(folder, uid, name, index, messageId);
  }
  toast(mode === 'save' ? 'saving…' : 'opening…', 1500);
  try {
    const r = await B.attachment(folder, uid, name, index, mode, messageId);
    if (mode === 'save') {
      toast(`saved: ${r.name}`);
    }
  } catch (e) {
    toast(/RUNS_CODE/.test(errText(e)) ? 'save only. file can run code.' : `cannot open file: ${errText(e)}`);
  }
}

const cmd = () => (S.overlay?.kind === 'cmd' ? S.overlay : null);

function Palette(props: { o: Extract<Overlay, { kind: 'cmd' }> }) {
  // a picker says what it asks; the palette itself needs no name over it
  const head = () => (props.o.mode ? PICKERS[props.o.mode].head : null);
  const name = () => head()?.[1] ?? 'command';

  return (
    <div class="scrim" data-a="close" onClick={on((e) => e.target === e.currentTarget && closeLayer())}>
      <div class="cmd" role="dialog" aria-modal="true" aria-label={name()}>
        {head() ? (
          <div class="cmd-h">
            {ic[head()?.[0] ?? 'lines']()}
            {` ${name()}`}
          </div>
        ) : null}
        <div class="cmd-in">
          <input
            placeholder={head()?.[2] ?? 'do what?'}
            aria-label={name()}
            data-a="cq"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded="true"
            aria-controls="cmd-rows"
            aria-activedescendant={paletteRows().length ? `cmd-row-${palettePick()}` : undefined}
          />
        </div>
        {paletteRows().length || props.o.mode ? null : <div class="cmd-none">nothing. try other words.</div>}
        {/* biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the rows the field picks from (↑ ↓) */}
        <ul role="listbox" id="cmd-rows" aria-label={name()}>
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
  <div class="viewer" role="dialog" aria-modal="true" aria-label={props.o.name}>
    <div class="vbar">
      <span class="vname">{props.o.name}</span>
      <button data-a="file-save" onClick={press('file-save')} title={tip('save-file')}>
        <ic.download /> save
      </button>
      <button data-a="file-close" onClick={press('file-close')} title="Close (Esc)" aria-label="Close (Esc)">
        <ic.x />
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
    <div class="dlg" role="dialog" aria-modal="true" aria-label="keys" style="width:720px">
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
  // the layer as S.overlay changes, once drawn. Opened, what had focus is kept; closed, it gets it back unless the
  // command run from it took the focus (or the next letter typed in a reply runs a mail key). The keys sheet and the
  // file viewer have no box: a key pressed under them must not land in a reply, and the sheet takes the focus, so ↓ ↑
  // and Page Down scroll it. A file's blob goes with it. A new palette gets the cursor in its box; the same one, typed
  // in or moved through, keeps its picked row in view
  let was: Overlay | null = null,
    thinking = false; // was an ai run's, still thinking
  createEffect(
    () => {
      const o = S.overlay;
      // an ai run's field comes and goes with its phase
      return { o, kind: o?.kind, at: o?.kind === 'cmd' ? `${o.q}\n${palettePick()}` : o?.kind === 'ai' ? o.phase : '' };
    },
    ({ o, kind, at }) => {
      const fresh = o !== was,
        focused = document.activeElement as HTMLElement | null;
      // ai over ai is left: B.aiStop is global and would stop the new run. No key starts one over a thinking one now;
      // if one comes, the old run's answer is still dropped (aiview.tsx token), though its request runs on
      if (fresh && thinking && kind !== 'ai') {
        stopAi(); // Esc, a click beside it, Ctrl+K, Ctrl+, or a lock: whatever took its place, the run stops
      }
      thinking = at === 'thinking';
      was = o;
      if (o && !M.layerFrom) {
        M.layerFrom = focused;
      } else if (!o && M.layerFrom) {
        if (M.layerFrom.isConnected && (!focused || focused === document.body)) {
          M.layerFrom.focus();
        }
        M.layerFrom = null;
      }
      if (kind !== 'file' && M.fileUrl) {
        URL.revokeObjectURL(M.fileUrl);
        M.fileUrl = null;
      }
      if (kind === 'ai') {
        // its field, or with none (thinking, no plan) the dialog: keys go to it, not to the screen under it
        (layer.querySelector<HTMLElement>('.ai textarea') ?? layer.querySelector<HTMLElement>('.ai'))?.focus();
      } else if (o && kind !== 'cmd') {
        focused?.blur();
        if (kind === 'keys') {
          layer.querySelector<HTMLElement>('.keys')?.focus();
        } else if (kind === 'update') {
          layer.querySelector<HTMLElement>('.upd')?.focus();
        }
      } else if (o && fresh) {
        layer.querySelector<HTMLInputElement>('.cmd input')?.focus();
      } else if (o) {
        layer.querySelector('.cmd li.on')?.scrollIntoView({ block: 'nearest' });
      }
    },
  );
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
          ) : o.kind === 'update' ? (
            <UpdateDialog />
          ) : o.kind === 'ai' ? (
            <AiPlan o={o} />
          ) : o.kind === 'lock' ? (
            <LockDialog o={o} />
          ) : null}
        </>
      )}
    </Show>
  );
};
