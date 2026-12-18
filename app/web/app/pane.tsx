// ---------- the pane on the right: the todo open, the day, search tips, the person you're reading, … ----------

import { For, onSettled } from 'solid-js';
import { TodoPane } from './board.tsx';
import { invOf } from './calendar.ts';
import { tip } from './commands.ts';
import { nameOf, on, root, S } from './core.ts';
import { current } from './data.ts';
import { press } from './events.ts';
import { ic } from './icons.tsx';
import { TIPS } from './list.tsx';
import { SettingsPane } from './settings.tsx';
import { openThread } from './thread.ts';
import { CalSide, DayPane } from './week.tsx';

/** what → reaches in the side pane: the day's events (not an invitation's own block: its box answers it), or the
 * sender's other mail */
export const PANE = '.pane [data-ev]:not([data-ev="inv"]), .contact [data-open]';
export const paneItems = () => [...root.querySelectorAll<HTMLElement>(PANE)];

export function Pane() {
  return (
    <>
      {S.screen === 'settings' ? (
        <SettingsPane />
      ) : S.todoForm ? (
        <TodoPane />
      ) : S.screen === 'notes' ? null : S.screen === 'board' ? (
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
                <ic.mail /> mail
              </div>
              <For each={S.threads.filter((x) => (x.from.address || '').toLowerCase() === addr()).slice(0, 4)}>
                {(x) => (
                  // a click opens it and leaves the keys with the mail (focus would keep them in the pane)
                  <div
                    class="it"
                    data-open={x.id}
                    tabindex="-1"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={on(() => openThread(x))}
                  >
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
