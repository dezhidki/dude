// The smoke's ai and notes chapter (smoke.ts CHAPTERS)
import { START, type Step } from './lib.ts';

export const aiAndNotes: Step[] = [
  // ---------- chapter: ai and notes
  START('ai', true),
  // in one window, these steps ran with the system's focus, which people's 'rsvp enter key' gave it (till 'notes view
  // reload'). An offscreen window keeps its focus when another takes it, so people's real: keys don't take it away
  ['ai focus', 'real:', undefined, 0],
  // SEC-05: where the system blocks Chromium's sandbox (an AppImage on Ubuntu 23.10 and later), dude says so once, and
  // settings says so while it lasts. Last: the line stays in settings after
  [
    'sandbox off',
    `document.activeElement?.blur(); __key('Escape'); localStorage.removeItem('dude:sandboxSaid'); __B.sandboxed = async () => false; __key(',', { ctrlKey: true }); return __until(() => [...document.querySelectorAll('.settings h2')].some((h) => h.textContent === 'sandbox')).then(() => { if (__toast() !== 'sandbox off: this system blocks it. see settings.') throw new Error('toast: ' + __toast()); })`,
  ],
  [
    'sandbox once',
    `const said = () => [...document.querySelectorAll('#toast > div')].filter((t) => t.textContent.startsWith('sandbox off')).length, was = said(); __key('Escape'); __key(',', { ctrlKey: true }); return new Promise((r) => setTimeout(r, 300)).then(() => { if (said() > was) throw new Error('said again'); })`,
  ],
  // LLM phase 2: settings' ai section, against stubs of main's ai calls (the demo has none; desktop/ai.ts has its own
  // tests against fakes). ai: Test is a command, never a palette row
  [
    'ai hidden',
    `if (!__commands().some((c) => c.id === 'ai-test')) throw new Error('no ai-test'); __key('Escape'); __key('k', { ctrlKey: true }); return __until(() => document.querySelector('.cmd input')).then(() => { __type('.cmd input', 'ai: test'); const t = [...document.querySelectorAll('.cmd li .t')].map((x) => x.textContent); __key('Escape'); if (t.includes('ai: Test')) throw new Error('in the palette'); })`,
  ],
  // main's fake checks the key as desktop/ai.ts does on /key and /credits (ai.test.ts pins each answer): none (null),
  // sk-bad a 401, sk-cap a key with its own limit, sk-403, sk-429 and sk-500 not checked, sk-off no network (no list
  // either), any other works with no limit (used $1.20, the account __aiLeft).
  // OpenRouter lists 33 models: three named ones and 30 fillers, more than the list shows at once
  [
    'ai off',
    `window.__ai = []; window.__aiSet = { key: false, kept: null, claude: true }; window.__aiK = ''; window.__aiLeft = 7.5; window.__aiKeys = { 'sk-bad': { ok: false }, 'sk-cap': { ok: true, keyLeft: 3, used: 7, left: null }, 'sk-403': { ok: null, why: 'Forbidden.' }, 'sk-429': { ok: null, why: 'Rate limit exceeded.' }, 'sk-500': { ok: null, why: 'http 500.' }, 'sk-off': { ok: null, why: 'no answer. offline?' } }; window.__aiHints = () => [...document.querySelectorAll('.settings .hint')].map((p) => p.textContent); window.__aiCheck = () => document.querySelector('[data-a="ai-key-check"]')?.textContent ?? null; window.__aiRows = () => [...document.querySelectorAll('#sugg-aimodel .sg b')].map((b) => b.textContent); window.__aiPicked = () => document.querySelector('#sugg-aimodel .sg[aria-selected="true"] b')?.textContent ?? null; const rec = (k, f) => { __B[k] = (...a) => (__ai.push([k, ...a]), f(...a)); }; rec('aiSetup', async () => __aiSet); rec('aiKey', async (k) => ((__aiK = k), (__aiSet = { ...__aiSet, key: !!k, kept: k ? 'keyring' : null }))); rec('aiModels', async (p) => (await window.__aiHold, p === 'claude' ? { models: ['sonnet', 'opus', 'haiku', 'fable'].map((id) => ({ id, name: id })), key: null } : { models: [{ id: 'x/big', name: 'X: Big', price: { input: 3, output: 15 } }, { id: 'x/mini', name: 'X: Mini', price: { input: 0.15, output: 0.6 } }, { id: 'y/mini-pro', name: 'Y: Mini Pro', price: { input: 1, output: 4 } }, ...Array.from({ length: 30 }, (_, i) => ({ id: 'z/m' + i, name: 'Z: M' + i, price: { input: 0, output: 0 } }))].filter((m) => __aiK !== 'sk-off' && !(window.__aiGone && m.id === 'x/mini')), key: !__aiK ? null : (__aiKeys[__aiK] ?? { ok: true, keyLeft: null, used: 1.2, left: __aiLeft }), ...(__aiK === 'sk-off' ? { listError: 'openrouter: no answer. offline?' } : {}) })); rec('ai', async () => ({ json: { answer: 'hello dude.' }, usage: { input: 1200, output: 80, cost: 0.004, ms: 900 } })); rec('aiStop', async () => {}); __key(',', { ctrlKey: true }); const sec = () => [...document.querySelectorAll('.settings h2')].find((h) => h.textContent === 'ai')?.parentElement; return __until(sec).then((h) => { if (h.querySelector('[data-ai="off"]')?.getAttribute('aria-pressed') !== 'true' || h.querySelector('[data-a="aikey"], [data-a="aimodel"], [data-a="ai-test"]') || !h.textContent.includes('off. nothing leaves dude.')) throw new Error('ai section: ' + h.textContent); })`,
  ],
  // OpenRouter, step 1: only the key; no model and no try before a key works
  [
    'ai openrouter',
    `__click('[data-ai="openrouter"]'); return __until(() => document.querySelector('[data-a="aikey"]') && __ai.some((c) => c[0] === 'aiModels' && c[1] === 'openrouter')).then(() => { const p = JSON.parse(localStorage.getItem('dude:settings')).aiProvider; if (p !== 'openrouter') throw new Error('stored ' + p); if (document.querySelector('[data-a="aimodel"], [data-a="ai-test"]')) throw new Error('model or try before a key'); if (__aiCheck() !== null) throw new Error('key line ' + __aiCheck()); if (!__aiHints().includes('Enter saves. dude never shows it again.')) throw new Error('hints ' + __aiHints().join(' | ')); })`,
  ],
  // a key checked on save: refused (a 401), marked bad, and the model stays hidden
  [
    'ai key bad',
    `__type('[data-a="aikey"]', 'sk-bad'); __key('Enter'); return __until(() => __aiCheck() === 'key does not work.').then(() => { if (!document.querySelector('[data-a="ai-key-check"]').classList.contains('bad')) throw new Error('not marked bad'); if (document.querySelector('[data-a="aimodel"], [data-a="ai-test"]')) throw new Error('model or try with a bad key'); if (__val('[data-a="aikey"]') !== '') throw new Error('the field kept it'); })`,
  ],
  // step 2: a key that works shows the credits and the model dropdown (its ▾ at the field's right end), still no try.
  // The key goes to main once: not kept in the field, the settings or anywhere else in localStorage
  [
    'ai key',
    `__type('[data-a="aikey"]', 'sk-smoke-1'); __key('Enter'); return __until(() => __aiCheck() === 'key works. used $1.20. $7.50 left.' && document.querySelector('[data-a="aimodel"]')).then(() => { if (!__aiHints().includes('key kept in keyring.')) throw new Error('hints ' + __aiHints().join(' | ')); const k = __ai.filter((c) => c[0] === 'aiKey').at(-1); if (k?.[1] !== 'sk-smoke-1') throw new Error('aiKey got ' + k?.[1]); if (__val('[data-a="aikey"]') !== '') throw new Error('the field kept it'); for (let i = 0; i < localStorage.length; i++) { if (/sk-smoke-1|sk-bad/.test(localStorage.getItem(localStorage.key(i)))) throw new Error('in localStorage: ' + localStorage.key(i)); } const ph = document.querySelector('[data-a="aikey"]').placeholder; if (ph !== 'key set. paste new one to change.') throw new Error('placeholder ' + ph); const f = document.querySelector('[data-a="aimodel"]'), r = f.getBoundingClientRect(), v = document.querySelector('.aimodel-v svg')?.getBoundingClientRect(); if (f.placeholder !== 'pick model. type to search.') throw new Error('model placeholder ' + f.placeholder); if (!v || v.width < 8 || v.left < r.left + r.width / 2 || v.right > r.right || v.top < r.top || v.bottom > r.bottom) throw new Error('no ▾ in the field'); if (document.querySelector('[data-a="ai-test"]')) throw new Error('try before a model'); })`,
  ],
  // the dropdown: every model on focus, priced per 1M; ↓ ↑ move, Enter takes; then try shows
  [
    'ai model list',
    `__focus('[data-a="aimodel"]'); return __until(() => __aiRows().length === 33).then(() => { if (__aiRows().slice(0, 3).join() !== 'X: Big,X: Mini,Y: Mini Pro') throw new Error('rows ' + __aiRows().slice(0, 3)); const price = document.querySelector('#sugg-aimodel .sg span').textContent; if (price !== '$3.00 in, $15.00 out per 1M') throw new Error('price ' + price); if (__aiPicked() !== null) throw new Error('picked ' + __aiPicked()); for (const k of ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowUp']) __key(k); return __until(() => __aiPicked() === 'X: Mini'); }).then(() => { __key('Enter'); return __until(() => !document.querySelector('#sugg-aimodel') && document.querySelector('[data-a="ai-test"]')); }).then(() => { const m = JSON.parse(localStorage.getItem('dude:settings')).aiModels?.openrouter; if (m !== 'x/mini' || __val('[data-a="aimodel"]') !== 'x/mini') throw new Error('stored ' + m + ', field ' + __val('[data-a="aimodel"]')); if (!__aiHints().includes('this model: $0.15 in, $0.60 out per 1M tokens.')) throw new Error('hints ' + __aiHints().join(' | ')); })`,
  ],
  // shut, ↓ or a click opens it again on the picked one; Esc shuts it and the cursor stays; the picked row stays in view,
  // in the list and in the window
  [
    'ai model reopen',
    `const f = document.querySelector('[data-a="aimodel"]'); if (document.activeElement !== f) throw new Error('focus left the field'); __key('ArrowDown'); return __until(() => __aiRows().length === 33 && __aiPicked() === 'X: Mini').then(() => { __key('Escape'); return __until(() => !document.querySelector('#sugg-aimodel')); }).then(() => { if (document.activeElement !== f) throw new Error('Esc left the field'); __click('[data-a="aimodel"]'); return __until(() => __aiPicked() === 'X: Mini'); }).then(() => { __key('ArrowUp'); __key('ArrowUp'); return __until(() => { const b = document.querySelector('#sugg-aimodel'), br = b.getBoundingClientRect(), r = b.querySelector('.sg[aria-selected="true"]').getBoundingClientRect(); return __aiPicked() === 'Z: M29' && b.scrollTop > 0 && r.top >= br.top - 1 && r.bottom <= br.bottom + 1 && r.top >= 0 && r.bottom <= innerHeight + 1; }); }).then(() => { __key('Escape'); return __until(() => !document.querySelector('#sugg-aimodel')); }).then(() => { if (__val('[data-a="aimodel"]') !== 'x/mini') throw new Error('field ' + __val('[data-a="aimodel"]')); })`,
  ],
  // typing filters by id and by name, the first picked; Enter takes it
  [
    'ai model filter',
    `__type('[data-a="aimodel"]', 'y/'); return __until(() => __aiRows().join() === 'Y: Mini Pro').then(() => { __type('[data-a="aimodel"]', 'mini'); return __until(() => __aiRows().join() === 'X: Mini,Y: Mini Pro' && __aiPicked() === 'X: Mini'); }).then(() => { __key('Enter'); return __until(() => !document.querySelector('#sugg-aimodel')); }).then(() => { const m = JSON.parse(localStorage.getItem('dude:settings')).aiModels?.openrouter; if (m !== 'x/mini' || __val('[data-a="aimodel"]') !== 'x/mini') throw new Error('stored ' + m + ', field ' + __val('[data-a="aimodel"]')); })`,
  ],
  // typing only filters: Esc, or leaving, keeps the stored model and shows it again; ↓ Enter stores a row; a name not
  // listed is refused
  [
    'ai openrouter typing',
    `const st = () => JSON.parse(localStorage.getItem('dude:settings')).aiModels.openrouter, f = '[data-a="aimodel"]'; if (st() !== 'x/mini') throw new Error('stored ' + st()); __focus(f); __type(f, 'y/'); return __until(() => __aiRows().join() === 'Y: Mini Pro').then(() => { if (st() !== 'x/mini') throw new Error('stored ' + st()); __key('Escape'); return __until(() => !document.querySelector('#sugg-aimodel') && __val(f) === 'x/mini'); }).then(() => { __type(f, 'y/'); return __until(() => __aiRows().length === 1); }).then(() => { __focus('[data-ai="openrouter"]'); if (__val(f) !== 'x/mini' || st() !== 'x/mini') throw new Error('field ' + __val(f) + ', stored ' + st()); __focus(f); __type(f, 'mini'); return __until(() => __aiPicked() === 'X: Mini'); }).then(() => { __key('ArrowDown'); __key('Enter'); return __until(() => st() === 'y/mini-pro' && __val(f) === 'y/mini-pro'); }).then(() => { __type(f, 'nope'); return __until(() => !document.querySelector('#sugg-aimodel')); }).then(() => { if (__aiHints().includes('Enter keeps a model not listed.')) throw new Error('hint under openrouter'); __key('Enter'); return __until(() => __val(f) === 'y/mini-pro'); }).then(() => { if (st() !== 'y/mini-pro') throw new Error('stored ' + st()); __type(f, 'x/mini'); return __until(() => __aiPicked() === 'X: Mini'); }).then(() => { __key('Enter'); return __until(() => st() === 'x/mini'); })`,
  ],
  [
    'ai try',
    `document.activeElement?.blur(); __click('[data-a="ai-test"]'); return __until(() => __toast() === 'ai says: hello dude.').then(() => { const r = __ai.find((c) => c[0] === 'ai')?.[1]; if (r?.provider !== 'openrouter' || r.model !== 'x/mini' || r.schema?.required?.[0] !== 'answer' || r.turns?.length !== 1) throw new Error('asked ' + JSON.stringify(r)); const h = [...document.querySelectorAll('.settings .hint')].map((p) => p.textContent).join(' | '); if (!h.includes('last run: 1.2k in, 80 out, $0.004.')) throw new Error('hint ' + h); })`,
  ],
  // Esc stops a run (main kills a running Claude Code), and stays on settings
  [
    'ai stop',
    `let stop; __B.ai = (...a) => (__ai.push(['ai', ...a]), new Promise((ok, no) => { stop = () => no(new Error('ai stopped.')); })); __B.aiStop = async () => { __ai.push(['aiStop']); stop(); }; __click('[data-a="ai-test"]'); return __until(() => document.querySelector('[data-a="ai-test"]').textContent === 'stop' && [...document.querySelectorAll('.settings .hint')].some((p) => p.textContent === 'ai thinking. Esc stops.')).then(() => { __key('Escape'); return __until(() => __toast() === 'ai stopped.' && document.querySelector('[data-a="ai-test"]')?.textContent === 'try'); }).then(() => { if (!__ai.some((c) => c[0] === 'aiStop')) throw new Error('no aiStop'); if (__S.screen !== 'settings') throw new Error('left settings: ' + __S.screen); })`,
  ],
  // settings opening again with the key set checks it again (the fake now says $4.20); while it checks, the model and
  // try stay, so nothing jumps
  [
    'ai key again',
    `document.activeElement?.blur(); __aiLeft = 4.2; const n = __ai.filter((c) => c[0] === 'aiModels').length; let go; window.__aiHold = new Promise((r) => { go = r; }); __key('Escape'); return __until(() => __S.screen !== 'settings').then(() => { __key(',', { ctrlKey: true }); return __until(() => __aiCheck() === 'checking key.'); }).then(() => { const gone = !document.querySelector('[data-a="aimodel"]') || !document.querySelector('[data-a="ai-test"]'); window.__aiHold = null; go(); if (gone) throw new Error('model or try gone while checking'); return __until(() => __aiCheck() === 'key works. used $1.20. $4.20 left.' && __ai.filter((c) => c[0] === 'aiModels').length > n); }).then(() => { if (!document.querySelector('[data-a="aimodel"]') || !document.querySelector('[data-a="ai-test"]')) throw new Error('model or try gone'); })`,
  ],
  // a key with its own limit says what it may still spend; the account's credits, refused it, are not said
  [
    'ai key limit',
    `__type('[data-a="aikey"]', 'sk-cap'); __key('Enter'); return __until(() => __aiCheck() === 'key works. $3.00 left on this key.').then(() => { if (!document.querySelector('[data-a="aimodel"]') || !document.querySelector('[data-a="ai-test"]')) throw new Error('model or try gone'); })`,
  ],
  // the stored model no longer listed: it still shows, and a line says to pick another
  [
    'ai model gone',
    `window.__aiGone = true; __type('[data-a="aikey"]', 'sk-cap'); __key('Enter'); const said = (t) => __aiHints().some((h) => h.includes(t)); return __until(() => said('model gone. pick another.')).then(() => { window.__aiGone = false; if (__val('[data-a="aimodel"]') !== 'x/mini') throw new Error('field ' + __val('[data-a="aimodel"]')); __type('[data-a="aikey"]', 'sk-cap'); __key('Enter'); return __until(() => said('this model: $0.15 in, $0.60 out per 1M tokens.') && !said('model gone')); })`,
  ],
  // only a 401 is a bad key: a 403, a 429 or a 500 leaves it not checked (not marked bad), and the model and try stay
  [
    'ai key not checked',
    `const one = (key, line) => () => { __type('[data-a="aikey"]', key); __key('Enter'); return __until(() => __aiCheck() === line).then(() => { if (document.querySelector('[data-a="ai-key-check"]').classList.contains('bad')) throw new Error(key + ' marked bad'); if (!document.querySelector('[data-a="aimodel"]') || !document.querySelector('[data-a="ai-test"]')) throw new Error(key + ': model or try gone'); }); }; return Promise.resolve().then(one('sk-403', 'key not checked: Forbidden.')).then(one('sk-429', 'key not checked: Rate limit exceeded.')).then(one('sk-500', 'key not checked: http 500.'))`,
  ],
  // no network: the key not checked, no model list (a toast says why), the model picked and try stay
  [
    'ai key offline',
    `__type('[data-a="aikey"]', 'sk-off'); __key('Enter'); return __until(() => __aiCheck() === 'key not checked: no answer. offline?' && __toast() === 'no model list: openrouter: no answer. offline?').then(() => { if (__val('[data-a="aimodel"]') !== 'x/mini' || !document.querySelector('[data-a="ai-test"]')) throw new Error('model or try gone: ' + __val('[data-a="aimodel"]')); })`,
  ],
  // a remove clears the key's line, and the model and try go with it at once (not when the check after it answers)
  [
    'ai key remove',
    `let go; window.__aiHold = new Promise((r) => { go = r; }); __click('[data-a="ai-key-remove"]'); return __until(() => !document.querySelector('[data-a="ai-key-remove"]')).then(() => { const shown = !!document.querySelector('[data-a="aimodel"]'); window.__aiHold = null; go(); if (shown) throw new Error('model shown with the key removed'); return __until(() => !document.querySelector('[data-a="aimodel"]') && __aiCheck() === null); }).then(() => { if (document.querySelector('[data-a="ai-test"]')) throw new Error('try with no key'); if (__ai.filter((c) => c[0] === 'aiKey').at(-1)?.[1] !== '') throw new Error('not removed'); const ph = document.querySelector('[data-a="aikey"]').placeholder; if (ph !== 'openrouter key') throw new Error('placeholder ' + ph); })`,
  ],
  // Claude Code not found: it says so, with no model and no try (they could only fail)
  [
    'ai claude missing',
    `document.activeElement?.blur(); __aiSet = { ...__aiSet, claude: false }; const n = () => __ai.filter((c) => c[0] === 'aiSetup').length, was = n(); __key('Escape'); return __until(() => __S.screen !== 'settings').then(() => { __key(',', { ctrlKey: true }); return __until(() => n() > was && document.querySelector('[data-ai="claude"]')); }).then(() => { __click('[data-ai="claude"]'); return __until(() => __aiHints().includes('claude not found. install claude code first.')); }).then(() => { if (document.querySelector('[data-a="aimodel"], [data-a="ai-test"]')) throw new Error('model or try with no claude'); __aiSet = { ...__aiSet, claude: true }; __click('[data-ai="openrouter"]'); const was2 = n(); __key('Escape'); return __until(() => __S.screen !== 'settings').then(() => { __key(',', { ctrlKey: true }); return __until(() => n() > was2 && !!document.querySelector('[data-a="aikey"]')); }); })`,
  ],
  // Claude Code: no key step; the same dropdown with its default first (shown by name, and picked, while none is set),
  // and try at once
  [
    'ai claude',
    `__click('[data-ai="claude"]'); return __until(() => __val('[data-a="aimodel"]') === 'default (claude code picks)' && __aiHints().includes('runs claude code on this computer, on your claude plan. no tools, no mcp, none of its settings.') && document.querySelector('[data-a="ai-test"]')).then(() => { if (__aiHints().some((h) => h.includes('last run'))) throw new Error('openrouter last run shown under claude code'); if (document.querySelector('[data-a="aikey"]') || __aiCheck() !== null) throw new Error('a key step'); if (!document.querySelector('.aimodel-v svg')) throw new Error('no ▾'); __focus('[data-a="aimodel"]'); return __until(() => __aiRows().join(' ') === 'default (claude code picks) sonnet opus haiku fable' && __aiPicked() === 'default (claude code picks)'); }).then(() => { __type('[data-a="aimodel"]', 'my-model'); return __until(() => !document.querySelector('#sugg-aimodel') && __aiHints().includes('Enter keeps a model not listed.')); }).then(() => { if (JSON.parse(localStorage.getItem('dude:settings')).aiModels?.claude) throw new Error('stored before Enter'); __key('Enter'); return __until(() => __val('[data-a="aimodel"]') === 'my-model' && !__aiHints().includes('Enter keeps a model not listed.')); }).then(() => { const s = JSON.parse(localStorage.getItem('dude:settings')); if (s.aiProvider !== 'claude' || s.aiModels?.claude !== 'my-model' || s.aiModels?.openrouter !== 'x/mini') throw new Error('stored ' + JSON.stringify(s)); })`,
  ],
  // a typed name shows every row on ↓, none picked; taking default stores '' (Claude Code picks) and shows its name;
  // text typed after that name is no model name (it has spaces): not stored, and leaving shows the default again
  [
    'ai claude default',
    `__key('ArrowDown'); return __until(() => __aiRows().length === 5 && __aiPicked() === null).then(() => { __key('ArrowDown'); __key('Enter'); return __until(() => !document.querySelector('#sugg-aimodel') && JSON.parse(localStorage.getItem('dude:settings')).aiModels?.claude === ''); }).then(() => { if (__val('[data-a="aimodel"]') !== 'default (claude code picks)') throw new Error('field ' + __val('[data-a="aimodel"]')); __type('[data-a="aimodel"]', 'default (claude code picks)o'); __focus('[data-ai="claude"]'); const m = JSON.parse(localStorage.getItem('dude:settings')).aiModels?.claude; if (m !== '' || __val('[data-a="aimodel"]') !== 'default (claude code picks)') throw new Error('typed after the default: stored ' + m + ', field ' + __val('[data-a="aimodel"]')); if (!document.querySelector('[data-a="ai-test"]')) throw new Error('no try'); })`,
  ],
  // typing only filters: Esc, or leaving, keeps the stored model and shows it again; ↓ Enter stores a row
  [
    'ai claude typing',
    `const st = () => JSON.parse(localStorage.getItem('dude:settings')).aiModels, f = '[data-a="aimodel"]', want = (c) => { if (st().claude !== c || st().openrouter !== 'x/mini') throw new Error('stored ' + JSON.stringify(st())); }, dflt = 'default (claude code picks)'; want(''); __focus(f); __type(f, 'op'); return __until(() => __aiRows().join() === 'opus').then(() => { want(''); __key('Escape'); return __until(() => !document.querySelector('#sugg-aimodel') && __val(f) === dflt); }).then(() => { want(''); __type(f, 'ha'); return __until(() => __aiRows().join() === 'haiku'); }).then(() => { __focus('[data-ai="claude"]'); if (__val(f) !== dflt) throw new Error('field ' + __val(f)); want(''); __focus(f); __type(f, 'son'); return __until(() => __aiPicked() === 'sonnet'); }).then(() => { __key('Enter'); return __until(() => st().claude === 'sonnet' && __val(f) === 'sonnet'); }).then(() => { __type(f, 'k'); return __until(() => __aiRows().join() === dflt + ',haiku'); }).then(() => { __key('ArrowDown'); __key('Enter'); return __until(() => st().claude === 'haiku'); }).then(() => { __type(f, 'my-model'); return __until(() => !document.querySelector('#sugg-aimodel') && __aiHints().includes('Enter keeps a model not listed.')); }).then(() => { want('haiku'); __key('Enter'); return __until(() => st().claude === 'my-model' && __val(f) === 'my-model' && !__aiHints().includes('Enter keeps a model not listed.')); }).then(() => { __type(f, 'my model'); return __until(() => !document.querySelector('#sugg-aimodel')); }).then(() => { if (__aiHints().includes('Enter keeps a model not listed.')) throw new Error('hint for a name with a space'); __key('Enter'); return __until(() => __val(f) === 'my-model'); }).then(() => { want('my-model'); __type(f, 'default'); return __until(() => __aiPicked() === dflt); }).then(() => { __key('Enter'); return __until(() => st().claude === '' && __val(f) === dflt); }).then(() => { want(''); })`,
  ],
  // AX1: float dust left on a key reads $0.00, not 1e-11
  [
    'ai key dust',
    `__click('[data-ai="openrouter"]'); __aiKeys['sk-dust'] = { ok: true, keyLeft: 1e-11, used: 9.99, left: null }; return __until(() => document.querySelector('[data-a="aikey"]')).then(() => { __type('[data-a="aikey"]', 'sk-dust'); __key('Enter'); return __until(() => __aiCheck() === 'key works. $0.00 left on this key.'); })`,
  ],
  // AX3: OpenRouter, a name not listed says so
  [
    'ai openrouter not listed',
    `const f = '[data-a="aimodel"]'; __focus(f); __type(f, 'nope'); return __until(() => !document.querySelector('#sugg-aimodel') && __aiHints().includes('not listed. pick a row.')).then(() => { __key('Enter'); return __until(() => !__aiHints().includes('not listed. pick a row.') && __val(f) === 'x/mini'); })`,
  ],
  // AX2 and AX4: Claude Code. A click puts the caret in the shown default; typing then replaces it (insertText, as the
  // keyboard does, not a set value). A name main refuses (a leading -) is not kept on Enter and has no hint
  [
    'ai claude click',
    `__click('[data-ai="claude"]'); const f = document.querySelector('[data-a="aimodel"]'); return __until(() => document.querySelector('[data-a="aimodel"]') && __val('[data-a="aimodel"]') === 'default (claude code picks)').then(() => { __focus('[data-a="aimodel"]'); const g = document.querySelector('[data-a="aimodel"]'); g.setSelectionRange(3, 3); g.click(); document.execCommand('insertText', false, 'op'); return __until(() => __aiRows().join() === 'opus'); }).then(() => { if (__val('[data-a="aimodel"]') !== 'op') throw new Error('field ' + __val('[data-a="aimodel"]')); document.execCommand('selectAll'); document.execCommand('insertText', false, '-x'); return __until(() => !document.querySelector('#sugg-aimodel')); }).then(() => { if (__aiHints().includes('Enter keeps a model not listed.')) throw new Error('hint for -x'); __key('Enter'); return __until(() => __val('[data-a="aimodel"]') === 'default (claude code picks)'); }).then(() => { if (JSON.parse(localStorage.getItem('dude:settings')).aiModels?.claude !== '') throw new Error('stored ' + JSON.stringify(JSON.parse(localStorage.getItem('dude:settings')).aiModels)); })`,
  ],
  [
    'ai off again',
    `__click('[data-ai="off"]'); return __until(() => !document.querySelector('[data-a="aimodel"]') && [...document.querySelectorAll('.settings .hint')].some((p) => p.textContent === 'off. nothing leaves dude.')).then(() => { if (JSON.parse(localStorage.getItem('dude:settings')).aiProvider) throw new Error('still on'); for (const k of ['aiSetup', 'aiKey', 'aiModels', 'ai', 'aiStop']) delete __B[k]; })`,
  ],

  // ---------- notes (notes.ts): the demo's folder in memory, another app played by __notes.outside ----------
  [
    'notes view first 4',
    `__key('4'); return __until(() => __S.screen === 'notes' && document.querySelector('.nt-pick')?.textContent.includes('pick a folder for notes.'))`,
    undefined,
    0,
  ],
  [
    'notes view home',
    `__click('[data-a="notes-home"]'); const rows = () => [...document.querySelectorAll('.nt-row')].map((r) => ({ true: '▾', false: '▸' }[r.getAttribute('aria-expanded')] ?? '') + r.textContent).join('|'); return __until(() => rows() === '▾ideas|Later|▾people|Maya|▾work|Plan Q1|Weekly|Welcome|▸trash').catch(() => { throw new Error('rows: ' + rows()); }).then(() => { if (document.querySelector('.nt-note')?.textContent !== 'no note open. C makes one.') throw new Error('a note open'); if (document.querySelector('.nt-dir')?.textContent !== '~/Notes') throw new Error('dir: ' + document.querySelector('.nt-dir')?.textContent); })`,
    undefined,
    0,
  ],
  [
    'notes view open',
    `__click('[data-note="work/Plan Q1.md"]'); return __until(() => document.querySelector('.nt-h h1')?.textContent === 'Plan Q1' && __val('.nt-body .cm-content')?.startsWith('# Plan Q1')).then(() => { if (document.querySelector('.nt-body .cm-content').getAttribute('contenteditable') !== 'false') throw new Error('editable while reading'); const from = [...document.querySelectorAll('.nt-back')].map((b) => b.textContent).join(' '); if (from !== 'Maya Weekly Welcome') throw new Error('linked from: ' + from); if (document.querySelector('.nt-said').textContent !== 'saved.') throw new Error('said: ' + document.querySelector('.nt-said').textContent); })`,
    undefined,
    0,
  ],
  [
    'notes view edit',
    `__key('Enter'); const c = () => document.querySelector('.nt-body .cm-content'); return __until(() => c().getAttribute('contenteditable') === 'true' && document.activeElement === c()).then(() => { const v = __ed(c()).view; if (v.state.selection.main.head !== v.state.doc.length) throw new Error('caret at ' + v.state.selection.main.head); })`,
    undefined,
    0,
  ],
  // it saves a moment after typing stops, not at each key
  [
    'notes view type',
    `__typeAt('.nt-body .cm-content', 'more.'); if (__S.notes.files['work/Plan Q1.md'].endsWith('more.')) throw new Error('saved at once'); if (document.querySelector('.nt-said').textContent) throw new Error('said saved while typing'); return __until(() => __S.notes.files['work/Plan Q1.md'].endsWith('kickoff\\nmore.') && document.querySelector('.nt-said').textContent === 'saved.', 1500).then(() => __notes.open()).then((f) => { if (!f.files.find((x) => x.path === 'work/Plan Q1.md').text.endsWith('more.')) throw new Error('not in the folder'); })`,
    undefined,
    0,
  ],
  // Esc: reading again, saved at once
  [
    'notes view esc',
    `__typeAt('.nt-body .cm-content', ' x'); __key('Escape'); return __until(() => __S.notes.files['work/Plan Q1.md'].endsWith('more. x'), 300).then(() => { if (document.querySelector('.nt-body .cm-content').getAttribute('contenteditable') !== 'false' || __S.notes.edit) throw new Error('still editing'); })`,
    undefined,
    0,
  ],
  // another app's change shows in a note holding nothing not saved
  [
    'notes view outside clean',
    `__notes.outside.put('work/Plan Q1.md', 'from another app.\\n'); return __until(() => __val('.nt-body .cm-content') === 'from another app.\\n' && __S.notes.files['work/Plan Q1.md'] === 'from another app.\\n')`,
    undefined,
    0,
  ],
  // both changed: dude's stays in the note, theirs beside it, at once (not after the typing's wait)
  [
    'notes view outside dirty',
    `__key('Enter'); __typeAt('.nt-body .cm-content', 'mine.'); __notes.outside.put('work/Plan Q1.md', 'theirs.\\n'); return __until(() => __S.notes.files['work/Plan Q1 (other copy).md'] === 'theirs.\\n' && __S.notes.files['work/Plan Q1.md'] === 'from another app.\\nmine.' && __toast() === 'Plan Q1 changed elsewhere too. other copy kept.', 300).then(() => { if (__val('.nt-body .cm-content') !== 'from another app.\\nmine.') throw new Error('box: ' + __val('.nt-body .cm-content')); if (!document.querySelector('[data-note="work/Plan Q1 (other copy).md"]')) throw new Error('no other copy listed'); })`,
    undefined,
    0,
  ],
  // renamed or moved elsewhere: the open note follows, and its text not saved goes there
  [
    'notes view outside move',
    `__typeAt('.nt-body .cm-content', ' moved?'); __notes.outside.move('work/Plan Q1.md', 'ideas/Plan Q1.md'); return __until(() => __S.notes.open === 'ideas/Plan Q1.md' && __S.notes.files['ideas/Plan Q1.md'] === 'from another app.\\nmine. moved?' && !('work/Plan Q1.md' in __S.notes.files) && !__S.notes.gone, 1500).then(() => { if (document.activeElement !== document.querySelector('.nt-body .cm-content')) throw new Error('lost the caret'); })`,
    undefined,
    0,
  ],
  // removed elsewhere: on screen still; its text not saved kept as (kept), and typing brings it back
  [
    'notes view outside drop',
    `__typeAt('.nt-body .cm-content', ' gone?'); __notes.outside.drop('ideas/Plan Q1.md'); return __until(() => document.querySelector('.nt-said.warn')?.textContent === 'gone elsewhere. type to keep it.' && !('ideas/Plan Q1.md' in __S.notes.files)).then(() => { if (document.querySelector('[data-a="trash-note"]')) throw new Error('trash offered for a note gone'); }).then(() => __until(() => __S.notes.files['ideas/Plan Q1 (kept).md'] === 'from another app.\\nmine. moved? gone?', 4000)).then(() => { if ('ideas/Plan Q1.md' in __S.notes.files) throw new Error('written back'); __typeAt('.nt-body .cm-content', '!'); return __until(() => __S.notes.files['ideas/Plan Q1.md'] === 'from another app.\\nmine. moved? gone?!' && !__S.notes.gone, 1500); })`,
    undefined,
    0,
  ],
  // the quit: pagehide saves the text not saved yet, synchronously (the last step: the page goes)
  [
    'notes view quit',
    `const real = __notes.saveNow.bind(__notes); __notes.saveNow = (...a) => { localStorage.setItem('smoke:quit', JSON.stringify(a)); return real(...a); }; return __until(() => !__S.notes.dirty, 1500).then(() => __typeAt('.nt-body .cm-content', ' bye'))`,
    undefined,
    0,
  ],
  ['notes view reload', 'location.reload()', undefined, 300],
  [
    'notes view quit saved',
    `const a = JSON.parse(localStorage.getItem('smoke:quit')); if (JSON.stringify(a) !== JSON.stringify(['ideas/Plan Q1.md', 'from another app.\\nmine. moved? gone?! bye', 'from another app.\\nmine. moved? gone?!'])) throw new Error('saveNow: ' + JSON.stringify(a))`,
    undefined,
    0,
  ],
];
