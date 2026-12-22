// The smoke's frame chapter (smoke.ts CHAPTERS)
import { START, type Step } from './lib.ts';

export const frame: Step[] = [
  // ---------- chapter: frame
  START('frame', true),
  // a mail can't reach local files: no file: image, no link that moves its frame to a file
  ['frame list', `__key('1'); __key('g'); __key('o')`, '.row', 400],
  [
    'frame open',
    `[...document.querySelectorAll('.row')].find((r) => r.textContent.includes('keyboard tricks')).click()`,
    '.msg.open iframe',
    1700, // past any timer that once sized the frame
  ],
  // an image that loads late still gets room
  [
    'frame late image',
    `const d = document.querySelector('.msg.open iframe').contentDocument, i = d.createElement('img'); i.src = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="400"/>'); d.body.append(i)`,
  ],
  [
    'frame grown',
    `const f = document.querySelector('.msg.open iframe'), h = f.contentDocument.body.scrollHeight; if (f.offsetHeight < h) throw new Error('frame ' + f.offsetHeight + 'px for ' + h + 'px of mail')`,
  ],
  // a pre with a long line wraps in its layout table, so the paragraphs beside it stay in the frame; a line kept wide
  // (white-space:pre) scrolls sideways, and the frame grows by that scrollbar instead of scrolling down too (IM7)
  [
    'frame wide',
    `const d = document.querySelector('.msg.open iframe').contentDocument, i = d.createElement('img'); d.body.insertAdjacentHTML('beforeend', '<table id="w1"><tr><td><pre>' + 'for f in *.txt; do mv; done '.repeat(12) + '</pre><p>after it</p></td></tr></table><pre id="w2" style="white-space:pre">' + 'wide '.repeat(200) + '</pre>'); i.src = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'); d.body.append(i)`,
  ],
  [
    'frame wide fits',
    `const d = document.querySelector('.msg.open iframe').contentDocument, de = d.documentElement, t = d.getElementById('w1').getBoundingClientRect().width, [sw, cw, sh, ch] = [de.scrollWidth, de.clientWidth, de.scrollHeight, de.clientHeight]; d.getElementById('w1').remove(); d.getElementById('w2').remove(); if (t > cw) throw new Error('a pre widens its table to ' + t + 'px in ' + cw + 'px'); if (sw <= cw) throw new Error('no line runs wide'); if (sh > ch) throw new Error('the frame scrolls down: ' + sh + 'px in ' + ch + 'px')`,
  ],
  // no <link> looks up a host, nor one in a frame of the mail's own (the newsletter nests one, written &lt;link)
  [
    'images off nested',
    `const n = document.querySelector('.msg.open iframe').contentDocument.querySelector('link, iframe, frame, object, embed'); if (n) throw new Error('a mail has a link or a frame: ' + n.outerHTML)`,
  ],
  // remote images stay off until I shows them (the run's https answers with a picture)
  [
    'images off',
    `const d = document.querySelector('.msg.open iframe').contentDocument, logo = d.querySelector('img[src^="https:"]'); if (!document.querySelector('.imgbar')?.textContent.startsWith('images off.')) throw new Error('no images bar'); if (!logo || logo.naturalWidth) throw new Error('remote image loaded'); __key('i')`,
    undefined,
    500,
  ],
  [
    'images shown',
    `const logo = document.querySelector('.msg.open iframe').contentDocument.querySelector('img[src^="https:"]'); if (document.querySelector('.imgbar')) throw new Error('bar after I'); if (!logo?.naturalWidth) throw new Error('I showed no image')`,
  ],
  [
    'frame file image',
    `const d = document.querySelector('.msg.open iframe').contentDocument, i = d.createElement('img'); i.id = 'local'; i.src = document.querySelector('link[rel=icon]').href; d.body.append(i)`,
  ],
  // sleep: quiet doesn't see the frame navigate, and 'frame no file' must look once a navigation would be done
  [
    'frame file link',
    `sleep:const d = document.querySelector('.msg.open iframe').contentDocument; if (d.getElementById('local').naturalWidth) throw new Error('a mail showed a local file'); const a = d.createElement('a'); a.href = location.href; a.target = '_self'; d.body.append(a); a.click()`,
    undefined,
    500,
  ],
  [
    'frame no file',
    `let u = ''; try { u = document.querySelector('.msg.open iframe').contentDocument?.URL ?? ''; } catch {} if (u.startsWith('file:')) throw new Error('a mail moved its frame to ' + u); __key('Escape')`,
    '.row',
    300,
  ],
  // opened again they are off again; "always from" a domain keeps them on, and settings can remove it
  [
    'images again',
    `[...document.querySelectorAll('.row')].find((r) => r.textContent.includes('keyboard tricks')).click()`,
    '[data-imgfrom="weeklybyte.example"]',
    500,
  ],
  ['images always', `__click('[data-imgfrom="weeklybyte.example"]')`, undefined, 300],
  [
    'images always kept',
    `if (document.querySelector('.imgbar')) throw new Error('bar after always'); if (!JSON.parse(localStorage.getItem('dude:settings')).imagesFrom?.includes('weeklybyte.example')) throw new Error('always not kept'); __key(',', { ctrlKey: true })`,
    '[data-rmimages="weeklybyte.example"]',
    300,
  ],
  ['images remove', `__click('[data-rmimages="weeklybyte.example"]')`, undefined, 200],
  [
    'images removed',
    `if (document.querySelector('[data-rmimages]') || JSON.parse(localStorage.getItem('dude:settings')).imagesFrom.length) throw new Error('not removed'); __key('Escape')`,
    '.row',
    300,
  ],
  // only a plain From counts for "always from": a@evil@weeklybyte.example is not from weeklybyte.example, nor is
  // a From that desktop marks odd (two From lines, a list, a comment, a route); http images never load, so no bar
  ['images odd list', `if (__S.screen === 'thread') __key('Escape')`, '.row', 300],
  [
    'images odd',
    `window.__thr = __demo.thread; __demo.thread = async (t) => { const l = await __thr(t), m = l.find((x) => x.html?.includes('weeklybyte')); return m ? [{ ...m, messageId: '<w@x>' }, { ...m, id: m.id + '.o', messageId: '<o@x>', date: m.date + 1, from: { name: 'Odd', address: 'evil@attacker.example@weeklybyte.example' } }, { ...m, id: m.id + '.f', messageId: '<f@x>', date: m.date + 2, from: { name: 'Bob', address: 'bob@weeklybyte.example' }, oddFrom: true }, { ...m, id: m.id + '.h', messageId: '<h@x>', date: m.date + 3, html: '<p>old news.</p><img src="http://weeklybyte.example/p.gif">' }, { ...m, id: m.id + '.t', messageId: '<w@x>', date: m.date + 4 }, { ...m, id: m.id + '.d', uid: 98, folder: 'drafts', draft: true, messageId: '<d98@x>', date: m.date + 5, html: null, text: 'a draft.' }] : l; }; [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('keyboard tricks')).click()`,
    '[data-m="1"]',
    600,
  ],
  ['images odd all', `__key('O')`, '[data-m="0"] .imgbar', 300],
  // I on a draft shows the last real mail, as Load Images does; not another mail with its Message-ID
  ['images odd draft', `__key('ArrowDown')`, '.msg.draftrow.focus', 300],
  ['images odd i', `__key('i')`, undefined, 300],
  [
    'images odd twin',
    `if (document.querySelector('[data-m="4"] .imgbar')) throw new Error('I on a draft showed no mail'); if (!document.querySelector('[data-m="0"] .imgbar')) throw new Error('showing a mail showed another with its Message-ID')`,
  ],
  [
    'images odd always',
    `for (const i of [1, 2]) { const o = document.querySelector('[data-m="' + i + '"]'); if (!o.querySelector('.imgbar') || o.querySelector('[data-imgfrom]')) throw new Error('always offered for an odd From: ' + i); } const h = document.querySelector('[data-m="3"]'); if (!h?.matches('.open')) throw new Error('http mail not open'); if (h.querySelector('.imgbar')) throw new Error('a bar for http images, which never load'); __click('[data-m="0"] [data-imgfrom="weeklybyte.example"]')`,
    undefined,
    300,
  ],
  [
    'images odd kept off',
    `if (document.querySelector('[data-m="0"] .imgbar')) throw new Error('always did not show the mail'); if (!document.querySelector('[data-m="1"] .imgbar')) throw new Error('a@evil@weeklybyte.example counted as weeklybyte.example'); if (!document.querySelector('[data-m="2"] .imgbar')) throw new Error('an odd From counted as weeklybyte.example'); __key(',', { ctrlKey: true })`,
    '[data-rmimages="weeklybyte.example"]',
    300,
  ],
  [
    'images odd done',
    `__click('[data-rmimages="weeklybyte.example"]'); __demo.thread = __thr; __key('Escape')`,
    undefined,
    300,
  ],
  ['images odd out', `__key('Escape')`, '.row', 300],
  // remote images written any way a mail can (a second srcset candidate, image-set(), an SVG image, a poster, a base
  // address, a > in a quoted value before it, a link's own style, CSS in <!-- -->) get the bar, so Load Images (I) can
  // show them; a mail with links only gets none
  [
    'images kinds',
    `window.__thr = __demo.thread; const kinds = ['<img srcset="data:image/gif;base64,R0 1x, https://weeklybyte.example/p.gif 2x">', '<div style="background:image-set(\\'https://weeklybyte.example/p.gif\\' 1x)">x</div>', '<svg><image href="https://weeklybyte.example/p.gif"/></svg>', '<video poster="https://weeklybyte.example/p.gif"></video>', '<base href="https://weeklybyte.example/"><img src="p.gif">', '<p>hi</p><img alt="a > b" src="https://weeklybyte.example/p.gif">', '<img title="->" src="https://weeklybyte.example/p.gif">', '<a href="https://weeklybyte.example/" style="background:url(https://weeklybyte.example/bg.png)">go</a>', '<style><!-- td > p {color:red} .h{background:url(https://weeklybyte.example/bg.png)} --></style><p>x</p>', '<p>see <a href="https://weeklybyte.example/">https://weeklybyte.example/</a> or go to https://weeklybyte.example/x now.</p>']; __demo.thread = async (t) => { const l = await __thr(t), m = l.find((x) => x.html?.includes('weeklybyte')); return m ? kinds.map((html, i) => ({ ...m, id: m.id + '.k' + i, messageId: '<k' + i + '@x>', date: m.date + i, html })) : l; }; [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('keyboard tricks')).click()`,
    '[data-m="9"]',
    600,
  ],
  ['images kinds all', `__key('O')`, '.msg.open[data-m="9"]', 300],
  [
    'images kinds bar',
    `const no = [0, 1, 2, 3, 4, 5, 6, 7, 8].filter((i) => !document.querySelector('[data-m="' + i + '"] .imgbar')), links = !!document.querySelector('[data-m="9"] .imgbar'); __demo.thread = __thr; __key('Escape'); if (no.length) throw new Error('no bar: ' + no); if (links) throw new Error('a bar for links')`,
    '.row',
    300,
  ],
  // a free-mail domain is millions of senders: "always" names only the sender there, in the bar and in the palette
  [
    'images freemail',
    `window.__thr = __demo.thread; __demo.thread = async (t) => { const l = await __thr(t), m = l.find((x) => x.html?.includes('weeklybyte')); return m ? [{ ...m, from: { name: 'Ann', address: 'ann@gmail.com' } }] : l; }; [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('keyboard tricks')).click()`,
    '[data-imgfrom="ann@gmail.com"]',
    600,
  ],
  [
    'images freemail bar',
    `if (document.querySelector('[data-imgfrom="gmail.com"]')) throw new Error('always from gmail.com offered'); __key('k', { ctrlKey: true })`,
    '.cmd input',
    200,
  ],
  ['images freemail palette', `__type('.cmd input', 'always load images')`, '.cmd li', 200],
  [
    'images freemail sender',
    `const t = [...document.querySelectorAll('.cmd li')].map((l) => l.textContent); if (!t.some((x) => x.includes('from Sender')) || t.some((x) => x.includes('from Domain'))) throw new Error('palette: ' + t); __key('Escape')`,
    undefined,
    200,
  ],
  ['images freemail out', `__demo.thread = __thr; __key('Escape')`, '.row', 300],
  // Microsoft's and Yahoo's other free-mail domains too
  [
    'images freemail more',
    `window.__thr = __demo.thread; const ds = ['msn.com', 'windowslive.com', 'ymail.com', 'rocketmail.com']; __demo.thread = async (t) => { const l = await __thr(t), m = l.find((x) => x.html?.includes('weeklybyte')); return m ? ds.map((d, i) => ({ ...m, id: m.id + '.f' + i, messageId: '<f' + i + '@x>', date: m.date + i, from: { name: 'Ann', address: 'ann@' + d } })) : l; }; [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('keyboard tricks')).click()`,
    '[data-m="3"]',
    600,
  ],
  ['images freemail more all', `__key('O')`, '.msg.open[data-m="0"] .imgbar', 300],
  [
    'images freemail more bar',
    `const ds = ['msn.com', 'windowslive.com', 'ymail.com', 'rocketmail.com'], dom = ds.filter((d) => document.querySelector('[data-imgfrom="' + d + '"]')), who = ds.filter((d) => !document.querySelector('[data-imgfrom="ann@' + d + '"]')); __demo.thread = __thr; __key('Escape'); if (dom.length || who.length) throw new Error('domains offered: ' + dom + '; senders not: ' + who)`,
    '.row',
    300,
  ],
  // a plain-text mail's links: Outlook's text<https://…> and a quoted address link without the > or the quote (a new
  // Message-ID: an open thread redraws only for a mail it didn't have)
  [
    'text links',
    `window.__thr = __demo.thread; __demo.thread = async (t) => { const l = await __thr(t), m = l.find((x) => x.html?.includes('weeklybyte')); return m ? [{ ...m, id: m.id + '.t', messageId: '<t@x>', html: undefined, text: 'Join the meeting<https://zoom.us/j/123?pwd=abc> or see "https://x.example/a". Link:https://x.example/b [https://x.example/c]' }] : l; }; [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('keyboard tricks')).click()`,
    '.msg.open pre a',
    600,
  ],
  [
    'text links href',
    `const h = [...document.querySelectorAll('.msg.open pre a')].map((a) => a.getAttribute('href')).join(' '); __demo.thread = __thr; __key('Escape'); if (h !== 'https://zoom.us/j/123?pwd=abc https://x.example/a https://x.example/b https://x.example/c') throw new Error(h)`,
    '.row',
    300,
  ],
  // an odd From shows each address in it as a pill, and says odd sender: unless all it shows is the header's own address
  [
    'odd from',
    `window.__thr = __demo.thread; __demo.thread = async (t) => { const l = await __thr(t), m = l.find((x) => x.html?.includes('weeklybyte')); return m ? [{ ...m, from: { name: 'Bob', address: 'bob@weeklybyte.example' }, oddFrom: true, froms: ['bob@weeklybyte.example', 'evil@attacker.example'] }, { ...m, id: m.id + '.p', messageId: '<p@x>', date: m.date + 1, from: { name: 'Bob', address: 'bob@x.com' }, oddFrom: true, froms: ['bob@xn--x-.com'] }, { ...m, id: m.id + '.e', messageId: '<e@x>', date: m.date + 2, from: { name: 'Bob <bob@x.com>', address: '' }, oddFrom: true, froms: ['bob@x.com'] }, { ...m, id: m.id + '.s', messageId: '<s@x>', date: m.date + 3, from: { name: 'Bob', address: 'bob@x.com' }, oddFrom: true, froms: ['bob@x.com'] }, { ...m, id: m.id + '.n', messageId: '<n@x>', date: m.date + 4, from: { name: '', address: 'bob0@x.com' }, oddFrom: true, froms: [...Array(12)].map((_, i) => 'bob' + i + '@x.com') }] : l; }; [...document.querySelectorAll('.row')].find((r) => r.textContent.includes('keyboard tricks')).click()`,
    '[data-m="4"]',
    600,
  ],
  ['odd from all', `__key('O')`, '.msg.open[data-m="0"] .froms', 300],
  [
    'odd from pills',
    `const n = document.querySelector('[data-m="4"] .froms'), more = [n?.querySelectorAll('.pill').length, n?.textContent.endsWith('+2 more.')]; const t = [0, 1, 2, 3].map((i) => { const f = document.querySelector('[data-m="' + i + '"] .froms'); return f ? [f.textContent, [...f.querySelectorAll('.pill')].map((x) => x.textContent).join()] : null; }); __demo.thread = __thr; __key('Escape'); if (t[0]?.[1] !== 'bob@weeklybyte.example,evil@attacker.example' || !t[0][0].startsWith('odd sender:') || t[1]?.[1] !== 'bob@xn--x-.com' || !t[1][0].startsWith('odd sender:') || t[2]?.[1] !== 'bob@x.com' || !t[2][0].startsWith('odd sender:') || t[3]?.[1] !== 'bob@x.com' || t[3][0].includes('odd sender') || more.join() !== '10,true') throw new Error(JSON.stringify([t, more]))`,
    '.row',
    300,
  ],
  // a reply shows the mail it answers under the writing box, folded like quoted text in a message
  // the dots under a message say what a click does, and whether the quote shows
  ['dots list', `__key('1'); __key('g'); __key('i')`, '.row', 400],
  [
    'dots thread',
    `[...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Poster layout')).click()`,
    '.msg.open .dots[data-q]',
    600,
  ],
  [
    'dots say',
    `const d = () => document.querySelector('.msg.open .dots[data-q]'), was = d().title + ' ' + d().getAttribute('aria-expanded'); d().click(); const now = [d().title, d().getAttribute('aria-label'), d().getAttribute('aria-expanded')].join(' '); d().click(); if (was !== 'Show Quoted Text false' || now !== 'Hide Quoted Text Hide Quoted Text true') throw new Error(was + ' / ' + now); __key('Escape')`,
    '.row',
    300,
  ],
  ['quote list', `__key('1'); __key('g'); __key('i')`, '.row .cnt', 400],
  ['quote thread', `document.querySelector('.row .cnt').closest('.row').click()`, '.msg.mrow[data-m="0"]', 600],
  ['quote older', `__click('.msg.mrow[data-m="0"]')`, '.msg.open[data-m="0"]', 300],
  ['quote older reply', `__click('.msg.open[data-m="0"] [data-a="reply"]')`, '.composer .dots', 300],
  // a reply's quote starts folded; Tab from the message box opens it and goes in, Shift Tab comes back
  ['quote tab', `document.querySelector('[data-c="text"]').focus(); __key('Tab')`, '[data-c="quote"].cm-content', 200],
  [
    'quote focused',
    `if (document.activeElement?.dataset.c !== 'quote') throw new Error('Tab did not focus the quote'); __key('Tab', { shiftKey: true })`,
    undefined,
    100,
  ],
  ['quote shift tab', `if (document.activeElement?.dataset.c !== 'text') throw new Error('Shift Tab did not go back')`],
  // lists: Tab indents a list line and stays in the box; Ctrl Tab moves fields instead
  [
    'list tab',
    `__type('[data-c="text"]', '- a'); const e = document.querySelector('[data-c="text"]'); __ed(e).view.dispatch({ selection: { anchor: 3 } }); __key('Enter'); __key('Tab')`,
    undefined,
    100,
  ],
  [
    'list tab indented',
    `if (__val('[data-c="text"]') !== '- a\\n    - ' || document.activeElement?.dataset.c !== 'text') throw new Error('Tab on a list: ' + JSON.stringify(__val('[data-c="text"]'))); __key('Tab', { shiftKey: true })`,
    undefined,
    100,
  ],
  [
    'list shift tab',
    `if (__val('[data-c="text"]') !== '- a\\n- ' || document.activeElement?.dataset.c !== 'text') throw new Error('Shift Tab on a list: ' + JSON.stringify(__val('[data-c="text"]'))); __key('Tab', { ctrlKey: true })`,
    undefined,
    200,
  ],
  [
    'ctrl tab to quote',
    `if (document.activeElement?.dataset.c !== 'quote') throw new Error('Ctrl Tab did not focus the quote'); __key('Tab', { ctrlKey: true, shiftKey: true })`,
    undefined,
    100,
  ],
  [
    'ctrl shift tab back',
    `if (document.activeElement?.dataset.c !== 'text') throw new Error('Ctrl Shift Tab did not go back'); __type('[data-c="text"]', '')`,
  ],
  [
    'quote is older',
    `const b = document.querySelector('.msg.open[data-m="0"] .body').textContent.trim().slice(0, 20); if (!b || !__val('[data-c="quote"]').includes(b)) throw new Error('reply quotes the wrong mail')`,
  ],
  [
    'quote looks quoted',
    `if (!document.querySelector('.cquote .cm-q')) throw new Error('reply quote has no quoted line')`,
  ],
  [
    'quote seamless',
    `const q = getComputedStyle(document.querySelector('[data-c="quote"]')), t = getComputedStyle(document.querySelector('[data-c="text"]')); for (const k of ['fontSize', 'fontFamily', 'lineHeight']) if (q[k] !== t[k]) throw new Error('quote ' + k + ' differs'); if (q.borderTopWidth !== '0px' || q.backgroundColor !== 'rgba(0, 0, 0, 0)' || q.boxShadow !== 'none') throw new Error('quote has a box'); const ql = document.querySelector('[data-c="quote"] .cm-line:not(.cm-q)'), ml = document.querySelector('[data-c="text"] .cm-line'); if (!ql || !ml) throw new Error('no line to compare'); if (getComputedStyle(ql).paddingLeft !== getComputedStyle(ml).paddingLeft) throw new Error('quote lines are indented ' + getComputedStyle(ql).paddingLeft + ' vs ' + getComputedStyle(ml).paddingLeft)`,
  ],
  ['quote fold', `__click('.composer .dots')`, undefined, 200],
  ['quote folded', `if (document.querySelector('[data-c="quote"]')) throw new Error('quote not folded')`],
  ['quote discard', `__click('[data-a="discard"]')`, undefined, 300],
  // your own > lines stay in view in the sent copy; only the reply's quote is the folded part
  ['mine reply', `__click('.msg.open[data-m="0"] [data-a="reply"]')`, '[data-c="text"]', 300],
  ['mine write', `__type('[data-c="text"]', 'see below\\n> mine')`],
  ['mine send', `__key('Enter', { ctrlKey: true })`, undefined, 300],
  [
    'mine shown',
    `const b = [...document.querySelectorAll('.msg.open .body')].pop(), s = b?.querySelector('iframe')?.srcdoc ?? ''; const d = new DOMParser().parseFromString(s, 'text/html'), bq = [...d.querySelectorAll('blockquote')].find((x) => x.textContent.includes('mine')), gq = d.querySelector('.gmail_quote'); if (!bq) throw new Error('own quote lost'); if (bq.closest('.gmail_quote, [type=cite]')) throw new Error('own quote under the fold'); if (!gq?.textContent.includes('wrote:')) throw new Error('reply quote not marked for the fold'); return __until(() => window.__lastSent?.text.startsWith('see below'), 5000)`,
  ],
  // AL3: a reply's own part and its quote go under Gmail's clip together, not each on its own
  ['clip reply', `document.activeElement?.blur(); __key('r')`, '[data-c="text"]', 300],
  ['clip quote', `__click('.composer .dots')`, '[data-c="quote"]', 200],
  [
    'clip send',
    `const js = '\`\`\`js\\n' + 'const a = "ä"; // x\\n'.repeat(400) + '\`\`\`'; __type('[data-c="text"]', js); __type('[data-c="quote"]', 'On x wrote:\\n' + js.replace(/^/gm, '> ')); const set = localStorage.getItem('dude:settings'); localStorage.setItem('dude:settings', JSON.stringify({ ...JSON.parse(set), undoSeconds: 0 })); const was = window.__lastSent; __run('send'); localStorage.setItem('dude:settings', set); return __until(() => window.__lastSent !== was, 3000).then(() => { const h = window.__lastSent.html, n = new TextEncoder().encode(h).length; if (n > 60000 || !h.includes('gmail_quote')) throw new Error(n + ' bytes'); })`,
  ],
  // a forward starts with the quote open, in a box you can edit
  ['forward list', `__key('Escape')`, '.row', 300],
  [
    'forward open',
    `[...document.querySelectorAll('.row')].find((r) => r.textContent.includes('Photos from the hike')).click()`,
    '.msg',
    500,
  ],
  ['forward quote', `__key('f')`, '[data-c="quote"]', 300],
  [
    'forward is forward',
    `if (!/Forwarded message/.test(__val('[data-c="quote"]'))) throw new Error('forward shows no quote')`,
  ],
  ['forward edit', `__type('[data-c="quote"]', 'only this part.')`],
  ['forward text', `__type('[data-c="text"]', 'one short line.')`, undefined, 100],
  [
    'forward one piece',
    `const t = document.querySelector('[data-c="text"]').getBoundingClientRect(), q = document.querySelector('[data-c="quote"]').getBoundingClientRect(), d = document.querySelector('.composer .dots').getBoundingClientRect(); if (t.height > 60) throw new Error('message box ' + t.height + 'px for one line'); if (q.top - t.bottom > d.height + 12) throw new Error('gap ' + (q.top - t.bottom) + 'px between message and quote'); if (q.height > 44) throw new Error('short quote box ' + q.height + 'px')`,
  ],
  ['forward fold', `__click('.composer .dots')`, undefined, 100],
  ['forward reopen', `__click('.composer .dots')`, '[data-c="quote"]', 100],
  ['forward edit kept', `if (__val('[data-c="quote"]') !== 'only this part.') throw new Error('fold lost the edit')`],
  [
    'forward file listed',
    `if (!document.querySelector('.cfile')?.textContent.includes('ridge.jpg') || document.querySelectorAll('.cfile').length !== 3) throw new Error('forward carries not all files')`,
  ],
  [
    'forward file loaded',
    `if (/…/.test(document.querySelector('.cfiles').textContent)) throw new Error('file still loading')`,
  ],
  ['forward file remove', `__click('[data-rmfile="0"]')`, undefined, 100],
  [
    'forward file gone',
    `if (document.querySelectorAll('.cfile').length !== 2 || document.querySelector('.cfiles').textContent.includes('ridge.jpg')) throw new Error('✕ did not remove the file')`,
  ],
  ['forward to', `__type('[data-c="to"]', 'a@b.c')`],
  ['forward send', `__key('Enter', { ctrlKey: true })`, undefined, 300],
  // the copy that shows in the thread is the whole mail that went out, quote and all
  [
    'forward shown',
    `const b = [...document.querySelectorAll('.msg.open .body')].pop(), s = b?.querySelector('iframe')?.srcdoc ?? b?.textContent ?? ''; if (!s.includes('one short line.') || !s.includes('only this part.')) throw new Error('thread copy lost the forward'); return __until(() => window.__lastSent?.text.startsWith('one short line.'), 5000)`,
  ],
  ['forward sent list', `__key('Escape'); __key('g'); __key('t')`, '.row', 500],
  [
    'forward sent body',
    `const r = [...document.querySelectorAll('.row')].find((x) => x.textContent.includes('Fwd: Photos')); if (!r) throw new Error('forward not in Sent'); if (!r.textContent.includes('only this part.')) throw new Error('edit not sent: ' + r.textContent.slice(0, 80))`,
  ],
];
