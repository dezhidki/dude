// The LLM spec's checks that need the real services, run by hand: they use your OpenRouter credits or your Claude
// plan (a few small runs, well under a cent on OpenRouter). The tests never call either (tests/desktop/ai.test.ts runs
// fakes). The OpenRouter key comes from a file or OPENROUTER_API_KEY, never the command line, and is never printed.
//
//   node app/scripts/ai-check.mjs claude [--model M] [--effort E] [--runs N]
//   node app/scripts/ai-check.mjs openrouter [--key-file FILE] [--model ID] [--effort E] [--runs N]

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ask, claudeArgs, claudeEnv, findClaude, models } from '../desktop/ai.ts';
import { effortOk } from '../desktop/ipcargs.ts';

const USAGE = `usage:
  node app/scripts/ai-check.mjs claude [--model M] [--effort E] [--runs N]
      where claude is, the flags dude gives it, N runs (3) checked against the reply's schema, and one run's events
      (any about limits shown in full)
  node app/scripts/ai-check.mjs openrouter [--key-file FILE] [--model ID] [--effort E] [--runs N]
      the models that take a schema, with prices; what /key and /credits say of the key; N runs (3) of a mid-price model (or ID) checked
      against the schema. The key: FILE's first line, else OPENROUTER_API_KEY. Not on the command line: it stays in
      your shell history
  --effort E: how hard the model thinks, as settings sends it (claude: low medium high xhigh max; openrouter: low
      medium high). None: the provider's own`;

const [mode, ...rest] = process.argv.slice(2),
  opt = (name) => {
    const i = rest.indexOf(`--${name}`);
    return i >= 0 ? rest[i + 1] : undefined;
  },
  runs = Number(opt('runs') ?? 3),
  effort = opt('effort');
if ((mode !== 'claude' && mode !== 'openrouter') || !(runs >= 1) || (effort !== undefined && !effortOk(mode, effort))) {
  console.log(USAGE);
  process.exit(mode ? 1 : 0);
}

// what the check asks: one string and one whole number, nothing else
const REQ = {
  system: 'You check that a connection works. Reply in JSON only.',
  turns: [{ role: 'user', text: 'Say hello to dude in five words or fewer, and count the words.' }],
  schema: {
    type: 'object',
    properties: { answer: { type: 'string' }, words: { type: 'integer' } },
    required: ['answer', 'words'],
    additionalProperties: false,
  },
};
/** what is wrong with a reply against REQ.schema; '' when nothing */
const wrong = (j) =>
  !j || typeof j !== 'object' || Array.isArray(j)
    ? 'not an object'
    : typeof j.answer !== 'string'
      ? 'answer not a string'
      : !Number.isInteger(j.words)
        ? 'words not a whole number'
        : Object.keys(j).length !== 2
          ? `extra keys: ${Object.keys(j)}`
          : '';

let failed = 0;
async function check(provider, model, key) {
  for (let i = 1; i <= runs; i++) {
    try {
      const r = await ask(
        { ...REQ, provider, model, effort },
        { key, signal: AbortSignal.timeout(120e3), log: (l) => console.log(`  dude.log would say: ${l}`) },
      );
      const bad = wrong(r.json);
      failed += bad ? 1 : 0;
      console.log(`run ${i}: ${bad ? `FAIL ${bad}` : 'ok'} ${JSON.stringify(r.json)}`);
      console.log(`  ${r.usage.input} tokens in, ${r.usage.output} out, cost ${r.usage.cost ?? 'not said'}`);
      if (provider === 'claude' && r.usage.input > 3000) {
        console.log('  more in than the prompt: claude loaded something of its own (CLAUDE.md, tools, skills?)');
      }
    } catch (e) {
      failed++;
      console.log(`run ${i}: FAIL ${e.message}`);
    }
  }
}

/** an event's keys about limits (plan, rate, quota, reset), whole; the reply's words left out */
function limitsIn(o, at) {
  for (const [k, v] of Object.entries(o ?? {})) {
    if (/limit|quota|reset|rate/i.test(k)) {
      console.log(`    limits? ${at}${k}: ${JSON.stringify(v)}`);
    } else if (v && typeof v === 'object' && !['result', 'content', 'message'].includes(k)) {
      limitsIn(v, `${at}${k}.`);
    }
  }
}

