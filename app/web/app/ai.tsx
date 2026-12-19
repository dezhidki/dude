// ---------- ai ----------
// Settings' ai section: who answers (off, OpenRouter, Claude Code), the OpenRouter key, the model, what a run costs,
// and a try button that runs the hidden ai: Test. Runs and the key live in main (desktop/ai.ts): the key goes there
// once and never comes back. ask() is the one way to a run.

import { createMemo, createStore } from 'solid-js';
import type { AiModel, AiProvider, AiReply, AiRequest, AiSetup, AiUsage } from '../api.ts';
import { errText } from '../errors.ts';
import { tip } from './commands.ts';
import { Sugg } from './composer.tsx';
import { B, change, on, S, toast } from './core.ts';
import { press } from './events.ts';
import { closeSugg, type Src } from './people.ts';
import { SET, Seg, setSetting } from './settings.tsx';

const [aiState, setAi] = createStore({
  /** main's answer; null: no ai here (the demo) */
  setup: null as AiSetup | null,
  models: [] as AiModel[],
  /** OpenRouter's credits left, in dollars */
  left: null as number | null,
  busy: false,
  last: null as AiUsage | null,
});

const provider = () => SET().aiProvider;
/** the model picked for the provider; '' with Claude Code: its own default */
const chosen = () => {
  const p = provider();
  return p ? (SET().aiModels?.[p] ?? '') : '';
};
const setModel = (id: string) => {
  const p = provider();
  if (p) {
    setSetting('aiModels', { ...SET().aiModels, [p]: id });
  }
};

/** what main says of ai here, and the provider's models: when settings opens */
export async function readAi() {
  const setup = (await B.aiSetup?.().catch(() => null)) ?? null;
  change(() =>
    setAi((s) => {
      s.setup = setup;
    }),
  );
  if (setup) {
    await readModels();
  }
}

async function readModels() {
  const p = provider();
  if (!p) {
    return;
  }
  try {
    const r = await B.aiModels?.(p);
    if (r && provider() === p) {
      change(() =>
        setAi((s) => {
          s.models = r.models;
          s.left = r.left;
        }),
      ); // flushed: the list below reads it
      const el = document.activeElement as HTMLInputElement | null;
      if (el?.dataset.a === 'aimodel') {
        change(() => modelSuggest(el)); // the field had the cursor before the list came
      }
    }
  } catch (e) {
    toast(`no model list: ${errText(e)}`);
  }
}

function pickProvider(v: string) {
  setSetting('aiProvider', v === 'off' ? undefined : (v as AiProvider));
  setAi((s) => {
    s.models = [];
    s.left = null;
    s.last = null; // the other provider's run
  });
  void readModels();
}

async function saveKey(el: HTMLInputElement | null, key: string) {
  try {
    const setup = await B.aiKey?.(key);
    if (el) {
      el.value = '';
    }
    change(() =>
      setAi((s) => {
        s.setup = setup ?? s.setup;
      }),
    );
    void readModels(); // the credits that key has
  } catch (e) {
    toast(`key not saved: ${errText(e)}`);
  }
}

/** a run with the provider and model picked in settings; its cost shows there */
export async function ask(req: Omit<AiRequest, 'provider' | 'model'>): Promise<AiReply> {
  const p = provider();
  if (!p || !B.ai) {
    throw new Error('ai off. pick one in settings.');
  }
  if (p === 'openrouter' && !chosen()) {
    throw new Error('no model. pick one in settings.');
  }
  const r = await B.ai({ ...req, provider: p, model: chosen() });
  change(() =>
    setAi((s) => {
      s.last = r.usage;
    }),
  );
  return r;
}

export const aiBusy = () => aiState.busy;
export const stopAi = () => void B.aiStop?.();

// what ai: Test asks: a reply that only proves the way there works
const TEST = {
  system: 'You check that a connection works. Reply in JSON only.',
  turns: [{ role: 'user' as const, text: 'Say hello to dude in five words or fewer.' }],
  schema: {
    type: 'object',
    properties: { answer: { type: 'string' } },
    required: ['answer'],
    additionalProperties: false,
  },
};

/** ai: Test (the try button): one small run, its answer toasted; again while it runs: stop */
export async function testAi() {
  if (aiState.busy) {
    return stopAi();
  }
  setAi((s) => {
    s.busy = true;
  });
  try {
    const r = await ask(TEST);
    toast(`ai says: ${String((r.json as { answer?: unknown } | null)?.answer ?? '').slice(0, 80)}`);
  } catch (e) {
    toast(errText(e));
  } finally {
    change(() =>
      setAi((s) => {
        s.busy = false;
      }),
    );
  }
}

// The model picker, as show as is: every model while the field shows the picked one (or none), else those with the
// text in their id or name, the first picked. OpenRouter takes only a listed model; Claude Code any name it knows.
const ROWS = 12;
/** dollars: cents, or two digits that show below 10 cents */
const usd = (n: number) => `$${n > 0 && n < 0.1 ? +n.toPrecision(2) : n.toFixed(2)}`;
const price = (m: AiModel) => (m.price ? `${usd(m.price.input)} in, ${usd(m.price.output)} out` : '');

