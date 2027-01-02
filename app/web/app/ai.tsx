// ---------- ai ----------
// Settings' ai section: who answers (off, OpenRouter, Claude Code), the OpenRouter key (checked, and only one not
// refused shows the rest), the model, what a run costs, and a try button that runs the hidden ai: Test. Runs and the
// key live in main (desktop/ai.ts): the key goes there once and never comes back. ask() is the one way to a run.

import { createEffect, createMemo, createStore } from 'solid-js';
import { EFFORTS, effortOk, OUT } from '../../desktop/ipcargs.ts';
import type { AiEffort, AiKeyCheck, AiModel, AiProvider, AiReply, AiRequest, AiSetup, AiUsage } from '../api.ts';
import { errText } from '../errors.ts';
import { tip } from './commands.ts';
import { Sugg } from './composer.tsx';
import { B, change, on, S, toast } from './core.ts';
import { press } from './events.ts';
import { ic } from './icons.tsx';
import { closeSugg, type Src } from './people.ts';
import { SET, Seg, setSetting } from './settings.tsx';

const [aiState, setAi] = createStore({
  /** main's answer; null: no ai here (the demo) */
  setup: null as AiSetup | null,
  models: [] as AiModel[],
  /** what OpenRouter last said of the key set (kept while it is checked again: nothing jumps); null: no key */
  key: null as AiKeyCheck | null,
  /** main is checking the key */
  checking: false,
  busy: false,
  typed: '', // Claude Code: a typed name no row holds, which Enter keeps
  last: null as AiUsage | null,
});

/** OpenRouter's key is set and not refused (it works, or was not checked): the model comes next */
const keyWorks = () => !!aiState.setup?.key && !!aiState.key && aiState.key.ok !== false;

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
    keepThinks(aiState.models);
  }
};

/** kept with the settings: the picked OpenRouter model's /models entry lists no reasoning, so its runs send no effort,
 * even before the list loads. A model the list lacks keeps what was kept */
function keepThinks(list: AiModel[]) {
  const m = provider() === 'openrouter' ? list.find((x) => x.id === chosen()) : undefined,
    v = m && !m.thinks ? m.id : undefined;
  if (m && SET().aiNoThink !== v) {
    setSetting('aiNoThink', v);
  }
}

/** the effort picked for the provider, if it takes it (OpenRouter never xhigh or max); none: its own */
const picked = (): AiEffort | undefined => {
  const p = provider(),
    e = p && SET().aiEfforts?.[p];
  return p && effortOk(p, e) ? e : undefined;
};
/** an OpenRouter effort picked for a model that can't think: kept, never sent */
const noThink = () => provider() === 'openrouter' && !!picked() && SET().aiNoThink === chosen();
/** the effort a run sends; none: nothing sent */
const effort = () => (noThink() ? undefined : picked());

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

/** the last readModels asked: an older answer that comes after it is dropped */
let asked = 0;

/** the provider's models and, with an OpenRouter key, what OpenRouter says of it (the key line shows checking, the
 * rest stays as it was) */
async function readModels() {
  const p = provider(),
    n = ++asked;
  change(() =>
    setAi((s) => {
      s.checking = p === 'openrouter' && !!s.setup?.key;
    }),
  );
  if (!p) {
    return;
  }
  try {
    const r = await B.aiModels?.(p);
    if (n === asked) {
      change(() =>
        setAi((s) => {
          s.models = r?.models ?? [];
          s.checking = false;
          if (p === 'openrouter') {
            s.key = r?.key ?? null; // Claude Code's answer keeps it: back on OpenRouter it shows while checked again
          }
        }),
      ); // flushed: the list below reads it
      change(() => keepThinks(r?.models ?? []));
      if (r?.listError) {
        toast(`no model list: ${r.listError}`);
      }
      const el = document.activeElement as HTMLInputElement | null;
      if (el?.dataset.a === 'aimodel') {
        change(() => modelSuggest(el)); // the field had the cursor before the list came
      }
    }
  } catch (e) {
    if (n === asked) {
      change(() =>
        setAi((s) => {
          s.checking = false; // the key's last answer stays; the toast says why there is no list
        }),
      );
      toast(`no model list: ${errText(e)}`);
    }
  }
}

