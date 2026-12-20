// An ai: command's exchange: the reply's schema, the system prompt, the reply's checks and the read-and-retry loop.
// Pure, no DOM: the tests and the real-service script load it under node.

import type { AiReply, AiTurn } from './api.ts';
import { type Kind, type Props, type Schema, type Values, valuesError } from './inputs.ts';

export type IdKind = Kind | 'attachment';
/** what dude gave out in this run, by short id: c1 (mail), m1 (message), a1 (attachment), e1 (event), t1 (todo) */
export interface Given {
  kind: IdKind;
  id: string;
  label: string;
}
export type GivenIds = Map<string, Given>;
/** a command as the LLM is offered it */
export interface Offer {
  id: string;
  t: string;
  inputs: Schema;
}
export interface Step {
  command: string;
  /** as the model wrote them, short ids */
  raw: Values;
  /** short ids mapped to real ids */
  inputs: Values;
  note: string;
}
export interface Plan {
  answer: string;
  steps: Step[];
}

// OpenRouter's strict mode needs every object closed, so a step's inputs travel as a JSON string
const STR = { type: 'string' };
export const REPLY: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  required: ['read', 'answer', 'steps'],
  properties: {
    read: { type: 'array', items: STR },
    answer: STR,
    steps: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['command', 'inputs', 'note'],
        properties: { command: STR, inputs: STR, note: STR },
      },
    },
  },
};

type Input = Props[string];
function typeOf(p: Input): string {
  switch (p.type) {
    case 'string':
      return p.ref ? `id of a ${p.ref}` : p.enum ? `one of ${p.enum.join(' | ')}` : p.format ? 'iso time' : 'text';
    case 'array':
      return 'list of text';
    case 'object':
      return `{ ${propsLine(p.properties, p.required)} }`;
    default:
      return p.type;
  }
}
const propsLine = (props: Props, required: string[]) =>
  Object.entries(props)
    .map(([k, p]) => `${k}${required.includes(k) ? '*' : ''}: ${typeOf(p)}, ${p.description}`)
    .join('; ');

export function systemPrompt(offers: Offer[], context: string): string {
  return [
    "You are dude's planner. You only plan: dude shows your plan and the user accepts or rejects it.",
    'Reply in the JSON format given. To see more first, put ids in read and leave steps empty.',
    'Steps use only the commands below. Each step\'s inputs are a JSON string of an object, like {"target":"c1"}.',
    'Name things only by the ids shown on the screen (c1, m2, a1, e3, t1). Ask to read rather than guess.',
    "Times are ISO, in the user's time zone. An answer with no steps is fine. * marks a required input.",
    '--- commands ---',
    ...offers.map((o) => `${o.id} (${o.t}): ${propsLine(o.inputs.properties, o.inputs.required) || 'no inputs'}`),
    '--- screen ---',
    context,
  ].join('\n');
}

const isObj = (x: unknown): x is Values => typeof x === 'object' && x !== null && !Array.isArray(x);
const strs = (x: unknown): x is string[] => Array.isArray(x) && x.every((y) => typeof y === 'string');

/** what the reply asks: ids to read, a plan with real ids, or what is wrong with it */
export function checkReply(
  json: unknown,
  offers: Offer[],
  given: GivenIds,
): { read: string[] } | { plan: Plan } | { error: string } {
  const ok =
    isObj(json) &&
    strs(json.read) &&
    typeof json.answer === 'string' &&
    Array.isArray(json.steps) &&
    json.steps.every((s) => isObj(s) && [s.command, s.inputs, s.note].every((x) => typeof x === 'string'));
  if (!ok) {
    return { error: 'reply: want read, answer, steps.' };
  }
  const { read, answer } = json as { read: string[]; answer: string };
  const raws = json.steps as { command: string; inputs: string; note: string }[];
  if (read.length) {
    return { read };
  }
  if (!raws.length && !answer.trim()) {
    return { error: 'empty plan.' };
  }
  const steps: Step[] = [];
  for (const [i, s] of raws.entries()) {
    const n = `step ${i + 1}:`;
    const offer = offers.find((o) => o.id === s.command);
    if (!offer) {
      return { error: `${n} no command “${s.command}” here.` };
    }
    let raw: unknown;
    try {
      raw = JSON.parse(s.inputs);
    } catch {}
    if (!isObj(raw)) {
      return { error: `${n} inputs not json.` };
    }
    const e = valuesError(offer.inputs, raw);
    if (e) {
      return { error: `${n} ${e}` };
    }
    const inputs = { ...raw };
    for (const [k, p] of Object.entries(offer.inputs.properties)) {
      const v = raw[k];
      if (p.type === 'string' && p.ref && typeof v === 'string') {
        const g = given.get(v);
        if (g?.kind !== p.ref) {
          return { error: `${n} ${k} “${v}” not on screen.` };
        }
        inputs[k] = g.id;
      }
    }
    steps.push({ command: s.command, raw, inputs, note: s.note });
  }
  return { plan: { answer, steps } };
}

/** one run: its turns so far, what it offers and gave out, and the reads it made */
export interface Run {
  system: string;
  turns: AiTurn[];
  offers: Offer[];
  given: GivenIds;
  reads: number;
  read: Set<string>;
}

const READS = 4;

/** asks until a plan, answering reads (up to 4 a run) and retrying one bad reply; a revision calls it again on the
 * same run. An ask that rejects (a provider's error, `ai stopped.`) rejects it. */
export async function exchange(
  run: Run,
  ask: (r: { system: string; turns: AiTurn[]; schema: Record<string, unknown> }) => Promise<AiReply>,
  read: (id: string) => Promise<string>,
): Promise<{ plan: Plan } | { why: string }> {
  let retried = false;
  for (;;) {
    const reply = await ask({ system: run.system, turns: [...run.turns], schema: REPLY });
    run.turns.push({ role: 'assistant', text: JSON.stringify(reply.json) });
    const r = checkReply(reply.json, run.offers, run.given);
    if ('plan' in r) {
      return r;
    }
    let error: string;
    if ('read' in r) {
      if (run.reads < READS) {
        const blocks: string[] = [];
        for (const id of r.read) {
          const known = run.given.has(id);
          blocks.push(`[${id}]\n${known ? await read(id) : 'not on screen.'}`);
          if (known) {
            run.read.add(id);
          }
        }
        run.turns.push({ role: 'user', text: `read:\n${blocks.join('\n\n')}` });
        run.reads++;
        continue;
      }
      error = 'no more reads. plan now.';
    } else {
      error = r.error;
    }
    if (retried) {
      return { why: error };
    }
    retried = true;
    run.turns.push({ role: 'user', text: `${error} try again.` });
  }
}
