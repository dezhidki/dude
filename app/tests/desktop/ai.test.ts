// Run: node tests/desktop/ai.test.ts
// The ai providers against fakes: OpenRouter is a local HTTP server, Claude Code a script on PATH. No real server, no
// real claude.
import assert from 'node:assert';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { ask, claudeArgs, findClaude, models, requestError } from '../../desktop/ai.ts';
import type { AiRequest } from '../../web/api.ts';

const SYS = 'system words: secret plan',
  SCHEMA = {
    type: 'object',
    properties: { answer: { type: 'string' } },
    required: ['answer'],
    additionalProperties: false,
  };
const req = (over: Partial<AiRequest> = {}): AiRequest => ({
  provider: 'openrouter',
  model: 'ok',
  system: SYS,
  turns: [{ role: 'user', text: 'turn words: meet friday' }],
  schema: SCHEMA,
  ...over,
});

// ---------- OpenRouter ----------
const seen: { url: string; auth?: string; body?: Record<string, unknown> }[] = [];
const ANSWERS: Record<string, [number, unknown]> = {
  ok: [
    200,
    {
      choices: [{ message: { content: '{"answer":"hi"}' } }],
      usage: { prompt_tokens: 12, completion_tokens: 3, cost: 0.00042 },
    },
  ],
  nokey: [401, { error: { message: 'No auth credentials found' } }],
  poor: [402, { error: { message: 'Insufficient credits' } }],
  private: [404, { error: { message: 'No endpoints found matching your data policy (Free model publication)' } }],
  odd: [500, { error: { message: 'Upstream fell over' } }],
  echo: [400, { error: { message: 'Bad key sk-test, as sk-or-v1-abc...xyz' } }], // a refusal that quotes the key
  prose: [200, { choices: [{ message: { content: 'Sure! here it is' } }] }],
  huge: [200, { choices: [{ message: { content: 'x'.repeat(2 ** 21) } }] }], // a reply past max_tokens: 2 MiB
  huger: [200, { choices: [{ message: { content: 'x'.repeat(6 * 2 ** 20) } }] }], // past high's: 6 MiB
  // no provider answers as long as max_tokens asks (high's 40960): OpenRouter's 404
  short: [404, { error: { message: 'No endpoints found that can handle the requested parameters.' } }],
};
// /key by the key asked about: any key that works may ask (a 401: not one OpenRouter knows)
const KEYS: Record<string, [number, unknown]> = {
  'sk-test': [200, { data: { label: 'sk-or-v1-abc...xyz', usage: 2.5, limit: null, limit_remaining: null } }],
  'sk-cap': [200, { data: { usage: 7, limit: 10, limit_remaining: 3 } }],
  'sk-over': [200, { data: { usage: 10.04, limit: 10, limit_remaining: -0.04 } }],
  'sk-403': [403, { error: { code: 403, message: 'Forbidden' } }],
  'sk-429': [429, { error: { code: 429, message: 'Rate limit exceeded' } }],
  'sk-500': [500, {}],
  'sk-null': [200, null], // a JSON null body
};
let modelsDown = false;
const server = http.createServer((q, r) => {
  let raw = '';
  q.on('data', (d) => {
    raw += d;
  });
  q.on('end', () => {
    const body = raw ? JSON.parse(raw) : undefined;
    seen.push({ url: q.url ?? '', auth: q.headers.authorization, body });
    const send = (code: number, out: unknown) => {
      r.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(out));
    };
    if (q.url === '/models') {
      if (modelsDown) {
        return send(503, { error: { code: 503, message: 'down' } });
      }
      return send(200, {
        data: [
          {
            id: 'a/json',
            name: 'A: Json',
            pricing: { prompt: '0.00000015', completion: '0.0000006' },
            supported_parameters: ['response_format', 'structured_outputs'],
            top_provider: { max_completion_tokens: null },
          },
          {
            id: 'c/think',
            name: 'C: Think',
            supported_parameters: ['structured_outputs', 'reasoning'],
            top_provider: { max_completion_tokens: 32000 },
          },
          {
            id: 'b/plain',
            name: 'B: Plain',
            pricing: { prompt: '0.000001', completion: '0.000002' },
            supported_parameters: ['tools'],
          },
        ],
      });
    }
    const key = q.headers.authorization?.replace(/^Bearer /, '') ?? '';
    if (q.url === '/key') {
      return send(...(KEYS[key] ?? [401, { error: { code: 401, message: 'No auth credentials found' } }]));
    }
    if (q.url === '/credits') {
      // the account's money: only some keys may ask, others are refused
      return key === 'sk-test'
        ? send(200, { data: { total_credits: 10, total_usage: 2.5 } })
        : key === 'sk-over'
          ? send(200, { data: { total_credits: 5, total_usage: 5.03 } })
          : send(403, { error: { code: 403, message: 'Only management keys can perform this operation' } });
    }
    if (body?.model === 'slow') {
      return; // never answers
    }
    const [status, j] = ANSWERS[body?.model] ?? [400, { error: { message: 'unknown model' } }];
    send(status, j);
  });
});
await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const lines: string[] = [];
const opts = (key = 'sk-test') => ({
  key,
  signal: new AbortController().signal,
  log: (l: string) => lines.push(l),
  base,
});

