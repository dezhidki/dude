// The LLM spec's "measure the JSON failure rate" check, run by hand: each ready ai: command's first request (captured
// by the UI smoke, below) goes through dude's own exchange (web/aiplan.ts) to a real provider RUNS times, and the
// replies that are still no plan after the one retry are counted against the spec's switch rule (over 1 in 10 → approach
// B for that provider). It uses your OpenRouter credits or your Claude plan: 6 commands x RUNS runs, each run 1 to 6
// requests (a read or a retry asks again). It prints what it will send and to whom, and asks, before the first send.
// The tests never call it with a real provider (tests/desktop/ai.test.ts runs fakes). The key comes from a file or
// OPENROUTER_API_KEY, never the command line, and is never printed.
//
//   SMOKE_AI_REQUESTS=/tmp/ai-requests.json npm run smoke       (in app/: writes the requests, demo mail only)
//   node app/scripts/ai-rate.mjs <claude|openrouter> --requests FILE [--model M] [--effort E] [--runs 10] [--key-file F] [--yes]

import fs from 'node:fs';
import readline from 'node:readline/promises';
import { ask, findClaude, models } from '../desktop/ai.ts';
import { effortOk } from '../desktop/ipcargs.ts';
import { exchange } from '../web/aiplan.ts';

const USAGE = `usage:
  SMOKE_AI_REQUESTS=FILE npm run smoke      (in app/) writes the requests: each command's first request, some with more
      than one typed line, on the demo's poster thread and seminar invitation, nothing of your mail
  node app/scripts/ai-rate.mjs <claude|openrouter> --requests FILE [--model M] [--effort E] [--runs 10] [--key-file F] [--yes]
      each request goes RUNS times (10) through dude's exchange to the provider. Prints what it sends and to whom first,
      and waits for Enter (--yes: no wait). Per command: valid n/runs, retried r; then the rate and the switch rule.
      model: claude: its default; openrouter: the median-priced one that takes a reply schema.
      effort: as settings sends it (claude: low medium high xhigh max; openrouter: low medium high). none: the provider's own.
      key (openrouter): F's first line, else OPENROUTER_API_KEY. Not on the command line.`;

const [mode, ...rest] = process.argv.slice(2),
  opt = (name) => {
    const i = rest.indexOf(`--${name}`);
    return i >= 0 ? rest[i + 1] : undefined;
  },
  runs = Number(opt('runs') ?? 10),
  file = opt('requests'),
  effort = opt('effort');
if (
  (mode !== 'claude' && mode !== 'openrouter') ||
  !file ||
  !Number.isInteger(runs) ||
  runs < 1 ||
  (effort !== undefined && !effortOk(mode, effort))
) {
  console.log(USAGE);
  process.exit(mode ? 1 : 0);
}

let caps;
try {
  caps = JSON.parse(fs.readFileSync(file, 'utf8'));
} catch (e) {
  console.log(`requests: ${e.message}`);
  process.exit(1);
}
if (
  !Array.isArray(caps) ||
  !caps.length ||
  !caps.every(
    (c) => c?.command && c.system && Array.isArray(c.turns) && Array.isArray(c.offers) && Array.isArray(c.given),
  )
) {
  console.log('requests: not what the smoke writes (a list of command, system, turns, offers, given, reads).');
  process.exit(1);
}

const base = opt('base'), // a stand-in server for openrouter, for trying this script out
  keyFile = opt('key-file'),
  key =
    mode === 'claude'
      ? ''
      : (keyFile ? fs.readFileSync(keyFile, 'utf8').split('\n')[0] : (process.env.OPENROUTER_API_KEY ?? '')).trim();
if (mode === 'openrouter' && !key) {
  console.log('no key: --key-file FILE, or OPENROUTER_API_KEY.');
  process.exit(1);
}
const bin = mode === 'claude' ? findClaude() : null;
if (mode === 'claude' && !bin) {
  console.log('claude not found on PATH, ~/.local/bin or ~/.claude/local.');
  process.exit(1);
}

