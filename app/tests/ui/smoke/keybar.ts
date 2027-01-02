// The smoke's key bar chapter (smoke.ts CHAPTERS): the bar, an invitation answered from the list, the accent
import { START, type Step } from './lib.ts';

export const keybar: Step[] = [
  // ---------- chapter: keybar
  START('keybar'),
  // the key bar says what the keys do to the mail picked: done, remind and compose stay put, an invitation adds its
  // answers, and N there answers it from the list (the organizer's answer goes once, to that mail)
  [
    'keybar mail',
    `window.__bar = () => [...document.querySelectorAll('.keybar .here button')].map((b) => b.textContent).join(' '); window.__pick = (i) => { const d = i - __S.sel; for (let n = 0; n < Math.abs(d); n++) __key(d > 0 ? 'j' : 'k'); }; __pick(0); return __until(() => __bar() === 'Edone Hremind Ccompose').catch(() => { throw new Error('bar: ' + __bar()); })`,
  ],
  [
    'keybar cap',
    `const c = document.querySelector('.keybar [data-k="cmd"] .key'), ev = (t) => document.body.dispatchEvent(new KeyboardEvent(t, { key: 'Control', bubbles: true })); ev('keydown'); const down = c.classList.contains('down'); ev('keyup'); if (!down || c.classList.contains('down')) throw new Error('cap: down ' + down + ', then ' + c.className)`,
  ],
  // reached by E on the mail before it, an invitation has its answers on the bar too: it was never moved to
  [
    'keybar invite after done',
    `window.__inv = () => [...document.querySelectorAll('.row')].findIndex((r) => /Invitation: Research/.test(r.textContent)); const was = __inv(); __pick(was - 1); __key('e'); return __until(() => __S.sel === __inv() && /Yyes/.test(__bar()), 2000).catch(() => { throw new Error('bar: ' + __bar()); }).then(() => { __key('z'); return __until(() => __toast() === 'undone.' && __inv() === was, 2000); })`,
    '.row',
    500,
  ],
  [
    'keybar invite',
    `const i = [...document.querySelectorAll('.row')].findIndex((r) => /Invitation: Research/.test(r.textContent)); if (i < 0) throw new Error('no invitation in the list'); __pick(i); return __until(() => __bar() === 'Edone Hremind Ccompose Yyes Mmaybe Nno').catch(() => { throw new Error('bar: ' + __bar()); })`,
  ],
  // a held N stops there and answers nothing; nor does N with rows picked
  [
    'keybar invite held',
    `window.__said = []; window.__rsvp = __demo.rsvp; __demo.rsvp = async (...a) => (__said.push(a[1]), __rsvp.apply(__demo, a)); const sel = __S.sel; for (let n = 0; n < 5; n++) __key('n', { repeat: true }); if (__said.length || __S.sel !== sel) throw new Error('held: said ' + __said + ', at ' + __S.sel); __key('x'); while (__S.sel > sel) __key('k'); while (__S.sel < sel) __key('j'); if (/Yyes/.test(__bar())) throw new Error('picked: ' + __bar()); __key('y'); __key('Escape'); if (__said.length || __S.picked.size) throw new Error('picked: said ' + __said)`,
  ],
  // an answer waits out the undo send time: Z takes the no back, and nobody is told
  [
    'keybar no undone',
    `window.__said = []; __demo.rsvp = async (...a) => (__said.push(a[1]), __rsvp.apply(__demo, a)); __pick(__inv()); return __until(() => /Yyes/.test(__bar())).then(() => { const sel = __S.sel; __key('n'); return __until(() => /^not going\\. Z undo/.test(__toast()) && !/Yyes/.test(__bar())).then(() => { if (__S.sel !== sel || __said.length) throw new Error('N: said ' + __said + ', at ' + __S.sel); __key('z'); return __until(() => /Yyes/.test(__bar()) && __toast() === 'undone.'); }); }).then(() => new Promise((r) => setTimeout(r, 3300))).then(() => { if (__said.length || /"no"/.test(localStorage.getItem('dude:rsvp'))) throw new Error('told: ' + __said); })`,
  ],
  // left alone it is told once, of its own mail, wherever the highlight is by then
  [
    'keybar no told',
    `__key('n'); __key('n'); const sel = __S.sel; if (__said.length || sel !== __inv() + 1) throw new Error('at once: ' + __said + ', at ' + sel); return __until(() => /^not going\\. (organizer told|calendar updated)/.test(__toast()), 5000).then(() => { if (__said.join() !== 'no' || __S.sel !== sel || !/"no"/.test(localStorage.getItem('dude:rsvp'))) throw new Error('said ' + __said + ', at ' + __S.sel); localStorage.removeItem('dude:rsvp'); __said.length = 0; __pick(__inv()); })`,
  ],
  // another answer in the wait goes in its place (the palette's: the keys are the list's again by then)
  [
    'keybar answer changed',
    `return __until(() => /Yyes/.test(__bar())).then(() => { __key('m'); return __until(() => /^maybe\\. Z undo/.test(__toast())); }).then(() => { __key('k', { ctrlKey: true }); return __until(() => document.querySelector('.cmd input')); }).then(() => { __type('.cmd input', 'rsvp: no'); return __until(() => [...document.querySelectorAll('.cmd li')].find((l) => /^RSVP: no/i.test(l.querySelector('.t')?.textContent ?? ''))).catch(() => { throw new Error('palette: ' + document.querySelector('.cmd')?.textContent.slice(0, 200)); }); }).then((l) => { l.click(); return __until(() => __toast().startsWith('not going. '), 2000); }).then(() => __until(() => /organizer told|calendar updated/.test(__toast()), 5000)).then(() => { if (__said.join() !== 'no') throw new Error('said ' + __said); localStorage.removeItem('dude:rsvp'); __said.length = 0; __key('j'); __pick(__inv()); })`,
  ],
  // one tap answers it, a second while that is on its way does not; then the keys are the list's again
  [
    'keybar invite answered',
    `while (!/Invitation: Research/.test(document.querySelector('.row.sel')?.textContent ?? '') && __S.sel > 0) __key('k'); return __until(() => /Yyes/.test(__bar())).then(() => { const sel = __S.sel; __key('y'); __key('y'); if (__said.length) throw new Error('at once'); return __until(() => /organizer told|calendar updated/.test(__toast()), 5000).then(() => { if (__said.join() !== 'yes' || __S.screen !== 'list' || __S.sel !== sel || /Yyes/.test(__bar())) throw new Error('said ' + __said + ', ' + __S.screen + ' ' + __S.sel + ', ' + __bar()); __key('n'); if (__said.length !== 1 || __S.sel !== sel + 1) throw new Error('then N: said ' + __said + ', at ' + __S.sel); }); }).finally(() => { __demo.rsvp = __rsvp; })`,
  ],
  // the row's star is that row's, whatever is picked
  [
    'keybar star',
    `__pick(0); __key('x'); const at = () => __S.threads.map((t) => t.starred ? 1 : 0).join(''), id = (i) => document.querySelectorAll('.row')[i], was = at(); id(1).querySelector('.star').click(); return __until(() => at() !== was).then(() => { const on = (i) => id(i).querySelector('.star').getAttribute('aria-pressed'); if (on(1) !== 'true' || on(0) !== 'false') throw new Error('starred ' + on(0) + on(1)); id(1).querySelector('.star').click(); __key('Escape'); })`,
  ],
  // the accent: picked in settings, kept, and deep enough to read on a light page
  ['accent settings', `__key(',', { ctrlKey: true })`, '[data-accent="mint"]', 300],
  [
    'accent pick',
    `const b = () => document.documentElement.style.getPropertyValue('--brand'), was = b(); __click('[data-accent="mint"]'); if (b() === was || localStorage.getItem('dude:accent') !== '"#9bdcc6"' || document.querySelector('[data-accent="mint"]').getAttribute('aria-pressed') !== 'true') throw new Error('mint: ' + b() + ' ' + localStorage.getItem('dude:accent')); const dark = b(); __click('[data-theme="light"]'); const light = b(); __click('[data-theme="carbon"]'); if (light === dark || b() !== dark) throw new Error('light ' + light + ', carbon ' + b()); __click('[data-accent="blue"]'); if (b() !== was) throw new Error('blue: ' + b())`,
  ],
  ['accent done', `__key('Escape')`, '.row', 300],
];