// a run: the reply's JSON and usage; what went out, as asked; one log line, with no words of it
{
  const r = await ask(
    req({
      turns: [
        { role: 'user', text: 'turn words: meet friday' },
        { role: 'assistant', text: 'ok' },
      ],
    }),
    opts(),
  );
  assert.deepStrictEqual(r.json, { answer: 'hi' });
  assert.deepStrictEqual({ ...r.usage, ms: 0 }, { input: 12, output: 3, cost: 0.00042, ms: 0 });
  assert.ok(r.usage.ms >= 0);
  const s = seen.at(-1);
  assert.strictEqual(s?.url, '/chat/completions');
  assert.strictEqual(s?.auth, 'Bearer sk-test');
  assert.deepStrictEqual(s?.body?.messages, [
    { role: 'system', content: SYS },
    { role: 'user', content: 'turn words: meet friday' },
    { role: 'assistant', content: 'ok' },
  ]);
  const rf = s?.body?.response_format as { type: string; json_schema: { schema: unknown } };
  assert.strictEqual(rf.type, 'json_schema');
  assert.deepStrictEqual(rf.json_schema.schema, SCHEMA);
  assert.deepStrictEqual(s?.body?.provider, { data_collection: 'deny', require_parameters: true });
  assert.strictEqual(s?.body?.max_tokens, 8192); // AS4: a reply has a ceiling, on the user's credits
  assert.ok(!('reasoning' in (s?.body ?? {})), 'no effort: no reasoning sent');
  const l = lines.at(-1) ?? '';
  assert.match(l, /^ai openrouter ok: /);
  for (const w of ['system words', 'turn words', 'hi']) {
    assert.ok(!l.includes(w), `log has "${w}": ${l}`);
  }
}