const kB = (n) => `${(n / 1024).toFixed(1)} kB`;
console.log(
  `provider: ${mode === 'claude' ? `Claude Code (${bin}), your plan` : `OpenRouter (${base ?? 'https://openrouter.ai/api/v1'}), your credits`}`,
);
console.log(
  `model: ${opt('model') ?? (mode === 'claude' ? "Claude Code's default" : 'the median-priced one that takes a reply schema (one GET of the model list, your key sent to look)')}`,
);
console.log(`will send: ${caps.length} commands x ${runs} runs, each 1 to 6 requests. each command's first request:`);
for (const c of caps) {
  console.log(
    `  ${c.command}${c.line ? ` "${c.line}"` : ''}: ${kB(Buffer.byteLength(c.system + JSON.stringify(c.turns)))} (system prompt + ${c.turns.length} turn${c.turns.length === 1 ? '' : 's'}), ${c.offers.length} commands offered, ${c.given.length} ids given out`,
  );
}
console.log(`the text sent is in ${file}: look at it first if it is not the smoke's demo mail.`);
if (!process.argv.includes('--yes')) {
  if (!process.stdin.isTTY) {
    console.log('not a terminal: nothing sent. add --yes to send.');
    process.exit(1);
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  await rl.question('Enter sends. Ctrl+C stops. ');
  rl.close();
}

let model = opt('model') ?? '';
if (mode === 'openrouter' && !model) {
  const { models: list } = await models('openrouter', key, base),
    sorted = list
      .filter((m) => m.price && m.price.input + m.price.output > 0)
      .sort((a, b) => a.price.input + a.price.output - (b.price.input + b.price.output));
  model = sorted[Math.floor(sorted.length / 2)]?.id;
  if (!model) {
    console.log('no model takes a reply schema and has a price: --model ID.');
    process.exit(1);
  }
}
console.log(`sending to ${mode} ${model || '(default)'}${effort ? `, effort ${effort}` : ''}.`);

let invalid = 0,
  requests = 0,
  answered = 0,
  tokens = 0,
  cost = 0,
  bill = false,
  stopped = false;
for (const c of caps) {
  let valid = 0,
    retried = 0,
    errors = 0,
    streak = 0;
  const whys = new Map();
  for (let i = 0; i < runs; i++) {
    const run = {
      system: c.system,
      turns: structuredClone(c.turns),
      offers: c.offers,
      given: new Map(c.given),
      reads: 0,
      read: new Set(),
    };
    let asks = 0;
    try {
      const out = await exchange(
        run,
        async (req) => {
          asks++;
          requests++;
          const r = await ask(
            { ...req, provider: mode, model, effort },
            { key, signal: AbortSignal.timeout(180e3), log: () => {}, base, env: process.env },
          );
          tokens += r.usage.input + r.usage.output;
          cost += r.usage.cost ?? 0;
          bill ||= r.usage.cost != null;
          return r;
        },
        async (id) => c.reads?.[id] ?? 'nothing more. all of it is above.',
      );
      streak = 0;
      answered++;
      const extra = asks - 1 - run.reads; // asks beyond the first and the reads: the retry
      retried += extra > 0 ? 1 : 0;
      if ('plan' in out) {
        valid++;
      } else {
        invalid++;
        whys.set(out.why, (whys.get(out.why) ?? 0) + 1);
      }
    } catch (e) {
      errors++;
      whys.set(`error: ${e.message}`, (whys.get(`error: ${e.message}`) ?? 0) + 1);
      if (++streak >= 3) {
        stopped = true;
        break;
      }
    }
  }
  console.log(
    `${c.command}${c.line ? ` "${c.line}"` : ''}: valid ${valid}/${runs}, retried ${retried}${errors ? `, errors ${errors}` : ''}`,
  );
  for (const [w, n] of whys) {
    console.log(`    ${n}x ${w.slice(0, 200)}`);
  }
  if (stopped) {
    console.log(`stopped: 3 errors in a row. the rate below counts only what was answered.`);
    break;
  }
}
console.log(`${requests} requests, ${tokens} tokens${bill ? `, cost $${cost.toFixed(4)}` : ', cost not said'}.`);
if (!answered) {
  console.log('no reply came back: no rate.');
  process.exit(1);
}
console.log(`still invalid after the retry: ${invalid} of ${answered} (${((100 * invalid) / answered).toFixed(1)}%).`);
console.log(
  invalid * 10 > answered ? `switch rule: over 1 in 10 still invalid → approach B for ${mode}` : 'under the rule.',
);
