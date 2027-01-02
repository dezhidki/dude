// UI smoke test: the screens in a real (hidden) window, built with Solid's development checks, driven
// through a short demo session. It fails on a screen that doesn't show up, an uncaught error, or any
// console warning or error (Solid reports ignored store writes and other slips as warnings).
// Run: npm run smoke (CI runs it under xvfb on Linux). The steps run in chapters, each in its own window, side by side
// (CHAPTERS).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app, BrowserWindow } from 'electron';
import { aiAndNotes } from './smoke/ai-and-notes.ts';
import { aiPlans } from './smoke/ai-plans.ts';
import { board } from './smoke/board.ts';
import { commands } from './smoke/commands.ts';
import { copy } from './smoke/copy.ts';
import { done } from './smoke/done.ts';
import { drafts } from './smoke/drafts.ts';
import { editor } from './smoke/editor.ts';
import { esc } from './smoke/esc.ts';
import { frame } from './smoke/frame.ts';
import { keybar } from './smoke/keybar.ts';
import type { Step } from './smoke/lib.ts';
import { notesKeys } from './smoke/notes-keys.ts';
import { notesLinks } from './smoke/notes-links.ts';
import { notesPictures } from './smoke/notes-pictures.ts';
import { notesSync } from './smoke/notes-sync.ts';
import { notesTables } from './smoke/notes-tables.ts';
import { people } from './smoke/people.ts';
import { quit } from './smoke/quit.ts';
import { resume } from './smoke/resume.ts';
import { updates } from './smoke/updates.ts';
import { week } from './smoke/week.ts';

const dist = path.resolve(process.argv.at(-1) ?? 'dist-dev');

// the chapters, each by its title and the name of its first step: each runs in a window of its own, side by
// side, from that step up to the next chapter's. A chapter's first steps build what it needs (the demo, stubs, a
// screen), so none leans on what another left behind
const CHAPTERS: [string, string][] = [
  ['editor', 'sign-in screen'],
  ['esc', 'esc start'],
  ['key bar', 'keybar start'],
  ['week', 'week start'],
  ['board', 'board start'],
  ['frame', 'frame start'],
  ['commands', 'commands start'],
  ['done', 'done start'],
  ['drafts', 'drafts start'],
  ['quit', 'quit start'],
  ['copy', 'copy start'],
  ['resume', 'resume start'],
  ['people', 'people start'],
  ['ai and notes', 'ai start'],
  ['notes keys', 'notes keys start'],
  ['ai plans', 'ai plans start'],
  ['notes sync', 'notes sync start'],
  ['notes links', 'notes links start'],
  ['notes pictures', 'notes pictures start'],
  ['notes tables', 'notes tables start'],
  ['updates', 'updates start'],
];
// the longest chapter takes about this long, in seconds
const CHAPTER_S = 40;
const STEPS: Step[] = [
  ...editor,
  ...esc,
  ...keybar,
  ...week,
  ...board,
  ...frame,
  ...commands,
  ...done,
  ...drafts,
  ...quit,
  ...copy,
  ...resume,
  ...people,
  ...aiAndNotes,
  ...notesKeys,
  ...aiPlans,
  ...notesSync,
  ...notesLinks,
  ...notesPictures,
  ...notesTables,
  ...updates,
];