// an effort: reasoning.effort, its words never sent back, and max_tokens with room for the thinking (OpenRouter gives it
// some 20, 50 or 80% of max_tokens) so the reply keeps its 8192. One OpenRouter never takes, or none: nothing
for (const [effort, max] of [
  ['low', 10240],
  ['medium', 16384],
  ['high', 40960],
] as const) {
  await ask(req({ effort }), opts());
  const b = seen.at(-1)?.body;
  assert.deepStrictEqual(b?.reasoning, { effort, exclude: true }, effort);
  assert.strictEqual(b?.max_tokens, max, effort);
  assert.deepStrictEqual(b?.provider, { data_collection: 'deny', require_parameters: true });
  assert.match(lines.at(-1) ?? '', new RegExp(`^ai openrouter ok ${effort}: `));
}
{
  const before = seen.length;
  for (const effort of ['xhigh', 'max', '--x', 'HIGH'] as never[]) {
    await assert.rejects(ask(req({ effort }), opts()), { message: 'bad ai request: effort.' }, effort);
  }
  assert.strictEqual(seen.length, before); // nothing goes out
}
// AS4 at high: a reply past its max_tokens is not read (5 MiB there, 1 MiB with no effort above)
await assert.rejects(ask(req({ model: 'huger', effort: 'high' }), opts()), {
  message: 'openrouter: reply too big. effort was high. try lower.',
});
await assert.rejects(ask(req({ model: 'huge', effort: 'high' }), opts()), {
  message: 'ai reply not json. effort was high. try lower.', // read
});
// EF1: a run that fails with an effort on names it (an ai: command shows no settings hint); with none, as it was. A
// stop, or a key OpenRouter refuses, is not the effort's
await assert.rejects(ask(req({ model: 'short', effort: 'high' }), opts()), {
  message: 'openrouter: No endpoints found that can handle the requested parameters. effort was high. try lower.',
});
assert.match(lines.at(-1) ?? '', /^ai openrouter short high: failed .* effort was high\. try lower\.$/);
await assert.rejects(ask(req({ model: 'short' }), opts()), {
  message: 'openrouter: No endpoints found that can handle the requested parameters.',
});
await assert.rejects(ask(req({ model: 'nokey', effort: 'low' }), opts()), { message: 'openrouter: key no good.' });
await assert.rejects(ask(req({ model: 'poor', effort: 'low' }), opts()), { message: 'openrouter: no credits left.' });
{
  const c = new AbortController();
  setTimeout(() => c.abort(), 50);
  await assert.rejects(ask(req({ model: 'slow', effort: 'low' }), { ...opts(), signal: c.signal }), {
    message: 'ai stopped.',
  });
}

// each refusal in dude's words; the log line says it failed, with dude's text only
for (const [model, said] of [
  ['nokey', 'openrouter: key no good.'],
  ['poor', 'openrouter: no credits left.'],
  ['private', 'openrouter: no private provider for this model. pick another.'],
  ['odd', 'openrouter: Upstream fell over.'],
  ['echo', 'openrouter: Bad key …, as ….'], // AI4: never the key, nor what looks like one
  ['prose', 'ai reply not json.'],
  ['huge', 'openrouter: reply too big.'], // AS4: read up to 1 MiB, no more
]) {
  await assert.rejects(ask(req({ model }), opts()), { message: said });
  assert.ok(lines.at(-1)?.startsWith(`ai openrouter ${model}: failed`), lines.at(-1));
  assert.ok(!lines.at(-1)?.includes('Sure!'), lines.at(-1));
}
assert.ok(!lines.some((l) => l.includes('sk-')), 'a log line holds the key');

// no key, no model: nothing goes out
{
  const before = seen.length;
  await assert.rejects(ask(req(), opts('')), { message: 'need openrouter key. see settings.' });
  await assert.rejects(ask(req({ model: '' }), opts()), { message: 'bad ai request: model.' });
  assert.strictEqual(seen.length, before);
}

// a stop while it waits
{
  const c = new AbortController();
  setTimeout(() => c.abort(), 50);
  await assert.rejects(ask(req({ model: 'slow' }), { ...opts(), signal: c.signal }), { message: 'ai stopped.' });
}

