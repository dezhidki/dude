// ---------- ai: a run ----------
// An ai: command's overlay: it asks what (ai: Ask), sends what the window shows, waits, and shows the plan. Enter
// accepts (Ctrl+Enter when a step sends or deletes), typed words revise it, Esc rejects. Accepted steps run in order
// through runCommand; one that fails stops the rest. The view stays: each step's toast says where its result went.

import { For } from 'solid-js';
import {
  exchange,
  keep,
  mailLine,
  type Offer,
  type Plan,
  type Recall,
  type Run,
  recall,
  risky,
  saysSend,
  sentLine,
  stepView,
  systemPrompt,
  type When,
} from '../aiplan.ts';
import { errText } from '../errors.ts';
import { spanOf, toTime } from '../inputs.ts';
import type { Piece } from '../textdiff.ts';
import { ask } from './ai.tsx';
import { buildContext, type Ctx } from './aicontext.ts';
import { calStatus } from './calendar.ts';
import { forgetGuests } from './commands/calendar.ts';
import { heldReply } from './commands/compose.ts';
import { COMMANDS, loadMails, mailRefusal, mailsOf, offers, readyStep, runCommand } from './commands.ts';
import {
  type AiOverlay,
  change,
  chord,
  DESKTOP,
  fullDate,
  LS,
  MOD,
  now,
  on,
  S,
  spanText,
  toast,
  untoast,
} from './core.ts';
import { noteSeen } from './notesteps.ts';
import { sigBlock } from './settings.tsx';

// the run's state that holds functions (readers, turns) lives here, not in the store; S.overlay only what shows
let run: Run | null = null,
  ctx: Ctx | null = null,
  plan: Plan | null = null,
  /** who each step of the plan mails, as it showed (null: no one); a step that would mail anyone else stops */
  shown: (string[] | null)[] = [],
  prompt = '',
  also: string[] = [],
  /** the typed line said send: steps that mail people are offered and run (saysSend) */
  send = false,
  /** the typed line is the mail's own words (Draft Reply): send counts only on its own (saysSend) */
  words = false,
  /** a new run, a revision or a close: an answer asked before it is dropped */
  token = 0,
  /** where Up and Down are in the lines sent before (HISTORY) */
  back: Recall = { at: -1, draft: '' };

/** the lines sent to ai: commands, asks and revisions, newest first: on this computer only (keep) */
const HISTORY = 'ai:history',
  lines = () => LS.get<string[]>(HISTORY, []);
export function clearAiHistory() {
  LS.del(HISTORY);
  toast('ai history cleared.');
}
/** a line sent: kept, and Up starts from the newest again */
function sent(line: string) {
  LS.cache(HISTORY, keep(lines(), line));
  back = { at: -1, draft: '' };
}

const ai = () => (S.overlay?.kind === 'ai' ? S.overlay : null);

/** opens an ai: command's overlay; with ask (its field's placeholder), it asks the user first. also: commands offered
 * though not where the window is now (send, after the plan's own reply step) */
export function startAi(c: { title: string; prompt: string; ask?: string; also?: string[]; words?: boolean }) {
  token++;
  ctx = buildContext(); // the window as it is now, before the overlay covers it
  run = null;
  plan = null;
  prompt = c.prompt;
  also = c.also ?? [];
  words = !!c.words;
  back = { at: -1, draft: '' };
  S.overlay = {
    kind: 'ai',
    title: c.title,
    phase: c.ask ? 'ask' : 'thinking',
    hint: c.ask ?? '',
    sent: '',
    answer: '',
    steps: [],
    risky: false,
    why: '',
    typed: '',
  };
  if (!c.ask) {
    begin('');
  }
}

/** line: what the user typed. The prompt alone does not stop a model, so with no send said a command that always
 * mails is not offered, a step that would mail is refused, or prepared for the user (an event's form) */
function begin(line: string) {
  run = {
    system: '',
    turns: [{ role: 'user', text: prompt + line }],
    offers: [],
    given: (ctx as Ctx).given,
    reads: 0,
    read: new Set(),
    refused: (s, before) => mailRefusal(send, s.command, s.inputs, before),
  };
  forgetGuests(); // who an event mails is loaded again in this run: one told before may have changed since
  said(saysSend(line, words));
  void think();
}

/** send said or not, from the first line or a revision: what the run offers and tells the model follows it */
function said(yes: boolean) {
  const r = run as Run,
    c = ctx as Ctx;
  send = yes;
  r.offers = offers(c.given, also, send);
  r.system = systemPrompt(r.offers, c.text, send, !!sigBlock());
}

