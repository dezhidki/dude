// Run: node tests/web/markdown.test.ts
import assert from 'node:assert';
import { toHtml } from '../../web/markdown.ts';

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
// unknown or missing language: today's generic highlight()
assert.match(toHtml('```nope\nif x\n```'), /<span style="color:#a626a4">if<\/span>/);
assert.match(toHtml('```\nif x\n```'), /<span style="color:#a626a4">if<\/span>/);
// only the Lezer parse can colour these: a tag name and a type name
assert.match(toHtml('```html\n<div>x</div>\n```'), /<span style="color:#b8262d">div<\/span>/);
assert.match(toHtml('```ts\nlet a: Foo\n```'), /<span style="color:#0f6e78">Foo<\/span>/);
console.log('markdown ok');

// sent HTML: 80ch column, light code, nested lists, task items
const L = (s: string) => toHtml(s).replace(/ style="[^"]*"/g, ''); // structure only
assert.match(toHtml('a'), /^<div style="max-width:80ch">[\s\S]*<\/div>$/);
assert.strictEqual(toHtml('> q').match(/max-width:80ch/g)?.length, 1); // no column inside the quote
assert.match(toHtml('```\nx\n```'), /color:#141413/);
assert.match(toHtml('```zz\nreturn 1\n```'), /<span style="color:#a626a4">return<\/span>/); // highlight() fallback, light
assert.match(L('- a\n    - b\n    - c\n- d'), /<ul><li>a<ul><li>b<\/li><li>c<\/li><\/ul><\/li><li>d<\/li><\/ul>/);
assert.match(L('- a\n  - b'), /<ul><li>a<ul><li>b<\/li><\/ul><\/li><\/ul>/); // 2-space nesting
assert.match(L('- a\n\t- b'), /<ul><li>a<ul><li>b<\/li><\/ul><\/li><\/ul>/); // a tab counts 4
assert.match(L('1. a\n    - b\n2. c'), /<ol><li>a<ul><li>b<\/li><\/ul><\/li><li>c<\/li><\/ol>/);
assert.match(L('- a\n1. b'), /<ul><li>a<\/li><\/ul><ol><li>b<\/li><\/ol>/);
assert.match(toHtml('3. a\n4. b'), /<ol start="3"/);
assert.doesNotMatch(toHtml('1. a\n2. b'), /start=/);
assert.match(
  toHtml('- [ ] todo\n- [x] done'),
  /<li style="list-style:none">☐ todo<\/li><li style="list-style:none">☑ done<\/li>/,
);