// what the window may ask: a model is never a flag, a turn is the user's or the model's, a schema an object
assert.strictEqual(requestError(req()), null);
assert.strictEqual(requestError(req({ provider: 'claude', model: '' })), null);
assert.strictEqual(requestError(req({ model: 'anthropic/claude-3.5-sonnet:beta' })), null);
assert.strictEqual(requestError(req({ model: '-x' })), 'model');
assert.strictEqual(requestError(req({ provider: 'claude', model: '--tools=Bash' })), 'model');
assert.strictEqual(requestError(req({ model: 'a b' })), 'model');
assert.strictEqual(requestError(req({ provider: 'x' as never })), 'provider');
assert.strictEqual(requestError(req({ system: 3 as never })), 'system');
assert.strictEqual(requestError(req({ turns: [{ role: 'system' as never, text: 'x' }] })), 'turns');
assert.strictEqual(requestError(req({ turns: [] })), 'turns');
assert.strictEqual(requestError(req({ schema: [] as never })), 'schema');
assert.strictEqual(requestError('x'), 'request');
// an effort only from the provider's list: Claude Code takes all five, OpenRouter up to high
for (const effort of ['low', 'medium', 'high', 'xhigh', 'max'] as const) {
  assert.strictEqual(requestError(req({ provider: 'claude', model: '', effort })), null, effort);
  assert.strictEqual(requestError(req({ effort })), effort === 'xhigh' || effort === 'max' ? 'effort' : null, effort);
}
for (const effort of ['', 'HIGH', '--tools=Bash', 'high --x', 3, null]) {
  assert.strictEqual(requestError(req({ provider: 'claude', effort: effort as never })), 'effort', String(effort));
}

// the picker: only models with structured output, priced per 1M tokens; the key checked on /key, which any key may
// ask, and the account's credits on /credits when OpenRouter tells them (a refusal there says nothing of the key)
{
  assert.deepStrictEqual(await models('openrouter', 'sk-test', base), {
    models: [
      { id: 'a/json', name: 'A: Json', price: { input: 0.15, output: 0.6 } },
      // its /models entry lists reasoning, and its top provider answers 32000 at most: settings says high is too long
      { id: 'c/think', name: 'C: Think', thinks: true, maxOut: 32000 },
    ],
    key: { ok: true, keyLeft: null, used: 2.5, left: 7.5 },
  });
  for (const [key, check] of [
    ['sk-cap', { ok: true, keyLeft: 3, used: 7, left: null }], // AI1: /credits refused, the key still works
    ['sk-over', { ok: true, keyLeft: 0, used: 10.04, left: 0 }], // AI8: spent past it, never below $0
    ['sk-bad', { ok: false }],
    ['sk-403', { ok: null, why: 'Forbidden.' }], // AI2: only a 401 says the key is bad
    ['sk-429', { ok: null, why: 'Rate limit exceeded.' }],
    ['sk-500', { ok: null, why: 'http 500.' }],
    ['sk-null', { ok: true, keyLeft: null, used: null, left: null }], // AX5: a null body is no TypeError
  ] as const) {
    assert.deepStrictEqual((await models('openrouter', key, base)).key, check, key);
  }
  // AI3: no model list keeps what /key said, and says why
  modelsDown = true;
  assert.deepStrictEqual(await models('openrouter', 'sk-test', base), {
    models: [],
    key: { ok: true, keyLeft: null, used: 2.5, left: 7.5 },
    listError: 'openrouter: down.',
  });
  modelsDown = false;
  const asked = () => seen.filter((s) => s.url === '/key' || s.url === '/credits').length,
    before = asked();
  assert.strictEqual((await models('openrouter', '', base)).key, null);
  assert.strictEqual(asked(), before);
}
// no network: not checked, and no list
assert.deepStrictEqual(await models('openrouter', 'sk-test', 'http://127.0.0.1:1'), {
  models: [],
  key: { ok: null, why: 'no answer. offline?' },
  listError: 'openrouter: no answer. offline?',
});

server.close();

// ---------- Claude Code: a fake claude on PATH ----------
// It writes what it got beside itself (its argv, env, folder, stdin, system prompt, pid), then answers by its model
process.env.TMPDIR = fs.realpathSync(os.tmpdir()); // macOS's is a link, and claude says its folder's real path
const WIN = process.platform === 'win32',
  fake = fs.mkdtempSync(path.join(os.tmpdir(), 'dude-fake-claude-')),
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'dude-fake-home-')),
  record = path.join(fake, 'record.json');
