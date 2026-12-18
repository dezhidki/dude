// Run: node tests/desktop/ai.test.ts
// The ai providers against fakes: OpenRouter is a local HTTP server, Claude Code a script on PATH. No real server, no
// real claude.
import assert from 'node:assert';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { ask, models, requestError } from '../../desktop/ai.ts';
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
  prose: [200, { choices: [{ message: { content: 'Sure! here it is' } }] }],
};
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
      return send(200, {
        data: [
          {
            id: 'a/json',
            name: 'A: Json',
            pricing: { prompt: '0.00000015', completion: '0.0000006' },
            supported_parameters: ['response_format', 'structured_outputs'],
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
    if (q.url === '/credits') {
      return q.headers.authorization === 'Bearer sk-test'
        ? send(200, { data: { total_credits: 10, total_usage: 2.5 } })
        : send(401, { error: { message: 'No auth credentials found' } });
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
  const l = lines.at(-1) ?? '';
  assert.match(l, /^ai openrouter ok: /);
  for (const w of ['system words', 'turn words', 'hi']) {
    assert.ok(!l.includes(w), `log has "${w}": ${l}`);
  }
}

// each refusal in dude's words; the log line says it failed, with dude's text only
for (const [model, said] of [
  ['nokey', 'openrouter: key no good.'],
  ['poor', 'openrouter: no credits left.'],
  ['private', 'openrouter: no private provider for this model. pick another.'],
  ['odd', 'openrouter: Upstream fell over.'],
  ['prose', 'ai reply not json.'],
]) {
  await assert.rejects(ask(req({ model }), opts()), { message: said });
  assert.ok(lines.at(-1)?.startsWith(`ai openrouter ${model}: failed`), lines.at(-1));
  assert.ok(!lines.at(-1)?.includes('Sure!'), lines.at(-1));
}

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

// the picker: only models with structured output, priced per 1M tokens; credits left only with a key
{
  assert.deepStrictEqual(await models('openrouter', 'sk-test', base), {
    models: [{ id: 'a/json', name: 'A: Json', price: { input: 0.15, output: 0.6 } }],
    left: 7.5,
  });
  const before = seen.filter((s) => s.url === '/credits').length;
  assert.strictEqual((await models('openrouter', '', base)).left, null);
  assert.strictEqual(seen.filter((s) => s.url === '/credits').length, before);
}

server.close();
