// ---------- ai: a run ----------
// An ai: command's overlay: it asks what (ai: Ask), sends what the window shows, waits, and shows the plan. Enter
// accepts (Ctrl+Enter when a step sends or deletes), typed words revise it, Esc rejects. Accepted steps run in order
// through runCommand; one that fails stops the rest. The view stays: each step's toast says where its result went.

import { For } from 'solid-js';
import { exchange, type Offer, type Plan, type Run, risky, sentLine, stepText, systemPrompt } from '../aiplan.ts';
import { errText } from '../errors.ts';
import { ask } from './ai.tsx';
import { buildContext, type Ctx } from './aicontext.ts';
import { heldReply } from './commands/compose.ts';
import { COMMANDS, offers, runCommand } from './commands.ts';
import { type AiOverlay, change, chord, DESKTOP, MOD, on, S, toast, untoast } from './core.ts';
import { sigBlock } from './settings.tsx';

// the run's state that holds functions (readers, turns) lives here, not in the store; S.overlay only what shows
let run: Run | null = null,
  ctx: Ctx | null = null,
  plan: Plan | null = null,
  prompt = '',
  also: string[] = [],
  /** a new run, a revision or a close: an answer asked before it is dropped */
  token = 0;

const ai = () => (S.overlay?.kind === 'ai' ? S.overlay : null);

/** opens an ai: command's overlay; with ask (its field's placeholder), it asks the user first. also: commands offered
 * though not where the window is now (send, after the plan's own reply step) */
export function startAi(c: { title: string; prompt: string; ask?: string; also?: string[] }) {
  token++;
  ctx = buildContext(); // the window as it is now, before the overlay covers it
  run = null;
  plan = null;
  prompt = c.prompt;
  also = c.also ?? [];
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

/** the commands that send the draft: a plan gets them only when what the user typed says send */
const SENDS = ['send', 'send-later', 'send-and-mark-done'];

/** line: what the user typed. The prompt alone does not stop a model, so a send not asked for is not offered */
function begin(line: string) {
  const c = ctx as Ctx,
    offs = offers(c.given, also).filter((o) => !SENDS.includes(o.id) || /\bsend\b/i.test(line));
  run = {
    system: systemPrompt(offs, c.text),
    turns: [{ role: 'user', text: prompt + line }],
    offers: offs,
    given: c.given,
    reads: 0,
    read: new Set(),
  };
  void think();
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
  try {
    out = await exchange(
      r,
      (req) => (live() ? ask(req) : Promise.reject(new Error('ai stopped.'))), // gone: no more reads asked
      async (id) => (await c.readers.get(id)?.()) ?? 'nothing more. all of it is above.',
    );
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
    o.steps = plan.steps.map((s, i) => ({
      text: stepText(s, r.offers.find((x) => x.id === s.command) as Offer, r.given, landsOn(s.command, i === 0)), // checked: offered
      marked: !!marks[i],
    }));
    o.risky = marks.some(Boolean);
    o.phase = 'plan';
  });
}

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

/** Esc, a click beside it, or a plan done: the overlay goes (Layer stops a run still thinking) */
export function closeAi() {
  token++;
  S.overlay = null;
}

async function accept() {
  const steps = plan?.steps ?? [];
  closeAi();
  for (const [i, s] of steps.entries()) {
    try {
      await runCommand(s.command, s.inputs);
    } catch (e) {
      if ((e as { told?: boolean }).told) {
        untoast((e as Error).message); // its own toast: said once, in this one
      }
      toast(`step ${i + 1} stopped: ${errText(e)}`);
      return;
    }
  }
}

/** the overlay's keys: Enter asks, accepts, revises or closes; Esc closes; Tab stays in it */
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
    const el = document.getElementById('ai-steps') ?? document.getElementById('ai-a');
    el?.scrollBy({ top: (e.key === 'PageDown' ? 0.9 : -0.9) * el.clientHeight });
  } else if (e.key === 'Enter') {
    e.preventDefault();
    if (e.isComposing) {
      return; // an IME's Enter picks its word
    }
    const text = o.typed.trim();
    if (o.phase === 'ask') {
      if (text) {
        begin(text);
      }
    } else if (o.phase === 'none') {
      closeAi();
    } else if (o.phase === 'plan') {
      if (text) {
        run?.turns.push({ role: 'user', text: `Revise the plan: ${text}` }); // after the plan's own turn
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
    ? 'Enter asks · Esc closes'
    : o.phase === 'thinking'
      ? ''
      : !o.steps.length
        ? 'Enter or Esc closes'
        : `${o.risky ? chord([MOD, 'Enter']) : 'Enter'} accepts · type to revise · Esc rejects`;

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
                <span class="n">{i() + 1}</span>
                <span class="s">{s.text}</span>
              </li>
            )}
          </For>
        </ol>
      ) : null}
      {props.o.phase === 'ask' || props.o.phase === 'plan' ? (
        <div class="cmd-in">
          <input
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
        system,
        turns: structuredClone(turns),
        offers: offs,
        given: [...given], // entries: the script makes the Map again
        reads,
      };
    },
  });
}
