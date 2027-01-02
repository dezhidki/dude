// ---------- updates ----------
// A new dude: looked for once a day (settings turns it off), said on the key bar, and shown with what changed, where you
// get it and restart into it (desktop/updates.ts does both). The browser demo has none: window.updates is missing there.

import { EditorState, Prec } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin } from '@codemirror/view';
import { createEffect, For, onCleanup, untrack } from 'solid-js';
import type { UpdateInfo } from '../api.ts';
import { mountEditor, setup } from '../editor.ts';
import { errText } from '../errors.ts';
import { liveMarks } from '../livemarks.ts';
import { liveTables } from '../livetables.ts';
import { linkPictures, linksIn } from '../notelinks.ts';
import { change, DAY, DESKTOP, LS, layer, M, mailing, on, S, toast } from './core.ts';
import { telling } from './invites.ts';
import { closeLayer, Keys } from './layer.tsx';
import { SET } from './settings.tsx';

/** the last check: when, the version that ran then, and the newer one it found. It says so on the key bar at the next
 * start too, with nothing asked */
interface Last {
  at: number;
  was?: string;
  out?: string | null;
  /** the version a restart was to put in: the next start tells when it did not */
  tried?: string;
}
const last = () => LS.get<Last>('update', { at: 0 });

const MB = (n: number) => Math.round(n / 1e6);
const open = () => S.overlay?.kind === 'update';

let heard = false;
/** what main knows, into S.update, with nothing asked of GitHub */
export async function readUpdate() {
  const u = window.updates;
  if (!u || S.update) {
    return;
  }
  if (!heard) {
    heard = true;
    u.onProgress((p) => change(() => Object.assign(S.update ?? {}, p)));
  }
  const i = await u.state().catch(() => null);
  if (i && !S.update) {
    change(() => {
      S.update = { ...i, busy: null, got: 0, size: 0, err: '' };
    });
    const { tried, ...l } = last();
    if (tried) {
      LS.cache('update', l);
      if (tried !== i.version) {
        toast(`update fail: ${tried} did not go in. this is still ${i.version}.`);
      }
    }
  }
}

/** one of main's calls, its answer shown; a failure said where the view shows it */
async function run(busy: 'check' | 'get', call: () => Promise<Partial<UpdateInfo>>, fail: string) {
  if (!S.update || S.update.busy) {
    return;
  }
  change(() => Object.assign(S.update ?? {}, { busy, err: '', got: 0, size: 0 }));
  let got: Partial<UpdateInfo> = {},
    err = '';
  try {
    got = await call();
  } catch (e) {
    err = /STOPPED/.test(errText(e)) ? '' : `${fail}: ${errText(e)}`;
  }
  change(() => Object.assign(S.update ?? {}, got, { busy: null, err }));
  if (err && busy === 'get' && !open()) {
    toast(err);
  }
}

const check = () =>
  run(
    'check',
    async () => {
      const i = await (window.updates as NonNullable<Window['updates']>).check();
      LS.cache('update', { at: Date.now(), was: i.version, out: i.newest } satisfies Last);
      return i;
    },
    'check fail',
  );

/** once a day; a check that fails says nothing, and the next hour tries again */
async function daily() {
  await readUpdate();
  if (SET().updates !== false && Math.abs(Date.now() - last().at) >= DAY) {
    await check();
  }
}
export function startUpdates() {
  setTimeout(daily, 15e3);
  setInterval(daily, 3600e3);
}

/** the update view, with a check; fresh: what was found since dude started will do */
export async function openUpdates(fresh = false) {
  change(() => {
    S.overlay = { kind: 'update' };
  });
  await readUpdate();
  if (!(fresh && S.update?.checked)) {
    await check();
  }
}

const get = () =>
  run(
    'get',
    async () => ({ ready: (await (window.updates as NonNullable<Window['updates']>).get()).ready }), // the notes stay as drawn
    'download fail',
  );

