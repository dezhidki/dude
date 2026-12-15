// The screens, as Solid components that read S (they follow it as it changes), and render(): call it
// after a change of screen, folder or conversation: it settles what that brings (the enter animation,
// the day beside an invitation), loads the calendar's days and puts the calendar's scroll back.

import { createMemo, createSignal, For, onSettled, Show } from 'solid-js';
import type { Person } from '../api.ts';
import { runSearch } from './actions.ts';
import { Board, TodoPane } from './board.tsx';
import { ensureCalDay, formDay, invOf, readInvites, showTime } from './calendar.ts';
import { meAddr } from './compose.ts';
import { ComposePage, Sugg } from './composer.tsx';
import {
  type Conv,
  change,
  DESKTOP,
  fileBits,
  groupOf,
  keyOf,
  LS,
  listDate,
  M,
  MOD,
  nameOf,
  on,
  openFile,
  redraws,
  root,
  S,
  VIEWS,
} from './core.ts';
import { allSplits, counts, current, visible } from './data.ts';
import { press } from './events.ts';
import { ic } from './icons.tsx';
import { renderLayer } from './layer.tsx';
import { Menu } from './menu.tsx';
import { firstName, Thread } from './message.tsx';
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

// ---------- a folder, a split, or search results ----------
const n150 = (x: number) => (x > 150 ? '150+' : x);

function List() {
  const v = createMemo(() => visible()); // once per change; the rows read it
  const c = createMemo(() => counts());
  const zero = () => !S.loading && !v().length && S.view !== 'search' && !S.loadError;
  return (
    <>
      <header class="head">
        <button class="menu-btn" data-a="menu" onClick={press('menu')} title="Folders">
          <ic.menu />
        </button>
        {S.view === 'inbox' ? (
          <div class="splits">
            <For each={allSplits()}>
              {(sp) => (
                <button
                  class={['split', { on: S.split === sp.id }]}
                  data-split={sp.id}
                  onClick={on(() => {
                    S.split = sp.id;
                    S.sel = 0;
                    render();
                  })}
                >
                  {sp.name}
                  {c()[sp.id] ? <span class="n">{n150(c()[sp.id])}</span> : null}
                </button>
              )}
            </For>
          </div>
        ) : S.view === 'search' ? (
          <>
            <div class="splits">
              <span class="split on">
                {`search: ${S.search?.q || ''}`}
                <span class="n">{v().length}</span>
              </span>
            </div>
            <button class="ibtn" data-a="close-search" onClick={press('close-search')} title="Close search (Esc)">
              ✕
            </button>
          </>
        ) : (
          <div class="splits">
            <span class="split on">
              {VIEWS[S.view] || S.view}
              <span class="n">{v().length}</span>
            </span>
          </div>
        )}
        <div class="head-icons">
          <button
            class={['ibtn', { on: S.pane === 'calendar' }]}
            data-a="cal"
            onClick={press('toggle-calendar')}
            title="Calendar (0)"
          >
            <ic.cal />
          </button>
          <button class="ibtn" data-a="compose" onClick={press('compose')} title="Compose (C)">
            <ic.pen />
          </button>
          <button class="ibtn" data-a="search" onClick={press('search')} title="Search (/)">
            <ic.search />
          </button>
        </div>
      </header>
      {zero() ? (
        <div class="zero">
          <h2>{S.view === 'inbox' ? 'inbox zero.' : 'empty.'}</h2>
          <p>{S.view === 'inbox' ? 'nothing left. go outside.' : 'nothing here.'}</p>
        </div>
      ) : (
        <div class="list">
          {S.loading && !v().length ? (
            <div class="note">loading…</div>
          ) : v().length ? (
            <For each={v()}>{(_, i) => <Row v={v()} i={i()} />}</For>
          ) : S.loadError ? (
            <div class="note">folder no load.</div>
          ) : (
            <div class="note">nothing.</div>
          )}
        </div>
      )}
    </>
  );
}