const HELPERS = `
// what the page still has coming, which __quiet waits on: the timers set and not yet run or cleared (id: when due; an
// interval's next tick), the backend's answers and the looks worker's not yet come, and whether the DOM changed since
// the last look. Quiet sees nothing else: not a timer set before these helpers (the app's boot timers, on each reload
// too), __notes, FileReader, the clipboard, a frame's navigation, nor rAF chains of two hops or more with no DOM change
// between. A step that starts one of those and checks what it did in the next step sleeps its whole wait (sleep:)
window.__q = { timers: new Map(), calls: 0, jobs: 0, changed: false, late: null };
{
  const set = setTimeout, clear = clearTimeout, every = setInterval, clearIv = clearInterval, q = __q;
  q.set = set.bind(window); // __quiet's own waits, not counted
  q.clear = clear.bind(window);
  window.setTimeout = (f, ms = 0, ...a) => {
    const id = set(() => {
      q.timers.delete(id);
      if (q.late) q.late.timers++;
      f(...a);
    }, ms);
    q.timers.set(id, performance.now() + Math.max(0, Number(ms) || 0));
    return id;
  };
  window.setInterval = (f, ms = 0, ...a) => {
    const due = () => performance.now() + Math.max(0, Number(ms) || 0);
    const id = every(() => {
      q.timers.set(id, due()); // before f: f may clear it
      if (q.late) q.late.timers++;
      f(...a);
    }, ms);
    q.timers.set(id, due());
    return id;
  };
  window.clearTimeout = (id) => (q.timers.delete(id), clear(id));
  window.clearInterval = (id) => (q.timers.delete(id), clearIv(id));
  // each backend call, its answer awaited on the side: the promise the app gets is the backend's own
  for (const k of Object.keys(__B)) {
    const f = Object.getOwnPropertyDescriptor(__B, k)?.value;
    if (typeof f !== 'function') continue;
    __B[k] = function (...a) {
      const r = f.apply(this, a);
      if (typeof r?.then === 'function') {
        q.calls++;
        if (q.late) q.late.what.push('call ' + k);
        const done = () => q.calls--;
        r.then(done, done);
      }
      return r;
    };
  }
  // a worker answers each message once (looks-worker.ts), unless it is ended first
  const post = Worker.prototype.postMessage, end = Worker.prototype.terminate, asked = new WeakMap();
  Worker.prototype.postMessage = function (...a) {
    if (!asked.has(this)) {
      this.addEventListener('message', () => asked.get(this) > 0 && (asked.set(this, asked.get(this) - 1), q.jobs--));
    }
    asked.set(this, (asked.get(this) || 0) + 1);
    q.jobs++;
    return post.apply(this, a);
  };
  Worker.prototype.terminate = function () {
    q.jobs -= asked.get(this) || 0;
    asked.set(this, 0);
    return end.call(this);
  };
  // on only while __quiet waits: the steps' own js (some time themselves) runs without it
  q.dom = new MutationObserver((l) => {
    q.changed = true;
    if (q.late) {
      q.late.dom += l.length;
      for (const m of l.slice(0, Math.max(0, 3 - q.late.what.length))) {
        const e = m.target.nodeType === 1 ? m.target : m.target.parentElement;
        q.late.what.push(m.type + ' ' + e?.tagName + '.' + String(e?.className).slice(0, 40) + ' ' + (m.attributeName || ''));
      }
    }
  });
}
// what is still coming, if anything: a timer due by end, a backend or worker answer, a running animation or transition
// (one that ends changes classes and the store), a picture or a mail's frame still loading (it grows the frame)
window.__busy = (end) => {
  if (__q.calls > 0) return 'calls';
  if (__q.jobs > 0) return 'jobs';
  if ([...__q.timers.values()].some((due) => due <= end)) return 'timers';
  if (document.getAnimations().some((a) => a.playState === 'running' && a.effect?.getComputedTiming().endTime !== Infinity)) return 'animations';
  // a frame of another origin (a sandboxed one) has no document to look at
  const docs = [document, ...[...document.querySelectorAll('iframe')].map((f) => f.contentDocument).filter(Boolean)];
  if (docs.some((d) => d.readyState !== 'complete' || [...d.images].some((i) => !i.complete))) return 'loading';
  // a new mail frame shows a done about:blank until its srcdoc page comes
  if ([...document.querySelectorAll('iframe[srcdoc]')].some((f) => f.contentDocument?.URL === 'about:blank')) return 'loading';
  return '';
};
// a step's wait: until nothing is coming before the step's own wait runs out, the window is as wide as asked, and the
// DOM stayed as it was for two frames in a row; or until that wait runs out. 'audit' then waits the rest out and
// counts what came after all
window.__quiet = (ms, audit, width) =>
  new Promise((ok) => {
    const t0 = performance.now(), end = t0 + ms;
    let calm = 0,
      last = '',
      done = false;
    const finish = (r) => {
      done = true;
      __q.clear(stop);
      __q.dom.disconnect();
      ok(r);
    };
    // with no frames (a hidden page) look never runs: the ceiling still ends the wait
    const stop = __q.set(() => done || finish({ why: 'ceiling', at: performance.now() - t0, busy: last || 'no frames' }), ms + 50);
    __q.changed = false;
    __q.dom.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
    const look = () => {
      if (done) return;
      const now = performance.now(), busy = __busy(end) || (__q.changed && 'dom') || (width && innerWidth !== width && 'width');
      if (now >= end) return finish({ why: 'ceiling', at: now - t0, busy: busy || last });
      __q.changed = false;
      calm = busy ? 0 : calm + 1;
      last = busy || last;
      if (calm < 2) return requestAnimationFrame(look);
      if (!audit) return finish({ why: 'quiet', at: now - t0, busy: last });
      done = true;
      __q.clear(stop);
      const late = (__q.late = { dom: 0, timers: 0, what: [] });
      __q.set(() => {
        __q.late = null;
        finish({ why: 'quiet', at: now - t0, busy: last, late });
      }, end - now);
    };
    requestAnimationFrame(look);
  });
// the board's columns all show whole (no scroll), and the side pane is shown or hidden as asked (IM2, UR1)
window.__boardFits = (pane) => {
  const g = document.querySelector('.tb-cols'), r = g.getBoundingClientRect(), cols = [...g.querySelectorAll('.tb-col')];
  const out = cols.filter((c) => c.getBoundingClientRect().right > r.right + 1 || c.getBoundingClientRect().left < r.left - 1);
  const shown = getComputedStyle(document.querySelector('.pane.board-side')).display !== 'none';
  if (out.length || g.scrollWidth > g.clientWidth + 1 || shown !== pane) throw new Error(innerWidth + 'px: ' + out.length + ' of ' + cols.length + ' columns cut, scroll ' + g.scrollWidth + '/' + g.clientWidth + ', pane ' + shown);
};
window.__key = (key, o = {}) =>
  (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...o }));
// Enter as the browser does it: on a button, its click, unless the keydown was taken
window.__enter = () => {
  const el = document.activeElement || document.body;
  if (el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })) && el.tagName === 'BUTTON') el.click();
};
// a writing box (editor.ts) takes the text as one typed edit, as a user's typing reaches it
window.__type = (sel, value) => {
  const el = document.querySelector(sel);
  if (!el) throw new Error('no ' + sel);
  el.focus();
  const ed = window.__ed?.(el);
  if (ed) {
    ed.view.dispatch({ changes: { from: 0, to: ed.view.state.doc.length, insert: value }, userEvent: 'input.type' });
    return;
  }
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
};
// typed at a writing box's caret, as a key press puts it in (over a selection)
window.__typeAt = (sel, text) => {
  const el = document.querySelector(sel);
  if (!el) throw new Error('no ' + sel);
  el.focus();
  const v = __ed(el).view, r = v.state.selection.main;
  v.dispatch({ changes: { from: r.from, to: r.to, insert: text }, selection: { anchor: r.from + text.length }, userEvent: 'input.type' });
};
// a row's pills as their hover says them, and its text
window.__pills = (f) => [...document.querySelectorAll('[data-c="' + f + '"] .cm-pill')].map((p) => p.title);
// a window without the system's focus gets no focus events: send them as a focused one would
window.__focus = (sel) => {
  const el = document.querySelector(sel), was = document.activeElement;
  if (!el) throw new Error('no ' + sel);
  el.focus();
  if (!document.hasFocus() && was !== el) {
    was?.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: el }));
    el.dispatchEvent(new FocusEvent('focusin', { bubbles: true, relatedTarget: was }));
  }
};
window.__val = (sel) => {
  const el = document.querySelector(sel);
  const ed = window.__ed?.(el);
  return ed ? ed.text() : el?.value;
};
// the link Tab picked as its note has it written: its marks and its address are hidden on screen
window.__picked = () => {
  const el = document.querySelector('.nt-body .cm-wl-on');
  if (!el) return '';
  const v = __ed(el).view;
  return v.state.sliceDoc(v.posAtDOM(el, 0), v.posAtDOM(el, el.childNodes.length));
};
window.__click = (sel) => {
  const el = document.querySelector(sel);
  if (!el) throw new Error('no ' + sel);
  el.click();
};
// the theme's --brand as a computed colour
window.__brand = () => {
  const t = document.createElement('i');
  t.style.color = 'var(--brand)';
  document.body.append(t);
  const c = getComputedStyle(t).color;
  t.remove();
  return c;
};
// every key a tooltip or a key cap shows is a command's (or a plain key's): its title's own when it has one
window.__tips = () => {
  const rows = __keys(), bad = [];
  for (const el of document.querySelectorAll('button, [role="button"], [data-a]')) {
    for (const s of [el.title, el.getAttribute('aria-label')]) {
      const m = s && /^(.*) \\(([^()]+)\\)$/.exec(s);
      if (m && !rows.some((r) => r.k === m[2] && (r.t === m[1] || !rows.some((x) => x.t === m[1])))) bad.push(s);
    }
  }
  for (const k of document.querySelectorAll('.key')) {
    if (!k.closest('.keys') && !rows.some((r) => r.k === k.textContent || r.k.split('+').includes(k.textContent))) bad.push('cap ' + k.textContent);
  }
  if (bad.length) throw new Error('keys with no command: ' + [...new Set(bad)].join(', '));
};
// every field shown has a name a screen reader says, not only a placeholder that goes once it's filled (IM9)
window.__named = () => {
  const bad = [...document.querySelectorAll('input:not([type="hidden"]), textarea, [contenteditable="true"]')].filter(
    (el) => el.getClientRects().length && !el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby') && ![...(el.labels || [])].some((l) => l.textContent.trim()),
  );
  if (bad.length) throw new Error('fields with no name: ' + bad.map((el) => el.outerHTML.slice(0, 90)).join(', '));
};
// every button shown takes a click 24px across, the board's tick ring by its ::after (IM14)
window.__targets = () => {
  const bad = [...document.querySelectorAll('button')]
    .filter((b) => b.getClientRects().length && !b.classList.contains('tb-ring'))
    .map((b) => [b, b.getBoundingClientRect()])
    .filter(([, r]) => r.width < 24 || r.height < 24);
  if (bad.length) throw new Error('small targets: ' + bad.map(([b, r]) => (b.dataset.a || b.className || b.textContent.trim()) + ' ' + Math.round(r.width) + '×' + Math.round(r.height)).join(', '));
};
// an element's text against what is drawn under it, as WCAG counts contrast: its colour, then each background and
// opacity up the page, composited (a fading box fades its text and its fill alike)
window.__contrast = (el) => {
  const rgba = (s) => {
    const v = s.match(/[\\d.]+/g).map(Number), x = s.startsWith('color(') ? 255 : 1;
    return [v[0] * x, v[1] * x, v[2] * x, v[3] ?? 1];
  };
  const over = (a, b) => {
    const o = a[3] + b[3] * (1 - a[3]);
    return o ? [0, 1, 2].map((i) => (a[i] * a[3] + b[i] * b[3] * (1 - a[3])) / o).concat(o) : [0, 0, 0, 0];
  };
  let t = rgba(getComputedStyle(el).color), g = [0, 0, 0, 0];
  for (let e = el; e; e = e.parentElement) {
    const s = getComputedStyle(e), b = rgba(s.backgroundColor);
    t = over(t, b);
    g = over(g, b);
    t[3] *= Number(s.opacity);
    g[3] *= Number(s.opacity);
  }
  const lum = (c) => over(c, [255, 255, 255, 1]).slice(0, 3).map((v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const [hi, lo] = [lum(t), lum(g)].sort((a, b) => b - a);
  return (hi + 0.05) / (lo + 0.05);
};
// the finite animations running now, ended: a card still fading in measures fainter than it is
window.__settled = () => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity).map((a) => a.finished.catch(() => {})));
window.__toast = () => [...document.querySelectorAll('#toast > div')].at(-1)?.textContent ?? '';
// a step's wait: resolves with f()'s first true value, checked every 20 ms (a throw counts as not yet); fails after ms,
// 1 s so a failing step says so soon. A wait on a timer of its own (an undo, a slow stub) gives its own ms
// the calendar's note, as it reads (none: null)
window.__note = () => document.querySelector('.cal-note')?.textContent ?? null;
window.__until = (f, ms = 1000) =>
  new Promise((ok, no) => {
    const t0 = Date.now();
    const tick = () => {
      let v;
      try {
        v = f();
      } catch {}
      if (v) return ok(v);
      if (Date.now() - t0 > ms) return no(new Error('waited for ' + String(f).slice(6, 160)));
      setTimeout(tick, 20);
    };
    tick();
  });
// a command that must refuse with exactly this error, thrown or rejected
window.__fails = async (id, v, msg) => {
  try {
    await __run(id, v);
  } catch (e) {
    if (e.message === msg) return;
    throw new Error(id + ': ' + e.message);
  }
  throw new Error(id + ' ran');
};
// a palette command by its exact name, as a click on its row
window.__cmd = async (t) => {
  __key('k', { ctrlKey: true });
  await __until(() => document.querySelector('.cmd input'));
  __type('.cmd input', t);
  const row = () => [...document.querySelectorAll('.cmd li')].find((l) => l.querySelector('.t')?.textContent === t);
  await __until(row).catch(() => {
    throw new Error('no palette row ' + t);
  });
  row().click();
};
// the calendar writes asked of the backend: mail on an event must make none
window.__calWrites = [];
for (const k of ['calCreate', 'calUpdate', 'calUpdateSeries', 'calDelete', 'calDeleteSeries']) {
  const f = __B[k];
  if (f) __B[k] = (...a) => (__calWrites.push(k), f.apply(__B, a));
}
// a week block's click, by its title
window.__ev_click = (t) => [...document.querySelectorAll('.cal-ev')].find((c) => c.textContent.includes(t)).click();
// a local YYYY-MM-DD, n days from today
window.__day = (n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
};
// 'ev calls': the backend answered n saves and the form is closed. Answered, not only asked: a block opened before the
// answer holds what was just saved, but the next step's notes come from the server's details
window.__evSaved = (n) => !__S.eventForm && __evCalls.filter((c) => c[0] !== 'calRoomsFree').length === n && __evAnswered === n;
// the probe event's block, opened once the week shows it; true when its form has the notes the server keeps
window.__evOpen = () => {
  if (__S.eventForm) return __val('[data-e="notes"]') === 'n1';
  const b = [...document.querySelectorAll('.cal-ev')].find((c) => c.textContent.includes('Probe ev'));
  b?.click();
  return false;
};
// a loaded event's id by its title
window.__evId = (title) => [...__S.cal.days.values()].flatMap((d) => d.list || []).find((x) => x.title === title)?.id;
// a kept todo by its id
window.__todo = (id) => JSON.parse(localStorage.getItem('dude:todos')).find((t) => t.id === id);`;

