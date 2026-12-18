// The app's shell, which puts the screens side by side (the list, a conversation, the pane, the calendar, …:
// each in its own .tsx), the sign-in screen, and what follows each change once it's drawn (settle): the day beside
// an event form or an invitation, the invitations read, the calendar's days loaded and its scroll put back.

import { createEffect, createMemo, createSignal, Show } from 'solid-js';
import { Board } from './board.tsx';
import { ensureCalDay, formDay, invOf, readInvites, showTime } from './calendar.ts';
import { tip } from './commands.ts';
import { ComposePage } from './composer.tsx';
import { change, DESKTOP, M, redraws, root, S, ticks } from './core.ts';
import { press } from './events.ts';
import { ic } from './icons.tsx';
import { renderLayer } from './layer.tsx';
import { List, SearchPage } from './list.tsx';
import { Menu } from './menu.tsx';
import { Thread } from './message.tsx';
import { Pane } from './pane.tsx';
import { Settings } from './settings.tsx';
import { HPX, Week } from './week.tsx';

// core sits below the screens: it redraws through these
Object.assign(redraws, { render, renderLayer });

// render() has run once: before that nothing is drawn (at start the desktop app first asks for
// the account, then shows the inbox, not the sign-in screen)
const [rendered, setRendered] = createSignal(0);

function Shell() {
  // the screen as the slide-in counts it: another conversation, folder or split is another screen
  const key = createMemo(() => `${S.screen}|${S.screen === 'thread' ? S.open?.id : `${S.view}|${S.split}`}`);
  return (
    <>
      <div class="shell">
        <nav class="rail" aria-label="Apps">
          <button
            class={{ on: S.screen !== 'calendar' && S.screen !== 'board' }}
            data-a="go-mail"
            aria-current={S.screen !== 'calendar' && S.screen !== 'board' ? 'page' : undefined}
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
            <ic.check />
          </button>
        </nav>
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
                ) : (
                  <List />
                )}
              </div>
            );
          }}
        </Show>
        <Pane />
      </div>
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
      <div class="tabbar">
        <button data-a="go-inbox" onClick={press('go-inbox')}>
          Inbox
        </button>
        <button data-a="search" onClick={press('search')}>
          search
        </button>
        <button data-a="compose" onClick={press('compose')}>
          compose
        </button>
        <button data-a="cal" onClick={press('toggle-calendar')}>
          calendar
        </button>
        <button data-a="go-board" onClick={press('open-board')}>
          board
        </button>
        <button data-a="cmd" onClick={press('cmd')}>
          more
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
      <Show when={rendered()}>{S.screen === 'signin' ? <Signin /> : <Shell />}</Show>
      <Menu />
    </>
  );
};

/** the screen is ready to show (the start's first call: nothing is drawn before it) */
export function render() {
  change(() => setRendered((n) => n + 1));
}

/** What a change brings, once it's drawn: the calendar beside an event form shows its day, and beside an invitation
 * (once a conversation) its day and hour; the invitations on screen are read, the calendar's days load and its scroll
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
  readInvites();
  if (S.screen === 'calendar' || S.screen === 'board' || S.pane === 'calendar' || S.eventForm || invOf()) {
    void ensureCalDay();
  }
  calScrollSetup();
}

function calScrollSetup() {
  const cb = root.querySelector('.cal-b');
  if (!cb) {
    return;
  }
  cb.scrollTop = M.calScroll ?? Math.max(0, (new Date().getHours() - 2) * HPX);
  if (cb.scrollTop) {
    M.calScroll = cb.scrollTop; // where it ended up (the hours may not reach that far)
  }
}

// While an event is being written, the day beside it follows what's typed (the form and your
// cursor stay as they are).
export function refreshCal() {
  if (S.screen !== 'calendar' && !S.eventForm) {
    return render();
  }
  change(() => {
    S.calDay = (S.eventForm && formDay(S.eventForm)) ?? S.calDay;
  });
  void ensureCalDay();
}

export const renderSignin = render;

// ---------- sign in ----------
const Signin = () => (
  <div class="signin">
    <div class="signin-inner">
      <div class="logo">
        <span class="logo-mark">d</span>
        <span class="logo-word">dude</span>
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: the page's one heading, styled as the prompt (an h1 would bring its own styles) */}
      <div class="prompt" role="heading" aria-level="1">
        <span>no super.</span> <span>just email.</span>
      </div>
      <button class="btn-main" data-a="start" onClick={press('start')}>
        go
      </button>
      {S.more ? (
        <div class="signin-more">
          {DESKTOP ? (
            <>
              <input type="email" placeholder="you@uni.fi" data-a="email" value={S.email || ''} autocomplete="email" />
              <button data-a="signin-ms" onClick={press('signin-ms')}>
                microsoft sign in
              </button>
              <button data-a="signin-g" onClick={press('signin-g')}>
                google sign in
              </button>
              <p>sign in like thunderbird. uni say ok.</p>
              <button data-a="demo" onClick={press('demo')}>
                try demo
              </button>
            </>
          ) : (
            <>
              <button data-a="demo" onClick={press('demo')}>
                try demo
              </button>
              <p>demo only. real mail need desktop app.</p>
            </>
          )}
        </div>
      ) : null}
    </div>
  </div>
);