fs.writeFileSync(
  path.join(fake, WIN ? 'claude.exe' : 'claude'),
  `#!/usr/bin/env node
const fs = require('fs'), path = require('path');
const arg = (k) => process.argv.find((a) => a.startsWith(k + '='))?.slice(k.length + 1);
let input = '';
process.stdin.on('data', (d) => (input += d));
process.stdin.on('end', () => {
  const model = arg('--model') ?? '';
  fs.writeFileSync(path.join(__dirname, 'record.json'), JSON.stringify({ argv: process.argv.slice(2), env: process.env,
    cwd: process.cwd(), files: fs.readdirSync(process.cwd()), input, system: fs.readFileSync(arg('--system-prompt-file'), 'utf8'),
    pid: process.pid }));
  const usage = { input_tokens: 10, cache_read_input_tokens: 5, cache_creation_input_tokens: 0, output_tokens: 7 };
  if (model === 'slow') return setInterval(() => {}, 1000);
  if (model === 'broken') { process.stderr.write('boom'); process.exit(3); }
  if (model === 'refused') {
    console.log(JSON.stringify({ type: 'result', is_error: true, result: 'Invalid API key · Please run /login' }));
    process.exit(1);
  }
  const out = model === 'text' ? { result: '{"answer":"yo"}' } : { result: '', structured_output: { answer: 'hi' } };
  console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, ...out, total_cost_usd: 0.0123, usage }));
});
`,
  { mode: 0o755 },
);
const env = {
  PATH: `${fake}${path.delimiter}${path.dirname(process.execPath)}`,
  HOME: home,
  LANG: 'C',
  DUDE_SECRET: 'x',
};
const copts = () => ({ key: '', signal: new AbortController().signal, log: (l: string) => lines.push(l), env });
const cr = (model: string, turns = req().turns) => req({ provider: 'claude', model, turns });
const got = () => JSON.parse(fs.readFileSync(record, 'utf8'));

assert.strictEqual(findClaude(env), path.join(fake, WIN ? 'claude.exe' : 'claude'));
if (WIN) {
  console.log('ai ok, but the fake claude is a script, which Windows does not run');
  process.exit(0);
}
{
  const turns = [
    { role: 'user' as const, text: 'a' },
    { role: 'assistant' as const, text: 'b' },
    { role: 'user' as const, text: 'c' },
  ];
  const r = await ask(cr('sonnet', turns), copts());
  assert.deepStrictEqual(r.json, { answer: 'hi' });
  assert.deepStrictEqual({ ...r.usage, ms: 0 }, { input: 15, output: 7, cost: 0.0123, ms: 0 });
  const g = got(),
    sys = path.join(path.dirname(g.cwd), 'system.txt');
  // its flags: JSON out against the schema, no tools, no MCP servers, no settings or hooks, no saved session; each value
  // joined to its flag, so none can read as one
  assert.deepStrictEqual(g.argv, claudeArgs(cr('sonnet'), sys));
  assert.deepStrictEqual(g.argv, [
    '-p',
    '--output-format=json',
    `--json-schema=${JSON.stringify(SCHEMA)}`,
    '--tools=',
    '--strict-mcp-config',
    '--setting-sources=',
    '--no-session-persistence',
    `--system-prompt-file=${sys}`,
    '--model=sonnet',
  ]);
  assert.strictEqual(g.input, 'User: a\n\nAssistant: b\n\nUser: c');
  assert.strictEqual(g.system, SYS);
  assert.strictEqual(path.basename(g.cwd), 'run');
  assert.deepStrictEqual(g.files, []);
  delete g.env.__CF_USER_TEXT_ENCODING; // macOS gives every process its own
  assert.deepStrictEqual(Object.keys(g.env).sort(), [
    'CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC',
    'HOME',
    'LANG',
    'PATH',
  ]);
  assert.ok(!fs.existsSync(path.dirname(g.cwd)), 'its folder stays');
  assert.match(lines.at(-1) ?? '', /^ai claude sonnet: /);
}
// AS7: a company CA reaches it as it reaches dude's own connections (ca.ts: the system store, which follows
// SSL_CERT_FILE and SSL_CERT_DIR) and claude in a terminal (NODE_EXTRA_CA_CERTS); nothing more of dude's
{
  const ca = {
    NODE_EXTRA_CA_CERTS: '/etc/corp-ca.pem',
    SSL_CERT_FILE: '/etc/ssl/corp.pem',
    SSL_CERT_DIR: '/etc/ssl/certs',
  };
  await ask(cr('sonnet'), { ...copts(), env: { ...env, ...ca, NODE_OPTIONS: '--require=/x.js' } });
  const e = got().env;
  assert.deepStrictEqual(
    Object.keys(ca).map((k) => e[k]),
    Object.values(ca),
  );
  assert.ok(!('NODE_OPTIONS' in e) && !('DUDE_SECRET' in e));
}
// AS3: one turn starts User: too, so no text can read as a Claude Code command (/cost runs one, and
// --disable-slash-commands doesn't stop it); no model: no flag, Claude Code's own
await ask(cr('', [{ role: 'user', text: '/cost' }]), copts());
assert.strictEqual(got().input, 'User: /cost');
assert.ok(!got().argv.some((a: string) => a.startsWith('--model')));