function pickProvider(v: string) {
  setSetting('aiProvider', v === 'off' ? undefined : (v as AiProvider));
  setAi((s) => {
    s.models = [];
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
    void readModels(); // the new key checked at once; none: its line goes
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
  const e = effort(),
    r = await B.ai({ ...req, provider: p, model: chosen(), ...(e ? { effort: e } : {}) });
  change(() =>
    setAi((s) => {
      s.last = r.usage;
    }),
  );
  return r;
}

export const aiBusy = () => aiState.busy;
export const stopAi = () => void B.aiStop?.();
/** a provider is picked and this dude can ask it: the ai: commands show */
export const aiOn = () => !!provider() && !!B.ai;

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

// The model picker, a dropdown on the show as list's machinery: every row while the field shows the picked one (or
// none), else those with the text in their id or name, the first picked. OpenRouter takes only a listed model; Claude
// Code its own default (''), a listed one, or any other name it knows.
/** dollars: cents, or two digits that show below 10 cents */
const usd = (n: number) => `$${n >= 1e-6 && n < 0.1 ? +n.toPrecision(2) : n.toFixed(2)}`; // float dust is $0.00, not 1e-11
const price = (m: AiModel) => (m.price ? `${usd(m.price.input)} in, ${usd(m.price.output)} out` : '');
const DEFAULT: AiModel = { id: '', name: 'default (claude code picks)' };
const rows = () => (provider() === 'claude' ? [DEFAULT, ...aiState.models] : aiState.models);
/** what the field shows: the picked model, or Claude Code's default by its name */
const shown = () => chosen() || (provider() === 'claude' ? DEFAULT.name : '');
/** the model the field's text names: Claude Code's default by its name is '' */
const typedId = (el: HTMLInputElement) => {
  const v = el.value.trim();
  return provider() === 'claude' && v === DEFAULT.name ? '' : v;
};

/** a model name main takes (ai.ts: no space, no leading -, up to 120 long) */
const NAME = /^(?!-)\S{1,120}$/;

/** typed: from typing, which filters even by a name Claude Code took as typed */
function modelSuggest(el: HTMLInputElement, typed = false) {
  const q = typedId(el).toLowerCase(),
    all = rows(),
    at = all.findIndex((m) => m.id.toLowerCase() === q),
    whole = !q || at >= 0 || (!typed && q === chosen().toLowerCase()),
    list = whole ? all : all.filter((m) => `${m.id} ${m.name}`.toLowerCase().includes(q));
  if (!list.length || document.activeElement !== el) {
    closeSugg();
    return false;
  }
  const items = list.map((m) => ({ label: m.name, hint: m.price ? `${price(m)} per 1M` : '', insert: m.id || m.name }));
  S.sugg = { el, start: 0, end: el.value.length, items, i: whole ? at : 0 };
  return true; // the list shows (a read of S.sugg right after a write still holds the old)
}

/** a click or ↓ in the model field: its list, when shut (Esc, or a model taken) */
export function openModels(el: HTMLInputElement) {
  if (S.sugg?.el !== el) {
    modelSuggest(el);
  }
}

/** Enter in the field with no row picked: Claude Code keeps a name it may know (never one with a space); the field
 * shows the stored model again */
export function commitModel(el: HTMLInputElement) {
  const v = typedId(el);
  if (provider() === 'claude' && NAME.test(v)) {
    setModel(v);
  }
  el.value = shown();
  setAi((s) => {
    s.typed = '';
  });
  closeSugg();
}

// typing only filters: the model is stored when a row is taken (took), or on Enter (commitModel)
export const MODEL: Src = {
  refresh: (el) => {
    const v = typedId(el);
    const open = modelSuggest(el, true);
    setAi((s) => {
      s.typed = !open && v && (provider() === 'openrouter' || NAME.test(v)) ? v : ''; // no row: Enter keeps it, or says so
    });
  },
  took: (el) => {
    setModel(typedId(el));
    el.value = shown();
  },
  focus: (el) => modelSuggest(el),
  leave: (el) => {
    el.value = shown(); // left half-typed: the picked one shows again
    setAi((s) => {
      s.typed = '';
    });
  },
  tab: 'move-on',
};

// The effort picker, the same dropdown with a few fixed rows: every row while the field shows the picked one, else those
// starting with the text (h, x, ma), so letters and Enter or Tab pick one. 'default' sends none
const effortShown = () => picked() ?? 'default';
function effortSuggest(el: HTMLInputElement) {
  const p = provider(),
    q = el.value.trim().toLowerCase(),
    all = p ? ['default', ...EFFORTS[p]] : [],
    typed = q !== effortShown(),
    list = typed ? all.filter((x) => x.startsWith(q)) : all;
  if (!list.length || document.activeElement !== el) {
    closeSugg();
    return;
  }
  const items = list.map((x) => ({ label: x, hint: x === 'default' ? 'model picks.' : '', insert: x }));
  S.sugg = { el, start: 0, end: el.value.length, items, i: typed ? 0 : list.indexOf(effortShown()) };
}

export const EFFORT: Src = {
  refresh: effortSuggest,
  focus: effortSuggest,
  took: (el) => {
    const p = provider(),
      v = el.value;
    if (p) {
      setSetting('aiEfforts', { ...SET().aiEfforts, [p]: effortOk(p, v) ? v : undefined });
    }
    el.value = effortShown();
  },
  leave: (el) => {
    el.value = effortShown(); // left half-typed: the picked one shows again
  },
  tab: 'move-on',
};

/** what is wrong with the effort here, from /models: the model can't think (none sent), or its top provider answers
 * shorter than the effort's max_tokens (ipcargs.ts OUT), so OpenRouter finds no provider; '' with nothing */
function effortBad(): string {
  const m = aiState.models.find((x) => x.id === chosen()),
    e = effort();
  return noThink()
    ? 'model does not think. effort not sent.'
    : provider() === 'openrouter' && e && m?.maxOut && m.maxOut < (OUT[e] ?? 0)
      ? `model answers too short for ${e}. pick lower effort.`
      : '';
}

const KEPT = {
  keyring: 'key kept in keyring.',
  passphrase: 'key kept under passphrase.',
  plain: 'key kept as plain text, like sign-in.',
};

const keyHint = (st: AiSetup) =>
  !st.key ? 'Enter saves. dude never shows it again.' : st.kept ? KEPT[st.kept] : 'key kept until dude closes.';

const k = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));

