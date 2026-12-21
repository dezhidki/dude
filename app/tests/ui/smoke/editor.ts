// The smoke's editor chapter (smoke.ts CHAPTERS)
import type { Step } from './lib.ts';

export const editor: Step[] = [
  ['sign-in screen', '0', '[data-a="start"]'],
  ['go', `__click('[data-a="start"]')`, '[data-a="demo"]'],
  ['sign-in named', `__named()`],
  ['demo mailbox', `__click('[data-a="demo"]')`, '.row', 700],
  ['tips list', `__tips()`],
  ['next', `__key('j')`, '.row.sel'],
  ['open', `__key('Enter')`, '.msg', 500],
  ['tips thread', `__tips()`],
  ['thread targets', `__targets()`],
  ['reply', `__key('r')`, '[data-c="text"]', 300],
  ['tips reply', `__tips()`],
  ['write', `__type('[data-c="text"]', 'Thursday works.')`],
  // Esc out of the palette gives the reply box its focus back: the next letter is typed, not a mail key
  ['palette esc', `__key('k', { ctrlKey: true })`, '.cmd input', 200],
  // a dialog is modal to a screen reader: the palette, the keys sheet, the lock (IM11)
  [
    'palette modal',
    `if (document.querySelector('.cmd[role="dialog"]')?.getAttribute('aria-modal') !== 'true') throw new Error('palette not modal')`,
  ],
  [
    'palette esc focus',
    `__key('Escape'); if (document.activeElement !== document.querySelector('[data-c="text"]')) throw new Error('focus on ' + document.activeElement?.tagName)`,
  ],
  // a command that opens the keys sheet takes the focus out of the reply under it; Esc gives it back
  [
    'palette keys focus',
    `const t = document.querySelector('[data-c="text"]'); return __cmd('Keys').then(() => { if (!document.querySelector('.keys')) throw new Error('no keys sheet'); if (document.activeElement === t) throw new Error('reply has the focus under the keys sheet'); __key('Escape'); if (document.activeElement !== t) throw new Error('focus on ' + document.activeElement?.tagName); })`,
  ],
  // the writing box is a CodeMirror editor (editor.ts) with the box's data-c on its content element
  [
    'editor mounted',
    `const t = document.querySelector('[data-c="text"]'); if (!document.querySelector('.composer .cm-editor') || !t.classList.contains('cm-content') || t.getAttribute('spellcheck') !== 'true') throw new Error('message box is no editor')`,
  ],
  // a redraw (Show Cc) keeps the editor and its caret
  [
    'editor no remount',
    `const e = document.querySelector('.composer .editor .cm-editor'); e.__k = 1; __ed(e).view.dispatch({ selection: { anchor: 3 } }); __key('C', { ctrlKey: true, shiftKey: true })`,
    '[data-c="cc"]',
    600, // also past CodeMirror's 500 ms: the next typing is an undo step of its own
  ],
  [
    'editor no remount kept',
    `const e = document.querySelector('.composer .editor .cm-editor'); if (e.__k !== 1) throw new Error('editor remounted'); if (__ed(e).caret() !== 3) throw new Error('caret at ' + __ed(e).caret())`,
  ],
  [
    'editor undo',
    `__type('[data-c="text"]', 'undo me'); __key('z', { ctrlKey: true }); if (__val('[data-c="text"]') !== 'Thursday works.') throw new Error('undo gave ' + __val('[data-c="text"]'))`,
  ],
  // a pasted URL over a selection makes a link; with nothing selected it is pasted as is
  [
    'paste link',
    `__type('[data-c="text"]', 'see docs'); const t = document.querySelector('[data-c="text"]'); __ed(t).view.dispatch({ selection: { anchor: 4, head: 8 } }); const dt = new DataTransfer(); dt.setData('text/plain', 'https://a.fi'); t.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))`,
  ],
  [
    'paste link made',
    `return __until(() => __val('[data-c="text"]') === 'see [docs](https://a.fi)', 2000).catch(() => { throw new Error('paste gave ' + __val('[data-c="text"]')); })`,
  ],
  [
    'paste link undo',
    `__key('z', { ctrlKey: true }); if (__val('[data-c="text"]') !== 'see docs') throw new Error('undo gave ' + __val('[data-c="text"]'))`,
  ],
  // AO18: an edit a script makes in the paste's own task is the last undo step, not the paste: no link then, and nothing
  // put in at stale places
  [
    'paste link script',
    `__type('[data-c="text"]', 'see docs'); const t = document.querySelector('[data-c="text"]'), v = __ed(t).view; v.dispatch({ selection: { anchor: 4, head: 8 } }); const dt = new DataTransfer(); dt.setData('text/plain', 'https://a.fi'); t.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); v.dispatch({ changes: { from: 0, insert: '!' } }); return new Promise((r) => setTimeout(r, 1200)).then(() => { if (__val('[data-c="text"]') !== '!see https://a.fi') throw new Error('paste gave ' + __val('[data-c="text"]')); })`,
  ],
  [
    'paste plain',
    `__type('[data-c="text"]', 'see '); const t = document.querySelector('[data-c="text"]'); __ed(t).view.dispatch({ selection: { anchor: 4 } }); const dt = new DataTransfer(); dt.setData('text/plain', 'https://a.fi'); t.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))`,
  ],
  [
    'paste plain made',
    `if (__val('[data-c="text"]') !== 'see https://a.fi') throw new Error('paste gave ' + __val('[data-c="text"]'))`,
  ],
  // over a selection in code no link is made: the paste the box held back goes in as it would have (looks worker: no)
  [
    'paste code',
    `__type('[data-c="text"]', '\`\`\`js\\nlet docs\\n\`\`\`'); const t = document.querySelector('[data-c="text"]'); __ed(t).view.dispatch({ selection: { anchor: 10, head: 14 } }); const dt = new DataTransfer(); dt.setData('text/plain', 'https://a.fi'); t.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))`,
  ],
  [
    'paste code made',
    `return __until(() => __val('[data-c="text"]') === '\`\`\`js\\nlet https://a.fi\\n\`\`\`', 2000).catch(() => { throw new Error('paste gave ' + JSON.stringify(__val('[data-c="text"]'))); })`,
  ],
  // a bare URL is link-coloured; the URL and the brackets of a link are dimmed
  [
    'link colours',
    `__type('[data-c="text"]', '[docs](https://a.fi) https://b.fi'); const l = document.querySelector('[data-c="text"] .cm-line'), sp = (x) => [...l.querySelectorAll('span')].find((e) => e.textContent === x); return __until(() => sp('https://a.fi') && sp('https://b.fi'), 2000).catch(() => { throw new Error('no url spans'); }).then(() => { const a = sp('https://a.fi'), b = sp('https://b.fi'); const lk = getComputedStyle(l).getPropertyValue('--link').trim(), c = (e) => getComputedStyle(e).color; const probe = document.createElement('i'); probe.style.color = lk; l.append(probe); const want = c(probe); probe.remove(); if (c(b) !== want) throw new Error('bare url is ' + c(b) + ', want ' + want); if (c(a) === want) throw new Error('url in a link is link-coloured'); const br = [...l.querySelectorAll('span')].find((e) => e.textContent.includes('(')); if (!br || c(br) === want) throw new Error('( of a link is link-coloured'); })`,
  ],
  // a format key in the real box: Ctrl+B on a selected word
  [
    'bold key',
    `__type('[data-c="text"]', 'make bold'); __ed(document.querySelector('[data-c="text"]')).view.dispatch({ selection: { anchor: 5, head: 9 } }); __key('b', { ctrlKey: true }); if (__val('[data-c="text"]') !== 'make **bold**') throw new Error('Ctrl+B gave ' + __val('[data-c="text"]'))`,
  ],
  // what goes out is what was typed: a tab, trailing spaces, a blank line, marks
  [
    'editor send key',
    `__type('[data-c="text"]', 'a\\tb  \\n\\n*c* \`d\`'); document.querySelector('[data-c="text"]').focus(); const was = window.__lastSent; __key('Enter', { ctrlKey: true }); return __until(() => window.__lastSent !== was, 5000)`,
  ],
  [
    'editor sends as typed',
    `if (!window.__lastSent?.text.startsWith('a\\tb  \\n\\n*c* \`d\`')) throw new Error('sent ' + JSON.stringify(window.__lastSent?.text))`,
  ],
  // the HTML that goes out comes from the looks worker
  [
    'editor sends html',
    `if (!window.__lastSent?.html.includes('<i>c</i>')) throw new Error('sent html ' + JSON.stringify(window.__lastSent?.html.slice(0, 120)))`,
  ],
  // AL5: a URL pasted over a selection and sent at once goes with the mail: the box pastes it at once, and the link
  // comes after
  ['paste send compose', `__key('c')`, '[data-c="to"]', 300],
  [
    'paste send',
    `__type('[data-c="to"]', 'a@b.c'); __type('[data-c="text"]', 'see docs'); const t = document.querySelector('[data-c="text"]'); __ed(t).view.dispatch({ selection: { anchor: 4, head: 8 } }); const dt = new DataTransfer(); dt.setData('text/plain', 'https://a.fi'); t.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); const was = window.__lastSent; t.focus(); __key('Enter', { ctrlKey: true }); return __until(() => window.__lastSent !== was, 5000).then(() => { if (!window.__lastSent.text.startsWith('see https://a.fi')) throw new Error('sent ' + JSON.stringify(window.__lastSent.text)); })`,
  ],
  // code whose parse takes seconds (it froze the window): the worker is stopped 1 s after the send asked, and the mail
  // goes then, its HTML its text (AL4)
  ['slow code compose', `__key('c')`, '[data-c="to"]', 300],
  [
    'slow code send',
    `__type('[data-c="to"]', 'a@b.c'); __type('[data-c="text"]', '\`\`\`js\\n' + '(*'.repeat(40000) + '\\n\`\`\`'); const set = localStorage.getItem('dude:settings'); localStorage.setItem('dude:settings', JSON.stringify({ ...JSON.parse(set), undoSeconds: 0 })); const was = window.__lastSent, t0 = Date.now(); __run('send'); localStorage.setItem('dude:settings', set); return __until(() => window.__lastSent !== was, 3000).then(() => { const ms = Date.now() - t0, m = window.__lastSent; if (ms > 2000 || !m.html.startsWith('<div style="white-space:pre-wrap">\`\`\`js') || !m.text.startsWith('\`\`\`js')) throw new Error(ms + ' ms, html ' + JSON.stringify(m.html.slice(0, 40)) + ', text ' + JSON.stringify(m.text.slice(0, 9))); })`,
  ],
  // AL2: a box whose text the worker gave up on asks again only once it is shorter: each such job holds about 2 GB for
  // its second, and a few back to back crashed the window
  ['dead box compose', `__key('c')`, '[data-c="to"]', 300],
  [
    'dead box',
    `const P = Worker.prototype.postMessage, v = __ed(document.querySelector('[data-c="text"]')).view, wait = (ms) => new Promise((r) => setTimeout(r, ms)); window.__asks = 0; Worker.prototype.postMessage = function (m) { if (m?.ask?.marks != null) __asks++; return P.call(this, m); }; __type('[data-c="text"]', '\`\`\`js\\n' + '(*'.repeat(40000) + '\\n\`\`\`'); return wait(1500).then(() => { __asks = 0; v.dispatch({ changes: { from: v.state.doc.length, insert: 'x' } }); return wait(300); }).then(() => { if (__asks) throw new Error('asked again at its size: ' + __asks); v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'short' } }); return __until(() => __asks > 0, 1000).catch(() => { throw new Error('not asked once shorter'); }); }).finally(() => { Worker.prototype.postMessage = P; })`,
  ],
  // AO6: a short box whose job ran out (it waited behind a long one) is asked again at the next key, not plain for good
  [
    'dead box short',
    `const P = Worker.prototype.postMessage, v = __ed(document.querySelector('[data-c="text"]')).view, wait = (ms) => new Promise((r) => setTimeout(r, ms)); let drop = true; window.__asks = 0; Worker.prototype.postMessage = function (m) { if (m?.ask?.marks != null) { __asks++; if (drop) { drop = false; return; } } return P.call(this, m); }; v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'Hi **b**' } }); return wait(1300).then(() => { __asks = 0; v.dispatch({ changes: { from: v.state.doc.length, insert: ' x' } }); return __until(() => __asks > 0, 1000).catch(() => { throw new Error('a short box stayed plain: not asked again'); }); }).finally(() => { Worker.prototype.postMessage = P; })`,
  ],
  ['dead box discard', `__key('D', { ctrlKey: true, shiftKey: true })`, undefined, 300],
  // a forward in place of a reply: the box starts afresh, and undo never brings back the reply's text
  ['editor swap reply', `__key('r')`, '[data-c="text"]', 300],
  ['editor swap type', `__type('[data-c="text"]', 'old text'); __key('Escape')`],
  ['editor swap forward', `__key('f')`, '[data-c="quote"]', 300],
  [
    'editor swap',
    `document.querySelector('[data-c="text"]').focus(); for (let i = 1; i <= 2; i++) { __key('z', { ctrlKey: true }); if (__val('[data-c="text"]').includes('old text')) throw new Error('undo ' + i + ' brought back the reply'); }`,
  ],
  ['editor swap discard', `__key('D', { ctrlKey: true, shiftKey: true })`, undefined, 300],
  // the reply the forward set aside is kept with the conversation: opened again, R brings it back
  ['editor kept list', `__key('Escape')`, '.row', 300],
  ['editor kept open', `__key('Enter')`, '.msg', 500],
  [
    'editor kept reply',
    `localStorage.setItem('dude:snippets', JSON.stringify([{ id: 's1', name: 'sig', text: 'XY' }])); __key('r')`,
    '[data-c="text"]',
    300,
  ],
  // a snippet lands at the caret of a box that isn't focused (Esc, then ;), and the caret ends after it
  [
    'editor snippet type',
    `if (__val('[data-c="text"]') !== 'old text') throw new Error('kept reply not in the box'); __type('[data-c="text"]', 'ab'); __ed(document.activeElement).view.dispatch({ selection: { anchor: 1 } }); __key('Escape')`,
  ],
  ['editor snippet pick', `__key(';')`, '.cmd li', 300],
  ['editor snippet use', `__enter()`, undefined, 300],
  [
    'editor snippet at caret',
    `const v = __val('[data-c="text"]'), at = __ed(document.querySelector('[data-c="text"]')).caret(); if (v !== 'aXYb' || at !== 3) throw new Error(v + ', caret at ' + at)`,
  ],
  ['editor snippet discard', `__key('D', { ctrlKey: true, shiftKey: true })`, undefined, 300],
  ['back to list', `__key('Escape')`, '.row', 300],
];
