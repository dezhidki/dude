// Run: node tests/web/filetext.test.ts

import assert from 'node:assert';
import { test } from 'node:test';
import zlib from 'node:zlib';
import { fileText } from '../../web/filetext.ts';

const b64 = (s: string | Buffer) => Buffer.from(s).toString('base64');

test('pdf: Tj and TJ strings, a line at T*', async () => {
  const pdf = Buffer.concat([
    Buffer.from('%PDF-1.4\n1 0 obj << /Filter /FlateDecode >>\nstream\n'),
    zlib.deflateSync('BT (Hello) Tj T* [(Wor) -20 (ld)] TJ ET'),
    Buffer.from('\nendstream'),
  ]);
  assert.strictEqual(await fileText('a.pdf', 'application/pdf', b64(pdf)), 'Hello\nWorld');
});

test('pdf: escapes undone', async () => {
  const pdf = Buffer.concat([
    Buffer.from('%PDF-1.4\nstream\r\n'),
    zlib.deflateSync('BT (a \\(b\\) c\\\\d) Tj ET'),
    Buffer.from('\r\nendstream'),
  ]);
  assert.strictEqual(await fileText('a.pdf', 'application/pdf', b64(pdf)), 'a (b) c\\d');
});

test('pdf with no text: null', async () => {
  assert.strictEqual(await fileText('a.pdf', 'application/pdf', btoa('demo file')), null);
});

test('plain kinds as text', async () => {
  assert.strictEqual(await fileText('n.csv', 'text/csv', btoa('a,b')), 'a,b');
  assert.strictEqual(await fileText('n', 'text/plain', b64('ä ö')), 'ä ö');
});

test('html: tags gone, entities decoded', async () => {
  assert.strictEqual(await fileText('p.html', 'text/html', btoa('<p>A &amp; B</p>\n')), 'A & B');
});

test('other kinds: null', async () => {
  assert.strictEqual(await fileText('x.zip', 'application/zip', btoa('PK')), null);
});

test('cut at 20 000', async () => {
  assert.strictEqual(await fileText('a.txt', '', btoa('a'.repeat(30000))), `${'a'.repeat(20000)}\n[cut]`);
});

// crafted files: each scan is linear, so each comes back fast (the old regexes took seconds to hours on these)
const pdf = (body: string | Buffer, dict = '') =>
  Buffer.concat([
    Buffer.from(`%PDF-1.4\n1 0 obj << ${dict} /Filter /FlateDecode >>\nstream\n`),
    zlib.deflateSync(body),
    Buffer.from('\nendstream\nendobj\n'),
  ]);
const fast = async (name: string, file: Buffer) => {
  const t = performance.now(),
    out = await fileText(name, '', b64(file)),
    ms = performance.now() - t;
  assert.ok(ms < 1000, `${name}: ${Math.round(ms)} ms`);
  return out;
};

test('crafted pdf and html: each back within 1 s', async () => {
  await fast('a.pdf', pdf(`[${'(a)'.repeat(40)}`)); // C1: TJ backtracking
  await fast('a.pdf', Buffer.from('stream\nx'.repeat(200000))); // R1: stream never ended
  await fast('a.pdf', pdf('('.repeat(100000))); // R1: string never closed
  await fast('a.pdf', pdf('['.repeat(100000)));
  await fast('a.html', Buffer.from('<script'.repeat(100000))); // R1: script never closed
  await fast('a.html', Buffer.from('<'.repeat(1000000)));
});

test('pdf deflate bomb: inflated bytes capped', async () => {
  const zeros = Buffer.alloc(256 << 20), // C2: 256 MB of them, made before the count: on Windows they are in it
    bomb = pdf(zeros),
    rss = process.memoryUsage().rss;
  assert.strictEqual(await fast('a.pdf', bomb), null);
  assert.ok(
    process.memoryUsage().rss - rss < 200e6,
    `rss grew ${Math.round((process.memoryUsage().rss - rss) / 1e6)} MB`,
  );
  assert.strictEqual(zeros.length, 256 << 20); // held till here, so freeing them hides no growth
});

test('pdf: a font stream is not read as text', async () => {
  const font = pdf('BT (\x01\x02junk\x03) Tj ET', '/Length1 9000'), // R2: a font's bytes that look like Tj
    page = pdf('BT (Hello) Tj ET');
  assert.strictEqual(await fileText('a.pdf', '', b64(font)), null);
  assert.strictEqual(await fileText('a.pdf', '', b64(Buffer.concat([font, page]))), 'Hello');
});

test('pdf: nested parentheses and octal escapes', async () => {
  assert.strictEqual(await fileText('a.pdf', '', b64(pdf('BT (a (b) \\101) Tj ET'))), 'a (b) A');
});

test('mostly control characters: null', async () => {
  assert.strictEqual(await fileText('a.txt', '', b64('\x01\x02\x03\x04ab')), null);
});

test('html: numeric entities decoded', async () => {
  assert.strictEqual(
    await fileText('p.html', '', b64('it&#8217;s &#x2019; &#39; &#99999999;')),
    "it’s ’ ' &#99999999;",
  );
});

test('html: script and style dropped', async () => {
  assert.strictEqual(await fileText('p.html', '', b64('a<script>x</script >b<STYLE>y</style>c')), 'abc');
  // İ lower-cases to two characters: no script text leaks for it
  assert.strictEqual(await fileText('p.html', '', b64('İİİİİİ<script>secret</script>ok<style>s</style>')), 'İİİİİİok');
});
