// Run: node tests/desktop/mailtext.test.ts
import assert from 'node:assert';
import { decodePart, htmlText, ownText, textPart } from '../../desktop/mailtext.ts';
import { toHtml } from '../../web/markdown.ts';

assert.deepStrictEqual(
  textPart({
    type: 'text/plain',
    part: '1',
    encoding: 'quoted-printable',
    parameters: { charset: 'iso-8859-1' },
  } as never),
  { key: '1', encoding: 'quoted-printable', charset: 'iso-8859-1', html: false },
);
const alt = {
  type: 'multipart/mixed',
  childNodes: [
    {
      type: 'multipart/alternative',
      part: '1',
      childNodes: [
        { type: 'text/plain', part: '1.1', encoding: 'base64', parameters: { charset: 'utf-8' } },
        { type: 'text/html', part: '1.2', encoding: 'base64' },
      ],
    },
    { type: 'text/plain', part: '2', disposition: 'attachment' },
  ],
};
assert.strictEqual(textPart(alt as never)?.key, '1.1');
assert.strictEqual(textPart({ type: 'image/png', part: '1' } as never), null);
assert.strictEqual(textPart(undefined), null);
const htmlOnly = {
  type: 'multipart/mixed',
  childNodes: [
    { type: 'text/plain', part: '1', disposition: 'attachment' },
    { type: 'text/html', part: '2' },
  ],
};
assert.deepStrictEqual(textPart(htmlOnly as never), { key: '2', encoding: '7bit', charset: 'utf-8', html: true });

const p = (encoding: string, charset = 'utf-8', html = false) => ({ key: '1', encoding, charset, html });
assert.strictEqual(decodePart(Buffer.from('aGVsbG8gd8O2cmxk'), p('base64')), 'hello wörld');
assert.strictEqual(decodePart(Buffer.from('aGVsbG8gd8O2cmxkIQ='), p('base64')), 'hello wörld'); // cut mid-group
assert.strictEqual(decodePart(Buffer.from('caf=E9 =\r\nau lait'), p('quoted-printable', 'iso-8859-1')), 'café au lait');
assert.strictEqual(
  decodePart(Buffer.from('<style>p{}</style><p>Hi &amp; bye</p>'), p('7bit', 'utf-8', true)).trim(),
  'Hi & bye',
);
assert.strictEqual(decodePart(Buffer.from('a&nbsp;&#65;&lt;b&gt;&quot;'), p('7bit', 'utf-8', true)), 'a A<b>"');
assert.strictEqual(decodePart(Buffer.from('hi'), p('7bit', 'no-such-set')), 'hi');

