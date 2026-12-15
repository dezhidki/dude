// The screens, as Solid components that read S (they follow it as it changes), and render(): call it
// after a change of screen, folder or conversation: it settles what that brings (the enter animation,
// the day beside an invitation), loads the calendar's days and puts the calendar's scroll back.

import { createSignal, For, onSettled, Show } from 'solid-js';
import { Board, TodoPane } from './board.tsx';
import { ensureCalDay, formDay, invOf, readInvites, showTime } from './calendar.ts';
import { ComposePage } from './composer.tsx';
import { change, DESKTOP, M, nameOf, on, redraws, root, S } from './core.ts';
import { current } from './data.ts';
import { press } from './events.ts';
import { ic } from './icons.tsx';
import { renderLayer } from './layer.tsx';
import { List, SearchPage, TIPS } from './list.tsx';
import { Menu } from './menu.tsx';
import { Thread } from './message.tsx';
import { Settings, SettingsPane } from './settings.tsx';
import { openThread } from './thread.ts';
import { CalSide, DayPane, HPX, Week } from './week.tsx';

// core sits below the screens: it redraws through these
Object.assign(redraws, { render, renderLayer });

// render() has run once: before that nothing is drawn (at start the desktop app first asks for
// the account, then shows the inbox, not the sign-in screen)
const [rendered, setRendered] = createSignal(0);

function Shell() {
  return (
    <>
      <div class="shell">
        <nav class="rail" aria-label="Apps">
          <button
            class={{ on: S.screen !== 'calendar' && S.screen !== 'board' }}
            data-a="go-mail"
            onClick={press('back-to-mail')}
            title="Mail (1)"
            aria-label="Mail"
          >
            <ic.mail />
          </button>
          <button
            class={{ on: S.screen === 'calendar' }}
            data-a="go-cal"
            onClick={press('open-week')}
            title="Calendar (2)"
            aria-label="Calendar"
          >
            <ic.cal />
          </button>
          <button
            class={{ on: S.screen === 'board' }}
            data-a="go-board"
            onClick={press('open-board')}
            title="Todo board (3)"
            aria-label="Todo board"
          >
            <ic.check />
          </button>
        </nav>
        {/* a new screen (another conversation, folder or split) is new elements, and slides in */}
        <Show when={S.lastScreen} keyed>
          {(_screen) => (
            <div class={['main', S.enter, { 'main-cal': S.screen === 'calendar' || S.screen === 'board' }]}>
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
          )}
        </Show>
        <Pane />
      </div>
      {S.authNeeded ? (
        <div class="authbar" role="alert">
          <span>
            login for <b>{S.authNeeded?.email}</b> dead. mail stuck.
          </span>
          <button data-a="relogin" onClick={press('relogin')}>
            login again
          </button>
        </div>
      ) : null}
      <div class="tabbar">
        <button data-a="go-inbox" onClick={press('go-inbox')}>
          Inbox
        </button>
        <button data-a="search" onClick={press('search')}>
          Search
        </button>
        <button data-a="compose" onClick={press('compose')}>
          Compose
        </button>
        <button data-a="cal" onClick={press('toggle-calendar')}>
          Calendar
        </button>
        <button data-a="go-board" onClick={press('open-board')}>
          Board
        </button>
        <button data-a="cmd" onClick={press('cmd')}>
          More
        </button>
      </div>
    </>
  );
}

export const App = () => (
  <>
    <Show when={rendered()}>{S.screen === 'signin' ? <Signin /> : <Shell />}</Show>
    <Menu />
  </>
);

function enterClass() {
  const k = `${S.screen}|${S.screen === 'thread' ? S.open?.id : `${S.view}|${S.split}`}`;
  const changed = k !== S.lastScreen;
  S.lastScreen = k;
  return changed ? (S.screen === 'thread' || S.screen === 'compose' ? 'enter-in' : 'enter-fade') : '';
}

