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