// what a mail's frame refuses by design ('frame …' and 'images …' steps): the browser logs each refusal as an error
const REFUSED = /^(?:Loading the image|Framing) '(?:file:|https?:\/\/weeklybyte\.example\/)/;

// Without Solid's development build nothing would warn and this test would pass whatever happens.
const bundle = fs.readdirSync(path.join(dist, 'assets')).filter((f) => f.endsWith('.js'));
if (!bundle.some((f) => fs.readFileSync(path.join(dist, 'assets', f), 'utf8').includes('STORE_WRITE_OUTSIDE_SETTER'))) {
  console.error(`smoke: ${dist} is not a development build (node build.mjs <dir> --dev)`);
  process.exit(1);
}
const problems: string[] = [];
// per step: its chapter, its js and wait times, how it waited ('poll', 'quiet', 'ceiling', 'sleep') and what last kept
// it busy
const times: Record<string, unknown>[] = [];
// A chapter that doesn't end in this long is stuck: the longest takes about CHAPTER_S s, and this is 1.5 times that, so
// a CI runner a little slower than the dev machine, or one that runs fewer windows at once, still passes. A retried
// open alone waits 5 s. The old sleeps (SMOKE_SLEEP), and the audit that waits them out (SMOKE_AUDIT), take 1.4 times
// as long. A leak (an answer that never comes, a picture that never loads) holds every later wait to its ceiling, so
// the chapter drifts past this at a step that isn't the cause: the count of waits that ran to their ceiling and what
// kept them busy tell it
const STUCK = (process.env.SMOKE_SLEEP || process.env.SMOKE_AUDIT ? 1.4 : 1) * 1.5 * CHAPTER_S * 1e3;