/** what OpenRouter said of the key: what this key may still spend (else what it spent), the account's credits left;
 * '' with none set */
function keyLine(): string {
  const c = aiState.key;
  if (!aiState.setup?.key) {
    return '';
  }
  if (aiState.checking) {
    return 'checking key.';
  }
  if (!c) {
    return '';
  }
  if (c.ok === null) {
    return `key not checked: ${c.why}`;
  }
  if (!c.ok) {
    return 'key does not work.';
  }
  const mine =
    c.keyLeft !== null ? ` ${usd(c.keyLeft)} left on this key.` : c.used !== null ? ` used ${usd(c.used)}.` : '';
  return `key works.${mine}${c.left !== null ? ` ${usd(c.left)} left.` : ''}`;
}

/** a stored OpenRouter model OpenRouter no longer lists (or no longer with a reply's schema), the picked model's
 * price, the last run's tokens and cost */
function money(): string {
  const m = aiState.models.find((x) => x.id === chosen()),
    u = aiState.last;
  return [
    provider() === 'openrouter' && aiState.models.length && chosen() && !m ? 'model gone. pick another.' : '',
    m?.price ? `this model: ${price(m)} per 1M tokens.` : '',
    u ? `last run: ${k(u.input)} in, ${k(u.output)} out${u.cost !== null ? `, ${usd(u.cost)}` : ''}.` : '',
  ]
    .filter(Boolean)
    .join(' ');
}