function Row(props: { v: Conv[]; i: number }) {
  const t = () => props.v[props.i] || {};
  const group = () => groupOf(t().date);
  const atts = () => (t().atts || []).slice(0, 4);
  const who = () =>
    S.view === 'sent' ||
    S.view === 'drafts' ||
    ((t().from?.address || '').toLowerCase() === meAddr() && (t().to || []).length)
      ? `To: ${(t().to || []).map((p: Person) => firstName(p)).join(', ')}`
      : nameOf(t().from);
  return (
    <>
      {group() && group() !== (props.i ? groupOf(props.v[props.i - 1].date) : null) ? (
        <div class="sep">{group()}</div>
      ) : null}
      <div
        class={[
          'row',
          { sel: props.i === S.sel, unread: t().unread, picked: S.picked.has(t().id), 'with-atts': !!atts().length },
        ]}
        data-i={props.i}
        onClick={on(() => {
          S.sel = props.i;
          void openThread(current());
        })}
      >
        <span class="st" />
        <span class="from">
          {S.replyDrafts.has(keyOf(t())) ? <span class="dr">draft</span> : null}
          {S.replyDrafts.has(keyOf(t())) && t().starred ? ' ' : null}
          {t().starred ? <span class="star">★</span> : null}
          {S.replyDrafts.has(keyOf(t())) && !t().starred ? ` ${who()}` : who()}
          {t().count > 1 ? <span class="cnt">{t().count}</span> : null}
        </span>
        <span class="ss">
          <span class="subj">{t().subject || '(no subject)'}</span>
          {t().snippet}
        </span>
        <span class="meta">
          <span class="date">{listDate(t().date)}</span>
          <span class="acts">
            <button data-a="row-done" onClick={press('mark-done', () => props.i)} title="Mark Done (E)">
              <ic.check />
            </button>
            <button data-a="row-remind" onClick={press('remind-me', () => props.i)} title="Remind Me (H)">
              <ic.clock />
            </button>
            <button data-a="cmd" onClick={press('cmd', () => props.i)} title={`Command (${MOD}+K)`}>
              <ic.cmd />
            </button>
          </span>
        </span>
        {atts().length ? (
          <span class="ratts">
            <For each={atts()}>
              {(a, k) => (
                <button
                  class="rchip"
                  data-ratt={`${props.i}:${k()}`}
                  title={`open ${a.name}`}
                  onClick={on((e) => {
                    e.stopPropagation();
                    void openFile(a.folder || t().folder, a.uid, a.name, 0, 'open');
                  })}
                >
                  <span class={['att-type', `t-${fileBits(a.name, a.type).kind}`]}>{fileBits(a.name, a.type).ext}</span>
                  <span class="rchip-name">{fileBits(a.name, a.type).base}</span>
                </button>
              )}
            </For>
            {(t().atts || []).length > 4 ? <span class="rmore">{`+${(t().atts || []).length - 4}`}</span> : null}
          </span>
        ) : null}
      </div>
    </>
  );
}

// ---------- search: its own page, with tips on the right; Enter searches the whole mailbox ----------
const SearchPage = () => (
  <>
    <header class="head search-head">
      <input class="sq" data-a="sq" placeholder="search" value={S.search?.q || ''} aria-label="Search" />
      <Sugg field="sq" />
      <button class="ibtn" data-a="close-search" onClick={press('close-search')} title="Close (Esc)">
        ✕
      </button>
    </header>
    <div class="list">
      {LS.get('recent', []).length ? (
        <For each={LS.get('recent', [])}>
          {(q) => (
            <div class="recent" data-recent={q} onClick={on(() => runSearch(q))}>
              {q}
            </div>
          )}
        </For>
      ) : (
        <div class="note">type. hit Enter. tricks on right.</div>
      )}
    </div>
  </>
);

const TIPS = [
  ['from:nicole', 'from Nicole'],
  ['to:roman', 'to Roman'],
  ['"be brilliant"', 'contains "be brilliant"'],
  ['subject:lunch', 'subject contains "lunch"'],
  ['domain:example.com', 'from that domain'],
  ['has:attachment', 'has files'],
  ['filename:pdf', 'file name has pdf'],
  ['larger:5M', 'bigger than 5 mb'],
  ['cc:anna', 'anna in copy'],
  ['label:projects', 'in that folder'],
  ['in:sent', 'in Sent'],
  ['is:unread', 'unread conversations'],
  ['is:starred', 'starred conversations'],
  ['before:2025/06/01', 'before June 2025'],
  ['after:2025/06/01', 'June 2025 or later'],
  ['older_than:3d', 'more than 3 days ago'],
  ['newer_than:1m', '1 month ago or later'],
  ['-word', 'without that word'],
];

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
