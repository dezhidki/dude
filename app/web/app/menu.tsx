// The folder menu on the left (←): the inbox, your folders and settings, with their counts and keys.

import { For, Show } from 'solid-js';
import { scheduled } from './compose.ts';
import { change, FOLDERS, MOD, on, S } from './core.ts';
import { counts } from './data.ts';
import { press } from './events.ts';
import { ensureFolders, goto, gotoFolder } from './folders.ts';
import { Keys } from './layer.tsx';
import { render } from './render.tsx';
import { openSettings } from './settings.tsx';

/** a line of the folder menu */
interface MenuItem {
  label: string;
  /** the view it shows: the current one is told to a screen reader */
  view: string;
  n?: number | '';
  keys: string[];
  run: () => void;
  folder?: boolean;
  settings?: boolean;
}

export function menuItems(): MenuItem[] {
  const c = counts();
  const n: Record<string, number | ''> = { inbox: c.important || 0, scheduled: scheduled().length || '' };
  const base: MenuItem[] = FOLDERS.filter((f) => f.menu !== null).map((f) => ({
    label: f.menu ?? f.name,
    view: f.view,
    n: n[f.view],
    keys: f.key ? ['G', f.key] : [],
    run: goto(f.view, f.split),
  }));
  const own = (S.folders || []).map((f) => ({
    label: f.name,
    view: f.path,
    folder: true,
    keys: [],
    run: () => gotoFolder(f),
  }));
  return [
    ...base,
    ...own,
    { label: 'Settings', view: 'settings', keys: [MOD, ','], run: () => openSettings(), settings: true },
  ];
}

// The menu is laid over the screen and filled in place when the folders arrive, so it slides in
// once and nothing behind it blinks.
export function openMenu() {
  change(() => {
    S.menu = { sel: 0, fresh: true };
  });
  void ensureFolders();
}

export function runMenu(i: number) {
  const it = menuItems()[i];
  closeMenu();
  it?.run();
  if (S.screen === 'list') {
    render();
  }
}

export function closeMenu() {
  change(() => {
    S.menu = null;
  });
}

export function Menu() {
  const items = () => menuItems();
  return (
    <Show when={S.menu}>
      <div class="sidemenu-scrim" data-a="close-menu" onClick={press('close-menu')} />
      <nav class={['sidemenu', { fresh: S.menu?.fresh }]} aria-label="Folders">
        <div class="sm-head">{S.account?.email || ''}</div>
        <For each={items()} keyed={false}>
          {(it, i) => (
            <>
              {i === items().findIndex((x) => x.folder) && <div class="sm-sep">folders</div>}
              {i === items().findIndex((x) => x.settings) && <div class="sm-gap" />}
              <button
                class={['sm-item', { on: i === S.menu?.sel }]}
                data-menu={i}
                aria-current={it().view === (S.screen === 'settings' ? 'settings' : S.view) ? 'page' : undefined}
                onClick={on(() => runMenu(i))}
              >
                <span>
                  {it().n ? `${it().label} ` : it().label}
                  {it().n ? <span class="n">{(it().n as number) > 150 ? '150+' : it().n}</span> : null}
                </span>
                <span class="sm-keys">
                  {it().keys.length === 2 && it().keys[0] === 'G' ? (
                    <>
                      <span class="key">G</span>
                      <small>then</small>
                      <span class="key">{it().keys[1]}</span>
                    </>
                  ) : (
                    <Keys k={it().keys} />
                  )}
                </span>
              </button>
            </>
          )}
        </For>
      </nav>
    </Show>
  );
}
