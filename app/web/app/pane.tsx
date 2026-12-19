// ---------- the pane on the right: the todo open, the day, search tips, the person you're reading, … ----------

import { createEffect, createMemo, createSignal, For, onSettled } from 'solid-js';
import type { Thread } from '../api.ts';
import { searchFor } from './actions.ts';
import { TodoPane } from './board.tsx';
import { tip } from './commands.ts';
import { meAddr } from './compose.ts';
import { B, keyOf, listDate, nameOf, on, root, S } from './core.ts';
import { current, readIndex } from './data.ts';
import { press } from './events.ts';
import { ic } from './icons.tsx';
import { invOf } from './invites.ts';
import { TIPS } from './list.tsx';
import { SettingsPane } from './settings.tsx';
import { FREEMAIL, openThread, plainAddr } from './thread.ts';
import { CalSide, DayPane } from './week.tsx';

/** what → reaches in the side pane: the day's events (not an invitation's own block: its box answers it), or the
 * sender's other mail and its searches */
export const PANE = '.pane [data-ev]:not([data-ev="inv"]), .contact [data-open], .contact [data-q]';
export const paneItems = () => [...root.querySelectorAll<HTMLElement>(PANE)];

/** the sender's domain the pane offers to search: none for an address that isn't plain, for free mail, where millions
 * send from, nor for your own */
export function searchDomain(address: string | undefined) {
  const a = (address || '').toLowerCase(),
    d = a.slice(a.indexOf('@') + 1);
  return !plainAddr(a) || FREEMAIL.test(d) || d === meAddr().split('@')[1] ? '' : d;
}

export function Pane() {
  return (
    <>
      {S.screen === 'settings' ? (
        <SettingsPane />
      ) : S.todoForm ? (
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
  const addr = createMemo(() => (t()?.from.address || '').toLowerCase());
  const plain = () => plainAddr(addr()); // anything else gets no search: it could read as other search words
  const domain = () => searchDomain(addr());
  // The sender's newest mail in any folder: one search per sender while the pane is up, never one per redraw. Only
  // the local index is asked (the demo is all local): the server's search would queue the mail you open behind it.
  // Until it answers, or without the index, the folder's own mail from them.
  const canAsk = () => !B.indexStatus || !!S.index?.on;
  const [found, setFound] = createSignal(new Map<string, Thread[]>());
  const asked = new Set<string>();
  const key = () => `${meAddr()}|${addr()}`;
  onSettled(() => {
    if (B.indexStatus && S.index === undefined) {
      void readIndex();
    }
  });
  createEffect(
    () => (canAsk() && plain() ? key() : ''),
    (k) => {
      if (!k || asked.has(k)) {
        return;
      }
      asked.add(k);
      void B.search(`from:${k.split('|')[1]}`)
        .then((r) => setFound((m) => new Map(m).set(k, r.threads.slice(0, 6))))
        .catch(() => {});
    },
  );
  const rows = () => {
    if (!plain()) {
      return [];
    }
    const o = t();
    return (found().get(key()) ?? S.threads)
      .filter((x) => (x.from.address || '').toLowerCase() === addr() && !(o && keyOf(x) === keyOf(o)))
      .slice(0, 5);
  };
  return (
    <aside class="pane contact-pane">
      {t() ? (
        <>
          <div class="contact">
            <div class="nm">{nameOf(t()?.from)}</div>
            <div class="em">{t()?.from.address}</div>
            <div class="sec">
              <div class="sec-h">
                <ic.mail /> mail
              </div>
              <For each={rows()}>
                {(x) => (
                  // a click opens it and leaves the keys with the mail (focus would keep them in the pane)
                  <button
                    class="it"
                    data-open={x.id}
                    tabindex="-1"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={on(() => openThread(x))}
                  >
                    <span class="subj">{x.subject || '(no subject)'}</span> <span class="date">{listDate(x.date)}</span>
                  </button>
                )}
              </For>
              {found().has(key()) && !rows().length ? <div class="none">no other mail from them.</div> : null}
              {plain() ? (
                <button
                  class="find"
                  data-q="from"
                  tabindex="-1"
                  title={tip('mail-from-sender')}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={on(() => searchFor(`from:${addr()}`))}
                >
                  all from them.
                </button>
              ) : null}
            </div>
            {domain() ? (
              <div class="sec">
                <button
                  class="find sec-h"
                  data-q="domain"
                  tabindex="-1"
                  title={tip('mail-from-sender-domain')}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={on(() => searchFor(`domain:${domain()}`))}
                >
                  <ic.search />
                  {` ${domain()}`}
                </button>
              </div>
            ) : null}
          </div>
          <div class="pane-foot">
            <b>{S.account?.email || ''}</b>
            <button
              class="ibtn"
              data-a="keys"
              onClick={press('keyboard-shortcuts')}
              title={tip('keyboard-shortcuts')}
              aria-label={tip('keyboard-shortcuts')}
            >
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
