// The mail list (a folder, a split, or search results) and the search page.

import { createMemo, For } from 'solid-js';
import type { Person } from '../api.ts';
import { recentSearches, runSearch, toggle } from './actions.ts';
import { tip } from './commands.ts';
import { meAddr } from './compose.ts';
import { Sugg } from './composer.tsx';
import { type Conv, groupOf, keyOf, listDate, nameOf, on, S, VIEWS } from './core.ts';
import { allSplits, counts, current, visible } from './data.ts';
import { press } from './events.ts';
import { ic } from './icons.tsx';
import { Lake } from './lake.tsx';
import { openFile } from './layer.tsx';
import { firstName } from './message.tsx';
import { openThread } from './thread.ts';

// ---------- a folder, a split, or search results ----------
const n150 = (x: number) => (x > 150 ? '150+' : x);

/** nothing left in this split of the inbox: the lake takes the screen, with no one's pane beside it */
export const inboxZero = () =>
  S.screen === 'list' && S.view === 'inbox' && !S.unreadOnly && !S.loading && !S.loadError && !visible().length;

export function List() {
  const v = createMemo(() => visible()); // once per change; the rows read it
  const c = createMemo(() => counts());
  const Head = () => (
    <header class="head">
      <button class="menu-btn" data-a="menu" onClick={press('menu')} title={tip('go-to-folder')}>
        <ic.menu />
      </button>
      {S.view === 'inbox' ? (
        <div class="splits">
          <For each={allSplits()}>
            {(sp) => (
              <button
                class={['split', { on: S.split === sp.id }]}
                data-split={sp.id}
                aria-current={S.split === sp.id ? 'true' : undefined}
                onClick={on(() => {
                  S.split = sp.id;
                  S.sel = 0;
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
          <button
            class="ibtn"
            data-a="close-search"
            onClick={press('close-search')}
            title="Close Search (Esc)"
            aria-label="Close Search (Esc)"
          >
            <ic.x />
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
          title={tip('toggle-calendar')}
        >
          <ic.cal />
        </button>
        <button class="ibtn" data-a="compose" onClick={press('compose')} title={tip('compose')}>
          <ic.pen />
        </button>
        <button class="ibtn" data-a="search" onClick={press('search')} title={tip('search')}>
          <ic.search />
        </button>
      </div>
    </header>
  );
  return (
    <>
      {inboxZero() ? (
        <Lake>
          <Head />
          <div class="say">
            <h2>inbox zero.</h2>
            <p>nothing left. go outside.</p>
          </div>
        </Lake>
      ) : (
        <>
          <Head />
          {v().length || S.loading ? (
            <div class="list">
              {v().length ? (
                <For each={v()}>{(_, i) => <Row v={v()} i={i()} />}</For>
              ) : (
                <div class="note">loading…</div>
              )}
            </div>
          ) : S.loadError ? (
            <div class="zero">
              <h2>cannot load folder.</h2>
              <button class="cal-btn" data-a="refresh" onClick={press('refresh')}>
                try again
              </button>
            </div>
          ) : (
            <div class="zero">
              <h2>{S.view === 'search' ? 'nothing.' : 'empty.'}</h2>
              <p>{S.view === 'search' ? 'try other words.' : 'nothing here.'}</p>
            </div>
          )}
        </>
      )}
    </>
  );
}

/** who a row shows: its recipients in Sent, Drafts and your own mail, else its sender */
export const rowWho = (t: Conv) =>
  S.view === 'sent' ||
  S.view === 'drafts' ||
  ((t.from?.address || '').toLowerCase() === meAddr() && (t.to || []).length)
    ? `to: ${(t.to || []).map((p: Person) => firstName(p)).join(', ')}`
    : nameOf(t.from);

type Att = NonNullable<Conv['atts']>[number];

function Row(props: { v: Conv[]; i: number }) {
  const t = () => props.v[props.i] || {};
  const group = () => groupOf(t().date);
  const file = () => t().atts?.[0];
  const who = () => rowWho(t());
  return (
    <>
      {group() && group() !== (props.i ? groupOf(props.v[props.i - 1].date) : null) ? (
        <div class="sep">{group()}</div>
      ) : null}
      <div
        class={['row', { sel: props.i === S.sel, unread: t().unread, picked: S.picked.has(t().id) }]}
        data-i={props.i}
        onClick={on(() => {
          S.sel = props.i;
          void openThread(current());
        })}
      >
        <span class="st" />
        {/* a column of its own, so who starts at one line down the list. Tab passes it: S stars */}
        <button
          class={['star', { on: t().starred }]}
          data-a="row-star"
          tabindex="-1"
          onClick={on((e) => {
            e.stopPropagation();
            S.sel = props.i;
            toggle('star', [t()]); // this row, whatever is picked
          })}
          title={tip('star')}
          aria-label={tip('star')}
          aria-pressed={t().starred ? 'true' : 'false'}
        >
          <ic.star />
        </button>
        <span class="from">
          <span class="who">
            {S.replyDrafts.has(keyOf(t())) ? <span class="dr">draft</span> : null}
            {S.replyDrafts.has(keyOf(t())) ? ` ${who()}` : who()}
          </span>
          {t().count > 1 ? <span class="cnt">{t().count}</span> : null}
        </span>
        <span class="ss">
          <span class="subj">{t().subject || '(no subject)'}</span>
          {t().snippet}
        </span>
        <span class="meta">
          {file() ? (
            <button
              class="rchip"
              data-ratt={`${props.i}:0`}
              title={`Open ${file()?.name}`}
              onClick={on((e) => {
                e.stopPropagation();
                const a = file() as Att;
                // its mail's Message-ID: a search row's file says it; a row's own mails have theirs in its order
                const mine = !a.folder || a.folder === t().folder,
                  mid = a.messageId ?? (mine ? t().mids?.[t().uids?.indexOf(a.uid as number) ?? -1] : undefined);
                void openFile(a.folder || t().folder, a.uid, a.name, 0, 'open', mid);
              })}
            >
              <ic.clip />
              <span class="rchip-name">{file()?.name}</span>
            </button>
          ) : null}
          {(t().atts || []).length > 1 ? <span class="rmore">{`+${(t().atts || []).length - 1}`}</span> : null}
          <span class="date">{listDate(t().date)}</span>
          <span class="acts">
            <button data-a="row-done" onClick={press('mark-done', () => props.i)} title={tip('mark-done')}>
              <ic.check />
            </button>
            <button data-a="row-remind" onClick={press('remind-me', () => props.i)} title={tip('remind-me')}>
              <ic.clock />
            </button>
            <button data-a="cmd" onClick={press('cmd', () => props.i)} title={tip('command')}>
              <ic.more />
            </button>
          </span>
        </span>
      </div>
    </>
  );
}

// ---------- search: its own page, with tips on the right; Enter searches the whole mailbox ----------
export const SearchPage = () => (
  <>
    <header class="head search-head">
      <input
        class="sq"
        data-a="sq"
        role="combobox"
        aria-autocomplete="list"
        aria-controls="sugg-sq"
        aria-expanded="false"
        placeholder="search"
        value={S.search?.q || ''}
        aria-label="Search"
      />
      <Sugg field="sq" />
      <button
        class="ibtn"
        data-a="close-search"
        onClick={press('close-search')}
        title="Close Search (Esc)"
        aria-label="Close Search (Esc)"
      >
        <ic.x />
      </button>
    </header>
    <div class="list">
      {recentSearches().length ? (
        <For each={recentSearches()}>
          {(q) => (
            <div class="recent" data-recent={q} onClick={on(() => runSearch(q))}>
              {q}
            </div>
          )}
        </For>
      ) : (
        <div class="note">
          type. hit Enter. <span class="wide">tricks on right.</span>
        </div>
      )}
    </div>
  </>
);

export const TIPS = [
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
