// The screens, as Solid components that read S (they follow it as it changes), and render(): call it
// after a change of screen, folder or conversation: it settles what that brings (the enter animation,
// the day beside an invitation), loads the calendar's days and puts the calendar's scroll back.

import type { JSX } from '@solidjs/web';
import { createMemo, createRenderEffect, createSignal, For, onCleanup, onSettled, Show, untrack } from 'solid-js';
import type { Answer, Invite as Inv, Person } from '../api.ts';
import { type Ed, mountEditor, nl } from '../editor.ts';
import { dayWord } from '../todos.ts';
import { dayStart } from '../when.ts';
import { runSearch } from './actions.ts';
import { Board, TodoPane } from './board.tsx';
import { answerInvite, ensureCalDay, formDay, invOf, meetingOf, readInvites, rsvpOf } from './calendar.ts';
import { ensureFolders, goto, gotoFolder, MOD, type Row as PaletteRow, paletteItems } from './commands.ts';
import { meAddr, resumeDraft, scheduleDraftSave, scheduled, startCompose } from './compose.ts';
import {
  type Conv,
  carbon,
  change,
  DESKTOP,
  type Composer as Draft,
  fileBits,
  fmtTime,
  groupOf,
  keyOf,
  LS,
  layer,
  linkify,
  listDate,
  M,
  type Mail1,
  minus,
  nameOf,
  now,
  type Overlay,
  on,
  openFile,
  plus,
  root,
  S,
  toasts,
  VIEWS,
} from './core.ts';
import { allSplits, counts, current, visible } from './data.ts';
import { press } from './events.ts';
import { ic } from './icons.tsx';
import { niceName, takeSugg } from './people.ts';
import { openSettings, Settings, SettingsPane } from './settings.tsx';
import { alwaysImages, imagesFrom, imagesOff, imagesOn, openThread, showImages, toggleMsg } from './thread.ts';
import { goBoard, openTodo, todosOf } from './todo.ts';
import { CalSide, DayPane, Week } from './week.tsx';

/** a line of the folder menu */
interface MenuItem {
  label: string;
  n?: number | '';
  keys: string[];
  run: () => void;
  folder?: boolean;
  settings?: boolean;
}

