// What shows over the screen: the command palette, the file viewer and the keys sheet (#layer), and toasts
// (#toast).

import { For, onSettled, Show } from 'solid-js';
import type { Row as PaletteRow } from './commands/command.ts';
import { change, layer, M, MOD, type Overlay, on, type PickerMode, S, toasts } from './core.ts';
import { press } from './events.ts';
import { ic } from './icons.tsx';
import { PICKERS, paletteItems } from './palette.ts';

export const Keys = (props: { k?: readonly string[] }) => (
  <For each={props.k || []}>{(x) => <span class="key">{x}</span>}</For>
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
    // the keys sheet and the file viewer have no box: a key pressed under them must not land in a reply
    (document.activeElement as HTMLElement | null)?.blur();
  }
  if (o?.kind !== 'file' && M.fileUrl) {
    URL.revokeObjectURL(M.fileUrl);
    M.fileUrl = null;
  }
  const had = !fresh && layer.querySelector('.cmd input');
  change(() => {
    if (o?.kind === 'cmd') {
      o.i = Math.min(o.i, Math.max(0, paletteItems(o.q).length - 1));
    }
  });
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
          <input placeholder={head()[2]} aria-label={head()[1]} data-a="cq" />
        </div>
        <ul>
          <For each={paletteItems(cmd()?.q)} keyed={false}>
            {(c, i) => (
              <li class={{ on: i === cmd()?.i }} data-ci={i} onClick={on(() => runCmd(c()))}>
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
      <button data-a="file-save" onClick={press('file-save')} title="save to Downloads (S)">
        <ic.download /> save
      </button>
      <button data-a="file-close" onClick={press('file-close')} title="close (Esc)">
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

const keyGroups = (): [string, [string, string][]][] => [
  [
    'Navigation',
    [
      ['Next / previous conversation', 'J K'],
      ['Next / previous message', '↓ ↑'],
      ['Folder menu', '←'],
      ['Side pane: events or sender mail', '→ then ↓ ↑ · Enter · ←'],
      ['Show new messages', 'Shift N'],
      ['Open', 'Enter'],
      ['Open or close message', 'O'],
      ['Back', 'Esc'],
      ['Next split inbox', 'Tab'],
      ['Command', `${MOD} K`],
      ['Search', '/'],
    ],
  ],
  [
    'Conversations',
    [
      ['Mark Done', 'E'],
      ['Mark not Done', 'Shift E'],
      ['Remind Me', 'H'],
      ['Star', 'S'],
      ['Read or unread', 'U'],
      ['Trash', '#'],
      ['Spam', '!'],
      ['Select', 'X'],
      ['Select all', `${MOD} A`],
      ['Move', 'V'],
      ['Undo', 'Z'],
    ],
  ],
  [
    'Messages',
    [
      ['Reply all', 'Enter'],
      ['Reply', 'R'],
      ['Forward', 'F'],
      ['Compose', 'C'],
      ['Quoted text', 'Tab'],
      ['Load images', 'I'],
      ['Send', `${MOD} Enter`],
      ['Send later', `${MOD} Shift L`],
      ['Cc', `${MOD} Shift C`],
      ['Discard draft', `${MOD} Shift D`],
      ['Bcc', `${MOD} Shift B`],
      ['Replies to all', `${MOD} Shift E`],
      ['Attach', `${MOD} Shift A`],
      ['Bold', `${MOD} B`],
      ['Italic', `${MOD} I`],
      ['Code', `${MOD} E`],
      ['Indent list or code', 'Tab · Shift Tab'],
      ['Next field', 'Ctrl Tab · Ctrl Shift Tab'],
      ['Snippet', ';'],
      ['Make todo', 'D'],
    ],
  ],
  [
    'Folders',
    [
      ['Next / previous split', 'Tab · Shift Tab'],
      ['Important / Other', 'G I · G O'],
      ['Starred', 'G S'],
      ['Sent', 'G T'],
      ['Done', 'G E'],
      ['Reminders', 'G H'],
      ['All mail', 'G A'],
      ['Trash', 'G #'],
    ],
  ],
  [
    'Board',
    [
      ['Open board', '3'],
      ['Days / cards', '← → ↑ ↓'],
      ['Next / previous card', 'Tab · Shift Tab'],
      ['Open todo', 'Enter'],
      ['Done', 'E'],
      ['New todo', 'D'],
      ['Move a day', 'Shift ← →'],
      ['Delete', '#'],
      ['This week', 'T'],
      ['Previous / next week', '- +'],
      ['Save', `${MOD} Enter`],
      ['Tick task (open todo)', 'Tab Space'],
      ['Open mail on todo or event', 'Tab Enter'],
    ],
  ],
  [
    'Calendar',
    [
      ['Day beside mail', '0'],
      ['Week', '2'],
      ['Back to mail', '1'],
      ['Create event', 'B'],
      ['Previous / next', '- +'],
      ['Next / previous event (week)', 'J K · ↓ ↑'],
      ['Open event (week)', 'Enter'],
      ['Today (week)', 'T'],
      ['Save event', `${MOD} Enter`],
      ['Answer event', 'Y M N'],
    ],
  ],
];

const KeysDialog = () => (
  <div class="scrim dim" data-a="close" onClick={on((e) => e.target === e.currentTarget && closeLayer())}>
    <div class="dlg" role="dialog" style="width:720px">
      <h2>keys</h2>
      <div class="keys">
        <For each={keyGroups()}>
          {([g, rows]) => (
            <section>
              <h5>{g}</h5>
              <For each={rows}>
                {([n, k]) => (
                  <div>
                    <span>{n}</span>
                    <span>
                      <Keys k={k.split(' ')} />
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
export const Layer = () => (
  <Show when={S.overlay} keyed>
    {(o) => (
      <>
        {o.kind === 'cmd' ? (
          <Palette o={o} />
        ) : o.kind === 'file' ? (
          <Viewer o={o} />
        ) : o.kind === 'keys' ? (
          <KeysDialog />
        ) : null}
      </>
    )}
  </Show>
);