// an effort: --effort=<level>, joined to its flag; each level claude --help lists. A stored value off the list never
// reaches claude (requestError refuses it before), and claudeArgs alone gives no flag for it either
for (const effort of ['low', 'medium', 'high', 'xhigh', 'max'] as const) {
  await ask({ ...cr('opus'), effort }, copts());
  assert.deepStrictEqual(got().argv.slice(-2), ['--model=opus', `--effort=${effort}`], effort);
  assert.match(lines.at(-1) ?? '', new RegExp(`^ai claude opus ${effort}: `));
}
for (const effort of ['', 'HIGH', '--tools=Bash', '-p', 'high --x', 'minimal']) {
  assert.deepStrictEqual(claudeArgs({ ...cr('opus'), effort: effort as never }, 'sys'), claudeArgs(cr('opus'), 'sys'));
}
await assert.rejects(ask({ ...cr('opus'), effort: '--tools=Bash' as never }, copts()), {
  message: 'bad ai request: effort.',
});

assert.deepStrictEqual((await ask(cr('text'), copts())).json, { answer: 'yo' });
await assert.rejects(ask(cr('refused'), copts()), { message: 'claude: Invalid API key · Please run /login.' });
await assert.rejects(ask(cr('broken'), copts()), { message: 'claude: exit 3.' });

// a stop kills it, and its folder goes
{
  fs.rmSync(record, { force: true });
  const c = new AbortController(),
    run = ask(cr('slow'), { ...copts(), signal: c.signal });
  while (!fs.existsSync(record)) {
    await new Promise((ok) => setTimeout(ok, 20));
  }
  c.abort();
  await assert.rejects(run, { message: 'ai stopped.' });
  const { pid, cwd } = got(),
    alive = () => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    };
  for (let i = 0; i < 100 && alive(); i++) {
    await new Promise((ok) => setTimeout(ok, 20));
  }
  assert.ok(!alive(), 'claude still runs');
  assert.ok(!fs.existsSync(path.dirname(cwd)), 'its folder stays');
}

// none on PATH nor where its installer puts it (checked first: a real claude never runs here)
{
  const none = { PATH: home, HOME: home }; // empty: a claude installed beside node never counts here
  assert.strictEqual(findClaude(none), null);
  assert.strictEqual(findClaude({ PATH: path.relative(process.cwd(), fake), HOME: home }), null); // only whole paths
  await assert.rejects(ask(cr('sonnet'), { ...copts(), env: none }), { message: 'claude not found.' });
}
assert.deepStrictEqual(await models('claude', ''), {
  models: ['sonnet', 'opus', 'haiku', 'fable'].map((id) => ({ id, name: id })),
  key: null,
});
fs.rmSync(fake, { recursive: true, force: true });
fs.rmSync(home, { recursive: true, force: true });