async function think() {
  const n = ++token,
    r = run as Run,
    c = ctx as Ctx,
    live = () => n === token && S.overlay?.kind === 'ai';
  Object.assign(ai() as AiOverlay, {
    phase: 'thinking',
    typed: '',
    answer: '',
    steps: [],
    sent: sentLine(c.view, r.read, c.given),
  });
  let out: Awaited<ReturnType<typeof exchange>>;
  // whether the calendar is linked, asked beside the model: a repeat step needs it known, and only the week asked it
  const cal = calStatus();
  try {
    out = await exchange(
      r,
      (req) => (live() ? ask(req) : Promise.reject(new Error('ai stopped.'))), // gone: no more reads asked
      async (id) => (await c.readers.get(id)?.()) ?? 'nothing more. all of it is above.',
    );
    await cal;
    // each step's inputs put right (a note's name found), and who it mails, as the server has it (an event's guests),
    // before the plan shows them
    const steps = 'plan' in out && live() ? out.plan.steps : [];
    for (const [i, st] of steps.entries()) {
      try {
        const put = await readyStep(st.command, st.inputs, steps.slice(0, i));
        Object.assign(st.inputs, put);
        Object.assign(st.raw, put); // what shows is what runs
        if (send) {
          await loadMails(st.command, st.inputs);
        }
      } catch (e) {
        out = { why: `step ${i + 1}: ${errText(e)}` };
        break;
      }
    }
  } catch (e) {
    out = { why: errText(e) };
  }
  change(() => {
    const o = ai();
    if (!o || !live()) {
      return; // stopped, or another run's overlay: this answer is late
    }
    o.sent = sentLine(c.view, r.read, c.given);
    if ('why' in out) {
      o.phase = 'none';
      o.why = out.why;
      return;
    }
    plan = out.plan;
    const marks = risky(plan.steps, (id) => COMMANDS.find((x) => x.id === id)?.marked);
    o.answer = plan.answer;
    const steps = plan.steps,
      mails = steps.map((s, i) => mailsOf(s.command, s.inputs, steps.slice(0, i)));
    shown = mails.map((m) => m?.to ?? null); // with send, all loaded: a to still null stops its step when it runs
    o.steps = steps.map((s, i) => {
      // who it mails, by name; with no send said only a prepared step mails anyone (the rest are refused)
      const m = mails[i],
        told = m && (send ? mailLine(m.what, m.to ?? []) : `opens form filled. no ${m.what} till you save.`);
      return {
        // checked: offered
        ...stepView(s, r.offers.find((x) => x.id === s.command) as Offer, r.given, {
          before: s.command === 'change-note' ? noteSeen(String(s.inputs.target)).text : landsOn(s.command, i === 0),
          told,
          when,
        }),
        marked: !!marks[i] || (send && !!m),
      };
    });
    o.risky = o.steps.some((s) => s.marked);
    o.phase = 'plan';
  });
}

/** a step's time as dude writes it: a span as the event pane has it, a time as a mail's date, a day alone as a date
 * (the year when not this one); one it can't read stays as the model wrote it */
const when: When = (s, e, allDay) => {
  try {
    if (e !== undefined) {
      return spanText(spanOf({ start: s, end: e, allDay }));
    }
    const t = toTime(s),
      year = new Date(t).getFullYear() !== new Date(now()).getFullYear() ? 'numeric' : undefined;
    return (allDay ?? !s.includes('T'))
      ? new Date(t).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year })
      : fullDate(t, year);
  } catch {
    return e === undefined ? s : `${s} – ${e}`;
  }
};

/** the text in the box a step's text lands on: what Change Text replaces, or the reply a reply step's text goes above.
 * Shown, as it goes out with a send after. first: the plan's first step; a step after it may find the box changed, so
 * Change Text's base is not known there (it shows all its text) */
function landsOn(command: string, first: boolean): string | undefined {
  if (command === 'change-text') {
    return first ? S.composer?.text : undefined;
  }
  if (command !== 'reply' && command !== 'reply-all') {
    return undefined;
  }
  const held = heldReply()?.text ?? '';
  return held === sigBlock() ? '' : held;
}

/** how much a diff takes out and puts in, in words: what is gone is known before its box is read to the end */
function counted(d: readonly Piece[]): string {
  const n = (is: Piece['is']) => d.reduce((sum, p) => sum + (p.is === is ? (p.t.match(/\S+/g)?.length ?? 0) : 0), 0),
    [del, ins] = [n('del'), n('ins')];
  return del || ins ? `−${del} +${ins} word${del + ins === 1 ? '' : 's'}` : 'spacing only';
}

