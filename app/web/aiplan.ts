// An ai: command's exchange: the reply's schema, the system prompt, the reply's checks and the read-and-retry loop.
// Pure, no DOM: the tests and the real-service script load it under node.

import type { AiReply, AiTurn } from './api.ts';
import { type Kind, type Props, type Schema, type Values, valuesError } from './inputs.ts';

export type IdKind = Kind | 'attachment';
/** what dude gave out in this run, by short id: c1 (mail), m1 (message), a1 (attachment), e1 (event), t1 (todo),
 * n1 (the open note) */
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

/** sig: the user has a signature, which dude adds to each mail it writes; its words never go to the model */
export function systemPrompt(offers: Offer[], context: string, send = false, sig = false): string {
  return [
    "You are dude's planner. You only plan: dude shows your plan and the user accepts or rejects it.",
    'Reply in the JSON format given. To see more first, put ids in read and leave steps empty. With a plan, read is empty.',
    'Steps use only the commands below. Each step\'s inputs are a JSON string of an object, like {"target":"c1"}.',
    'Name things only by the ids shown on the screen (c1, m2, a1, e3, t1, n1). Ask to read rather than guess.',
    "Times are ISO, in the user's time zone. * marks a required input.",
    'A request worded as a question ("can you archive this?") asks to have it done: plan its steps. A question that only asks to know ("what should I do today?") gets an answer with no steps.',
    send
      ? 'The user said send: a step may mail people (send, rsvp, an event with guests).'
      : 'The user did not say send: no step may mail anyone. Creating or changing an event with guests only opens its form, filled, for the user to save; deleting one is refused.',
    ...(sig
      ? [
          "dude adds the user's signature below the text of a reply, forward or new mail. That text ends with its last sentence: no sign-off (like Best, Regards, Terveisin), no name, no signature.",
        ]
      : []),
    '--- commands ---',
    ...offers.map((o) => `${o.id} (${o.t}): ${propsLine(o.inputs.properties, o.inputs.required) || 'no inputs'}`),
    '--- screen ---',
    context,
  ].join('\n');
}

const isObj = (x: unknown): x is Values => typeof x === 'object' && x !== null && !Array.isArray(x);
const strs = (x: unknown): x is string[] => Array.isArray(x) && x.every((y) => typeof y === 'string');

/** the user's words when the model kept reading instead of planning */
const KEPT_ASKING = 'model kept asking. try again.';

/** what the reply asks: ids to read, a plan with real ids, or what is wrong with it. seen: ids read already in this run.
 * A model may list ids in read beside its plan (Haiku does, as the ids it used): only one on screen and not seen yet
 * is a read. One not on screen beside a plan is left out: the plan's refs are checked against given below */
export function checkReply(
  json: unknown,
  offers: Offer[],
  given: GivenIds,
  refused: (s: Step, before: Step[]) => Refusal | null = () => null,
  seen: ReadonlySet<string> = new Set(),
): { read: string[] } | { plan: Plan } | { error: string; why?: string } {
  const ok =
    isObj(json) &&
    strs(json.read) &&
    typeof json.answer === 'string' &&
    Array.isArray(json.steps) &&
    json.steps.every((s) => isObj(s) && [s.command, s.inputs, s.note].every((x) => typeof x === 'string'));
  if (!ok) {
    return { error: 'reply: want read, answer, steps.' };
  }
  const { answer } = json as { answer: string };
  const raws = json.steps as { command: string; inputs: string; note: string }[],
    asked = json.read as string[],
    planned = raws.length > 0 || answer.trim() !== '',
    read = asked.filter((id) => !seen.has(id) && (!planned || given.has(id)));
  if (read.length) {
    return { read };
  }
  if (!planned) {
    return asked.length
      ? { error: `read already: ${[...new Set(asked)].join(', ')}. plan now.`, why: KEPT_ASKING }
      : { error: 'empty plan.' };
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
    const step = { command: s.command, raw, inputs, note: s.note },
      no = refused(step, steps);
    if (no) {
      return { error: `${n} ${no.model}`, why: `${n} ${no.user}` };
    }
    steps.push(step);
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
  /** why a step can't be in the plan (null: it can), given the steps before it: one that would mail people with no
   * send said */
  refused?: (s: Step, before: Step[]) => Refusal | null;
}
/** a refused step: what the model is told, and what the user reads if its retry fails too */
export interface Refusal {
  model: string;
  user: string;
}

const READS = 4,
  /** ids answered per read: a long thread's every message at once costs on each later ask */
  PER_READ = 10;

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
    const r = checkReply(reply.json, run.offers, run.given, run.refused, run.read);
    if ('plan' in r) {
      return r;
    }
    let error: string, why: string | undefined; // the user's words for it, when not the model's
    if ('read' in r) {
      if (run.reads < READS) {
        const blocks: string[] = [];
        const ids = [...new Set(r.read)];
        for (const id of ids.slice(0, PER_READ)) {
          const known = run.given.has(id);
          blocks.push(`[${id}]\n${known ? await read(id) : 'not on screen.'}`);
          if (known) {
            run.read.add(id);
          }
        }
        if (ids.length > PER_READ) {
          blocks.push(`not read: ${ids.slice(PER_READ).join(', ')}. up to ${PER_READ} a read.`);
        }
        run.turns.push({ role: 'user', text: `read:\n${blocks.join('\n\n')}` });
        run.reads++;
        continue;
      }
      error = 'no more reads. plan now.';
      why = KEPT_ASKING;
    } else {
      error = r.error;
      why = r.why;
    }
    if (retried) {
      return { why: why ?? error };
    }
    retried = true;
    run.turns.push({ role: 'user', text: `${error} try again.` });
  }
}