export function menuItems(): MenuItem[] {
  const c = counts();
  const base: MenuItem[] = [
    { label: 'Important · Other', n: c.important || 0, keys: ['G', 'I'], run: goto('inbox', 'important') },
    { label: 'Starred', keys: ['G', 'S'], run: goto('starred') },
    { label: 'Drafts', keys: ['G', 'D'], run: goto('drafts') },
    { label: 'Sent', keys: ['G', 'T'], run: goto('sent') },
    { label: 'Done', keys: ['G', 'E'], run: goto('done') },
    { label: 'Scheduled', n: scheduled().length || '', keys: [], run: goto('scheduled') },
    { label: 'Reminders', keys: ['G', 'H'], run: goto('reminders') },
    { label: 'Spam', keys: ['G', '!'], run: goto('spam') },
    { label: 'Trash', keys: ['G', '#'], run: goto('trash') },
    { label: 'All Mail', keys: ['G', 'A'], run: goto('all') },
  ];
  const own = (S.folders || []).map((f) => ({
    label: f.name,
    folder: true,
    keys: [],
    run: () => gotoFolder(f),
  }));
  return [...base, ...own, { label: 'Settings', keys: [MOD, ','], run: () => openSettings(), settings: true }];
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

const Keys = (props: { k?: string[] }) => <For each={props.k || []}>{(x) => <span class="key">{x}</span>}</For>;

function Menu() {
  const items = () => menuItems();
  return (
    <Show when={S.menu}>
      <div class="sidemenu-scrim" data-a="close-menu" onClick={press('close-menu')} />
      <nav class={['sidemenu', { fresh: S.menu?.fresh }]} aria-label="Folders">
        <div class="sm-head">{S.account?.email || ''}</div>
        <For each={items()} keyed={false}>
          {(it, i) => (
            <>
              {i === items().findIndex((x) => x.folder) && <div class="sm-sep">Folders</div>}
              {i === items().findIndex((x) => x.settings) && <div class="sm-gap" />}
              <button class={['sm-item', { on: i === S.menu?.sel }]} data-menu={i} onClick={on(() => runMenu(i))}>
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
            onClick={press('go-mail')}
            title="Mail (1)"
            aria-label="Mail"
          >
            <ic.mail />
          </button>
          <button
            class={{ on: S.screen === 'calendar' }}
            data-a="go-cal"
            onClick={press('go-cal')}
            title="Calendar (2)"
            aria-label="Calendar"
          >
            <ic.cal />
          </button>
          <button
            class={{ on: S.screen === 'board' }}
            data-a="go-board"
            onClick={press('go-board')}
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
        <button data-a="cal" onClick={press('cal')}>
          Calendar
        </button>
        <button data-a="go-board" onClick={press('go-board')}>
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

// A writing box (editor.ts) as a directive: ref={editor({ … })}. The view lives as long as its element, so a
// redraw keeps its caret and undo; a change to text() made elsewhere is pushed in, and a new key() (another
// composer) starts afresh. The placeholder is read once, when it mounts. Pushed in while drawing, as the
// textarea's value was: an onSettled after a change (a snippet's caret) finds the text in.
export function editor(o: {
  attrs: Record<string, string>;
  placeholder?: () => string;
  text: () => string;
  key?: () => unknown;
  set: (t: string) => void; // called inside change()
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
      onChange: (t) => change(() => o.set(t)),
    });
  };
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
        S.calDay = dayStart(v.start as number);
        M.calScroll = Math.max(0, (new Date(v.start as number).getHours() - 1) * 44);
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
  cb.scrollTop = M.calScroll ?? Math.max(0, (new Date().getHours() - 2) * 44);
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
            onClick={press('cal')}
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
            <button data-a="row-done" onClick={press('row-done', () => props.i)} title="Mark Done (E)">
              <ic.check />
            </button>
            <button data-a="row-remind" onClick={press('row-remind', () => props.i)} title="Remind Me (H)">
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
                    void openFile(t().folder, a.uid, a.name, 0, 'open');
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
            <button class="ibtn" data-a="keys" onClick={press('keys')} title="Shortcuts (?)">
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

// Splits a plain-text message into what was written and the quoted history below it.
const QUOTE =
  /^(?:On [^\n]{0,300}wrote:[ \t]*$|-{2,}\s*(?:Original Message|Alkuperäinen viesti)\s*-{2,}|_{8,}[ \t]*$|(?:From|Lähettäjä|Från|Von): [^\n]+\n(?:Sent|Date|Lähetetty|Skickat|Gesendet|To|Vastaanottaja): |>)/m;

function splitQuote(text: string) {
  const i = (text || '').search(QUOTE);
  return i > 0 ? [text.slice(0, i).trimEnd(), text.slice(i)] : [text || '', ''];
}

const HTML_QUOTE = /gmail_quote|type="?cite|divRplyFwdMsg|appendonsend|moz-cite-prefix/i;

const firstName = (p: Person | null | undefined) => {
  const n = (p?.name || '').replace(/^"|"$/g, '').trim();
  return n
    ? n.includes(',')
      ? n.split(',')[1].trim().split(' ')[0] || n
      : n.split(/\s+/)[0]
    : p?.address || 'Unknown';
};

const isMe = (p: Person | null | undefined) => !!p && (p.address || '').toLowerCase() === meAddr();

// ---------- a conversation ----------
// Data is always reached through S in the expression that shows it (S.msgs[i], not a kept
// message): reading S is what redraws it when it changes.
function Thread() {
  const onTodos = createMemo(() => todosOf(S.open?.id ?? ''));
  return (
    <div class="thread">
      <div class="thread-top">
        <button class="back" data-a="back" onClick={press('back')} title="Back (Esc)">
          <ic.back />
        </button>
      </div>
      <div class="tcol">
        <div class="thead">
          <h1>{S.open?.subject || '(no subject)'}</h1>
          <div class="tacts">
            <button class="ibtn" data-a="done" onClick={press('done')} title="Mark Done (E)">
              <ic.check />
            </button>
            <button class="ibtn" data-a="remind" onClick={press('remind')} title="Remind Me (H)">
              <ic.clock />
            </button>
            <button class="ibtn" data-a="cmd" onClick={press('cmd')} title="Command">
              <ic.cmd />
            </button>
            <button class="ibtn" data-a="prev" onClick={press('prev')} title="Previous conversation (K)">
              <ic.up />
            </button>
            <button class="ibtn" data-a="next" onClick={press('next')} title="Next conversation (J)">
              <ic.down />
            </button>
          </div>
        </div>
        {S.msgs.length ? (
          <For each={S.msgs}>{(_, i) => <Msg i={i()} />}</For>
        ) : (
          <div class="note" style="padding-left:36px">
            loading…
          </div>
        )}
        {onTodos().length ? (
          <div class="invite todo-of">
            <For each={onTodos()}>
              {(t) => (
                <div class="inv-row">
                  <span class="inv-q">todo</span>
                  <span class="inv-a">
                    <button
                      class="tb-link"
                      data-todo-of={t.id}
                      title="Open on board"
                      onClick={on(() => {
                        goBoard();
                        openTodo(t.id);
                      })}
                    >
                      {t.title}
                    </button>
                    <span class="tb-when">{t.done ? 'done' : dayWord(t.day, new Date(now()))}</span>
                  </span>
                </div>
              )}
            </For>
          </div>
        ) : null}
        {S.newer ? (
          <div class="newmsgs">
            <button data-a="show-new" onClick={press('show-new')} title="Show new messages (Shift+N)">
              {`${S.newer?.count > 1 ? `${S.newer.count} ` : ''}new mail. show`}
            </button>
          </div>
        ) : null}
        {S.composer ? (
          <Composer />
        ) : S.msgs.length ? (
          <div class="replybar">
            <button data-a="replyall" onClick={press('replyall')}>
              reply all <span class="key">Enter</span>
            </button>
            <button data-a="reply" onClick={press('reply')}>
              reply <span class="key">R</span>
            </button>
            <button data-a="forward" onClick={press('forward')}>
              forward <span class="key">F</span>
            </button>
            <button data-a="event" onClick={press('event')}>
              event <span class="key">B</span>
            </button>
            <button data-a="todo" onClick={press('todo')} title="Make todo (D)">
              todo <span class="key">D</span>
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

const snip = (text: unknown, n: number) =>
  (splitQuote(String(text || ''))[0] as string).replace(/\s+/g, ' ').slice(0, n);

function clickMsg(i: number) {
  if (S.msgs[i]?.draft) {
    return resumeDraft(i);
  }
  if (!S.expanded.has(i)) {
    toggleMsg(i);
  } else if (S.focus !== i) {
    S.focus = i;
    render();
  }
}
function Msg(props: { i: number }) {
  const m = () => S.msgs[props.i] || {};
  const focus = () => props.i === S.focus && !S.composer;
  return (
    <>
      {m().draft ? (
        <article
          class={['msg mrow draftrow', { focus: focus() }]}
          data-m={props.i}
          onClick={on(() => clickMsg(props.i))}
          title="Continue this draft (Enter)"
        >
          <span class="nm dr">draft</span>
          <span class="snip">
            {`to ${(m().to || []).map((p) => firstName(p)).join(', ') || '…'} · ${snip(m().text, 160)}`}
          </span>
          <span class="dt">{listDate(m().date)}</span>
        </article>
      ) : S.expanded.has(props.i) ? (
        <OpenMsg i={props.i} focus={focus()} />
      ) : (
        <article class={['msg mrow', { focus: focus() }]} data-m={props.i} onClick={on(() => clickMsg(props.i))}>
          <span class="nm">{isMe(m().from) ? 'Me' : firstName(m().from)}</span>
          <span class="snip">{snip(m().text, 220)}</span>
          <span class="dt">{listDate(m().date)}</span>
        </article>
      )}
    </>
  );
}

// ↩ ⤺ ↪ on a message answer that message: it takes the focus, so the reply quotes it
const answer = (i: () => number, mode: 'reply' | 'replyall' | 'forward') =>
  on((e: MouseEvent) => {
    e.stopPropagation();
    S.focus = i();
    startCompose(mode);
  });

function OpenMsg(props: { i: number; focus: boolean }) {
  const m = () => S.msgs[props.i] || {};
  const to = () => [...(m().to || []), ...(m().cc || [])].map((p) => p.name || p.address).join(', ');
  const parts = () => splitQuote(m().text);
  return (
    <article class={['msg open', { focus: props.focus }]} data-m={props.i} onClick={on(() => clickMsg(props.i))}>
      <div class="msg-h" onDblClick={on(() => toggleMsg(props.i))}>
        <span class="nm" title={m().from?.address}>
          {`${isMe(m().from) ? 'Me' : nameOf(m().from)}${to() ? ' ' : ''}`}
          {to() ? <span class="tolist">{`to ${to()}`}</span> : null}
        </span>
        <span class="macts">
          <button class="ibtn" data-a="reply" onClick={answer(() => props.i, 'reply')} title="Reply (R)">
            ↩
          </button>
          <button class="ibtn" data-a="replyall" onClick={answer(() => props.i, 'replyall')} title="Reply all (Enter)">
            ⤺
          </button>
          <button class="ibtn" data-a="forward" onClick={answer(() => props.i, 'forward')} title="Forward (F)">
            ↪
          </button>
        </span>
        <span class="dt">{m().pending ? 'Sending…' : listDate(m().date)}</span>
      </div>
      {m().invite ? <Invite i={props.i} /> : null}
      {imagesOff(m()) ? (
        <div class="imgbar">
          images off.
          <button data-a="load-images" onClick={on(() => showImages(m()))} title="Load Images (I)">
            show
          </button>
          <For each={imagesFrom(m())}>
            {(w) => (
              <button data-imgfrom={w} onClick={on(() => alwaysImages(w))}>
                {`always from ${w}`}
              </button>
            )}
          </For>
        </div>
      ) : null}
      <div class="body" data-b={props.i}>
        {m().html ? (
          <iframe
            ref={frame}
            sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
            title="Message"
            class={{ paper: DESIGNED.test(m().html as string) }}
            srcdoc={srcdoc(m(), props.i)}
          />
        ) : (
          <pre innerHTML={linkify(S.quotes.has(props.i) ? m().text : parts()[0])} />
        )}
      </div>
      {(m().html ? HTML_QUOTE.test(m().html as string) : !!parts()[1]) ? (
        <button
          class="dots"
          data-q={props.i}
          title="Show quoted text"
          onClick={on((e) => {
            e.stopPropagation();
            S.quotes = S.quotes.has(props.i) ? minus(S.quotes, props.i) : plus(S.quotes, props.i);
            render();
          })}
        >
          …
        </button>
      ) : null}
      {m().attachments?.length ? (
        <div class="atts">
          <For each={m().attachments}>
            {(a, j) => (
              // biome-ignore lint/a11y/useSemanticElements: it holds its own save button, and buttons can't nest
              // biome-ignore lint/a11y/useFocusableInteractive: it is (tabindex, lowercase in Solid)
              <div
                class="att"
                data-att={`${props.i}:${j()}`}
                onClick={on((e) => {
                  e.stopPropagation();
                  void openFile(m().folder, m().uid, a.filename, j(), 'open');
                })}
                role="button"
                tabindex="0"
                title={`open ${a.filename || 'file'}`}
              >
                <div class="att-name">{fileBits(a.filename, a.type).base}</div>
                <div class="att-foot">
                  <span class={['att-type', `t-${fileBits(a.filename, a.type).kind}`]}>
                    {fileBits(a.filename, a.type).ext}
                  </span>
                  <span class="att-size">{fileBits(a.filename, a.type).size(a.size)}</span>
                  <button
                    class="att-dl"
                    data-attsave={`${props.i}:${j()}`}
                    title="save to Downloads"
                    onClick={on((e) => {
                      e.stopPropagation();
                      void openFile(m().folder, m().uid, a.filename, j(), 'save');
                    })}
                  >
                    <ic.download />
                  </button>
                </div>
              </div>
            )}
          </For>
        </div>
      ) : null}
    </article>
  );
}

function Invite(props: { i: number }) {
  const v = (): Inv => S.msgs[props.i]?.invite || {};
  const row = (q: string, a: JSX.Element) => (
    <div class="inv-row">
      <span class="inv-q">{q}</span>
      <span class="inv-a">{a}</span>
    </div>
  );
  const when = () => {
    const opt = { weekday: 'long', day: 'numeric', month: 'long' } as const;
    const start = v().start as number;
    return v().allDay
      ? new Date(start).toLocaleDateString([], opt)
      : `${new Date(start).toLocaleString([], { ...opt, hour: 'numeric', minute: '2-digit' })} – ${fmtTime(v().end as number)}`;
  };
  const who = () => {
    const ppl = [v().organizer, ...(v().attendees || [])].filter(
      (p): p is { name: string; email: string } => !!p?.email,
    );
    return ppl
      .filter((p, k) => ppl.findIndex((q) => q.email.toLowerCase() === p.email.toLowerCase()) === k)
      .map((p) => (p.email.toLowerCase() === meAddr() ? 'Me' : p.name || p.email));
  };
  return (
    <>
      {v().pending ? (
        <div class="invite">
          {meetingOf(v().ews) === 'fail'
            ? row('rsvp', 'invite no load. open in outlook.')
            : S.cal.status && !S.cal.status.connected
              ? row(
                  'rsvp',
                  <>
                    {'outlook invite. need calendar. '}
                    <button class="inv-b" data-a="cal-connect" onClick={press('cal-connect')}>
                      connect
                    </button>
                  </>,
                )
              : row('rsvp', 'reading invite…')}
        </div>
      ) : (
        <div class={['invite', { off: v().cancelled }]}>
          {v().cancelled
            ? row('rsvp', 'event cancelled.')
            : row(
                'rsvp',
                <For each={['yes', 'maybe', 'no'] as Answer[]}>
                  {(x) => (
                    <button
                      class={['inv-b', { on: rsvpOf(v()) === x }]}
                      data-rsvp={`${props.i}:${x}`}
                      onClick={on((e) => {
                        e.stopPropagation();
                        void answerInvite(props.i, x);
                      })}
                      aria-pressed={rsvpOf(v()) === x ? 'true' : 'false'}
                    >
                      {x}
                    </button>
                  )}
                </For>,
              )}
          {row(
            'when',
            <button
              class="inv-when"
              data-invday={props.i}
              title="show day"
              onClick={on((e) => {
                e.stopPropagation();
                const inv = S.msgs[props.i]?.invite;
                if (!inv) {
                  return;
                }
                const start = inv.start as number;
                S.calDay = dayStart(start);
                M.calScroll = Math.max(0, (new Date(start).getHours() - 1) * 44);
                render();
              })}
            >
              {when()}
            </button>,
          )}
          {v().where ? row('where', v().where) : null}
          {who().length
            ? row('who', who().slice(0, 6).join(', ') + (who().length > 6 ? ` +${who().length - 6}` : ''))
            : null}
        </div>
      )}
    </>
  );
}

// Emails designed with their own backgrounds keep them on a white sheet; plain ones take the
// theme's colours so text an email sets to black stays readable in the dark theme.
const DESIGNED =
  /bgcolor\s*=|background(?:-color)?\s*:(?!\s*(?:transparent|none|inherit|initial|#fff(?:fff)?\b|white|rgba?\(\s*255\s*,\s*255\s*,\s*255))[^;"']+|background\s*=/i;

// keys pressed in an email go to the app; the frame grows to fit the email, again when an image in it
// loads late or the email's width changes (the window's, or the frame's scrollbar going once it fits).
// Not when its height does: a mail sized by the window (height:100%, 100vh) would grow without end.
function frame(f: HTMLIFrameElement) {
  const grow = () => {
    try {
      f.style.height = `${(f.contentDocument as Document).body.scrollHeight}px`;
    } catch {}
  };
  let width = 0;
  const ro = new ResizeObserver(([e]) => {
    if (e.contentRect.width !== width) {
      width = e.contentRect.width;
      requestAnimationFrame(grow); // a size changed inside the observer's own call is logged as an error
    }
  });
  f.addEventListener('load', () => {
    try {
      const d = f.contentDocument as Document;
      d.addEventListener('keydown', (ev) => {
        const copy = new KeyboardEvent('keydown', {
          key: ev.key,
          code: ev.code,
          shiftKey: ev.shiftKey,
          ctrlKey: ev.ctrlKey,
          metaKey: ev.metaKey,
          altKey: ev.altKey,
          bubbles: true,
          cancelable: true,
        });
        if (!document.dispatchEvent(copy)) {
          ev.preventDefault();
        }
      });
      d.addEventListener('load', grow, true); // an image's load doesn't bubble: caught on its way down
      ro.observe(d.documentElement);
      (f.contentWindow as Window).addEventListener('pagehide', () => ro.disconnect()); // else a page gone logs a loop error every frame
    } catch {}
    grow();
  });
}

// the email as a page of its own; it changes (and reloads) with the theme and the quoted-text fold
function srcdoc(m: Mail1, i: number) {
  const dark = carbon();
  const paper = DESIGNED.test(m.html as string); // emails with their own design get a white sheet; plain ones take the card's colours
  const themed = paper
    ? ''
    : `body *{color:inherit!important;background-color:transparent!important;border-color:${dark ? 'rgba(255,255,255,.15)' : 'rgba(0,0,0,.12)'}!important}body a,body a *{color:${dark ? '#7cc0ff' : '#1a5fa8'}!important}`;
  const fold = S.quotes.has(i)
    ? ''
    : `.gmail_quote,blockquote[type=cite],.moz-cite-prefix,.moz-cite-prefix~blockquote,#divRplyFwdMsg,#divRplyFwdMsg~*,#appendonsend~*{display:none!important}`;
  const bg = paper ? '#fff' : 'transparent';
  const fg = paper ? '#141413' : dark ? 'rgba(255,255,255,.9)' : '#141413';
  // The frame's color-scheme must match the page's, or the browser paints it white under dark-theme text.
  // Its own CSP comes first: the page's 'self' is every file: URL, so a mail could show local files.
  // Inline images are data: URLs (mailparser turns cid: into them); remote ones only once shown.
  // No <link>: CSP refuses its loads, but not a dns-prefetch, which would tell the sender the mail was read.
  // No frame either: a srcdoc frame is not fetched, so CSP lets it in, and its <link> is written &lt;link.
  return `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:${imagesOn(m) ? ' https:' : ''}; style-src 'unsafe-inline'"><meta charset="utf-8"><base target="_blank"><style>
        html{color-scheme:${dark && !paper ? 'dark' : 'light'}}html,body{background:${bg}!important;color:${fg}!important}body{margin:0;padding:${paper ? '16px' : '2px'};font:16px/24px -apple-system,"Segoe UI",sans-serif;overflow-wrap:anywhere}
        img{max-width:100%;height:auto}table{max-width:100%}a{color:${paper || !dark ? '#1a5fa8' : '#7cc0ff'}}${themed}${fold}</style></head><body>${(m.html as string).replace(/<(link|iframe|frame|object|embed)\b/gi, '<x-$1')}</body></html>`;
}

// ---------- writing: the reply under a conversation, or the compose page ----------
function Composer() {
  const c = (): Partial<Draft> => S.composer || {};
  return (
    <div class="composer">
      <div class="crow">
        <b>To</b>
        <input data-c="to" value={c().to ?? ''} autocomplete="off" aria-label="To" />
        {c().cc || c().showCc ? null : (
          <button class="ccbtn" data-a="showcc" onClick={press('showcc')} title={`Cc (${MOD}+Shift+C)`}>
            Cc
          </button>
        )}
        {c().bcc || c().showBcc || c().rta ? null : (
          <button class="ccbtn" data-a="showbcc" onClick={press('showbcc')} title={`Bcc (${MOD}+Shift+B)`}>
            Bcc
          </button>
        )}
        <button
          class={c().rta ? 'ccbtn on' : 'ccbtn'}
          data-a="rta"
          onClick={press('rta')}
          onMouseDown={(e) => e.preventDefault()}
          aria-pressed={c().rta ? 'true' : 'false'}
          title={`Replies go to all (${MOD}+Shift+E)`}
        >
          RTA
        </button>
        <Sugg field="to" />
      </div>
      {c().cc || c().showCc ? (
        <div class="crow">
          <b>Cc</b>
          <input data-c="cc" value={c().cc ?? ''} autocomplete="off" aria-label="Cc" />
          <Sugg field="cc" />
        </div>
      ) : null}
      {(c().bcc || c().showBcc) && !c().rta ? (
        <div class="crow">
          <b>Bcc</b>
          <input data-c="bcc" value={c().bcc || ''} autocomplete="off" aria-label="Bcc" />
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
      {c().quoteOf ? (
        <>
          <button
            class="dots"
            data-a="cquote"
            title={c().showQuote ? 'Hide quoted text' : 'Show quoted text (Tab)'}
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
                  title="remove"
                  aria-label={`remove ${f.name}`}
                  onClick={on(() => {
                    S.composer?.files?.splice(j(), 1);
                    render();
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
        <button class="primary" data-a="send" onClick={press('send')} title={`Send (${MOD}+Enter)`}>
          send
        </button>
        <button data-a="later" onClick={press('later')} title={`Send later (${MOD}+Shift+L)`}>
          later
        </button>
        <span class="grow" />
        <button class="ibtn" data-a="attach" onClick={press('attach')} title={`Attach (${MOD}+Shift+A)`}>
          <ic.clip />
        </button>
        <button class="ibtn" data-a="event" onClick={press('event')} title="Create event (B)">
          <ic.cal />
        </button>
        <button class="ibtn" data-a="discard" onClick={press('discard')} title={`Discard (${MOD}+Shift+D)`}>
          <ic.trash />
        </button>
      </div>
    </div>
  );
}

// the people suggested under a To / Cc / Bcc / guests field (people.js fills S.sugg)
export const Sugg = (props: { field: string }) => (
  <Show when={(S.sugg?.el.dataset.c || S.sugg?.el.dataset.e || S.sugg?.el.dataset.a) === props.field}>
    <div class="sugg" role="listbox">
      <For each={S.sugg?.items}>
        {(p, i) => (
          // biome-ignore lint/a11y/useFocusableInteractive: focus stays in the field; ↑ ↓ move the choice
          <div
            class={['sg', { on: i() === S.sugg?.i }]}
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
  </Show>
);

const ComposePage = () => (
  <div class="thread">
    <div class="thread-top">
      <button class="back" data-a="leave-compose" onClick={press('leave-compose')} title="Back (Esc)">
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
export function openCmd(mode = '') {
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

// icon (by name: ic is in icons.jsx, read when drawn), title, placeholder
const HEADS: Record<string, [keyof typeof ic, string, string]> = {
  move: ['cmd', 'move to', 'folder?'],
  copy: ['cmd', 'label', 'label?'],
  zero: ['check', 'get me to zero', 'how old?'],
  date: ['cal', 'jump to date', 'when? friday, dec 3, next week'],
  snippet: ['pen', 'use snippet', 'which?'],
  snipname: ['pen', 'new snippet', 'name?'],
  remind: ['clock', 'remind when', 'when? 8 am, 3 days, aug 7'],
  later: ['clock', 'send when', 'when? 8 am, 3 days, aug 7'],
  split: ['cmd', 'new split', 'words. like from:github.com'],
  attach: ['mail', 'attach mail', 'which? maya, poster, grant'],
};

const cmd = () => (S.overlay?.kind === 'cmd' ? S.overlay : null);

function Palette(props: { o: Extract<Overlay, { kind: 'cmd' }> }) {
  const head = () => HEADS[props.o.mode] || ['cmd', 'dude command', ''];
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
      ['Save', `${MOD} Enter`],
    ],
  ],
  [
    'Calendar',
    [
      ['Day beside mail', '0'],
      ['Week', '2'],
      ['Back to mail', '1'],
      ['Create event', 'B'],
      ['Previous / next', '- ='],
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
