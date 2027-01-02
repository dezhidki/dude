// The app's shell, which puts the screens side by side (the list, a conversation, the pane, the calendar, …:
// each in its own .tsx), the sign-in screen, and what follows each change once it's drawn (settle): the day beside
// an event form or an invitation, the invitations read, the calendar's days loaded and its scroll put back.

import { createEffect, createMemo, createSignal, For, Show } from 'solid-js';
import { Board } from './board.tsx';
import { ensureCalDay, formDay, showTime } from './calendar.ts';
import { tip } from './commands.ts';
import { ComposePage } from './composer.tsx';
import { awayFromMail, change, DESKTOP, M, root, S, ticks } from './core.ts';
import { current, prefetch } from './data.ts';
import { press } from './events.ts';
import { ic } from './icons.tsx';
import { invOf, readInvites } from './invites.ts';
import { KeyBar } from './keybar.tsx';
import { List, SearchPage } from './list.tsx';
import { Menu } from './menu.tsx';
import { Thread } from './message.tsx';
import { NotesPage } from './notes.tsx';
import { Pane } from './pane.tsx';
import { Settings } from './settings.tsx';
import { updateSaid } from './updates.tsx';
import { HPX, Week } from './week.tsx';

// nothing is drawn till the start knows the first screen (the desktop app first asks for the account, then shows the
// inbox, not the sign-in screen)
const [shown, setShown] = createSignal(false);

function Shell() {
  // the screen as the slide-in counts it: another conversation, folder or split is another screen
  const key = createMemo(() => `${S.screen}|${S.screen === 'thread' ? S.open?.id : `${S.view}|${S.split}`}`);
  return (
    <>
      {S.authNeeded ? (
        <div class="authbar" role="alert">
          <span>
            sign-in for <b>{S.authNeeded?.email}</b> dead. mail stuck.
          </span>
          <button data-a="relogin" onClick={press('relogin')}>
            sign in again
          </button>
        </div>
      ) : null}
      <div class="shell">
        <nav class="rail" aria-label="Apps">
          <button
            class={{ on: !awayFromMail() }}
            data-a="go-mail"
            aria-current={!awayFromMail() ? 'page' : undefined}
            onClick={press('back-to-mail')}
            title={tip('back-to-mail')}
            aria-label="Mail"
          >
            <ic.mail />
          </button>
          <button
            class={{ on: S.screen === 'calendar' }}
            data-a="go-cal"
            aria-current={S.screen === 'calendar' ? 'page' : undefined}
            onClick={press('open-week')}
            title={tip('open-week')}
            aria-label="Week"
          >
            <ic.cal />
          </button>
          <button
            class={{ on: S.screen === 'board' }}
            data-a="go-board"
            aria-current={S.screen === 'board' ? 'page' : undefined}
            onClick={press('open-board')}
            title={tip('open-board')}
            aria-label="Board"
          >
            <ic.todo />
          </button>
          <button
            class={{ on: S.screen === 'notes' }}
            data-a="go-notes"
            aria-current={S.screen === 'notes' ? 'page' : undefined}
            onClick={press('open-notes')}
            title={tip('open-notes')}
            aria-label="Notes"
          >
            <ic.note />
          </button>
        </nav>
        <div class="work">
          <div class="cols">
            {/* a new screen (another conversation, folder or split) is new elements, and slides in */}
            <Show when={key()} keyed>
              {(_screen) => {
                // the screen slides or fades in once; what shows up in it later doesn't
                const [entered, setEntered] = createSignal(false);
                return (
                  <div
                    class={[
                      'main',
                      !entered() && (S.screen === 'thread' || S.screen === 'compose' ? 'enter-in' : 'enter-fade'),
                      { 'main-cal': S.screen === 'calendar' || S.screen === 'board' },
                    ]}
                    onAnimationEnd={() => setEntered(true)}
                  >
                    {S.screen === 'thread' ? (
                      <Thread />
                    ) : S.screen === 'compose' ? (
                      <ComposePage />
                    ) : S.screen === 'search' ? (
                      <SearchPage />
                    ) : S.screen === 'settings' ? (
                      <Settings />
                    ) : S.screen === 'calendar' ? (
                      <Week />
                    ) : S.screen === 'board' ? (
                      <Board />
                    ) : S.screen === 'notes' ? (
                      <NotesPage />
                    ) : (
                      <List />
                    )}
                  </div>
                );
              }}
            </Show>
            <Pane />
          </div>
          <KeyBar />
        </div>
      </div>
      <div class="tabbar">
        <button
          data-a="go-inbox"
          onClick={press('go-inbox')}
          aria-label="Inbox"
          aria-current={(S.screen === 'list' || S.screen === 'thread') && S.pane !== 'calendar' ? 'page' : undefined}
        >
          <ic.mail />
        </button>
        <button
          data-a="search"
          onClick={press('search')}
          aria-label="Search"
          aria-current={S.screen === 'search' ? 'page' : undefined}
        >
          <ic.search />
        </button>
        <button
          data-a="compose"
          onClick={press('compose')}
          aria-label="Compose"
          aria-current={S.screen === 'compose' ? 'page' : undefined}
        >
          <ic.pen />
        </button>
        <button
          data-a="cal"
          onClick={press('toggle-calendar')}
          aria-label="Calendar"
          aria-current={
            S.screen === 'calendar' || ((S.screen === 'list' || S.screen === 'thread') && S.pane === 'calendar')
              ? 'page'
              : undefined
          }
        >
          <ic.cal />
        </button>
        <button
          data-a="go-board"
          onClick={press('open-board')}
          aria-label="Board"
          aria-current={S.screen === 'board' ? 'page' : undefined}
        >
          <ic.todo />
        </button>
        <button
          data-a="go-notes"
          onClick={press('open-notes')}
          aria-label="Notes"
          aria-current={S.screen === 'notes' ? 'page' : undefined}
        >
          <ic.note />
        </button>
        <button
          data-a="cmd"
          class={{ news: !!updateSaid() }}
          onClick={press('cmd')}
          aria-label={`More ${updateSaid()}`.trim()}
        >
          <ic.more />
        </button>
      </div>
    </>
  );
}

