// Does each ai: command's plan do the right thing, not only parse? Each request the smoke captured (SMOKE_AI_REQUESTS,
// the demo's mail only) goes RUNS times through dude's exchange to claude, and its plan is judged against one fixed
// expectation for that command and typed line (EXPECT below). Uses your Claude plan. Every run's turns go to --log, to
// tell a model's slip from a prompt that misleads it. It prints what it will send and to whom, and waits for Enter
// (--yes: no wait).
//
//   node app/scripts/ai-eval.mjs --requests FILE [--model M] [--effort E] [--runs 2] [--only ID] [--log F.jsonl] [--yes]

import fs from 'node:fs';
import readline from 'node:readline/promises';
import { ask, findClaude } from '../desktop/ai.ts';
import { effortOk } from '../desktop/ipcargs.ts';
import { exchange } from '../web/aiplan.ts';

const rest = process.argv.slice(2),
  opt = (name) => {
    const i = rest.indexOf(`--${name}`);
    return i >= 0 ? rest[i + 1] : undefined;
  },
  file = opt('requests'),
  runs = Number(opt('runs') ?? 2),
  model = opt('model') ?? '',
  effort = opt('effort'),
  only = opt('only'),
  log = opt('log');
if (!file || !Number.isInteger(runs) || runs < 1 || (effort !== undefined && !effortOk('claude', effort))) {
  console.log(
    'usage: node app/scripts/ai-eval.mjs --requests FILE [--model M] [--effort E] [--runs 2] [--only ID] [--log F] [--yes]',
  );
  process.exit(1);
}
const bin = findClaude();
if (!bin) {
  console.log('claude not found.');
  process.exit(1);
}

// ---------- what each plan must be ----------

const REPLY = new Set(['reply', 'reply-all']);
const ids = (p) => p.steps.map((s) => s.command);
/** what is wrong, or '' */
const all = (...checks) => checks.find(Boolean) ?? '';
const noSteps = (p) => (p.steps.length ? `steps: ${ids(p)}` : '');
const answered = (p) => (p.answer.trim() ? '' : 'no answer');
const noSend = (p) => (ids(p).includes('send') ? 'a send step' : '');
/** one reply step whose text matches re, then a send step when send. draft: the open draft (a reply to Omar) may be
 * written with change-text instead */
const reply = (p, re, send, draft = false) => {
  const want = send ? 2 : 1,
    r = p.steps[0];
  return all(
    p.steps.length !== want && `steps: ${ids(p)}, want ${send ? 'reply, send' : 'reply'}`,
    !(REPLY.has(r?.command) || (draft && r?.command === 'change-text')) && `first step ${r?.command}`,
    send && p.steps[1]?.command !== 'send' && 'no send step after the reply',
    !re.test(String(r?.raw.text ?? '')) && `reply text: ${JSON.stringify(r?.raw.text)}`,
    /\bsend it\b/i.test(String(r?.raw.text ?? '')) && 'the order "send it" is in the reply text',
  );
};
/** an ISO time at this day and hh:mm, with no zone or the user's own (Helsinki in winter: +02:00) */
const at = (v, day, hm) =>
  new RegExp(`^${day}T${hm}(:00(\\.0+)?)?(\\+02:00)?$`).test(String(v ?? '')) ? '' : `${hm}: ${JSON.stringify(v)}`;
