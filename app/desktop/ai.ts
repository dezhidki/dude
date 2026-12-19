// The ai providers, in main: OpenRouter with your key, or Claude Code on this computer. The window asks through
// main.ts's ai call and never sees the key. Each run writes one log line: provider, model, sizes and time, never its
// words. Tested by tests/desktop/ai.test.ts against fakes; scripts/ai-check.mjs checks the real services.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  AiEffort,
  AiKeyCheck,
  AiModel,
  AiModelList,
  AiProvider,
  AiReply,
  AiRequest,
  AiTurn,
  AiUsage,
} from '../web/api.ts';
import { effortOk } from './ipcargs.ts';

const OPENROUTER = 'https://openrouter.ai/api/v1';
const NO_GOOD = 'openrouter: key no good.';

/** what a provider gives back; ask() adds the time */
type Answer = { json: unknown; usage: Omit<AiUsage, 'ms'> };

const obj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** the first field of the window's request that is wrong, or null. A model is never a flag (no leading -, no space),
 * and OpenRouter needs one; an effort is one the provider takes */
export function requestError(r: unknown): string | null {
  if (!obj(r)) {
    return 'request';
  }
  if (r.provider !== 'openrouter' && r.provider !== 'claude') {
    return 'provider';
  }
  if (typeof r.model !== 'string' || !/^(?!-)\S{0,120}$/.test(r.model) || (r.provider === 'openrouter' && !r.model)) {
    return 'model';
  }
  if (r.effort !== undefined && !effortOk(r.provider, r.effort)) {
    return 'effort';
  }
  if (typeof r.system !== 'string') {
    return 'system';
  }
  const turnOk = (t: unknown) => obj(t) && (t.role === 'user' || t.role === 'assistant') && typeof t.text === 'string';
  if (!Array.isArray(r.turns) || !r.turns.length || !r.turns.every(turnOk)) {
    return 'turns';
  }
  return obj(r.schema) ? null : 'schema';
}

/** a provider's message as dude says it: its first line, 200 characters at most, with a full stop */
const said = (s: string) => {
  const t = s.split('\n')[0].slice(0, 200).trimEnd();
  return /[.!?]$/.test(t) ? t : `${t}.`;
};

function parsed(text: unknown): unknown {
  try {
    return JSON.parse(String(text));
  } catch {
    throw new Error('ai reply not json.');
  }
}

// ---------- OpenRouter ----------

interface Failed {
  error?: { code?: number; message?: string };
}

/** a body read up to max bytes: past it, the rest is not read and the call fails */
async function body(r: Response, max: number): Promise<string> {
  const parts: Uint8Array[] = [];
  let n = 0;
  try {
    for await (const c of r.body ?? []) {
      n += c.length;
      if (n > max) {
        break;
      }
      parts.push(c);
    }
  } catch {} // cut short: what came, which won't read as JSON
  if (n > max) {
    throw new Error('openrouter: reply too big.');
  }
  return Buffer.concat(parts).toString();
}

/** an OpenRouter call; a refusal in dude's words. No key: no Authorization header */
async function call<T>(at: string, key: string, base: string, init: RequestInit = {}, max = Infinity): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`${base}${at}`, {
      ...init,
      headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) },
    });
  } catch (e) {
    throw (e as Error).name === 'AbortError' ? e : new Error('openrouter: no answer. offline?');
  }
  const text = await body(r, max);
  let j = {} as T & Failed;
  try {
    j = JSON.parse(text) || {}; // a JSON null is no answer
  } catch {}
  if (!r.ok || j.error) {
    // its words never carry the key, nor what looks like an OpenRouter key: they reach the window and the log
    const code = r.ok ? Number(j.error?.code) : r.status,
      m = String(j.error?.message ?? `http ${r.status}`)
        .split(key || '\0')
        .join('…')
        .replace(/sk-or-\S+/g, '…');
    throw new Error(
      code === 401
        ? NO_GOOD
        : code === 402
          ? 'openrouter: no credits left.'
          : /data policy/i.test(m)
            ? 'openrouter: no private provider for this model. pick another.'
            : `openrouter: ${said(m)}`,
    );
  }
  return j;
}

