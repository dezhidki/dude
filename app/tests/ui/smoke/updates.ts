// The smoke's updates chapter (smoke.ts CHAPTERS): a new dude said on the key bar, its view, settings and the palette
import { START, type Step } from './lib.ts';

// a release's notes as anyone could write them: none of it may run, load or become HTML
const HOSTILE = [
  '## New',
  '<img src="https://evil.example/a.png" onerror="window.__pwned = 1">',
  '<script>window.__pwned = 1</script>',
  '![pic](https://evil.example/b.png)',
  '[bad](javascript:window.__pwned=1)',
  '[good **one**](https://github.com/dezhidki/dude#download)',
  '- `code` and **bold**',
  '',
  '| OS | File |',
  '|---|---|',
  '| Linux | `x.AppImage` |',
  '',
  '**Full Changelog**: https://github.com/dezhidki/dude/compare/v1.2.0...v1.4.0',
].join('\n');

export const updates: Step[] = [
  // ---------- chapter: updates
  // main's calls (desktop/updates.ts) played by a stub: __up.info is what it knows, __up.calls what was asked
  START('updates'),
  [
    'updates demo',
    `if (document.querySelector('.upd-out')) throw new Error('on the key bar'); __key('k', { ctrlKey: true }); __type('.cmd input', 'updates'); return new Promise((ok) => setTimeout(ok, 100)).then(() => { if (document.querySelector('.cmd li')?.textContent.includes('Check for Updates')) throw new Error('in the palette'); __key('Escape'); __key(',', { ctrlKey: true }); return new Promise((ok) => setTimeout(ok, 100)); }).then(() => { if (document.querySelector('[data-updates]')) throw new Error('in settings'); __key('Escape'); })`,
  ],
  [
    'updates stubs',
    `window.__up = { calls: [], fail: '', info: { version: '1.2.0', checked: false, newest: null, notes: [], url: 'https://github.com/dezhidki/dude/releases', install: false, ready: false } };
    window.__news = { checked: true, newest: '1.4.0', install: true, url: 'https://github.com/dezhidki/dude/releases/tag/v1.4.0', notes: [{ version: '1.4.0', notes: ${JSON.stringify(HOSTILE)} }, { version: '1.3.0', notes: ${JSON.stringify('## Better\n\n- older news.\n\n'.repeat(20))} }] };
    const call = (name, f) => async () => { __up.calls.push(name); return f(); }, told = (o) => structuredClone(Object.assign(__up.info, o));
    window.updates = {
      state: async () => structuredClone(__up.info),
      check: call('check', () => { if (__up.fail) throw new Error("Error invoking remote method 'updates': Error: " + __up.fail); return told(__news); }),
      get: call('get', () => new Promise((ok, no) => { __up.done = () => ok(told({ ready: true })); __up.no = (m) => no(new Error(m)); })),
      cancel: call('cancel', () => __up.no('STOPPED')),
      restart: call('restart', () => {}),
      onProgress: (cb) => { __up.cb = cb; },
    };
    window.__upd = () => document.querySelector('.upd'); window.__said = () => document.querySelector('.upd-out')?.textContent ?? '';
    window.__sees = (f, what) => __until(f).catch(() => { throw new Error(what + ': ' + (__upd()?.textContent ?? 'no view') + ' | ' + __said() + ' | ' + __up.calls); });
    window.__palette = () => { __key('k', { ctrlKey: true }); __type('.cmd input', 'check for updates'); return __until(() => document.querySelector('.cmd li .t')?.textContent === 'Check for Updates').then(() => __key('Enter')); }`,
  ],
  // the day's own check: silent when it fails, and no mark of a check made, so the next one tries again
  [
    'updates fail silent',
    `__up.fail = 'github: no answer. offline?'; return __dailyUpdate().then(() => { if (__upd() || __toast() || __said() || localStorage.getItem('dude:update')) throw new Error('said: ' + __toast() + __said()); if (__up.calls.join() !== 'check') throw new Error(__up.calls.join()); })`,
  ],
  [
    'updates fail asked',
    `return __palette().then(() => __sees(() => document.querySelector('.upd [role="alert"]')?.textContent === 'check fail: github: no answer. offline?', 'no word of it')).then(() => { if (__upd().querySelector('.upd-notes') || !__upd().querySelector('.btn-main[data-a="update-check"]')) throw new Error(__upd().innerHTML); __key('Escape'); return __until(() => !__upd()); })`,
  ],
  [
    'updates said',
    `__up.fail = ''; __up.calls.length = 0; return __dailyUpdate().then(() => __sees(() => __said() === '1.4.0 is out.', 'bar')).then(() => { if (__upd() || __toast()) throw new Error('more than the bar'); return __dailyUpdate(); }).then(() => { if (__up.calls.join() !== 'check') throw new Error('asked again the same day: ' + __up.calls); })`,
  ],
  ['updates view', `__click('.upd-out')`, '.upd .nt-body .cm-table', 2000],
  [
    'updates notes',
    `if (__up.calls.join() !== 'check') throw new Error('asked again: ' + __up.calls);
    const v = __upd(), heads = [...v.querySelectorAll('h3')].map((h) => h.textContent).join();
    if (heads !== '1.4.0,1.3.0') throw new Error(heads);
    return __sees(() => v.querySelector('.md-h2') && !v.querySelector('.cm-wait'), 'not drawn').then(() => {
      const hrefs = [...v.querySelectorAll('.upd-notes a')].map((a) => a.getAttribute('href'));
      if (v.querySelector('img:not(.cm-widgetBuffer), img[src], script, iframe, [onerror]') || window.__pwned) throw new Error('markup reached the page');
      if (hrefs.some((h) => !h.startsWith('https://')) || !hrefs.includes('https://github.com/dezhidki/dude#download') || !hrefs.includes('https://github.com/dezhidki/dude/compare/v1.2.0...v1.4.0')) throw new Error('links ' + hrefs);
      if (performance.getEntriesByType('resource').some((r) => r.name.includes('evil'))) throw new Error('a picture loaded');
      const n = v.querySelector('.upd-notes'); if (n.scrollHeight <= n.clientHeight) throw new Error('nothing to scroll');
      if (document.activeElement !== v) throw new Error('focus on ' + document.activeElement.outerHTML.slice(0, 80));
      __key('PageDown'); if (!n.scrollTop) throw new Error('Page Down did not scroll'); const at = n.scrollTop; __key(' ', { shiftKey: true }); if (n.scrollTop >= at) throw new Error('Shift Space did not scroll');
      const all = v.querySelectorAll('a[href], button'); __key('Tab', { shiftKey: true }); if (document.activeElement !== all[all.length - 1]) throw new Error('Shift Tab'); __key('Tab'); if (document.activeElement !== all[0]) throw new Error('Tab left the view'); v.focus();
    })`,
  ],
  [
    'updates get',
    `__key('Enter'); return __sees(() => document.querySelector('.upd progress'), 'no progress').then(() => { __up.cb({ got: 41e6, size: 120e6 }); return __sees(() => __upd().textContent.includes('41 of 120 MB'), 'how much'); }).then(() => { __click('[data-a="update-cancel"]'); return __sees(() => __upd().querySelector('[data-a="update-get"]') && !__upd().querySelector('[role="alert"]'), 'cancel'); }).then(() => { if (document.activeElement !== __upd()) throw new Error('focus lost'); })`,
  ],
  [
    'updates get closed',
    `__key('Enter'); return __until(() => document.querySelector('.upd progress')).then(() => { __key('Escape'); __up.cb({ got: 60e6, size: 120e6 }); return __sees(() => !__upd() && __said() === 'getting 1.4.0: 50%', 'bar'); }).then(() => { __up.no('github: line drop.'); return __sees(() => __toast() === 'download fail: github: line drop.' && __said() === '1.4.0 is out.', 'fail'); }).then(() => { __click('.upd-out'); return __sees(() => document.querySelector('.upd [role="alert"]'), 'fail in the view'); }).then(() => { __key('Enter'); return __until(() => document.querySelector('.upd progress')); }).then(() => { __up.done(); return __sees(() => __said() === '1.4.0 ready.' && __upd().querySelector('[data-a="update-restart"]') && __upd().querySelector('h2').textContent === '1.4.0 ready.', 'ready'); }).then(() => {})`,
  ],
  // a send or an answer in its undo wait holds the restart; the user presses again after
  [
    'updates restart waits',
    `__key('Escape'); __key('C'); return __until(() => document.querySelector('[data-c="to"]')).then(() => { __type('[data-c="to"]', 'pat@x.com'); __type('[data-c="text"]', 'hi'); localStorage.setItem('dude:settings', JSON.stringify({ undoSeconds: 60 })); __run('send'); return __until(() => __said()); }).then(() => { __click('.upd-out'); return __until(() => __upd()); }).then(() => { __key('Enter'); return __sees(() => document.querySelector('.upd [role="alert"]')?.textContent.startsWith('mail or answer still going out.'), 'no refusal'); }).then(() => { if (__up.calls.includes('restart')) throw new Error('restarted over a send'); __key('Escape'); return __until(() => !__upd()); }).then(() => { document.activeElement?.blur(); __key('z'); localStorage.removeItem('dude:settings'); return __until(() => !__toast().startsWith('sending')); }).then(() => {})`,
    undefined,
    4000,
  ],
  [
    'updates restart mailing',
    `let sent; const was = __demo.rsvp; __B.rsvp = () => new Promise((ok) => { sent = ok; }); __B.rsvp({}, 'yes'); __click('.upd-out'); return __until(() => __upd()).then(() => { __key('Enter'); return __sees(() => document.querySelector('.upd [role="alert"]'), 'no refusal'); }).then(() => __until(() => !document.querySelector('.upd [role="alert"]'), 4000)).then(() => { __B.rsvp = was; sent({ via: 'mail' }); return new Promise((ok) => setTimeout(ok, 50)); }).then(() => { __key('Enter'); __key('Enter'); return __sees(() => __up.calls.at(-1) === 'restart' && __upd().textContent.includes('restarting…'), 'no restart'); }).then(() => { if (__up.calls.filter((c) => c === 'restart').length !== 1 || __upd().querySelector('.btn-main')) throw new Error('restarted twice'); __key('Escape'); })`,
    undefined,
    6000,
  ],
  // the next start, as the page knows it: the version the restart was for runs, or it does not and dude says so
  [
    'updates not put in',
    `if (JSON.parse(localStorage.getItem('dude:update')).tried !== '1.4.0') throw new Error(localStorage.getItem('dude:update')); __change(() => { __S.update = undefined; }); return __dailyUpdate().then(() => __sees(() => __toast() === 'update fail: 1.4.0 did not go in. this is still 1.2.0.', 'not told: ' + __toast())).then(() => { if (JSON.parse(localStorage.getItem('dude:update')).tried) throw new Error('would be told again'); })`,
  ],
  // a narrow window has no key bar
  [
    'updates narrow',
    `if (!document.querySelector('.tabbar .news[aria-label="More 1.4.0 ready."]')) throw new Error(document.querySelector('.tabbar').innerHTML.slice(-400))`,
  ],
  [
    'updates page only',
    `Object.assign(__news, { install: false, ready: false, notes: [{ version: '1.4.0', notes: '' }] }); return __palette().then(() => __sees(() => document.querySelector('.upd a.btn-main')?.href.endsWith('/tag/v1.4.0'), 'no page')).then(() => { if (__upd().querySelector('.upd-notes, [data-a="update-get"]')) throw new Error(__upd().innerHTML); __key('Escape'); })`,
  ],
  [
    'updates none',
    `Object.assign(__news, { newest: null, notes: [{ version: '1.2.0', notes: 'what you have.' }] }); return __palette().then(() => __sees(() => __upd()?.textContent.includes('dude is up to date.') && __upd().textContent.includes('what you have.') && !__said(), 'up to date')).then(() => { __key('Escape'); })`,
  ],
  [
    'updates settings',
    `__up.calls.length = 0; __key(',', { ctrlKey: true }); return __until(() => document.querySelector('[data-updates="off"]')).then(() => { __click('[data-updates="off"]'); localStorage.removeItem('dude:update'); return __dailyUpdate(); }).then(() => { if (__up.calls.length) throw new Error('asked while off'); __click('[data-updates="on"]'); return __dailyUpdate(); }).then(() => { if (__up.calls.join() !== 'check') throw new Error('on: ' + __up.calls); __click('[data-a="check-updates"]'); return __sees(() => __upd() && __up.calls.length === 2, 'check now'); }).then(() => { __key('Escape'); })`,
  ],
];