/** a part of a diff. Spaces alone show as ·, a line break inside a line as ↵ */
function Changed(props: { p: Piece }) {
  const text = (br: string) => {
      const { t, block } = props.p;
      return block ? t : (t.trim() ? t : t.replace(/[^\S\n]/g, '·')).replaceAll('\n', br);
    },
    count = () => props.p.t.replace(/\n$/, '').split('\n').length;
  return (
    <>
      {props.p.is === 'fold' ? (
        <span class="fold">{count()} lines the same</span>
      ) : props.p.is === 'del' ? (
        <del class={{ block: !!props.p.block, spaces: !props.p.t.trim() }}>{text('↵')}</del>
      ) : props.p.is === 'ins' ? (
        <ins class={{ block: !!props.p.block }}>{text('↵\n')}</ins>
      ) : (
        props.p.t
      )}
    </>
  );
}

/** Esc, a click beside it, or a plan done: the overlay goes (Layer stops a run still thinking) */
export function closeAi() {
  token++;
  S.overlay = null;
}

async function accept() {
  const steps = plan?.steps ?? [],
    to = shown,
    sending = send; // a run started while these go has its own
  closeAi();
  for (const [i, s] of steps.entries()) {
    try {
      if (sending) {
        await loadMails(s.command, s.inputs); // who it mails now, checked against who the plan named
      }
      await runCommand(s.command, s.inputs, sending, to[i] ?? []);
    } catch (e) {
      if ((e as { told?: boolean }).told) {
        untoast((e as Error).message); // its own toast: said once, in this one
      }
      toast(`step ${i + 1} stopped: ${errText(e)}`);
      return;
    }
  }
}

/** the overlay's keys: Enter asks, accepts, revises or closes; Shift+Enter a new line; ↑ ↓ on the field's first or
 * last line the lines sent before; Esc closes; Tab stays in it */
export function aiKey(e: KeyboardEvent, mod: boolean) {
  const o = ai();
  if (!o) {
    return;
  }
  if (e.key === 'Escape') {
    e.preventDefault();
    closeAi();
  } else if (e.key === 'Tab') {
    e.preventDefault(); // one field: the focus stays on it
  } else if (e.key === 'PageDown' || e.key === 'PageUp') {
    e.preventDefault(); // the focus stays in the field: these scroll a long plan, else a long answer
    const down = e.key === 'PageDown',
      ol = document.getElementById('ai-steps'),
      el = ol ?? document.getElementById('ai-a'),
      at = ol?.getBoundingClientRect();
    // a mail's box wholly in sight that has more that way scrolls first: its every word is read here too
    const box = [...(ol?.querySelectorAll<HTMLElement>('.box') ?? [])].find((b) => {
      const r = b.getBoundingClientRect();
      return (
        at &&
        r.top >= at.top - 1 &&
        r.bottom <= at.bottom + 1 &&
        (down ? b.scrollTop + b.clientHeight < b.scrollHeight - 1 : b.scrollTop > 0)
      );
    });
    const go = box ?? el;
    go?.scrollBy({ top: (down ? 0.9 : -0.9) * go.clientHeight });
  } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.shiftKey && !e.altKey && !mod && !e.isComposing) {
    const el = e.target as HTMLTextAreaElement,
      up = e.key === 'ArrowUp';
    if (
      el.dataset?.a !== 'aiq' ||
      (up ? el.value.slice(0, el.selectionStart) : el.value.slice(el.selectionEnd)).includes('\n')
    ) {
      return; // the caret not on the first (last) line: it moves
    }
    const r = recall(lines(), back, el.value, up);
    if (r) {
      e.preventDefault();
      back = r;
      el.value = o.typed = r.text; // the caret at its end
      el.scrollTop = el.scrollHeight; // and in sight, past 8 lines
    }
  } else if (e.key === 'Enter' && e.shiftKey && !mod && (e.target as HTMLElement).dataset?.a === 'aiq') {
    // the field's own new line
  } else if (e.key === 'Enter') {
    e.preventDefault();
    if (e.isComposing) {
      return; // an IME's Enter picks its word
    }
    const text = o.typed.trim();
    if (o.phase === 'ask') {
      if (text) {
        sent(text);
        begin(text);
      }
    } else if (o.phase === 'none') {
      closeAi();
    } else if (o.phase === 'plan') {
      if (text) {
        sent(text);
        run?.turns.push({ role: 'user', text: `Revise the plan: ${text}` }); // after the plan's own turn
        // send said here counts; a send not said as an order ("don't send") takes it back
        if (/\bsend/i.test(text)) {
          said(saysSend(text, words));
        }
        void think();
      } else if (!plan?.steps.length) {
        closeAi();
      } else if (o.risky && !mod) {
        toast(['plan sends or deletes. ', chord([MOD, 'Enter']), ' accepts.']);
      } else {
        void accept();
      }
    }
  }
}

