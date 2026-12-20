// Run: node tests/web/markdown.test.ts
import assert from 'node:assert';
import { esc, links, mailHtml } from '../../web/links.ts';
import { toHtml } from '../../web/markdown.ts';

// one escaper for sent HTML and the window (core.ts takes it from here), with these bytes
assert.strictEqual(esc(`<a href="x">it's & co</a>`), '&lt;a href=&quot;x&quot;&gt;it&#39;s &amp; co&lt;/a&gt;');
assert.strictEqual(esc(null), '');
assert.match(toHtml(`it's "q" & <b>`), /<div>it&#39;s &quot;q&quot; &amp; &lt;b&gt;<\/div>/);
assert.match(toHtml("`it's`"), /<code[^>]*>it&#39;s<\/code>/);
// an address ends before a ' " & or > typed right after it, never inside its escape (a stray ; after the link)
for (const [c, e] of [
  ["'", '&#39;'],
  ['"', '&quot;'],
  ['&', '&amp;'],
  ['>', '&gt;'],
]) {
  assert.ok(toHtml(`see https://x.com/a${c} now`).includes(`<a href="https://x.com/a">https://x.com/a</a>${e} now`), c);
}
assert.ok(toHtml('see https://x.com/?a=1&b=2 now').includes('<a href="https://x.com/?a=1&amp;b=2">'));
// the window links plain-text mail and an event's notes by the same rules: Outlook's text writes a link as
// text<https://…>, and an address in quotes is not its quote
for (const [text, out] of [
  ['Join here<https://zoom.us/j/123?pwd=abc>', 'Join here[https://zoom.us/j/123?pwd=abc]'],
  ['say "https://x.com/a" ok', 'say &quot;[https://x.com/a]&quot; ok'],
  ["it's 'https://x.com/a'", 'it&#39;s &#39;[https://x.com/a]&#39;'],
  ['q https://x.com/?a=1&b=2', 'q [https://x.com/?a=1&amp;b=2]'],
]) {
  assert.strictEqual(
    links(esc(text), (u) => `[${u}]`),
    out,
  );
}
// AJ4: an address opened after a quote ends at that quote, so bold round it stays bold
assert.match(
  toHtml('**"https://x.com/a"**'),
  /<b>&quot;<a href="https:\/\/x.com\/a">https:\/\/x.com\/a<\/a>&quot;<\/b>/,
);
assert.strictEqual(
  links(esc('"https://x.com/a"b'), (u) => `[${u}]`),
  '&quot;[https://x.com/a]&quot;b',
);
// AJ5: the window also links an address right after any mark (: = [ > …) or CJK text, and a ] after one is not its
// own; sent HTML doesn't, so *https://…* stays emphasis
for (const [text, out] of [
  ['Link:https://x.com/a', 'Link:[https://x.com/a]'],
  ['Lisätietoja:https://x.fi/a', 'Lisätietoja:[https://x.fi/a]'],
  ['url=https://x.com/a', 'url=[https://x.com/a]'],
  ['[https://x.com/a]', '[[https://x.com/a]]'],
  ['>https://x.com/a', '&gt;[https://x.com/a]'],
  ['詳細はhttps://x.com/a', '詳細は[https://x.com/a]'],
  ['say "https://x.com/a"b', 'say &quot;[https://x.com/a]&quot;b'],
]) {
  assert.strictEqual(
    links(esc(text), (u) => `[${u}]`, true),
    out,
  );
}
assert.strictEqual(
  links(esc('Link:https://x.com/a'), (u) => `[${u}]`),
  'Link:https://x.com/a',
);
assert.strictEqual(
  links(esc('Join<https://x.com/j>'), (u) => `<a href="${u}">${u}</a>`, true),
  'Join<a href="https://x.com/j">https://x.com/j</a>', // the link just made is not linked again
);
// AK1: no address inside a link made is read again: its " would end that link's href early, and the rest would be the
// mail's own attributes (style= over the whole window, a tracking background with images off)
for (const mark of ['(', '=', '"', ':']) {
  for (const wide of [true, false]) {
    const out = links(esc(`<https://a/p${mark}https://b/style=x:y>`), (u) => `<a href="${u}">${u}</a>`, wide);
    assert.strictEqual(out.split('<a ').length, 2, out);
  }
}
// AK17: an address never ends on a closing quote or bracket, nor on a *, and keeps a [1] it ends with
for (const [text, out] of [
  ['”https://x.fi/a”', '”[https://x.fi/a]”'],
  ['“https://x.com/a”', '“[https://x.com/a]”'],
  ['«https://x.fr/a»', '«[https://x.fr/a]»'],
  ['「https://x.jp/a」', '「[https://x.jp/a]」'],
  ['‘https://x.uk/a’', '‘[https://x.uk/a]’'],
  ['*https://x.com/a*', '*[https://x.com/a]*'],
  ['see https://x.com/a*', 'see [https://x.com/a]*'],
]) {
  assert.strictEqual(
    links(esc(text), (u) => `[${u}]`, true),
    out,
  );
}
// AM2: a [1] it ends with is its, and so is a pair of [ ] in it, but not a lone ]; nor a quote that closes German,
// Danish or Swiss quoting („…“ ‚…‘ »…« ›…‹). Seen with { }, which no address holds
for (const [text, out] of [
  ['see https://x.com/a[1] and https://x.com/wiki/A_[b].', 'see {https://x.com/a[1]} and {https://x.com/wiki/A_[b]}.'],
  ['https://x.com/a[1].', '{https://x.com/a[1]}.'],
  ['https://x.com/?ids[]=1&ids[]=2', '{https://x.com/?ids[]=1&amp;ids[]=2}'],
  ['https://x.com/?f[name]=a', '{https://x.com/?f[name]=a}'],
  ['[https://x.com/a].', '[{https://x.com/a}].'],
  ['https://x.com/a]', '{https://x.com/a}]'],
  ['„https://x.de/a“', '„{https://x.de/a}“'],
  ['‚https://x.de/a‘', '‚{https://x.de/a}‘'],
  ['»https://x.dk/a«', '»{https://x.dk/a}«'],
  ['›https://x.ch/a‹', '›{https://x.ch/a}‹'],
  ['»https://x.fi/a»', '»{https://x.fi/a}»'],
  ['(https://x.com/a_(b))', '({https://x.com/a_(b)})'],
]) {
  assert.strictEqual(
    links(esc(text), (u) => `{${u}}`, true),
    out,
  );
}
// Outlook's text writes a link whose text is its address as https://…<https://…>: two links, neither in the other
assert.strictEqual(
  links(esc('https://x.com/j<https://x.com/j>'), (u) => `<a href="${u}">${u}</a>`, true),
  '<a href="https://x.com/j">https://x.com/j</a><a href="https://x.com/j">https://x.com/j</a>',
);

const h = toHtml(
  'Hi **Venla**, see *this* and `x<y`.\n> quoted\n- one\n- two\n```js\nconst a = "s"; // c\n```\n[site](https://example.org) https://a.fi/x.',
);

assert.match(h, /<b>Venla<\/b>/);
assert.match(h, /<i>this<\/i>/);
assert.match(h, /<code[^>]*>x&lt;y<\/code>/);
assert.match(h, /<blockquote[^>]*><div>quoted<\/div><\/blockquote>/);
assert.doesNotMatch(h, /type="cite"/); // your own > lines stay plain: the thread view folds only the reply's quote
assert.match(h, /<ul[^>]*><li>one<\/li><li>two<\/li><\/ul>/);
assert.match(h, /<pre[^>]*><code><span style="color:#a626a4">const<\/span>/);
assert.match(h, /<span style="color:#38721c">&quot;s&quot;<\/span>/);
assert.match(h, /<a href="https:\/\/example.org">site<\/a>/);
assert.match(h, /<a href="https:\/\/a.fi\/x">https:\/\/a.fi\/x<\/a>\./);
assert.doesNotMatch(toHtml('<script>alert(1)</script>'), /<script/);
assert.doesNotMatch(toHtml('2 * 3 * 4'), /<i>/);
// known language: Lezer colours, light on #f2f0eb
const js = toHtml('```js\nconst a = "s"; // c\nf(1)\n```');
assert.match(js, /background:#f2f0eb/);
assert.match(js, /<span style="color:#a626a4">const<\/span>/);
assert.match(js, /<span style="color:#38721c">&quot;s&quot;<\/span>/);
assert.match(js, /<span style="color:#6b6863">\/\/ c<\/span>/);
assert.match(js, /<span style="color:#8a5d00">1<\/span>/);
// escaping inside highlighted code
const html = toHtml('```html\n<script>alert("x&y")</script>\n```');
assert.doesNotMatch(html, /<script/);
assert.match(html, /&lt;/);
assert.match(html, /&amp;y/);
// the text of the code is all there, in order, once tags are stripped
const plain = (s: string) =>
  s
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
assert.ok(plain(html).includes('<script>alert("x&y")</script>'));
// code goes out plain only in an unknown or missing language; long code is coloured too (no FENCE cap: toHtml runs in
// the looks worker, which stops a parse past 1 s)
const uncoloured = (s: string) => !toHtml(s).includes('<span');
assert.ok(uncoloured('```nope\nif x // c\n```'));
assert.ok(uncoloured('```\nreturn "s" 1\n```'));
const css = 'a { color: #fff; }\n'.repeat(120); // 2280 characters
assert.ok(!uncoloured(`\`\`\`css\n${css}\`\`\``));
assert.ok(!uncoloured('```css\na { color: #fff; }\n```'));
// only the Lezer parse can colour these: a tag name and a type name
assert.match(toHtml('```html\n<div>x</div>\n```'), /<span style="color:#b8262d">div<\/span>/);
assert.match(toHtml('```ts\nlet a: Foo\n```'), /<span style="color:#0f6e78">Foo<\/span>/);
console.log('markdown ok');

// sent HTML: a 640px column (not ch: a mail app can size ch from a tiny inherited font, as Outlook did), light code, nested lists, task items
const L = (s: string) => toHtml(s).replace(/ style="[^"]*"/g, ''); // structure only
assert.match(toHtml('a'), /<div style="max-width:640px">[\s\S]*<\/div>/);
assert.strictEqual(toHtml('> q').match(/max-width:640px/g)?.length, 1); // no column inside the quote
assert.match(toHtml('```\nx\n```'), /color:#141413/);
assert.match(toHtml('```zz\nreturn 1\n```'), /color:#141413[^>]*><code>return 1<\/code>/); // plain, light
assert.match(L('- a\n    - b\n    - c\n- d'), /<ul><li>a<ul><li>b<\/li><li>c<\/li><\/ul><\/li><li>d<\/li><\/ul>/);
assert.match(L('- a\n  - b'), /<ul><li>a<ul><li>b<\/li><\/ul><\/li><\/ul>/); // 2-space nesting
assert.match(L('- a\n\t- b'), /<ul><li>a<ul><li>b<\/li><\/ul><\/li><\/ul>/); // a tab counts 4
assert.match(L('1. a\n    - b\n2. c'), /<ol><li>a<ul><li>b<\/li><\/ul><\/li><li>c<\/li><\/ol>/);
assert.match(L('- a\n1. b'), /<ul><li>a<\/li><\/ul><ol><li>b<\/li><\/ol>/);
assert.match(toHtml('3. a\n4. b'), /<ol start="3"/);
assert.doesNotMatch(toHtml('1. a\n2. b'), /start=/);
assert.match(
  toHtml('- [ ] todo\n- [x] done'),
  /<li style="list-style-type:none">☐ todo<\/li><li style="list-style-type:none">☑ done<\/li>/,
);
// an indented fence is code, as the editor shows it: nothing in it is styled or linked
const ind = toHtml('    ```js\n    let a = *b* + 1; // https://x.fi\n    ```');
assert.match(ind, /<pre/);
assert.doesNotMatch(ind, /<a |<i>/);
assert.ok(plain(ind).includes('let a = *b* + 1;') && !plain(ind).includes('    let')); // the fence's indent is not code
assert.match(toHtml('- a\n    ```\n    x\n    ```'), /<pre/); // a fence under a list item
// a URL may hold one level of brackets, in a link or bare
assert.match(
  toHtml('[spec](https://en.wikipedia.org/wiki/Foo_(bar))'),
  /<a href="https:\/\/en.wikipedia.org\/wiki\/Foo_\(bar\)">spec<\/a><\/div>/,
);
assert.match(
  toHtml('see https://en.wikipedia.org/wiki/Foo_(bar) now'),
  /<a href="https:\/\/en.wikipedia.org\/wiki\/Foo_\(bar\)">https:\/\/en.wikipedia.org\/wiki\/Foo_\(bar\)<\/a> now/,
);
assert.match(toHtml('(see https://a.fi/x)'), /<a href="https:\/\/a.fi\/x">https:\/\/a.fi\/x<\/a>\)/); // a closing bracket outside stays out

// no font-relative size in sent HTML: a mail app sizes ch/em/ex/% from its own font
const all = toHtml(
  'a `code` b\n```js\nconst a = 1;\n```\n```zzz\nfoo(1)\n```\n> quote\n- one\n  - two\n1. n\n- [x] done\n# Head\n[l](https://a.fi) https://b.fi\n-- ',
);
assert.ok(all.includes('<blockquote') && all.includes('<ol') && all.includes('<code'));
assert.ok(!/style="[^"]*\d(?:\.\d+)?(?:ch|em|ex|rem|vw|vh|%)[;"]/.test(all), all);

// classic Outlook (Word engine) ignores max-width: a ghost table only it sees
const g = toHtml('Hi\n> q\n- [x] t');
assert.ok(g.startsWith('<!--[if mso]>') && g.endsWith('<![endif]-->'));
assert.ok(g.includes('<table role="presentation" width="640"'));
assert.strictEqual(g.match(/<table/g)?.length, 1); // none in the quote
assert.ok(g.includes('list-style-type:none') && !g.includes('list-style:none'));

// AL3: Gmail clips a mail whose HTML is over about 102 KB as sent. A reply's own part and its quote are measured
// together, in UTF-8 bytes: past 60 KB the biggest code blocks lose their colours first, each still monospace with its
// text whole, and a small one keeps them
{
  const size8 = (x: string) => new TextEncoder().encode(x).length,
    fence = (n: number) => `\`\`\`js\n${'const a = "ä"; // x\n'.repeat(n)}\`\`\``,
    plainOf = (x: string) => x.replace(/<span style="color:[^"]*">|<\/span>/g, ''),
    own = `${fence(400)}\n\n${fence(2)}`,
    quoted = `On x wrote:\n${fence(400).replace(/^/gm, '> ')}`,
    [ownH, quotedH] = [toHtml(own), toHtml(quoted)];
  assert.ok(size8(ownH) < 60_000 && size8(ownH) + size8(quotedH) > 102_000); // each part under, the mail over
  const sent = mailHtml(own, ownH, quoted, quotedH, true);
  assert.ok(size8(sent) <= 60_000, `${size8(sent)} bytes`);
  assert.strictEqual(plainOf(sent), plainOf(`${ownH}<div class="gmail_quote">${quotedH}</div>`)); // only colours came off
  assert.strictEqual(sent.match(/<pre/g)?.length, 3);
  const [mineSent, quoteSent] = sent.split('<div class="gmail_quote">');
  assert.ok(/<code><span style="color/.test(mineSent ?? '') && !quoteSent?.includes('<span')); // the small block's colours stay
  assert.strictEqual(mailHtml('a', '<p>a</p>', '', '', true), '<p>a</p>'); // under it: as it was
}
// AO7: counted as it goes out: colours add Latin letters, so a mostly CJK mail goes quoted-printable, where each byte
// over 0x7e (and each =) takes 3. 10,000 CJK characters and 150 lines of js are 49 KB in UTF-8, but 110 KB as sent
{
  const cjk = '\u6f22\u5b57\u304b\u306a\u3002'.repeat(2000),
    own = `${cjk}\n\n\`\`\`js\n${'let a = 1; // x\n'.repeat(150)}\`\`\``,
    sent = mailHtml(own, toHtml(own), '', '', true);
  assert.ok(!sent.includes('<span style="color'), 'colours kept: clipped as sent');
  assert.ok(sent.includes('<pre'));
}
// AL4: a part the worker gave up on goes as its text, escaped, and the other part keeps its formatting and the quote
// its fold (a draft opened again finds it there)
assert.strictEqual(
  mailHtml('see **b**', '<b>b</b>', 'On x wrote:\n> <i>', null, true),
  '<b>b</b><div class="gmail_quote"><div style="white-space:pre-wrap">On x wrote:\n&gt; &lt;i&gt;</div></div>',
);
assert.strictEqual(mailHtml('a & b', null, '', '', true), '<div style="white-space:pre-wrap">a &amp; b</div>');
assert.strictEqual(mailHtml('a', '<p>a</p>', 'fwd', '<p>fwd</p>', false), '<p>a</p><p>fwd</p>'); // a forward's part

// a quoted HTML mail writes a link's address after its text, <https://…>: it goes out a link
assert.match(
  toHtml('> See the doc <https://x.com/doc?a=1&b=2> today.'),
  /See the doc <a href="https:\/\/x.com\/doc\?a=1&amp;b=2">https:\/\/x.com\/doc\?a=1&amp;b=2<\/a> today\./,
);
assert.match(
  toHtml('> - one here <https://x.com/1>'),
  /<li>one here <a href="https:\/\/x.com\/1">https:\/\/x.com\/1<\/a><\/li>/,
);
assert.match(toHtml('write <mailto:a@b.fi>'), /write <a href="mailto:a@b.fi">mailto:a@b.fi<\/a>/);
assert.doesNotMatch(toHtml('a <b> c &lt;https://x.fi&gt;'), /<a /); // not a link unless the brackets were typed

// _ * ~~ in an address are part of it, not marks
for (const u of [
  'https://x.com/a?id=_abc_&b=1',
  'https://example.com/path/_draft_/file',
  'https://news.example.com/c?u=1&t=*x*&e=2',
  'https://x.com/~~a~~/',
  'https://x.com/r?ref=__b__',
]) {
  const e = u.replace(/&/g, '&amp;');
  assert.ok(toHtml(`see ${u} now`).includes(`<a href="${e}">${e}</a> now`), u);
}
assert.match(
  toHtml('[the _doc_](https://x.com/d/_a_/view)'),
  /<a href="https:\/\/x.com\/d\/_a_\/view">the <i>doc<\/i><\/a>/,
);
// a URL never takes in a kept link or code span (NUL markers), and a NUL in the text marks nothing
for (const s of [
  'see https://a.com[x](https://b.com) now',
  '[see https://b.com](https://a.com)',
  'see https://a.com<https://b.com>',
  'https://x.com`code` x',
  '[a](https://x.com/`c`)',
  '<https://x.com/`c`>',
  'nul \u00000\u0000 then [a](https://evil.example)',
]) {
  assert.ok(!toHtml(s).includes('\u0000'), s);
}
assert.match(
  toHtml('see https://a.com[x](https://b.com) now'),
  /see <a href="https:\/\/a.com">https:\/\/a.com<\/a><a href="https:\/\/b.com">x<\/a> now/,
);
assert.match(toHtml('nul \u00000\u0000 then [a](https://evil.example)'), /nul 0 then <a /);
// nor in a fence, coloured or not
for (const s of ['```\na\u0000b\n```', '```js\nconst a = "\u0000";\n```']) {
  assert.ok(!toHtml(s).includes('\u0000'), JSON.stringify(s));
}
// a link's label is text: an address in it is no link of its own, so no link sits in another
for (const [s, label] of [
  ['[see https://b.com](https://a.com)', 'see https://b.com'],
  ['[see <https://b.com>](https://a.com)', 'see &lt;https://b.com&gt;'],
  ['[mail mailto:x@y.z](https://a.com)', 'mail mailto:x@y.z'],
]) {
  assert.match(toHtml(s), new RegExp(`<div><a href="https://a.com">${label}</a></div>`), s);
}
// a bold or strike after the last close is left as typed
assert.match(toHtml('**a** x **b ~~c~~ ~~d'), /<b>a<\/b> x \*\*b <s>c<\/s> ~~d/);
// Hostile quotes: a draft save renders the quote of the mail you reply to. toHtml's own rules read each of these in
// time that grows with its length, and a tree too deep to build or walk goes out plain: none throws, and each renders
// in under 2 s. Each takes under 50 ms when the machine is idle, so a loaded one still passes; a regex that backtracks
// quadratically over these 200,000 characters takes over 10 s. Code whose Lezer parse takes seconds is stopped by the looks worker (looks.test.ts).
const rep = (u: string, n = 200_000) => u.repeat(Math.ceil(n / u.length)).slice(0, n);
const q = (s: string, d = 1) => s.replace(/^/gm, `${'>'.repeat(d)} `);
const f = (lang: string, body: string) => `\`\`\`${lang}\n${body}\n\`\`\``;
for (const s of [
  `> ${rep('<https://')}`, // no >
  `> ${rep('[')}`, // no ]
  `> ${rep('[a](mailto:')}`, // no )
  `> ${rep('**a ')}`, // no close
  `> ${rep('__a ')}`,
  `> ${rep('~~a ')}`,
  `> \`\`\`${rep(' ')}!`, // not a fence: spaces, then no name
  `> - ${rep(' ')}\u2028`, // not a list item: . doesn't take U+2028
  `> # ${rep(' ')}\u2028`,
  rep('>'), // quotes nested 200,000 deep
  ...['\\"', "\\'", '\\`', '/* '].map((u) => q(f('', rep(u)))), // code: a string or comment that never closes
  q(f('md', rep('>', 1990)), 99),
  q(f('yaml', rep('[', 1000)), 99), // a tree that builds but is too deep to walk under 99 quotes
  // a yaml tree too deep to build: these threw
  ...Object.entries({ '[': [700, 1200, 1500], '{': [1700], '[{': [1400], '? ': [2800], '- ': [3800] }).flatMap(
    ([u, ns]) => ns.map((n) => q(f('yaml', rep(u, n)))),
  ),
]) {
  const t0 = performance.now();
  assert.doesNotThrow(() => toHtml(s), JSON.stringify(s.slice(0, 30)));
  const ms = performance.now() - t0;
  assert.ok(ms < 2000, `${JSON.stringify(s.slice(0, 16))} took ${Math.round(ms)} ms`);
}