async function restart(): Promise<void> {
  const u = S.update;
  if (!u || u.busy) {
    return;
  }
  const wait = S.eventForm
    ? 'event not saved. save or close it, then press again.'
    : mailing() || telling.size || M.undo.some((x) => 'send' in x || 'answer' in x)
      ? 'mail or answer still going out. wait, then press again.'
      : '';
  if (wait) {
    change(() => Object.assign(S.update ?? {}, { err: wait }));
    // gone by itself: it is soon not so, and a press that says it again is seen
    setTimeout(() => change(() => S.update?.err === wait && Object.assign(S.update, { err: '' })), 3000);
    return;
  }
  const l = last();
  LS.cache('update', { ...l, tried: u.newest ?? undefined } satisfies Last);
  change(() => Object.assign(S.update ?? {}, { busy: 'restart', err: '' }));
  try {
    await window.updates?.restart(); // and dude closes
  } catch (e) {
    LS.cache('update', l);
    const i = await window.updates?.state().catch(() => null); // a bad file is gone: get it again
    change(() => Object.assign(S.update ?? {}, i, { busy: null, err: `update fail: ${errText(e)}` }));
  }
}

/** what the key bar says of a new version; '' nothing */
export function updateSaid(): string {
  const u = S.update,
    l = last(),
    v = u?.checked ? u.newest : u && l.was === u.version ? l.out : null;
  // checks off: no news, but what you got yourself still shows
  if (!v || !u || (SET().updates === false && !u.ready && u.busy !== 'get')) {
    return '';
  }
  return u.ready
    ? `${v} ready.`
    : u.busy === 'get'
      ? `getting ${v}: ${u.size ? Math.floor((100 * u.got) / u.size) : 0}%`
      : `${v} is out.`;
}

// a release's notes as a note reads, and read only. They are text from the network: the box draws text, never HTML, and
// loads no picture (each is a link). A web link is a real one: Tab reaches it, and it opens in the browser
const webLinks = Prec.highest(
  ViewPlugin.define(
    (v) => ({
      links: Decoration.set(
        linksIn(v.state.doc.toString()).flatMap((l) =>
          l.url && /^https?:\/\//.test(l.url)
            ? [
                Decoration.mark({
                  tagName: 'a',
                  attributes: { href: l.url, target: '_blank', rel: 'noopener' },
                }).range(l.from, l.to),
              ]
            : [],
        ),
      ),
    }),
    { decorations: (p) => p.links },
  ),
);
function Notes(props: { text: string }) {
  let end = () => {};
  onCleanup(() => end());
  return (
    <div
      class="nt-body editor"
      ref={(el) => {
        end = mountEditor(el, {
          doc: untrack(() => linkPictures(props.text)), // other notes are another box
          attrs: { role: 'document', 'aria-label': 'What changed', spellcheck: 'false' },
          onChange: () => {},
          extensions: [
            webLinks,
            liveTables,
            setup,
            EditorView.editable.of(false),
            EditorState.readOnly.of(true),
            liveMarks,
          ],
        }).destroy;
      }}
    />
  );
}

const SCROLL: Record<string, number> = {
  ArrowDown: 40,
  ArrowUp: -40,
  ' ': 0.9,
  PageDown: 0.9,
  PageUp: -0.9,
  Home: -1e9,
  End: 1e9,
};
const dialog = () => layer.querySelector<HTMLElement>('.upd');
/** the view's keys: Enter presses its main button, ↓ ↑, Space and Page Down scroll what changed, ← → its wide tables,
 * Tab stays in it, Esc closes it (a download goes on) */
export function updateKey(e: KeyboardEvent) {
  const onButton = /^(A|BUTTON)$/.test((e.target as HTMLElement).tagName);
  if (e.key === 'Escape') {
    e.preventDefault();
    closeLayer();
  } else if (e.key === 'Enter' && !onButton) {
    e.preventDefault();
    if (!e.repeat) {
      dialog()?.querySelector<HTMLElement>('.btn-main')?.click();
    }
  } else if (SCROLL[e.key] && !(e.key === ' ' && onButton)) {
    const el = dialog()?.querySelector('.upd-notes'),
      by = SCROLL[e.key] * (e.key === ' ' && e.shiftKey ? -1 : 1);
    e.preventDefault();
    el?.scrollBy({ top: Math.abs(by) < 1 ? by * el.clientHeight : by });
  } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault();
    for (const el of dialog()?.querySelectorAll('.cm-table') ?? []) {
      el.scrollBy({ left: e.key === 'ArrowLeft' ? -40 : 40 });
    }
  } else if (e.key === 'Tab') {
    const all = [...(dialog()?.querySelectorAll<HTMLElement>('a[href], button') ?? [])],
      at = all.indexOf(document.activeElement as HTMLElement) + (e.shiftKey ? -1 : 1);
    e.preventDefault();
    (all[at] ?? all.at(e.shiftKey ? -1 : 0))?.focus();
  }
}