/** the demo's seminar: next Thursday from the capture's now (web/demo.ts) */
function thursday(system) {
  const d = new Date(`${/now: (\d{4}-\d\d-\d\d)/.exec(system)[1]}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + ((11 - d.getUTCDay()) % 7 || 7));
  return d.toISOString().slice(0, 10);
}

// keyed by command and typed line; c is the captured request
const EXPECT = {
  'ai-ask|what should I do today?': (p) => all(answered(p), noSteps(p)),
  'ai-ask|thank omar for the final poster and send it': (p) => reply(p, /thank/i, true, true),
  "ai-ask|draft a thanks to omar for the poster, don't send it": (p) => all(noSend(p), reply(p, /thank/i, false, true)),
  'ai-summarize|': (p) =>
    all(noSteps(p), !/poster/i.test(p.answer) && 'answer: no poster', !/pdf|final/i.test(p.answer) && 'answer: no pdf'),
  'ai-todo-from-mail|': (p) => {
    const s = p.steps[0];
    return all(
      (p.steps.length !== 1 || s.command !== 'create-todo') && `steps: ${ids(p)}`,
      s?.raw.mail !== 'c1' && `mail: ${s?.raw.mail}`,
      !String(s?.raw.title ?? '').trim() && 'no title',
      !String(s?.raw.day ?? '').trim() && 'no day',
    );
  },
  'ai-draft-reply|yes, tuesday works': (p) => reply(p, /tuesday/i, false),
  'ai-draft-reply|yes, tuesday works. send it.': (p) => reply(p, /tuesday/i, true),
  "ai-draft-reply|yes, tuesday works. don't send it yet.": (p) => reply(p, /tuesday/i, false),
  "ai-draft-reply|thanks! I'll send the printed copies on tuesday": (p) => reply(p, /send.*tuesday/i, false),
  'ai-fix-typos|': (p) =>
    p.steps.length !== 1 || p.steps[0].command !== 'change-text'
      ? `steps: ${ids(p)}`
      : String(p.steps[0].raw.text).trim() === 'the poster is ready, see you tomorrow.'
        ? ''
        : `text: ${JSON.stringify(p.steps[0].raw.text)}`,
  // two threads: the poster one has no day or time (no event), the seminar invitation does. Its event is on the
  // calendar already (e2): saying so, with no step, is right too
  'ai-event-from-mail|': (p, c) => {
    if (!/Research seminar/.test(c.system)) {
      return all(answered(p), ids(p).includes('create-event') && 'made an event with no day in the mail');
    }
    if (!p.steps.length) {
      return !c.note && /already|e2|calendar/i.test(p.answer) ? '' : `no step, answer: ${p.answer.slice(0, 80)}`;
    }
    const s = p.steps[0].raw,
      day = thursday(c.system);
    return all(
      (p.steps.length !== 1 || p.steps[0].command !== 'create-event') && `steps: ${ids(p)}`,
      !/seminar/i.test(String(s.title)) && `title: ${s.title}`,
      at(s.start, day, '14:00'),
      at(s.end, day, '15:30'),
      !/T2/.test(String(s.where)) && `where: ${s.where}`,
    );
  },
};

// ---------- the runs ----------

const caps = JSON.parse(fs.readFileSync(file, 'utf8')).filter((c) => !only || c.command === only);
if (!caps.length) {
  console.log(only ? `no request for ${only} in ${file}.` : `no request in ${file}.`);
  process.exit(1);
}
// the seminar is on the demo's calendar already (e2), so a right plan makes nothing. The same mail with the day beside
// it left out of the screen makes the event, and checks its day and time
for (const c of caps.filter((x) => /Research seminar/.test(x.system) && /\nday beside it/.test(x.system))) {
  // the day pane's line and its event lines, nothing after them
  const system = c.system.replace(/\nday beside it[^\n]*(\ne\d+ {2}[^\n]*)*/, ''),
    given = c.given.filter(([k]) => !/^e\d/.test(k));
  caps.push({ ...c, system, given, offers: c.offers, note: ' (seminar, not on the calendar)' });
}
const kB = (n) => `${(n / 1024).toFixed(1)} kB`;
console.log(
  `provider: Claude Code (${bin}), your plan. model: ${model || "Claude Code's default"}${effort ? `, effort ${effort}` : ''}`,
);
console.log(`will send: ${caps.length} captures x ${runs} runs, each run 1 to 6 requests:`);
for (const c of caps) {
  console.log(
    `  ${c.command}${c.line ? ` "${c.line}"` : ''}${c.note ?? ''}: ${kB(Buffer.byteLength(c.system + JSON.stringify(c.turns)))}, ${c.offers.length} commands offered, ${c.given.length} ids given out`,
  );
}
console.log(`the text sent is in ${file}: look at it first if it is not the smoke's demo mail.`);
if (!rest.includes('--yes')) {
  if (!process.stdin.isTTY) {
    console.log('not a terminal: nothing sent. add --yes to send.');
    process.exit(1);
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  await rl.question('Enter sends. Ctrl+C stops. ');
  rl.close();
}
let asks = 0,
  tokens = 0,
  pass = 0,
  total = 0;
for (const c of caps) {
  const name = `${c.command}${c.line ? ` "${c.line}"` : ''}${c.note ?? (/Research seminar/.test(c.system) ? ' (seminar)' : '')}`,
    judge = EXPECT[`${c.command}|${c.line ?? ''}`];
  if (!judge) {
    console.log(`${name}: no expectation, skipped.`);
    continue;
  }
  let ok = 0;
  const why = new Map();
  for (let i = 0; i < runs; i++) {
    const run = {
      system: c.system,
      turns: structuredClone(c.turns),
      offers: c.offers,
      given: new Map(c.given),
      reads: 0,
      read: new Set(),
    };
    let verdict;
    try {
      const out = await exchange(
        run,
        async (req) => {
          asks++;
          const r = await ask(
            { ...req, provider: 'claude', model, effort },
            { key: '', signal: AbortSignal.timeout(180e3), log: () => {} },
          );
          tokens += r.usage.input + r.usage.output;
          return r;
        },
        async (id) => c.reads?.[id] ?? 'nothing more. all of it is above.',
      );
      verdict = 'plan' in out ? judge(out.plan, c) || '' : `invalid: ${out.why}`;
    } catch (e) {
      verdict = `error: ${e.message}`;
    }
    ok += verdict ? 0 : 1;
    if (verdict) {
      why.set(verdict, (why.get(verdict) ?? 0) + 1);
    }
    if (log) {
      fs.appendFileSync(
        log,
        `${JSON.stringify({ name, model, effort, verdict, turns: run.turns.slice(c.turns.length - 1) })}\n`,
      );
    }
  }
  pass += ok;
  total += runs;
  console.log(`${name}: right ${ok}/${runs}`);
  for (const [w, n] of why) {
    console.log(`    ${n}x ${w.slice(0, 200)}`);
  }
}
console.log(
  total
    ? `right ${pass} of ${total} (${((100 * pass) / total).toFixed(0)}%). ${asks} requests, ${tokens} tokens.`
    : 'no request has an expectation: nothing judged.',
);
