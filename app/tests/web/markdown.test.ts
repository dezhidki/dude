// Run: node tests/web/markdown.test.ts
import assert from 'node:assert';
import { tint, toHtml } from '../../web/markdown.ts';

const h = toHtml(
  'Hi **Venla**, see *this* and `x<y`.\n> quoted\n- one\n- two\n```js\nconst a = "s"; // c\n```\n[site](https://example.org) https://a.fi/x.',
);

assert.match(h, /<b>Venla<\/b>/);
assert.match(h, /<i>this<\/i>/);
assert.match(h, /<code[^>]*>x&lt;y<\/code>/);
assert.match(h, /<blockquote[^>]*><div>quoted<\/div><\/blockquote>/);
assert.doesNotMatch(h, /type="cite"/); // your own > lines stay plain: the thread view folds only the reply's quote
assert.match(h, /<ul[^>]*><li>one<\/li><li>two<\/li><\/ul>/);
assert.match(h, /<pre[^>]*><code><span style="color:#c678dd">const<\/span>/);
assert.match(h, /<span style="color:#98c379">&quot;s&quot;<\/span>/);
assert.match(h, /<a href="https:\/\/example.org">site<\/a>/);
assert.match(h, /<a href="https:\/\/a.fi\/x">https:\/\/a.fi\/x<\/a>\./);
assert.doesNotMatch(toHtml('<script>alert(1)</script>'), /<script/);
assert.doesNotMatch(toHtml('2 * 3 * 4'), /<i>/);
assert.ok(tint('a **b** c').replace(/<[^>]+>/g, '') === 'a **b** c\n', 'tint keeps the text');
// known language: Lezer colours, One Dark on #282c34
const js = toHtml('```js\nconst a = "s"; // c\nf(1)\n```');
assert.match(js, /background:#282c34/);
assert.match(js, /<span style="color:#c678dd">const<\/span>/);
assert.match(js, /<span style="color:#98c379">&quot;s&quot;<\/span>/);
assert.match(js, /<span style="color:#7f848e">\/\/ c<\/span>/);
assert.match(js, /<span style="color:#d19a66">1<\/span>/);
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
assert.match(toHtml('```nope\nif x\n```'), /<span style="color:#c678dd">if<\/span>/);
assert.match(toHtml('```\nif x\n```'), /<span style="color:#c678dd">if<\/span>/);
// only the Lezer parse can colour these: a tag name and a type name
assert.match(toHtml('```html\n<div>x</div>\n```'), /<span style="color:#e06c75">div<\/span>/);
assert.match(toHtml('```ts\nlet a: Foo\n```'), /<span style="color:#e5c07b">Foo<\/span>/);
console.log('markdown ok');
