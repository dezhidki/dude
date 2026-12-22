// Run: node tests/desktop/files.test.ts
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { download, fileName, filesIn, openRefused, runsCode } from '../../desktop/files.ts';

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
  // B7: a macOS link, old Excel and Word macro and query files, AutoHotkey, Java Web Start, script components,
  // Windows update, provisioning, troubleshooter, sandbox and Office add-in files, PowerShell console and format
  // files, a macOS profile, a cabinet, a Linux installer, a Remmina connection
  ...'webloc xla xlt xlm dot slk iqy ahk jnlp wsc sct msu ppkg diagcab wsb vsto psc1 mobileconfig ps1xml cab run remmina'
    .split(' ')
    .map((e) => `x.${e}`),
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

// a download: opened again (same size) it reuses its copy; saved, or other bytes, it gets the next free number
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dude-files-'));
const pdf = Buffer.from('pdf');
const got = (name: string, content: Buffer, mode: string) => path.basename(download(dir, name, content, mode));
assert.strictEqual(got('a.pdf', pdf, 'open'), 'a.pdf');
assert.strictEqual(got('a.pdf', pdf, 'open'), 'a.pdf');
assert.strictEqual(got('a.pdf', pdf, 'save'), 'a (1).pdf');
assert.strictEqual(got('a.pdf', Buffer.from('other'), 'open'), 'a (2).pdf');
assert.strictEqual(got('CON.txt', pdf, 'view'), '_CON.txt');
assert.throws(() => download(dir, 'run.exe', pdf, 'open'), /RUNS_CODE/);
assert.strictEqual(got('run.exe', pdf, 'save'), 'run.exe');
assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['_CON.txt', 'a (1).pdf', 'a (2).pdf', 'a.pdf', 'run.exe']);
if (process.platform !== 'win32') {
  assert.strictEqual(fs.statSync(path.join(dir, 'a.pdf')).mode & 0o777, 0o600); // Windows has no such modes
}
fs.rmSync(dir, { recursive: true });

// a mail attached to the mail is one file, the way the mail opens it (mailparser names it `attachment`), not the files inside it
const fw = {
  childNodes: [
    { type: 'text/plain' },
    {
      type: 'message/rfc822',
      size: 300,
      disposition: 'attachment',
      envelope: { subject: 'inner' },
      childNodes: [
        {
          type: 'multipart/mixed',
          childNodes: [
            { type: 'text/plain' },
            {
              type: 'application/pdf',
              disposition: 'attachment',
              dispositionParameters: { filename: 'inner.pdf' },
            },
          ],
        },
      ],
    },
  ],
} as Part;
assert.deepStrictEqual(
  filesIn(fw, 5).map((a) => [a.name, a.type, a.size]),
  [['attachment', 'message/rfc822', 300]],
);
// as mailparser reads them: an attached mail with no disposition is one file too; one shown inline gives its files
const fwAs = (disposition?: string) =>
  ({ childNodes: [{ type: 'text/plain' }, { ...fw.childNodes?.[1], disposition }] }) as Part;
assert.deepStrictEqual(
  filesIn(fwAs(undefined), 5).map((a) => a.name),
  ['attachment'],
);
assert.deepStrictEqual(
  filesIn(fwAs('inline'), 5).map((a) => a.name),
  ['inner.pdf'],
);
console.log('files ok');
