// Run: node tests/desktop/files.test.ts
import assert from 'node:assert';
import { fileName, filesIn, openRefused, runsCode } from '../../desktop/files.ts';

type Part = NonNullable<Parameters<typeof filesIn>[0]>;

const bs = {
  childNodes: [
    { type: 'multipart/alternative', childNodes: [{ type: 'text/plain' }, { type: 'text/html' }] },
    { type: 'image/png', disposition: 'inline', id: '<logo>', dispositionParameters: { filename: 'image001.png' } },
    {
      type: 'application/pdf',
      disposition: 'attachment',
      dispositionParameters: { filename: 'Invoice.pdf' },
      size: 1200,
    },
    { type: 'image/jpeg', disposition: 'attachment', dispositionParameters: { filename: 'photo.jpg' } },
    { type: 'text/calendar', parameters: { name: 'invite.ics' } },
  ],
} as Part;

assert.deepStrictEqual(
  filesIn(bs, 7).map((a) => a.name),
  ['Invoice.pdf', 'photo.jpg', 'invite.ics'],
);

assert.strictEqual(filesIn(bs, 7)[0].uid, 7);
assert.deepStrictEqual(filesIn({ type: 'text/plain' } as Part, 1), []);

// a name saved as shown: Windows drops trailing dots and spaces, and a device name is no file
assert.strictEqual(fileName('report.exe. '), 'report.exe');
assert.strictEqual(fileName('NUL.txt'), '_NUL.txt');
assert.strictEqual(fileName('com1'), '_com1');
assert.strictEqual(fileName('console.txt'), 'console.txt');
assert.strictEqual(fileName('a/b:c.pdf'), 'a_b_c.pdf');
assert.strictEqual(fileName('. .'), 'attachment');

// what runs code is save only, judged on the name as saved
assert.ok(runsCode(fileName('invoice.pdf.exe.')));
assert.ok(runsCode('Budget.XLSM'));
assert.ok(!runsCode('invoice.pdf'));
assert.ok(!runsCode('notes.txt'));
for (const n of [
  'x.rdp',
  'x.appinstaller',
  'x.msix',
  'x.application',
  'x.searchConnector-ms',
  'x.themepack',
  'x.xll',
  'x.xlsb',
  'x.ppsm',
  'x.pkg',
  'x.dmg',
  'x.tool',
  'x.py',
  'x.PYW',
  'x.pyz',
  'x.PYZW',
]) {
  assert.ok(runsCode(n), n);
}
// letters that fold to a type's: a dotless i, a long s, full-width letters
for (const n of ['setup.msı', 'x.ſcr', 'x.vbſ', 'x.ｅｘｅ']) {
  assert.ok(runsCode(n), n);
}
// main opens for any mode but 'save', so only 'save' gets past the check
assert.ok(openRefused('open', 'x.exe'));
assert.ok(openRefused('Open', 'x.exe'));
assert.ok(!openRefused('save', 'x.exe'));
assert.ok(!openRefused('open', 'x.pdf'));
console.log('files ok');
