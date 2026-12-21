// A conversation as you read it: its messages, closed or open, an invitation's details and your answer, and a
// mail's HTML in a sandboxed frame.

import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, flush } from 'solid-js';
import type { Answer, Invite as Inv, Person } from '../api.ts';
import { dayWord } from '../todos.ts';
import { showTime } from './calendar.ts';
import { tip } from './commands.ts';
import { meAddr, resumeDraft, startCompose } from './compose.ts';
import { Composer } from './composer.tsx';
import {
  addrBeside,
  carbon,
  fileBits,
  firstOf,
  linkify,
  listDate,
  type Mail1,
  minus,
  nameOf,
  now,
  on,
  plus,
  S,
  spanText,
} from './core.ts';
import { InNotes } from './dudelinks.tsx';
import { press } from './events.ts';
import { ic } from './icons.tsx';
import { answerInvite, meetingOf, rsvpOf } from './invites.ts';
import { openFile } from './layer.tsx';
import { linkingTo } from './notes.ts';
import { alwaysFrom, alwaysImages, imagesOff, imagesOn, showImages, toggleMsg } from './thread.ts';
import { goBoard, openTodo, todosOf } from './todo.ts';

// Splits a plain-text message into what was written and the quoted history below it.
const QUOTE =
  /^(?:On [^\n]{0,300}wrote:[ \t]*$|-{2,}\s*(?:Original Message|Alkuperäinen viesti)\s*-{2,}|_{8,}[ \t]*$|(?:From|Lähettäjä|Från|Von): [^\n]+\n(?:Sent|Date|Lähetetty|Skickat|Gesendet|To|Vastaanottaja): |>)/m;

export function splitQuote(text: string) {
  const i = (text || '').search(QUOTE);
  return i > 0 ? [text.slice(0, i).trimEnd(), text.slice(i)] : [text || '', ''];
}

const HTML_QUOTE = /gmail_quote|type="?cite|divRplyFwdMsg|appendonsend|moz-cite-prefix/i;