// ---------- the plan's words ----------

// send as an order to dude, not a word of the mail's or the question's: a part of the line (between , . ; : ! and line
// ends; one ending in ? asks, it orders nothing) that starts with send, or has it after and, then or &, with only
// these words after it and then one "to <who>". "ok, send it", "send it to bob" and "delete it and send cancellations"
// send; "ask her to send the slides", "tell him I'll send it", "please send me the deck", "should I send this?",
// "don't send" and "skip sending" do not. words: the line is the mail's own words (Draft Reply), so send counts only
// at the start of a part: "yes. send it" sends, "please sign and send it" is the reply asking them
// the "to <who>" is names only: not me or us, and not a when ("send it to him tomorrow"). words: not a group or a
// pronoun either, the reply tells them ("send it to the team")
const lead = (words: boolean) => String.raw`(?:(?:ok|okay|yes|so|${words ? '' : 'please|'}just|also|now|then)\s+)*`,
  who = (words: boolean) =>
    String.raw`(?!(?:${words ? 'the|my|our|you|him|her|them|' : ''}me|us|by|when|once|after|before|until|today|tomorrow|tonight|later|soon|next|on|at|this|\w+day)\b)[^\s,.;:!?]+`,
  sendTail = (words: boolean) =>
    String.raw`(?:\s+(?:it|this|that|them|now|right|away|too|out|all|the|an?|please|reply|mail|email|invites?|updates?|cancellations?|answer))*(?:\s+to\s+${who(words)}(?:\s+${who(false)})*)?`,
  order = (words: boolean) =>
    new RegExp(
      String.raw`(?:^${words ? '' : String.raw`|\b(?:and|then)\s+|&\s*`})${lead(words)}send(?:ing)?${sendTail(words)}$`,
      'i',
    ),
  ORDER = order(false),
  ORDER_WORDS = order(true),
  // a word that says no anywhere in the part: "send it, no rush" sends, "send it no rush" does not
  NO =
    /\b(?:not|no|never|without|nothing|none|cannot|dont|skip|instead of|rather|hold|wait|before|stop|avoid|\w+n['’]t)\b/i;

/** the typed line orders a send (ORDER); words: the line is the mail's own words (ORDER_WORDS) */
export const saysSend = (line: string, words = false): boolean =>
  line
    .split(/(?<=[,.;:!?\n])/)
    .map((p) => p.trim())
    .some((p) => !p.endsWith('?') && (words ? ORDER_WORDS : ORDER).test(p.replace(/[,.;:!\s]+$/, '')) && !NO.test(p));

/** who a step mails, in the plan: `sends invites to a, b and 3 more.`; past 5 it counts the rest */
export function mailLine(what: string, to: string[]): string {
  const more = to.length - 5;
  return to.length
    ? `sends ${what} to ${to.slice(0, 5).join(', ')}${more > 0 ? ` and ${more} more` : ''}.`
    : `sends ${what} to no one.`;
}

/** a step is risky when its command is marked for these inputs */
export function risky(
  steps: Step[],
  marked: (command: string) => true | ((v: Values) => boolean) | undefined,
): boolean[] {
  return steps.map((s) => {
    const m = marked(s.command);
    return m === true || (!!m && m(s.inputs));
  });
}

/** an input's value in words, all of it: the plan view is the only place to read what a step does */
const valueText = (v: unknown): string =>
  Array.isArray(v)
    ? v.map(valueText).join(', ')
    : isObj(v)
      ? Object.entries(v)
          .map(([k, x]) => `${k}: ${valueText(x)}`)
          .join('; ')
      : String(v);

/** a series' rule in words: every 2 week tue, until <day>, 5 times, then any other key as it is */
function repeatText(r: Values, when: When): string {
  const { every, interval, days, until, count, ...rest } = r as {
    every: string;
    interval?: number;
    days?: string[];
    until?: string;
    count?: number;
  };
  return [
    `every ${interval && interval !== 1 ? `${interval} ` : ''}${every}${days?.length ? ` ${days.join(', ')}` : ''}`,
    until && `until ${when(until)}`,
    count !== undefined && `${count} times`,
    ...Object.entries(rest).map(([k, x]) => `${k}: ${valueText(x)}`),
  ]
    .filter(Boolean)
    .join(', ');
}

/** an ISO time in the user's words; with end, the two as one span. dude's own format in the app (aiview.tsx) */
export type When = (start: string, end?: string, allDay?: boolean) => string;
const isoWhen: When = (s, e) => (e === undefined ? s : `${s} – ${e}`);

/** one input as the plan shows it: its name, its value in words; box: a mail's text, its line breaks kept */
export interface Row {
  k: string;
  v: string;
  box?: boolean;
}
/** a step as the plan shows it: the command's title as the palette shows it, the model's why, then every input in
 * full; told: who it mails (mailLine) */
export interface StepView {
  title: string;
  note: string;
  rows: Row[];
  told: string;
}

/** an input's name in words: showAs is show as */
const spaced = (k: string) => k.replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`);

/** a step in rows: every input in full; a ref shows its given label, times read as when writes them, start and end as
 * one span. before: the text in the box the step's text lands on, when known. A change-text step replaces it, so it
 * shows what changed (change-note too); a reply's text goes above it, so it shows that too */
export function stepView(
  step: Step,
  offer: Offer,
  given: GivenIds,
  o: { before?: string; told?: string | null; when?: When } = {},
): StepView {
  const { before, when = isoWhen } = o,
    raw = step.raw,
    rows: Row[] = [];
  for (const [k, p] of Object.entries(offer.inputs.properties)) {
    const v = raw[k];
    if (v === undefined || (raw.start !== undefined && (k === 'end' || k === 'allDay'))) {
      continue; // end and allDay are in start's span
    }
    if (k === 'text' && step.command === 'change-note' && before !== undefined) {
      rows.push(...noteChanges(before, String(v)));
    } else if (k === 'text' && step.command === 'change-text') {
      // the changes only when they are all listed and taken against the text the step replaces; else all of it
      const d = before !== undefined && wordDiff(before, String(v));
      rows.push(d ? { k: 'changes', v: d } : { k: 'text', v: String(v), box: true });
    } else if (p.type === 'string' && p.ref) {
      rows.push({ k: k === 'target' ? p.ref : spaced(k), v: given.get(String(v))?.label ?? String(v) });
    } else if (k === 'text') {
      rows.push({ k: 'text', v: String(v), box: true });
      if (before?.trim()) {
        rows.push({ k: 'above draft', v: before.trim(), box: true });
      }
    } else if (k === 'start') {
      rows.push({
        k: 'when',
        v: when(String(v), raw.end === undefined ? undefined : String(raw.end), raw.allDay as boolean | undefined),
      });
    } else if (p.type === 'string' && p.format) {
      rows.push({ k: spaced(k), v: when(String(v)) });
    } else if (k === 'day' && typeof v === 'string' && /^\d{4}-/.test(v)) {
      rows.push({ k, v: when(v) });
    } else if (p.type === 'boolean') {
      rows.push({ k: spaced(k), v: v ? 'yes' : 'no' });
    } else if (k === 'repeat') {
      rows.push({ k, v: repeatText(v as Values, when) });
    } else {
      const t = valueText(v);
      rows.push({ k: spaced(k), v: t, ...(t.includes('\n') ? { box: true } : {}) });
    }
  }
  return { title: offer.t, note: step.note, rows, told: o.told ?? '' };
}

/** a line's spaces that mean something in a note: all but one between two words */
const spaces = (l: string) => l.match(/^\s+|\s+$|\s{2,}|[^\S ]/g)?.join('|') ?? '';
/** a note's change: its words when they are all of it (its lines and their spaces, which Markdown reads, the same); else
 * the whole new text, after the lines it no longer has, which a model may leave out unasked, and up to 5 it adds */
function noteChanges(a: string, b: string): Row[] {
  const was = a.split('\n'),
    now = b.split('\n'),
    d = was.length === now.length && was.every((l, i) => spaces(l) === spaces(now[i])) && wordDiff(a, b);
  if (d) {
    return [{ k: 'changes', v: d }];
  }
  const less = (x: string[], y: string[]) => {
      const has = new Set(y);
      return x.filter((l) => l.trim() && !has.has(l));
    },
    removed = less(was, now),
    added = less(now, was);
  return [
    ...(removed.length ? [{ k: 'lines removed', v: removed.join('\n'), box: true }] : []),
    ...(added.length && added.length <= 5 ? [{ k: 'lines added', v: added.join('\n'), box: true }] : []),
    { k: 'text', v: b, box: true },
  ];
}

/** what changed between two texts, word by word, as `teh → the`; null past 5 changes or too long to list: a step
 * shows every word it writes, so then it shows the whole text */
export function wordDiff(a: string, b: string): string | null {
  let x = a.split(/\s+/).filter(Boolean),
    y = b.split(/\s+/).filter(Boolean);
  // the words both texts share at the start and the end are never changes; leave them out of the table
  let head = 0;
  while (head < x.length && head < y.length && x[head] === y[head]) {
    head++;
  }
  let tail = 0;
  while (tail < x.length - head && tail < y.length - head && x[x.length - 1 - tail] === y[y.length - 1 - tail]) {
    tail++;
  }
  x = x.slice(head, x.length - tail);
  y = y.slice(head, y.length - tail);
  if ((x.length + 1) * (y.length + 1) > 4_000_000) {
    return null;
  }
  // ponytail: O(n·m) word LCS; a mail of 3000 words is 9M cells, fine here. Myers if longer texts come.
  const w = y.length + 1,
    lcs = new Uint32Array((x.length + 1) * w); // lcs[i * w + j]: the longest common run of x from i and y from j
  const at = (r: number, c: number) => lcs[r * w + c] ?? 0;
  for (let i = x.length - 1; i >= 0; i--) {
    for (let j = y.length - 1; j >= 0; j--) {
      lcs[i * w + j] = x[i] === y[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }
  const changes: string[] = [];
  let del: string[] = [],
    ins: string[] = [];
  const flush = () => {
    // as many out as in: word for word, so two typos read as two changes
    if (del.length === ins.length) {
      changes.push(...del.map((d, k) => `${d} → ${ins[k]}`));
    } else if (del.length || ins.length) {
      changes.push(`${del.join(' ')} → ${ins.join(' ')}`.trim());
    }
    del = [];
    ins = [];
  };
  let i = 0,
    j = 0;
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) {
      flush();
      i++;
      j++;
    } else if (j >= y.length || (i < x.length && at(i + 1, j) >= at(i, j + 1))) {
      del.push(x[i++] as string);
    } else {
      ins.push(y[j++] as string);
    }
  }
  flush();
  if (!changes.length) {
    return a === b ? 'no change.' : 'spacing only.';
  }
  return changes.length > 5 ? null : changes.join(', ');
}

const SENT_KINDS: IdKind[] = ['mail', 'message', 'attachment', 'event', 'todo'];

/** what left the computer: the view's own words, then what was read, by kind */
export function sentLine(view: string, read: Set<string>, given: GivenIds): string {
  const kinds = [...read].map((id) => given.get(id)?.kind);
  const counts = SENT_KINDS.flatMap((k) => {
    const n = kinds.filter((x) => x === k).length;
    return n ? [`${n} ${k}${n > 1 ? 's' : ''}`] : [];
  });
  return `sent: ${[view, ...counts].join(', ')}`;
}

// ---------- the lines typed to ai: commands ----------

/** the lines kept, newest first: line on top, each once, at most 50 */
export const keep = (lines: string[], line: string): string[] =>
  [line, ...lines.filter((l) => l !== line)].slice(0, 50);

/** where Up and Down are in the lines kept: at, its index, -1 for the draft (what was typed before Up) */
export interface Recall {
  at: number;
  draft: string;
}

/** Up (older) or Down from r, text in the field: the next spot and its text, or null at an end. A text not the line
 * at r was typed since: it is the draft now, kept to come back to */
export function recall(lines: string[], r: Recall, text: string, older: boolean): (Recall & { text: string }) | null {
  const from = r.at >= 0 && lines[r.at] === text ? r.at : -1,
    draft = from < 0 ? text : r.draft,
    at = from + (older ? 1 : -1);
  return at < -1 || at >= lines.length ? null : { at, draft, text: at < 0 ? draft : (lines[at] as string) };
}