export const App = () => {
  createEffect(ticks, () => queueMicrotask(settle)); // each change, once drawn
  createEffect(
    () => S.screen === 'signin',
    (on) => {
      document.body.classList.toggle('on-signin', on);
    },
  );
  return (
    <>
      <Show when={shown()}>{S.screen === 'signin' ? <Signin /> : <Shell />}</Show>
      <Menu />
    </>
  );
};

/** the start knows the first screen: draw it */
export function showApp() {
  change(() => setShown(true));
}

let ahead: string | undefined; // the highlighted mail last read ahead

/** What a change brings, once it's drawn: the calendar beside an event form shows its day, and beside an invitation
 * (once a conversation) its day and hour; the mail highlighted is read ahead, however it got there (J, a click, the one
 * before it gone); the invitations on screen are read, the calendar's days load and its scroll
 * comes back. It changes only what differs, so the next pass changes nothing */
function settle() {
  if (S.screen === 'signin') {
    return;
  }
  const day = S.eventForm ? formDay(S.eventForm) : null,
    inv = !S.eventForm && S.screen === 'thread' && S.open && M.invFor !== S.open.id ? invOf() : null;
  if ((day !== null && day !== S.calDay) || inv) {
    change(() => {
      if (day !== null) {
        S.calDay = day;
      } else if (inv && S.open) {
        M.invFor = S.open.id;
        showTime(inv.start as number);
      }
    });
  }
  const at = S.screen === 'list' ? current() : undefined;
  if (at?.id !== ahead) {
    ahead = at?.id;
    prefetch(at);
  }
  readInvites();
  if (S.screen === 'calendar' || S.screen === 'board' || S.pane === 'calendar' || S.eventForm || invOf()) {
    void ensureCalDay();
  }
  calScrollSetup();
}

// the .cal-b last set up: a scroll since (the wheel, a key's scrollIntoView) stays, unless code asked for another
let laid: Element | null = null;
function calScrollSetup() {
  const cb = root.querySelector('.cal-b');
  if (!cb || (cb === laid && M.calScroll === M.calKept)) {
    return;
  }
  laid = cb;
  cb.scrollTop = M.calScroll ?? Math.max(0, (new Date().getHours() - 2) * HPX);
  if (cb.scrollTop) {
    M.calScroll = cb.scrollTop; // where it ended up (the hours may not reach that far)
  }
  M.calKept = M.calScroll;
}

// ---------- sign in ----------
const Signin = () => (
  <div class="signin">
    <div class="signin-inner">
      <div class="logo" role="img" aria-label="dude">
        <For each={[...'dude']}>{(k) => <span class="key">{k}</span>}</For>
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: the page's one heading, styled as the prompt (an h1 would bring its own styles) */}
      <div class="prompt" role="heading" aria-level="1">
        <span>no super.</span> <span>just email.</span>
      </div>
      {S.more ? null : (
        <button class="btn-main" data-a="start" onClick={press('start')}>
          go <span class="key">Enter</span>
        </button>
      )}
      {S.more ? (
        <div class="signin-more">
          {DESKTOP ? (
            <>
              <input
                type="email"
                placeholder="you@uni.fi"
                aria-label="Email"
                data-a="email"
                value={S.email || ''}
                autocomplete="email"
              />
              <button data-a="signin-ms" onClick={press('signin-ms')}>
                microsoft sign in
              </button>
              <button data-a="signin-g" onClick={press('signin-g')}>
                google sign in
              </button>
              <p>signs in as thunderbird. works where only thunderbird is allowed.</p>
              <button data-a="demo" onClick={press('demo')}>
                try demo
              </button>
            </>
          ) : (
            <>
              <button data-a="demo" onClick={press('demo')}>
                try demo
              </button>
              <p>demo only. real mail needs the desktop app.</p>
            </>
          )}
        </div>
      ) : null}
    </div>
  </div>
);