const foot = (o: AiOverlay) =>
  o.phase === 'ask'
    ? `Enter asks · ${chord(['Shift', 'Enter'])} new line · ↑ history · Esc closes`
    : o.phase === 'thinking'
      ? ''
      : !o.steps.length
        ? 'Enter or Esc closes'
        : `${o.risky ? chord([MOD, 'Enter']) : 'Enter'} accepts · type to revise · ↑ history · Esc rejects`;

export const AiPlan = (props: { o: AiOverlay }) => (
  <div class="scrim ai-scrim" onClick={on((e: MouseEvent) => e.target === e.currentTarget && closeAi())}>
    <div class="ai" role="dialog" aria-modal="true" aria-label={props.o.title} tabindex="-1">
      <div class="cmd-h">
        <span class="ai-t">{props.o.title}</span>
        <span class="ai-sent">{props.o.sent}</span>
      </div>
      {props.o.phase === 'thinking' ? (
        <p class="ai-msg" role="status">
          ai thinking. Esc stops.
        </p>
      ) : props.o.phase === 'none' ? (
        <p class="ai-msg" role="alert">{`ai: no plan. ${props.o.why}`}</p>
      ) : null}
      {props.o.answer ? (
        <p class="ai-a" id="ai-a">
          {props.o.answer}
        </p>
      ) : null}
      {props.o.steps.length ? (
        <ol id="ai-steps">
          <For each={props.o.steps}>
            {(s, i) => (
              <li class={{ marked: s.marked }}>
                <div class="ai-sh">
                  <span class="n">{i() + 1}</span>
                  <span class="t">{s.title}</span>
                  {s.note ? <span class="why">{s.note}</span> : null}
                </div>
                {s.rows.length ? (
                  <dl>
                    <For each={s.rows}>
                      {(r) => (
                        <div>
                          <dt>
                            {r.k}
                            {r.diff ? <span>{counted(r.diff)}</span> : null}
                          </dt>
                          <dd class={{ box: !!r.box, diff: !!r.diff }}>
                            {r.diff ? <For each={r.diff}>{(p) => <Changed p={p} />}</For> : r.v}
                          </dd>
                        </div>
                      )}
                    </For>
                  </dl>
                ) : null}
                {s.told ? <p class="told">{s.told}</p> : null}
              </li>
            )}
          </For>
        </ol>
      ) : null}
      {props.o.phase === 'ask' || props.o.phase === 'plan' ? (
        <div class="cmd-in">
          <textarea
            rows="1"
            data-a="aiq"
            placeholder={props.o.phase === 'ask' ? props.o.hint : 'revise'}
            aria-label={props.o.phase === 'ask' ? props.o.hint : 'revise'}
            aria-describedby={props.o.phase === 'plan' ? 'ai-a ai-steps' : undefined}
          />
        </div>
      ) : null}
      {foot(props.o) ? <p class="ai-foot">{foot(props.o)}</p> : null}
    </div>
  </div>
);

if (!DESKTOP) {
  // the smoke's capture of a command's first request, for scripts/ai-rate.mjs (tests/ui/smoke.ts, SMOKE_AI_REQUESTS):
  // starts command id (with line, what Ask or Draft Reply asks), takes the request and every read, closes the overlay
  Object.assign(window, {
    __aiCapture: async (id: string, line = '') => {
      change(() => {
        (COMMANDS.find((c) => c.id === id) as { run: () => unknown }).run();
        if (S.overlay?.kind === 'ai' && S.overlay.phase === 'ask') {
          begin(line);
        }
      });
      const { system, turns, offers: offs, given } = run as Run,
        reads: Record<string, string> = {};
      for (const [k, read] of (ctx as Ctx).readers) {
        reads[k] = await read();
      }
      change(closeAi);
      return {
        command: id,
        line,
        system,
        turns: structuredClone(turns),
        offers: offs,
        given: [...given], // entries: the script makes the Map again
        reads,
      };
    },
  });
}