// a dropdown: its ▾, and the list on focus, a click or ↓; the value is the picked model's (a memo: other settings
// leave it). The list keeps the picked row in view, in its own scroll and on the page; opened with none picked, the
// whole list
function ModelField(props: { value: string }) {
  createEffect(
    () => (S.sugg?.el.dataset.a === 'aimodel' ? S.sugg.i : null),
    (i) => {
      const box = document.getElementById('sugg-aimodel');
      if (box && i !== null) {
        (box.children[i] ?? box).scrollIntoView({ block: 'nearest' });
      }
    },
  );
  return (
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
        spellcheck="false" // a string: {false} drops the attribute, and Chromium checks spelling then
        placeholder="pick model. type to search."
        value={props.value}
        onClick={on((e: MouseEvent) => {
          const el = e.currentTarget as HTMLInputElement;
          if (el.value === shown()) {
            el.select(); // the stored model shows: typing replaces it
          }
          openModels(el);
        })}
      />
      <span class="aimodel-v" aria-hidden="true">
        <ic.down />
      </span>
      <Sugg field="aimodel" />
    </div>
  );
}

// the effort dropdown: its list, once open, wholly on the page (the field sits low in settings)
function EffortField(props: { value: string }) {
  createEffect(
    () => S.sugg?.el.dataset.a === 'aieffort',
    (open) => {
      if (open) {
        document.getElementById('sugg-aieffort')?.scrollIntoView({ block: 'nearest' });
      }
    },
  );
  return (
    <div class="aimodel aieffort">
      <input
        class="field"
        data-a="aieffort"
        role="combobox"
        aria-autocomplete="list"
        aria-controls="sugg-aieffort"
        aria-expanded="false"
        aria-label="Effort"
        aria-describedby="ai-effort-hint ai-effort-bad"
        title="Pick Effort (Enter)"
        autocomplete="off"
        spellcheck="false"
        value={props.value}
        onClick={on((e: MouseEvent) => {
          const el = e.currentTarget as HTMLInputElement;
          el.select(); // typing replaces it
          if (S.sugg?.el !== el) {
            effortSuggest(el);
          }
        })}
      />
      <span class="aimodel-v" aria-hidden="true">
        <ic.down />
      </span>
      <Sugg field="aieffort" />
    </div>
  );
}

export function AiSection() {
  const p = createMemo(provider),
    model = createMemo(chosen),
    value = createMemo(shown),
    eff = createMemo(effortShown), // a memo, as the model's: other settings leave the field
    // the model, once there is a way to run it: Claude Code once found, OpenRouter once its key is not refused
    step2 = createMemo(() => (p() === 'claude' && !!aiState.setup?.claude) || (p() === 'openrouter' && keyWorks()));
  return (
    <>
      {aiState.setup ? (
        <section>
          <div class="side">
            <h2 id="set-ai">ai</h2>
          </div>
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
              {keyLine() ? (
                <p
                  class={['hint', { bad: !aiState.checking && aiState.key?.ok === false }]}
                  data-a="ai-key-check"
                  role="status"
                >
                  {keyLine()}
                </p>
              ) : null}
            </>
          ) : p() === 'claude' ? (
            <p class="hint">
              {aiState.setup?.claude
                ? 'runs claude code on this computer, on your claude plan. no tools, no mcp, none of its settings.'
                : 'claude not found. install claude code first.'}
            </p>
          ) : (
            <p class="hint">off. nothing leaves dude.</p>
          )}
          {step2() ? (
            <>
              <ModelField value={value()} />
              {aiState.typed ? (
                <p class="hint">
                  {provider() === 'claude' ? 'Enter keeps a model not listed.' : 'not listed. pick a row.'}
                </p>
              ) : null}
              {money() ? <p class="hint">{money()}</p> : null}
              <p class="hint" id="ai-effort-hint">
                effort: how hard model thinks. more costs more.
              </p>
              <EffortField value={eff()} />
              {effortBad() ? (
                <p class="hint bad" id="ai-effort-bad" role="status">
                  {effortBad()}
                </p>
              ) : null}
              {p() === 'claude' || model() ? (
                <div class="setrow try">
                  <span class="hint">{aiState.busy ? 'ai thinking. Esc stops.' : ''}</span>
                  <button data-a="ai-test" onClick={press('ai-test')} title={tip('ai-test')}>
                    {aiState.busy ? 'stop' : 'try'}
                  </button>
                </div>
              ) : null}
            </>
          ) : null}
        </section>
      ) : null}
    </>
  );
}