/** core's firstOf, but a sender with no name shows the whole address, and no sender "unknown" */
export const firstName = (p: Person | null | undefined) =>
  p?.name?.replace(/"/g, '').trim() ? firstOf(p) : p?.address || 'unknown';

/** an odd From says so, unless all it shows is the header's own address */
const saysOdd = (m: Mail1) =>
  m.froms?.length !== 1 || m.froms[0]?.toLowerCase() !== (m.from?.address || '').toLowerCase();
const isMe = (p: Person | null | undefined) => !!p && (p.address || '').toLowerCase() === meAddr();
/** a name in the header and its rows: you are Me */
const nameShown = (p: Person | null | undefined) => (isMe(p) ? 'Me' : nameOf(p));

// ---------- a conversation ----------
// Data is always reached through S in the expression that shows it (S.msgs[i], not a kept
// message): reading S is what redraws it when it changes.
export function Thread() {
  const onTodos = createMemo(() => todosOf(S.open?.id ?? ''));
  const inNotes = createMemo(() =>
    linkingTo(
      'mail',
      S.msgs.flatMap((m) => m.messageId || []),
    ),
  );
  return (
    <div class="thread">
      <div class="thread-top">
        <button class="back" data-a="back" onClick={press('back')} title={tip('back')}>
          <ic.back />
        </button>
      </div>
      <div class="tcol">
        <div class="thead">
          <h1>{S.open?.subject || '(no subject)'}</h1>
          <div class="tacts">
            <button class="ibtn" data-a="done" onClick={press('mark-done')} title={tip('mark-done')}>
              <ic.check />
            </button>
            <button class="ibtn" data-a="remind" onClick={press('remind-me')} title={tip('remind-me')}>
              <ic.clock />
            </button>
            <button class="ibtn" data-a="cmd" onClick={press('cmd')} title={tip('command')}>
              <ic.cmd />
            </button>
            <button class="ibtn" data-a="prev" onClick={press('prev')} title={tip('previous-conversation')}>
              <ic.up />
            </button>
            <button class="ibtn" data-a="next" onClick={press('next')} title={tip('next-conversation')}>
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
                      title="Open on Board"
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
        <InNotes paths={inNotes()} />
        {S.newer ? (
          <div class="newmsgs">
            <button data-a="show-new" onClick={press('show-new')} title={tip('show-new')}>
              {`${S.newer?.count > 1 ? `${S.newer.count} ` : ''}new mail. show`}
            </button>
          </div>
        ) : null}
        {S.composer ? (
          <Composer />
        ) : S.msgs.length ? (
          <div class="replybar">
            <button data-a="replyall" onClick={press('reply-all')}>
              reply all <span class="key">Enter</span>
            </button>
            <button data-a="reply" onClick={press('reply')}>
              reply <span class="key">R</span>
            </button>
            <button data-a="forward" onClick={press('forward')}>
              forward <span class="key">F</span>
            </button>
            <button data-a="event" onClick={press('create-event')}>
              event <span class="key">B</span>
            </button>
            <button data-a="todo" onClick={press('todo-from-mail')} title={tip('todo-from-mail')}>
              todo <span class="key">D</span>
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export const snip = (text: unknown, n: number) =>
  (splitQuote(String(text || ''))[0] as string).replace(/\s+/g, ' ').slice(0, n);

function clickMsg(i: number) {
  if (S.msgs[i]?.draft) {
    return resumeDraft(i);
  }
  if (!S.expanded.has(i)) {
    toggleMsg(i);
  } else if (S.focus !== i) {
    S.focus = i;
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
          title="Continue Draft (Enter)"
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
  const parts = () => splitQuote(m().text);
  return (
    <article class={['msg open', { focus: props.focus }]} data-m={props.i} onClick={on(() => clickMsg(props.i))}>
      <div class="msg-h" onDblClick={on(() => toggleMsg(props.i))}>
        <span class="nm" title={m().from?.address}>
          {nameShown(m().from)}
        </span>
        <span class="macts">
          <button
            class="ibtn"
            data-a="reply"
            onClick={answer(() => props.i, 'reply')}
            title={tip('reply')}
            aria-label={tip('reply')}
          >
            ↩
          </button>
          <button
            class="ibtn"
            data-a="replyall"
            onClick={answer(() => props.i, 'replyall')}
            title={tip('reply-all')}
            aria-label={tip('reply-all')}
          >
            ⤺
          </button>
          <button
            class="ibtn"
            data-a="forward"
            onClick={answer(() => props.i, 'forward')}
            title={tip('forward')}
            aria-label={tip('forward')}
          >
            ↪
          </button>
        </span>
        <span class="dt">{m().pending ? 'sending…' : listDate(m().date)}</span>
      </div>
      <div class="people">
        <div class="inv-row">
          <span class="inv-q">from</span>
          <span class="inv-a">
            <span
              class={['who', { whole: !addrBeside(m().from) && !isMe(m().from) && !!m().from?.address }]}
              title={whole(m().from)}
            >
              {nameShown(m().from)}
            </span>
            {/* the real address beside the name, whole: a name can say anything. Not twice: a name that is it */}
            {addrBeside(m().from) || isMe(m().from) ? (
              <>
                {' '}
                <span class="addr">{m().from?.address}</span>
              </>
            ) : null}
          </span>
        </div>
        <People i={props.i} q="to" ppl={m().to} />
        <People i={props.i} q="cc" ppl={m().cc} />
        {isMe(m().from) ? <People i={props.i} q="bcc" ppl={m().bcc} /> : null}
      </div>
      {m().froms?.length ? (
        <div class="froms">
          {saysOdd(m()) ? 'odd from.' : null}
          <For each={m().froms?.slice(0, 10)}>{(a) => <span class="pill">{a}</span>}</For>
          {(m().froms?.length ?? 0) > 10 ? `+${(m().froms?.length ?? 0) - 10} more.` : null}
        </div>
      ) : null}
      {m().invite ? <Invite i={props.i} /> : null}
      {imagesOff(m()) ? (
        <div class="imgbar">
          images off.
          <button data-a="load-images" onClick={on(() => showImages(m()))} title={tip('load-images')}>
            show
          </button>
          <For each={alwaysFrom(m())}>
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
          title={S.quotes.has(props.i) ? 'Hide Quoted Text' : 'Show Quoted Text'}
          aria-label={S.quotes.has(props.i) ? 'Hide Quoted Text' : 'Show Quoted Text'}
          aria-expanded={S.quotes.has(props.i) ? 'true' : 'false'}
          onClick={on((e) => {
            e.stopPropagation();
            S.quotes = S.quotes.has(props.i) ? minus(S.quotes, props.i) : plus(S.quotes, props.i);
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
                  void openFile(m().folder, m().uid, a.filename, j(), 'open', m().messageId);
                })}
                role="button"
                tabindex="0"
                title={`Open ${a.filename || 'file'}`}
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
                    title="Save to Downloads"
                    onClick={on((e) => {
                      e.stopPropagation();
                      void openFile(m().folder, m().uid, a.filename, j(), 'save', m().messageId);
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

/** a name cut short in a row, whole on hover, with its address */
const whole = (p: Person | null | undefined) =>
  addrBeside(p) || isMe(p) ? `${nameShown(p)} <${p?.address}>` : p?.address || nameOf(p);

/** a To, Cc, Bcc or who row of mail i: each name, whole on hover with its address. Past 2 lines it folds, ending in
 * `+N more.`, which shows this row whole; Show All People shows all of the mail's. Not kept: opened again, it folds */
function People(props: { i: number; q: string; ppl: Person[] | undefined }) {
  const [mine, setMine] = createSignal(false);
  const all = () => mine() || S.allPeople.has(props.i);
  const [cut, setCut] = createSignal(Infinity); // how many show while it's folded
  const shownList = () => (all() ? props.ppl : props.ppl?.slice(0, cut())) ?? [];
  // the most names that fit in 2 lines with `+N more.` after them, tried on the page (names differ in width);
  // again when the row's width changes, not its height, which the fit itself changes.
  // ponytail: a list that changes while open keeps its count until the width changes; refit on its length if it matters
  const fold = (el: HTMLElement) => {
    let width = 0;
    const fits = () => el.getBoundingClientRect().height <= 2 * Number.parseFloat(getComputedStyle(el).lineHeight) + 1;
    const fit = () => {
      setCut(Infinity);
      flush();
      if (all() || fits()) {
        return;
      }
      let lo = 1;
      let hi = (props.ppl?.length ?? 1) - 1;
      while (lo < hi) {
        const k = Math.ceil((lo + hi) / 2);
        setCut(k);
        flush();
        if (fits()) {
          lo = k;
        } else {
          hi = k - 1;
        }
      }
      setCut(lo);
    };
    // not watched while it fits: a size changed in the observer's own call is logged as an error
    const ro = new ResizeObserver(([e]) => {
      if (el.isConnected && e.contentRect.width !== width) {
        width = e.contentRect.width;
        ro.unobserve(el);
        fit();
        requestAnimationFrame(() => ro.observe(el));
      }
    });
    ro.observe(el);
  };
  return (
    <>
      {props.ppl?.length ? (
        <div class="inv-row">
          <span class="inv-q">{props.q}</span>
          <span class="inv-a ppl" ref={fold}>
            <For each={shownList()}>
              {(p, k) => (
                <>
                  {k() ? ' ' : ''}
                  {/* the comma stays on its name's line, so no line starts with it */}
                  <span class="pp">
                    <span class="who" title={whole(p)}>
                      {nameShown(p)}
                    </span>
                    {k() < shownList().length - 1 ? ',' : ''}
                  </span>
                </>
              )}
            </For>
            {!all() && cut() < props.ppl.length ? (
              <button
                class="more"
                data-more={props.q}
                aria-label={`show ${props.ppl.length - cut()} more people`}
                onClick={(e) => {
                  e.stopPropagation();
                  setMine(true);
                }}
              >{`+${props.ppl.length - cut()} more.`}</button>
            ) : null}
          </span>
        </div>
      ) : null}
    </>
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
  const who = (): Person[] => {
    const ppl = [v().organizer, ...(v().attendees || [])].filter(
      (p): p is { name: string; email: string } => !!p?.email,
    );
    return ppl
      .filter((p, k) => ppl.findIndex((q) => q.email.toLowerCase() === p.email.toLowerCase()) === k)
      .map((p) => ({ name: p.name, address: p.email }));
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
                    <button class="inv-b" data-a="cal-connect" onClick={press('connect-calendar')}>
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
              title="Show Day"
              onClick={on((e) => {
                e.stopPropagation();
                const inv = S.msgs[props.i]?.invite;
                if (!inv) {
                  return;
                }
                showTime(inv.start as number);
              })}
            >
              {spanText({ start: v().start as number, end: v().end as number, allDay: v().allDay })}
            </button>,
          )}
          {v().where ? row('where', v().where) : null}
          <People i={props.i} q="who" ppl={who()} />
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
      // a line wider than the frame scrolls sideways: room for that scrollbar under the mail, not over its last line
      const d = f.contentDocument as Document,
        de = d.documentElement,
        bar = de.scrollWidth > de.clientWidth ? (f.contentWindow as Window).innerHeight - de.clientHeight : 0;
      f.style.height = `${d.body.scrollHeight + bar}px`;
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
        img{max-width:100%;height:auto}table{max-width:100%}pre{white-space:pre-wrap}a{color:${paper || !dark ? '#1a5fa8' : '#7cc0ff'}}${themed}${fold}</style></head><body>${(m.html as string).replace(/<(link|iframe|frame|object|embed)\b/gi, '<x-$1')}</body></html>`;
}
