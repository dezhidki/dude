// Run: node tests/desktop/files.test.ts
import assert from 'node:assert';
import { filesIn } from '../../desktop/files.ts';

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