const up = () => S.update;
const notes = () => up()?.notes.filter((r) => r.notes) ?? [];
const title = () => {
  const u = up();
  return u?.newest
    ? `${u.newest} ${u.ready ? 'ready' : 'is out'}.`
    : u?.checked
      ? 'dude is up to date.'
      : updateSaid() || 'updates';
};
const Page = (props: { main?: boolean }) => (
  <a class={props.main ? 'btn-main' : 'upd-b'} href={up()?.url} target="_blank" rel="noopener">
    release page
    {props.main ? <Keys k={['Enter']} /> : null}
  </a>
);

export const UpdateDialog = () => {
  // the button pressed goes as its work starts: the focus stays in the view
  createEffect(
    () => [up()?.busy, up()?.ready],
    () => {
      if (document.activeElement === document.body) {
        dialog()?.focus();
      }
    },
  );
  return (
    <div class="scrim dim" onClick={on((e: MouseEvent) => e.target === e.currentTarget && closeLayer())}>
      <div class="dlg upd" role="dialog" aria-modal="true" aria-label={title()} tabindex="-1">
        <h2>{title()}</h2>
        <p class="hint" role="status">
          {up() ? `this is ${up()?.version}.` : ''}
          {up()?.newest && !up()?.install ? ' dude cannot update itself here. get it from its page.' : ''}
          {up()?.busy === 'get' ? ' getting new one.' : ''}
          {up()?.ready
            ? ' new one is here. restart: dude closes, then comes back. quit with no restart: get it again.'
            : ''}
        </p>
        {notes().length ? (
          <section class="upd-notes" aria-label="What changed">
            <For each={notes()}>
              {(r) => (
                <article>
                  <h3>{r.version}</h3>
                  <Notes text={r.notes} />
                </article>
              )}
            </For>
          </section>
        ) : null}
        {up()?.err ? (
          <p class="upd-err" role="alert">
            {up()?.err}
          </p>
        ) : null}
        {up()?.busy === 'check' || up()?.busy === 'restart' ? (
          <p class="hint upd-wait" role="status">
            {up()?.busy === 'check' ? 'asking github…' : 'restarting…'}
          </p>
        ) : null}
        {up()?.busy === 'get' ? (
          <div class="upd-get">
            <progress max={up()?.size || 1} value={up()?.got} aria-label="Download" />
            <span>{up()?.size ? `${MB(up()?.got ?? 0)} of ${MB(up()?.size ?? 0)} MB` : 'asking github…'}</span>
          </div>
        ) : null}
        <div class="upd-acts">
          {up()?.busy === 'get' ? (
            <button class="upd-b" data-a="update-cancel" onClick={on(() => void window.updates?.cancel())}>
              cancel
            </button>
          ) : up()?.busy ? null : !up()?.newest ? (
            // failed, it is what there is to do: Enter's
            <button class={up()?.err ? 'btn-main' : 'upd-b'} data-a="update-check" onClick={on(() => void check())}>
              check again {up()?.err ? <Keys k={['Enter']} /> : null}
            </button>
          ) : up()?.ready ? (
            <button class="btn-main" data-a="update-restart" onClick={on(() => void restart())}>
              restart <Keys k={['Enter']} />
            </button>
          ) : up()?.install ? (
            <button class="btn-main" data-a="update-get" onClick={on(() => void get())}>
              get it <Keys k={['Enter']} />
            </button>
          ) : (
            <Page main />
          )}
          {up()?.newest && !up()?.install ? null : up() ? <Page /> : null}
          <span class="hint">Esc closes.</span>
        </div>
      </div>
    </div>
  );
};

if (!DESKTOP) {
  // the smoke test stubs window.updates, then does what the timer does (tests/ui/smoke/updates.ts)
  Object.assign(window, { __dailyUpdate: daily });
}