process.env.ELECTRON_DISABLE_SECURITY_WARNINGS = 'true'; // about running unpackaged, not about the app

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
// SMOKE_SLEEP and SMOKE_AUDIT: any value turns them on, 0 too
const QUIET = !process.env.SMOKE_SLEEP,
  AUDIT = !!process.env.SMOKE_AUDIT;

// one chapter's steps, in a window of its own
async function chapter(title: string, steps: Step[]) {
  let step = 'load';
  const said = (what: string) => problems.push(`${title} › ${what}`);
  const stuck = setTimeout(() => {
    const capped = times.filter((t) => t.chapter === title && t.mode === 'ceiling');
    console.error(
      `smoke: ${title} stuck at "${step}" (${capped.length} of its waits ran to their ceiling, the last busy with: ${capped
        .slice(-5)
        .map((t) => t.busy)
        .join(', ')})`,
    );
    app.exit(1);
  }, STUCK);
  // a partition without "persist:" lives in memory: nothing is kept from the last run, nor shared with another chapter
  const w = new BrowserWindow({
    show: false,
    width: 1400,
    height: 900,
    webPreferences: { offscreen: true, partition: `smoke-${Date.now()}-${title}` },
  });
  w.webContents.on('console-message', (e) => {
    if ((e.level === 'warning' || e.level === 'error') && !REFUSED.test(e.message)) {
      said(`${step}: console ${e.level}: ${e.message.slice(0, 400)}`);
    }
  });
  // the demo's one remote image (an https URL the demo makes up) comes from here, not the network
  w.webContents.session.protocol.handle(
    'https',
    () =>
      new Response('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="32"/>', {
        headers: { 'content-type': 'image/svg+xml' },
      }),
  );
  w.webContents.on('render-process-gone', (_, d) => said(`${step}: page gone (${d.reason})`));
  // SMOKE_DAYS=n: the page's clock runs n days on (or back), to try another weekday; the app's calendar is week-shaped
  if (process.env.SMOKE_DAYS) {
    await w.loadURL('about:blank'); // the debugger needs a page, and its script runs only with Page on
    w.webContents.debugger.attach();
    await w.webContents.debugger.sendCommand('Page.enable');
    await w.webContents.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', {
      source: `{ const D = Date, o = ${Number(process.env.SMOKE_DAYS) * 864e5}; globalThis.Date = class extends D { constructor(...a) { super(...(a.length ? a : [D.now() + o])); } static now() { return D.now() + o; } }; }`,
    });
  }
  await w.loadFile(path.join(dist, 'index.html'));
  // a screen narrower than the window cuts it down (a headless sway's output), and under 1200px the mail's side pane
  // hides: the contact pane steps would fail for the screen, not the app
  const vw = await w.webContents.executeJavaScript('innerWidth');
  if (vw <= 1200) {
    console.error(`smoke: the window is ${vw}px wide, not 1400: the screen is too narrow. give it 1400x900.`);
    app.exit(1);
    return;
  }
  await w.webContents.executeJavaScript(`${HELPERS}; 0`); // 0: a value that can come back
  for (const s of steps) {
    const [name, line, expect, wait = 250] = s;
    step = name;
    // sleep:<js> sleeps its whole wait: what the js starts is not a thing quiet sees (see HELPERS)
    const sleepy = line.startsWith('sleep:'),
      js = sleepy ? line.slice(6) : line;
    const t0 = Date.now();
    if (js.startsWith('resize:')) {
      // a window of this width, for the steps after, before the step's js runs: the page gets the new size a moment
      // later, later still on a busy machine, and a step that polls for a selector already there wouldn't wait for it
      const width = Number.parseInt(js.slice(7), 10);
      w.setContentSize(width, 900);
      const end = Date.now() + 2000;
      let got = await w.webContents.executeJavaScript('innerWidth');
      while (got !== width && Date.now() < end) {
        await sleep(10);
        got = await w.webContents.executeJavaScript('innerWidth');
      }
      if (got !== width) {
        said(`${name}: window stayed ${got} px, not ${width}`);
      }
    }
    const there = () => w.webContents.executeJavaScript(`!!document.querySelector(${JSON.stringify(expect)})`);
    // a selector the step brings up ends the wait when it shows; one already on screen proves nothing
    const poll = expect && !(await there());
    const reload =
      js === 'location.reload()' ? new Promise<void>((r) => w.webContents.once('did-finish-load', () => r())) : null;
    try {
      if (js.startsWith('real:')) {
        // keys as a person types them (real:F2,Enter): the page's focus rules see them, as :focus-visible. real: alone
        // gives the window the system's focus, and with it native focus events, until a reload takes it away
        w.focusOnWebView(); // a page with no focus moves none
        for (const keyCode of js.slice(5).split(',').filter(Boolean)) {
          for (const type of (keyCode === 'Enter' ? ['keyDown', 'char', 'keyUp'] : ['keyDown', 'keyUp']) as (
            | 'keyDown'
            | 'char'
            | 'keyUp'
          )[]) {
            w.webContents.sendInputEvent({ type, keyCode });
          }
        }
      } else {
        await w.webContents.executeJavaScript(`(() => { ${js}; })()`);
      }
      if (reload !== null) {
        await reload;
        await w.webContents.executeJavaScript(`${HELPERS}; 0`); // a new page: the helpers again
      }
    } catch (e) {
      said(`${name}: ${(e as Error).message}`);
    }
    const t1 = Date.now();
    const end = Date.now() + wait;
    let why = poll ? 'poll' : 'sleep',
      busy: unknown,
      late: unknown;
    if (poll) {
      while (Date.now() < end && !(await there())) {
        await sleep(20);
      }
    } else if (QUIET && wait > 0 && !sleepy && !js.startsWith('real:') && reload === null) {
      // keys sent as input and a reload aren't the page's to know about: they keep their sleep
      const width = /^resize:(\d+)/.exec(js)?.[1] ?? 0;
      ({ why, busy, late } = await w.webContents.executeJavaScript(`__quiet(${wait}, ${AUDIT}, ${width})`));
    } else {
      await sleep(wait);
    }
    if (expect && !(await there())) {
      said(`${name}: no ${expect} on screen`);
    }
    times.push({
      chapter: title,
      name,
      exec: t1 - t0,
      wait: Date.now() - t1,
      mode: why,
      busy,
      late,
      expect: !!expect,
      ms: wait,
      explicit: s[3] !== undefined,
    });
  }
  // the ai chapter's window has the requests caught: write them before it goes
  if (process.env.SMOKE_AI_REQUESTS && (await w.webContents.executeJavaScript('!!window.__aiReqs'))) {
    fs.writeFileSync(
      process.env.SMOKE_AI_REQUESTS,
      await w.webContents.executeJavaScript('JSON.stringify(window.__aiReqs)'),
    );
  }
  clearTimeout(stuck);
  w.destroy();
}