export function render() {
  if (S.screen === 'signin') {
    return renderSignin();
  }
  change(() => {
    if (S.eventForm) {
      S.calDay = formDay(S.eventForm) ?? S.calDay;
    } else if (S.screen === 'thread' && S.open && M.invFor !== S.open.id) {
      const v = invOf();
      if (v) {
        M.invFor = S.open.id;
        showTime(v.start as number);
      }
    }
    if (S.menu) {
      S.menu.fresh = false; // a redraw lays it there again, without sliding
    }
    // the event form slides in once: on this redraw, not the next
    if (S.eventForm) {
      S.eventForm.fresh = S.eventForm.fresh === true ? 'drawn' : false;
    }
    S.enter = enterClass();
    readInvites();
    setRendered((n) => n + 1);
  });
  document.body.classList.remove('on-signin');
  if (S.screen === 'calendar' || S.screen === 'board' || S.pane === 'calendar' || S.eventForm || invOf()) {
    void ensureCalDay();
  }
  onSettled(calScrollSetup); // once the calendar is drawn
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

export function renderSignin() {
  document.body.classList.add('on-signin');
  change(() => setRendered((n) => n + 1));
}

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
                microsoft login
              </button>
              <button data-a="signin-g" onClick={press('signin-g')}>
                google login
              </button>
              <p>login like thunderbird. uni say ok.</p>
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

// ---------- the pane on the right: the todo open, the day, search tips, the person you're reading, … ----------
function Pane() {
  return (
    <>
      {S.todoForm ? (
        <TodoPane />
      ) : S.screen === 'board' ? (
        <CalSide />
      ) : S.screen === 'calendar' || S.pane === 'calendar' || S.eventForm || invOf() ? (
        S.screen === 'calendar' ? (
          <CalSide />
        ) : (
          <DayPane />
        )
      ) : S.screen === 'search' ? (
        <aside class="pane contact-pane">
          <div class="contact">
            <div class="nm">tricks</div>
            <div class="tips">
              <For each={TIPS}>
                {([a, b]) => (
                  <>
                    <b
                      data-tip={a}
                      onClick={on(() => {
                        const s = S.search;
                        if (s) {
                          s.q = (s.q ? `${s.q} ` : '') + a;
                        }
                        onSettled(() => {
                          root.querySelector<HTMLInputElement>('.sq')?.focus();
                        });
                      })}
                    >
                      {a}
                    </b>
                    <span>{b}</span>
                  </>
                )}
              </For>
            </div>
            {S.index?.on ? (
              <div class="note">
                {`index: ${S.index.mails.toLocaleString()} mails. ${S.index.done ? 'all here.' : `${S.index.pct}%. old mail come too.`}`}
              </div>
            ) : null}
          </div>
        </aside>
      ) : S.screen === 'settings' ? (
        <SettingsPane />
      ) : S.screen === 'compose' ? (
        <aside class="pane contact-pane">
          <div class="contact">
            <div class="nm">{S.account?.name || 'you'}</div>
            <div class="em">{S.account?.email || ''}</div>
          </div>
        </aside>
      ) : (
        <Contact />
      )}
    </>
  );
}

function Contact() {
  const t = () => (S.screen === 'thread' ? S.open : current());
  const addr = () => (t()?.from.address || '').toLowerCase();
  const domain = () => addr().split('@')[1] || '';
  return (
    <aside class="pane contact-pane">
      {t() ? (
        <>
          <div class="contact">
            <div class="nm">{nameOf(t()?.from)}</div>
            <div class="em">{t()?.from.address}</div>
            <div class="sec">
              <div class="sec-h">
                <ic.mail /> Mail
              </div>
              <For each={S.threads.filter((x) => (x.from.address || '').toLowerCase() === addr()).slice(0, 4)}>
                {(x) => (
                  <div class="it" data-open={x.id} onClick={on(() => openThread(x))}>
                    {x.subject || '(no subject)'}
                  </div>
                )}
              </For>
            </div>
            {domain() ? (
              <div class="sec">
                <div class="sec-h">
                  <ic.search />
                  {` ${domain()}`}
                </div>
              </div>
            ) : null}
          </div>
          <div class="pane-foot">
            <b>{S.account?.email || ''}</b>
            <button class="ibtn" data-a="keys" onClick={press('keyboard-shortcuts')} title="Shortcuts (?)">
              ?
            </button>
          </div>
        </>
      ) : (
        <div class="contact" />
      )}
    </aside>
  );
}