function modelSuggest(el: HTMLInputElement) {
  const q = el.value.trim().toLowerCase(),
    all = aiState.models,
    at = all.findIndex((m) => m.id.toLowerCase() === q),
    list = !q || at >= 0 ? all : all.filter((m) => `${m.id} ${m.name}`.toLowerCase().includes(q));
  if (!list.length || document.activeElement !== el) {
    return closeSugg();
  }
  const items = list.slice(0, ROWS).map((m) => ({ label: m.name, hint: price(m), insert: m.id }));
  S.sugg = { el, start: 0, end: el.value.length, items, i: !q || at >= 0 ? (at < ROWS ? at : -1) : 0 };
}

export const MODEL: Src = {
  refresh: (el) => {
    const v = el.value.trim(),
      listed = aiState.models.some((m) => m.id === v);
    if (listed || provider() === 'claude') {
      setModel(v);
    }
    if (listed) {
      closeSugg(); // taken, or typed in full: the list stays shut
    } else {
      modelSuggest(el);
    }
  },
  focus: modelSuggest,
  leave: (el) => {
    el.value = chosen(); // left half-typed: the picked one shows again
  },
  tab: 'move-on',
};

const KEPT = {
  keyring: 'key kept in keyring.',
  passphrase: 'key kept under passphrase.',
  plain: 'key kept as plain text, like sign-in.',
};

const keyHint = (st: AiSetup) =>
  !st.key ? 'Enter saves. dude never shows it again.' : st.kept ? KEPT[st.kept] : 'key kept until dude closes.';

const k = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));

/** credits left, the picked model's price, the last run's tokens and cost */
function money(): string {
  const m = aiState.models.find((x) => x.id === chosen()),
    u = aiState.last;
  return [
    aiState.left !== null && provider() === 'openrouter' ? `${usd(aiState.left)} left.` : '',
    m?.price ? `this model: ${price(m)} per 1M tokens.` : '',
    u ? `last run: ${k(u.input)} in, ${k(u.output)} out${u.cost !== null ? `, ${usd(u.cost)}` : ''}.` : '',
  ]
    .filter(Boolean)
    .join(' ');
}

// one per provider, so each keeps its own words; the value is the picked model's (a memo: other settings leave it)
const ModelField = (props: { placeholder: string; value: string }) => (
  <div class="aimodel">
    <input
      class="field"
      data-a="aimodel"
      role="combobox"
      aria-autocomplete="list"
      aria-controls="sugg-aimodel"
      aria-expanded="false"
      aria-label="Model"
      autocomplete="off"
      spellcheck={false}
      placeholder={props.placeholder}
      value={props.value}
    />
    <Sugg field="aimodel" />
  </div>
);

export function AiSection() {
  const p = createMemo(provider),
    model = createMemo(chosen);
  return (
    <>
      {aiState.setup ? (
        <section>
          <h2 id="set-ai">ai</h2>
          <Seg
            attr="ai"
            pick={pickProvider}
            opts={[
              ['off', 'off'],
              ['openrouter', 'openrouter'],
              ['claude', 'claude code'],
            ]}
            cur={p() ?? 'off'}
          />
          {p() === 'openrouter' ? (
            <>
              <p class="hint">only providers that don't collect your mail.</p>
              <div class="setrow">
                <input
                  class="field"
                  type="password"
                  data-a="aikey"
                  autocomplete="off"
                  aria-label="OpenRouter key"
                  placeholder={aiState.setup?.key ? 'key set. paste new one to change.' : 'openrouter key'}
                  onKeyDown={(e) => {
                    const el = e.target as HTMLInputElement;
                    if (e.key === 'Enter' && el.value.trim()) {
                      e.preventDefault();
                      void saveKey(el, el.value.trim());
                    }
                  }}
                />
                {aiState.setup?.key ? (
                  <button data-a="ai-key-remove" onClick={on(() => saveKey(null, ''))}>
                    remove
                  </button>
                ) : null}
              </div>
              <p class="hint">{aiState.setup ? keyHint(aiState.setup) : ''}</p>
              <ModelField placeholder="model" value={model()} />
            </>
          ) : p() === 'claude' ? (
            <>
              <p class="hint">
                {aiState.setup?.claude
                  ? 'runs claude code here. no tools, no mcp, no settings.'
                  : 'claude not found. install claude code first.'}
              </p>
              <ModelField placeholder="default" value={model()} />
            </>
          ) : (
            <p class="hint">off. nothing leaves dude.</p>
          )}
          {p() ? (
            <>
              {money() ? <p class="hint">{money()}</p> : null}
              <div class="setrow">
                <span class="hint">{aiState.busy ? 'ai thinking. Esc stops.' : ''}</span>
                <button data-a="ai-test" onClick={press('ai-test')} title={tip('ai-test')}>
                  {aiState.busy ? 'stop' : 'try'}
                </button>
              </div>
            </>
          ) : null}
        </section>
      ) : null}
    </>
  );
}