/** one run as claude streams it: each event's type, the start's list of what it loaded, anything about limits */
function events(bin, model) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dude-ai-check-')),
    sys = path.join(dir, 'system.txt'),
    cwd = path.join(dir, 'run');
  fs.writeFileSync(sys, REQ.system, { mode: 0o600 });
  fs.mkdirSync(cwd);
  const args = claudeArgs({ ...REQ, provider: 'claude', model, effort }, sys).map((a) =>
    a === '--output-format=json' ? '--output-format=stream-json' : a,
  );
  return new Promise((done) => {
    const p = spawn(bin, [...args, '--verbose'], { cwd, env: claudeEnv(process.env, bin) });
    let out = '';
    p.stdout.on('data', (d) => {
      out += d;
    });
    p.stderr.on('data', (d) => process.stderr.write(d));
    p.on('close', (code) => {
      fs.rmSync(dir, { recursive: true, force: true });
      console.log(`stream run: exit ${code}`);
      for (const line of out.split('\n').filter(Boolean)) {
        let ev;
        try {
          ev = JSON.parse(line);
        } catch {
          console.log(`  not JSON: ${line.slice(0, 120)}`);
          continue;
        }
        console.log(`  event ${ev.type}${ev.subtype ? `/${ev.subtype}` : ''}`);
        if (ev.type === 'system' && ev.subtype === 'init') {
          for (const k of ['model', 'cwd', 'permissionMode', 'apiKeySource', 'output_style']) {
            console.log(`    ${k}: ${JSON.stringify(ev[k])}`);
          }
          for (const k of ['tools', 'mcp_servers', 'slash_commands', 'skills', 'plugins', 'agents']) {
            const v = ev[k];
            console.log(`    ${k}: ${Array.isArray(v) ? `${v.length} ${JSON.stringify(v.slice(0, 8))}` : 'none'}`);
          }
        }
        limitsIn(ev, '');
      }
      done();
    });
    p.stdin.end(`User: ${REQ.turns[0].text}`); // as ai.ts sends it
  });
}

if (mode === 'claude') {
  const bin = findClaude(),
    model = opt('model') ?? '';
  if (!bin) {
    console.log('claude not found on PATH, ~/.local/bin or ~/.claude/local.');
    process.exit(1);
  }
  console.log(`claude: ${bin}`);
  console.log(`flags: ${claudeArgs({ ...REQ, provider: 'claude', model, effort }, '<system file>').join(' ')}`);
  console.log(`env passed: ${Object.keys(claudeEnv(process.env, bin)).join(' ')}`);
  await check('claude', model, '');
  await events(bin, model);
} else {
  const file = opt('key-file'),
    key = (file ? fs.readFileSync(file, 'utf8').split('\n')[0] : (process.env.OPENROUTER_API_KEY ?? '')).trim();
  const { models: list, key: keyed } = await models('openrouter', key);
  const priced = list.filter((m) => m.price && m.price.input + m.price.output > 0),
    byPrice = [...priced].sort((a, b) => a.price.input + a.price.output - (b.price.input + b.price.output)),
    mid = byPrice[Math.floor(byPrice.length / 2)];
  console.log(`${list.length} models take a reply schema, ${priced.length} of them paid. per 1M tokens, in / out:`);
  for (const m of [byPrice[0], byPrice[Math.floor(byPrice.length / 4)], mid, byPrice.at(-1)].filter(Boolean)) {
    console.log(`  ${m.id} (${m.name}): $${m.price.input} / $${m.price.output}`);
  }
  // what /key and /credits answer for this key: the status and the numbers only (never /key's label, which shows part
  // of the key), then what settings would say of it
  for (const at of key ? ['/key', '/credits'] : []) {
    const r = await fetch(`https://openrouter.ai/api/v1${at}`, { headers: { authorization: `Bearer ${key}` } }).catch(
        () => null,
      ),
      data = r && (await r.json().catch(() => null))?.data,
      nums = Object.entries(data ?? {}).filter(([, v]) => v === null || ['number', 'boolean'].includes(typeof v));
    console.log(`${at}: ${r ? `http ${r.status}` : 'no answer'} ${nums.map(([k, v]) => `${k} ${v}`).join(', ')}`);
  }
  const $ = (n) => `$${n.toFixed(4)}`;
  console.log(
    !keyed
      ? 'no key.'
      : keyed.ok === null
        ? `key not checked: ${keyed.why}`
        : !keyed.ok
          ? 'key no work.'
          : `key works. left on this key: ${keyed.keyLeft === null ? 'no limit' : $(keyed.keyLeft)}, used: ${
              keyed.used === null ? 'not said' : $(keyed.used)
            }, credits left: ${keyed.left === null ? 'not said' : $(keyed.left)}`,
  );
  const model = opt('model') ?? mid?.id;
  if (!key) {
    console.log('no runs without a key: --key-file FILE, or OPENROUTER_API_KEY.');
    process.exit(1);
  }
  const picked = list.find((x) => x.id === model)?.price;
  console.log(`runs on ${model}${picked ? ` ($${picked.input} / $${picked.output})` : ' (not in the list)'}:`);
  await check('openrouter', model, key);
}
console.log(failed ? `${failed} of ${runs} runs failed.` : 'all runs ok.');
process.exitCode = failed ? 1 : 0;