assert.strictEqual(ownText('Sounds good.\n\nOn Tue, 1 Dec 2026, Maya wrote:\n> old text\n> more'), 'Sounds good.');
assert.strictEqual(ownText('Yes.\n> quoted\nAnd more.'), 'Yes. And more.');
assert.strictEqual(ownText('Ok\r\n\r\nFrom: Maya L\r\nSent: Tuesday\r\nTo: me\r\nSubject: x\r\n\r\nold'), 'Ok');
assert.strictEqual(ownText('Kiitos.\n\nti 1.12.2026 klo 10.00 Maya kirjoitti:\n> vanha'), 'Kiitos.');
assert.strictEqual(ownText('Hi\n-----Original Message-----\nold'), 'Hi');
assert.strictEqual(ownText('From: a\nnothing here\nmore'), 'From: a nothing here more');
assert.strictEqual(ownText('x'.repeat(5000)).length, 4096);
const h = (x: string) => decodePart(Buffer.from(x), p('7bit', 'utf-8', true));
assert.strictEqual(ownText(h('<p>Hello there</p><p>second line</p>Line<br>two')), 'Hello there second line Line two');
assert.strictEqual(ownText(h('<p>Thanks.</p><p>On Tue, Maya wrote:</p><blockquote>old</blockquote>')), 'Thanks.');
assert.strictEqual(ownText(h('<p>Ok</p><blockquote>old</blockquote><p>more</p>')), 'Ok more');
assert.strictEqual(h('a&#99999999;b&#55357;c'), 'a�b�c'); // no throw: � as a browser shows it
assert.strictEqual(htmlText('<blockquote>old</blockquote><p>new</p>').trim(), '> old\nnew');
assert.strictEqual(
  htmlText(
    '<div class=WordSection1><p class=MsoNormal>Hi,<o:p></o:p></p><p class=MsoNormal><o:p>&nbsp;</o:p></p><p class=MsoNormal>sorry about that.</p><div style="border-top:solid #E1E1E1 1.0pt"><p class=MsoNormal><b>From:</b> A &lt;a@x.fi&gt;<br><b>Sent:</b> 07 December 2026 11:07<br><b>To:</b> B &lt;b@x.fi&gt;</p></div></div>',
  ).trim(),
  'Hi,\n\nsorry about that.\nFrom: A <a@x.fi>\nSent: 07 December 2026 11:07\nTo: B <b@x.fi>',
);
assert.strictEqual(
  htmlText(
    '<div dir=ltr>Thanks<div><br></div><div class=gmail_quote><div class=gmail_attr>On Mon, A wrote:</div><blockquote class=gmail_quote>Hi<br>there<blockquote>older</blockquote></blockquote></div></div>',
  ).trim(),
  'Thanks\n\nOn Mon, A wrote:\n> Hi\n> there\n> > older',
);
// touching blocks give one newline; an empty block gives one blank line
const T = (x: string) => htmlText(x);
assert.strictEqual(T('<div>a</div><div>b</div>'), 'a\nb');
assert.strictEqual(
  T('<p class=MsoNormal>a</p>\n<p class=MsoNormal><o:p>&nbsp;</o:p></p>\n<p class=MsoNormal>b</p>'),
  'a\n\nb',
);
assert.strictEqual(
  T('<div>a</div><div><br></div><div>b</div><div><br></div><div><br></div><div>c</div>'),
  'a\n\nb\n\nc',
);
// a quoted mail keeps its paragraph break as a bare > line
assert.strictEqual(T('<blockquote>Hi<br><br>Second</blockquote>'), '> Hi\n>\n> Second');
assert.strictEqual(
  T('x<blockquote>a<blockquote>b<br><br>c</blockquote></blockquote>y'),
  'x\n> a\n> > b\n> >\n> > c\ny',
);
// links keep their address unless the text is the address; lists keep bullets
assert.strictEqual(
  T('<p>See <a href="https://x.fi/a?b=1&amp;c=2">the page</a> now</p>'),
  'See the page <https://x.fi/a?b=1&c=2> now',
);
assert.strictEqual(
  T('<a href="https://x.fi/">https://x.fi</a> <a href="#top">up</a> <a href="mailto:a@x.fi">a@x.fi</a>'),
  'https://x.fi up a@x.fi',
);
assert.strictEqual(T('<ul><li>one</li><li>two</li></ul><ol><li>x</li><li>y</li></ol>'), '- one\n- two\n1. x\n2. y');
for (const bad of [
  `</title>${'<title '.repeat(100000)}`,
  `</head>${'<head '.repeat(100000)}`,
  '<title '.repeat(100000),
  '<'.repeat(200000),
  '<p '.repeat(100000),
  '<blockquote>'.repeat(100000),
  '<blockquote>a</blockquote>'.repeat(100000),
  '</blockquote>'.repeat(100000),
  `${'<blockquote>'.repeat(2000)}x<br>y`,
  '<a href="x">'.repeat(100000),
  '<li>'.repeat(100000),
  '<a href="http://x">t</a>'.repeat(50000),
  '<div><br></div>'.repeat(100000),
]) {
  const t0 = Date.now();
  htmlText(bad);
  assert.ok(Date.now() - t0 < 1000, 'broken tags are fast'); // a slow regex takes seconds here; 200 flaked under the parallel suite
}
assert.strictEqual(htmlText('<p>a</p>\n\n<table><tr><td>b</td></tr></table><p>c</p>').includes('\n\n\n'), false);
assert.strictEqual(htmlText('<html><head><title>Page</title></head><body>Hi</body></html>').trim(), 'Hi');
assert.strictEqual(htmlText('it&apos;s &#x27;ok&#x27; &#xD800;|&#x110000;'), "it's 'ok' �|�");
// every HTML name, decoded once as a browser does; an unknown name stays as written
assert.strictEqual(
  htmlText('<p>it&rsquo;s &mdash; caf&eacute; &hellip; &#65;&#x42; &amp;lt; &foo;</p>'),
  'it’s — café … AB &lt; &foo;',
);
// in a link's address &copy= is a query part, not ©
assert.strictEqual(
  htmlText('<a href="https://x.com/?a=1&copy=2&amp;b=3">go</a>'),
  'go <https://x.com/?a=1&copy=2&b=3>',
);
assert.strictEqual(htmlText('<head><meta charset=utf-8><p>Hello body').trim(), 'Hello body');
assert.strictEqual(htmlText('<title>İİİ</title>Hi'), 'Hi');
assert.strictEqual(htmlText('<head><title>İstanbul</title></head><body>Hello body</body>'), 'Hello body');
assert.strictEqual(htmlText('<HEAD><TITLE>T</TITLE></HEAD><header>a</header><titlex>b</titlex>'), 'ab');
assert.strictEqual(htmlText('Use <title> tags to set page titles, then <p>ok</p>').includes('ok'), true);
assert.strictEqual(htmlText(`<style>${'x'.repeat(1.2e6)}</style><p>body</p>`).trim(), 'body');
assert.strictEqual(htmlText(`${'a'.repeat(1e6 - 5)}<div class`).endsWith('class'), false);
const mso = htmlText(toHtml('Hi\n- a'));
assert.ok(!/\[if mso\]|endif/.test(mso) && mso.includes('Hi'), mso); // the ghost table's comment is not text
console.log('ok');