// not awaited at the top: Electron holds back "ready" until the main script's top-level awaits are done
async function run() {
  const starts = CHAPTERS.map(([, first]) => STEPS.findIndex((s) => s[0] === first));
  const bad = CHAPTERS.filter(([, first], i) => starts[i] < 0 || STEPS.filter((s) => s[0] === first).length > 1);
  if (starts[0] !== 0 || bad.length || starts.some((s, i) => i > 0 && s <= starts[i - 1])) {
    throw new Error(`chapters must start at step 0, in order, each at a step name used once: ${bad.map((c) => c[1])}`);
  }
  const queue = CHAPTERS.map(([title], i) => [title, STEPS.slice(starts[i], starts[i + 1])] as const);
  // as many windows at once as the machine has cores
  const lanes = Math.min(queue.length, os.availableParallelism());
  await Promise.all(
    Array.from({ length: lanes }, async () => {
      for (let c = queue.shift(); c; c = queue.shift()) {
        await chapter(...c);
      }
    }),
  );
  if (process.env.SMOKE_TIMES) {
    fs.writeFileSync(process.env.SMOKE_TIMES, JSON.stringify(times));
  }
  console.log(
    problems.length
      ? `smoke: ${problems.length} problem(s)\n${problems.join('\n')}`
      : `smoke ok (${STEPS.length} steps in ${CHAPTERS.length} chapters)`,
  );
  app.exit(problems.length ? 1 : 0);
}

// a lane closes its window before it opens the next: with one lane that is every window, and the app must not quit
app.on('window-all-closed', () => {});
app
  .whenReady()
  .then(run)
  .catch((e) => {
    console.error('smoke:', e);
    app.exit(1);
  });