interface Completion {
  choices?: { message?: { content?: string | null } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
}

// the share of max_tokens OpenRouter gives thinking at each effort (its reasoning tokens doc). Thinking counts toward
// max_tokens, so max_tokens grows to leave the reply its 8192 at any effort. ponytail: OpenRouter routes only to
// providers that answer that long, so a model whose providers all stop short fails at high (40960); cap it per model
// (/models top_provider.max_completion_tokens) if that bites
const THINK: Partial<Record<AiEffort, number>> = { low: 0.2, medium: 0.5, high: 0.8 };

/** what goes to OpenRouter besides the run: the effort, when it takes one, and max_tokens with room for it */
function thinking(req: AiRequest) {
  const effort = effortOk('openrouter', req.effort) ? req.effort : null;
  return {
    // a plan is far smaller than 8192; one cut short fails as not json
    max_tokens: Math.round(8192 / (1 - (effort ? (THINK[effort] ?? 0) : 0))),
    // the thinking's words never come back: billed all the same, never read
    ...(effort ? { reasoning: { effort, exclude: true } } : {}),
  };
}

async function openRouter(req: AiRequest, key: string, signal: AbortSignal, base: string): Promise<Answer> {
  if (!key) {
    throw new Error('need openrouter key. see settings.');
  }
  const think = thinking(req);
  const j = await call<Completion>(
    '/chat/completions',
    key,
    base,
    {
      method: 'POST',
      signal,
      body: JSON.stringify({
        model: req.model,
        messages: [
          { role: 'system', content: req.system },
          ...req.turns.map((t) => ({ role: t.role, content: t.text })),
        ],
        response_format: { type: 'json_schema', json_schema: { name: 'reply', strict: true, schema: req.schema } },
        ...think,
        // no provider that keeps or trains on what it's sent; only those that take the reply's schema, and the effort
        // when sent (a model with no provider that thinks is refused: settings says so, from /models' reasoning)
        provider: { data_collection: 'deny', require_parameters: true },
        usage: { include: true },
      }),
    },
    think.max_tokens * 128, // a token is some 4 bytes: a reply 30 times max_tokens is not read (1 MiB at 8192)
  );
  const u = j.usage;
  return {
    json: parsed(j.choices?.[0]?.message?.content),
    usage: { input: u?.prompt_tokens ?? 0, output: u?.completion_tokens ?? 0, cost: u?.cost ?? null },
  };
}

interface ModelList {
  data?: {
    id: string;
    name?: string;
    pricing?: { prompt?: string; completion?: string };
    supported_parameters?: string[];
  }[];
}

/** dollars per 1M tokens from OpenRouter's per token; none for a price it doesn't fix (-1) */
const perM = (p?: string) => {
  const n = Number(p);
  return p !== undefined && Number.isFinite(n) && n >= 0 ? +(n * 1e6).toPrecision(6) : null;
};

/** a number OpenRouter gave, else null */
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** what OpenRouter says of a key. /key takes any key: it works (200), it does not (401), or anything else (a 429, a
 * 500, no answer) leaves it not checked. /credits, the account's money, takes only some keys: its refusal says nothing */
async function keyCheck(key: string, base: string): Promise<AiKeyCheck> {
  const credits = call<{ data?: { total_credits?: number; total_usage?: number } }>('/credits', key, base).catch(
    () => null,
  );
  try {
    const k = (await call<{ data?: { usage?: number; limit_remaining?: number | null } }>('/key', key, base)).data,
      c = (await credits)?.data,
      total = num(c?.total_credits),
      spent = num(c?.total_usage),
      keyLeft = num(k?.limit_remaining);
    return {
      ok: true,
      keyLeft: keyLeft === null ? null : Math.max(0, keyLeft), // spent a little past it: $0, not below
      used: num(k?.usage),
      left: total === null || spent === null ? null : Math.max(0, total - spent),
    };
  } catch (e) {
    const m = (e as Error).message;
    return m === NO_GOOD ? { ok: false } : { ok: null, why: m.replace(/^openrouter: /, '') };
  }
}

/** the models the picker offers (only those that take a reply's schema), and with a key what OpenRouter says of it.
 * No list keeps what it said of the key, with why */
export async function models(provider: AiProvider, key: string, base = OPENROUTER): Promise<AiModelList> {
  if (provider === 'claude') {
    return { models: CLAUDE_MODELS, key: null };
  }
  const [list, check] = await Promise.all([
    call<ModelList>('/models', '', base).catch((e: Error) => e),
    key ? keyCheck(key, base) : null,
  ]);
  if (list instanceof Error) {
    return { models: [], key: check, listError: list.message };
  }
  return {
    models: (list.data ?? [])
      .filter((m) => m.supported_parameters?.includes('structured_outputs'))
      .map((m) => {
        const input = perM(m.pricing?.prompt),
          output = perM(m.pricing?.completion);
        return {
          id: m.id,
          name: m.name ?? m.id,
          ...(input !== null && output !== null ? { price: { input, output } } : {}),
          ...(m.supported_parameters?.includes('reasoning') ? { thinks: true as const } : {}),
        };
      }),
    key: check,
  };
}

// ---------- Claude Code ----------

/** its model names; any other it knows can be typed. None: its own default */
const CLAUDE_MODELS: AiModel[] = ['sonnet', 'opus', 'haiku', 'fable'].map((id) => ({ id, name: id }));

/** claude on PATH, else where its installer puts it (an app started from the desktop may get a shorter PATH). Only
 * whole paths: a PATH entry like . would run whatever claude sits in the folder dude started in */
export function findClaude(env: NodeJS.ProcessEnv = process.env): string | null {
  const home = env.HOME ?? env.USERPROFILE,
    name = process.platform === 'win32' ? 'claude.exe' : 'claude',
    dirs = [
      ...(env.PATH ?? '').split(path.delimiter),
      ...(home ? [path.join(home, '.local', 'bin'), path.join(home, '.claude', 'local')] : []),
    ];
  for (const d of dirs.filter((x) => path.isAbsolute(x))) {
    const f = path.join(d, name);
    try {
      fs.accessSync(f, fs.constants.X_OK);
      if (fs.statSync(f).isFile()) {
        return f;
      }
    } catch {}
  }
  return null;
}

/** one turn of JSON against the schema, with none of its tools, MCP servers, settings or hooks, and no saved session.
 * Each value joined to its flag (--x=v): none can read as a flag */
export function claudeArgs(req: AiRequest, systemFile: string): string[] {
  return [
    '-p',
    '--output-format=json',
    `--json-schema=${JSON.stringify(req.schema)}`,
    '--tools=',
    '--strict-mcp-config',
    '--setting-sources=',
    '--no-session-persistence',
    `--system-prompt-file=${systemFile}`,
    ...(req.model ? [`--model=${req.model}`] : []),
    ...(effortOk('claude', req.effort) ? [`--effort=${req.effort}`] : []), // only a listed one: never a flag
  ];
}

// what claude needs to run and find its sign-in, and nothing else of dude's
const KEEP = [
  'HOME',
  'USER',
  'LOGNAME',
  'LANG',
  'LC_ALL',
  'TMPDIR',
  'TEMP',
  'TMP',
  'USERPROFILE',
  'APPDATA',
  'LOCALAPPDATA',
  'SYSTEMROOT',
  'CLAUDE_CONFIG_DIR',
  'HTTPS_PROXY',
  'HTTP_PROXY',
  'NO_PROXY',
  'https_proxy',
  'http_proxy',
  'no_proxy',
  // a company CA behind TLS inspection: what claude in a terminal reads, and what ca.ts's system store follows. A
  // packaged dude has no NODE_EXTRA_CA_CERTS to pass (its fuse unsets it)
  'NODE_EXTRA_CA_CERTS',
  'SSL_CERT_FILE',
  'SSL_CERT_DIR',
];

/** claude's environment: its folder first on PATH (an npm claude finds its node there), no updates or reports */
export function claudeEnv(env: NodeJS.ProcessEnv, bin: string): NodeJS.ProcessEnv {
  return {
    ...Object.fromEntries(KEEP.filter((k) => env[k] !== undefined).map((k) => [k, env[k]])),
    PATH: [path.dirname(bin), env.PATH].filter(Boolean).join(path.delimiter),
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  };
}

/** the run so far as one prompt (no saved session to continue). It starts User: even with one turn: a prompt that
 * starts with / runs a Claude Code command and never reaches the model */
const prompt = (turns: AiTurn[]) =>
  turns.map((t) => `${t.role === 'user' ? 'User' : 'Assistant'}: ${t.text}`).join('\n\n');

interface ClaudeOut {
  is_error?: boolean;
  subtype?: string;
  result?: string;
  structured_output?: unknown;
  total_cost_usd?: number;
  usage?: {
    input_tokens?: number;
    cache_read_input_tokens?: number;
    cache_creation_input_tokens?: number;
    output_tokens?: number;
  };
}

/** claude -p in an empty folder of its own, the prompt on stdin, the system prompt from a file beside that folder. A
 * stop kills it (SIGTERM, then SIGKILL after 2 s); the folder goes however it ends */
async function claude(req: AiRequest, signal: AbortSignal, env: NodeJS.ProcessEnv): Promise<Answer> {
  const bin = findClaude(env);
  if (!bin) {
    throw new Error('claude not found.');
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dude-ai-')),
    sys = path.join(dir, 'system.txt'),
    cwd = path.join(dir, 'run');
  try {
    fs.writeFileSync(sys, req.system, { mode: 0o600 });
    fs.mkdirSync(cwd);
    const { code, out } = await new Promise<{ code: number | null; out: string }>((ok, no) => {
      const p = spawn(bin, claudeArgs(req, sys), { cwd, env: claudeEnv(env, bin), signal, windowsHide: true });
      let text = '',
        ended = false;
      p.stdout.on('data', (d) => {
        text += d;
      });
      p.stderr.resume();
      p.stdin.on('error', () => {}); // it quit before reading all of it: its exit says why
      p.on('exit', () => {
        ended = true;
      });
      p.on('error', (e) => {
        if (e.name === 'AbortError') {
          setTimeout(() => ended || p.kill('SIGKILL'), 2000).unref();
        }
        no(e);
      });
      p.on('close', (c) => ok({ code: c, out: text }));
      p.stdin.end(prompt(req.turns));
    });
    let j: ClaudeOut;
    try {
      j = JSON.parse(out.trim().split('\n').at(-1) ?? '');
    } catch {
      throw new Error(`claude: exit ${code}.`);
    }
    if (j.is_error) {
      throw new Error(`claude: ${said(j.result || j.subtype || 'failed')}`);
    }
    const u = j.usage ?? {};
    return {
      json: j.structured_output !== undefined ? j.structured_output : parsed(j.result),
      usage: {
        input: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0),
        output: u.output_tokens ?? 0,
        cost: j.total_cost_usd ?? null,
      },
    };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// ---------- a run ----------

const kB = (n: number) => `${(n / 1024).toFixed(1)} kB`;

/** a run: the window's request checked, sent to its provider, timed, and logged in one line with none of its words */
export async function ask(
  req: AiRequest,
  o: { key: string; signal: AbortSignal; log: (line: string) => void; base?: string; env?: NodeJS.ProcessEnv },
): Promise<AiReply> {
  const bad = requestError(req);
  if (bad) {
    throw new Error(`bad ai request: ${bad}.`);
  }
  const t0 = Date.now(),
    sent = Buffer.byteLength(JSON.stringify(req)),
    who = `ai ${req.provider} ${req.model || 'default'}${req.effort ? ` ${req.effort}` : ''}`,
    secs = () => `${((Date.now() - t0) / 1000).toFixed(2)} s`;
  try {
    const r =
      req.provider === 'openrouter'
        ? await openRouter(req, o.key, o.signal, o.base ?? OPENROUTER)
        : await claude(req, o.signal, o.env ?? process.env);
    o.log(`${who}: ${kB(sent)} sent, ${kB(Buffer.byteLength(JSON.stringify(r.json)))} back, ${secs()}`);
    return { json: r.json, usage: { ...r.usage, ms: Date.now() - t0 } };
  } catch (e) {
    const err = (e as Error).name === 'AbortError' ? new Error('ai stopped.') : (e as Error);
    o.log(`${who}: failed after ${secs()}, ${kB(sent)} sent: ${err.message}`);
    throw err;
  }
}
