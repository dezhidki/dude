// The ai providers, in main: OpenRouter with your key, or Claude Code on this computer. The window asks through
// main.ts's ai call and never sees the key. Each run writes one log line: provider, model, sizes and time, never its
// words. Tested by tests/desktop/ai.test.ts against fakes; scripts/ai-check.mjs checks the real services.
import type { AiModel, AiProvider, AiReply, AiRequest, AiUsage } from '../web/api.ts';

export const OPENROUTER = 'https://openrouter.ai/api/v1';

/** what a provider gives back; ask() adds the time */
type Answer = { json: unknown; usage: Omit<AiUsage, 'ms'> };

const obj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** the first field of the window's request that is wrong, or null. A model is never a flag (no leading -, no space),
 * and OpenRouter needs one */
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

/** an OpenRouter call; a refusal in dude's words. No key: no Authorization header */
async function call<T>(path: string, key: string, base: string, init: RequestInit = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`${base}${path}`, {
      ...init,
      headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) },
    });
  } catch (e) {
    throw (e as Error).name === 'AbortError' ? e : new Error('openrouter: no answer. offline?');
  }
  const j = (await r.json().catch(() => ({}))) as T & Failed;
  if (!r.ok || j.error) {
    const code = r.ok ? Number(j.error?.code) : r.status,
      m = String(j.error?.message ?? `http ${r.status}`);
    throw new Error(
      code === 401
        ? 'openrouter: key no good.'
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

async function openRouter(req: AiRequest, key: string, signal: AbortSignal, base: string): Promise<Answer> {
  if (!key) {
    throw new Error('need openrouter key. see settings.');
  }
  const j = await call<Completion>('/chat/completions', key, base, {
    method: 'POST',
    signal,
    body: JSON.stringify({
      model: req.model,
      messages: [{ role: 'system', content: req.system }, ...req.turns.map((t) => ({ role: t.role, content: t.text }))],
      response_format: { type: 'json_schema', json_schema: { name: 'reply', strict: true, schema: req.schema } },
      // no provider that keeps or trains on what it's sent; only those that take the reply's schema
      provider: { data_collection: 'deny', require_parameters: true },
      usage: { include: true },
    }),
  });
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

/** the models the picker offers (only those that take a reply's schema) and the credits left (with a key) */
export async function models(
  provider: AiProvider,
  key: string,
  base = OPENROUTER,
): Promise<{ models: AiModel[]; left: number | null }> {
  if (provider === 'claude') {
    throw new Error('claude not found.'); // Task 2
  }
  const [list, credits] = await Promise.all([
    call<ModelList>('/models', '', base),
    key
      ? call<{ data?: { total_credits: number; total_usage: number } }>('/credits', key, base).catch(() => null)
      : null,
  ]);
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
        };
      }),
    left: credits?.data ? credits.data.total_credits - credits.data.total_usage : null,
  };
}

// ---------- a run ----------

const kB = (n: number) => `${(n / 1024).toFixed(1)} kB`;

/** a run: the window's request checked, sent to its provider, timed, and logged in one line with none of its words */
export async function ask(
  req: AiRequest,
  o: { key: string; signal: AbortSignal; log: (line: string) => void; base?: string },
): Promise<AiReply> {
  const bad = requestError(req);
  if (bad) {
    throw new Error(`bad ai request: ${bad}.`);
  }
  const t0 = Date.now(),
    sent = Buffer.byteLength(JSON.stringify(req)),
    who = `ai ${req.provider} ${req.model || 'default'}`,
    secs = () => `${((Date.now() - t0) / 1000).toFixed(2)} s`;
  try {
    const r = await openRouter(req, o.key, o.signal, o.base ?? OPENROUTER);
    o.log(`${who}: ${kB(sent)} sent, ${kB(Buffer.byteLength(JSON.stringify(r.json)))} back, ${secs()}`);
    return { json: r.json, usage: { ...r.usage, ms: Date.now() - t0 } };
  } catch (e) {
    const err = (e as Error).name === 'AbortError' ? new Error('ai stopped.') : (e as Error);
    o.log(`${who}: failed after ${secs()}, ${kB(sent)} sent: ${err.message}`);
    throw err;
  }
}
