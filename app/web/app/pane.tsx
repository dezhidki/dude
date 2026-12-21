// ---------- the pane on the right: the todo open, the day, search tips, the person you're reading, … ----------

import { createEffect, createMemo, createSignal, For, onSettled } from 'solid-js';
import type { Thread } from '../api.ts';
import { titleOf } from '../notelinks.ts';
import { searchFor } from './actions.ts';
import { TodoPane } from './board.tsx';
import { tip } from './commands.ts';
import { meAddr } from './compose.ts';
import { afterChange, B, change, keyOf, listDate, nameOf, on, root, S, todoShown } from './core.ts';
import { current, mailEra, readIndex } from './data.ts';
import { openNoteFrom } from './dudelinks.tsx';
import { press } from './events.ts';
import { ic } from './icons.tsx';
import { invOf } from './invites.ts';
import { TIPS } from './list.tsx';
import { linkingTo } from './notes.ts';
import { SettingsPane } from './settings.tsx';
import { FREEMAIL, openThread, plainAddr } from './thread.ts';
import { CalSide, DayPane } from './week.tsx';

/** what → reaches: the reader's in notes, then in the side pane the day's events (not an invitation's own block: its
 * box answers it), or the sender's other mail, its searches and in notes */
export const PANE =
  '.thread .in-notes [data-note], .pane [data-ev]:not([data-ev="inv"]), .contact [data-open], .contact [data-q], .contact [data-note]';
/** the rows → J K reach: none hidden (the pane is not shown at 1200 px or less) */
export const paneItems = () => [...root.querySelectorAll<HTMLElement>(PANE)].filter((e) => e.checkVisibility());

/** the sender's domain the pane offers to search: none for an address that isn't plain, for free mail, where millions
 * send from, nor for your own */
export function searchDomain(address: string | undefined) {
  const a = (address || '').toLowerCase(),
    d = a.slice(a.indexOf('@') + 1);
  return !plainAddr(a) || FREEMAIL.test(d) || d === meAddr().split('@')[1] ? '' : d;
}

/** the mail the side pane shows the sender of: the one open, else the one highlighted (not a picked one) */
export const paneMail = () => (S.screen === 'thread' ? S.open : current());
const paneKey = () => {
  const m = paneMail();
  return m ? keyOf(m) : '';
};
// the person a dude link pinned, let go once another mail is the pane's (J, K, a click): K back finds the sender again
afterChange.run = () => {
  if (S.person && S.person.at !== paneKey()) {
    S.person = null;
  }
};

export function Pane() {
  return (
    <>
      {S.screen === 'settings' ? (
        <SettingsPane />
      ) : todoShown() ? (
        <TodoPane />
      ) : S.screen === 'notes' ? null : S.screen === 'board' ? (
        <CalSide />
      ) : S.screen === 'calendar' || (S.pane === 'calendar' && !S.person) || S.eventForm || invOf() ? (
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
  const t = paneMail;
  // the person a dude link pinned, while the pane's mail is the one it was pinned beside; else the mail's sender
  const who = () => {
    const p = S.person;
    return p && p.at === paneKey() ? p.who : t()?.from;
  };
  const addr = createMemo(() => (who()?.address || '').toLowerCase());
  const plain = () => plainAddr(addr()); // anything else gets the folder's rows alone: a search could misread it
  const domain = () => searchDomain(addr());
  const notes = createMemo(() => linkingTo('person', addr() ? [addr()] : []));
  // The sender's newest mail in any folder, asked of the local index alone (the demo is all local): the server's
  // search would queue the mail you open behind it. Asked once the pane rests on a sender (J held through mail asks
  // for none it passes by), again each time it comes back to them and each time the mail changes (a list loaded, a
  // move done), so mail moved or thrown away never stays. The folder's own mail from them always joins in: all of it
  // without the index, the part not in it yet while it fills. "none" waits for the index's whole answer. An index
  // that holds no mail (it failed to open, or is just on) is not asked: the server would answer in its place.
  const canAsk = () => !B.indexStatus || (!!S.index?.on && S.index.mails > 0);
  const want = createMemo(() => (plain() ? `${meAddr()}|${addr()}` : ''));
  const [found, setFound] = createSignal<{ k: string; threads: Thread[]; whole: boolean }>();
  createEffect(
    () => ({ k: want(), a: addr(), era: mailEra() }),
    ({ k, a }) => {
      if (!k) {
        return;
      }
      let gone = false; // the pane moved on: a late answer is not this one's
      const rest = setTimeout(async () => {
        if (B.indexStatus) {
          await readIndex(); // as it is now, and the account's own
        }
        if (!gone && canAsk()) {
          B.search(`from:${a}`, true)
            .then((r) => gone || change(() => setFound({ k, threads: r.threads, whole: !r.partial })))
            .catch(() => {});
        }
      }, 150);
      return () => {
        gone = true;
        clearTimeout(rest);
      };
    },
  );
  const answered = () => (found()?.k === want() ? found() : undefined);
  const rows = () => {
    const o = t(),
      theirs = (answered()?.threads ?? [])
        .concat(S.threads)
        .filter((x) => (x.from.address || '').toLowerCase() === addr()),
      byKey = new Map(theirs.map((x) => [keyOf(x), x])); // the folder's row over the index's: it is the newer copy
    if (o) {
      byKey.delete(keyOf(o));
    }
    return [...byKey.values()].sort((x, y) => y.date - x.date).slice(0, 5);
  };
  return (
    <aside class="pane contact-pane">
      {who() ? (
        <>
          <div class="contact">
            <div class="nm">{nameOf(who())}</div>
            <div class="em">{who()?.address}</div>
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
              {answered()?.whole && !rows().length ? <div class="none">no other mail from them.</div> : null}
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
            {notes().length ? (
              <div class="sec">
                <div class="sec-h">
                  <ic.note /> in notes
                </div>
                <For each={notes()}>
                  {(p) => (
                    <button
                      class="it"
                      data-note={p}
                      tabindex="-1"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => void openNoteFrom(p)}
                    >
                      <span class="subj">{titleOf(p)}</span>
                    </button>
                  )}
                </For>
              </div>
            ) : null}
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
