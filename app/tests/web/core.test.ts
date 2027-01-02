// core.ts's list dates, loaded with just enough of a page (core imports no screen).
import assert from 'node:assert';
import { fakeModules } from '../desktop/fake-modules.ts';

Object.assign(globalThis, {
  window: globalThis,
  document: {
    getElementById: () => null,
    documentElement: { classList: { toggle: () => {}, contains: () => true }, style: { setProperty: () => {} } },
  },
  localStorage: { getItem: () => null },
});
Object.defineProperty(globalThis, 'navigator', { value: { platform: 'Linux x86_64' }, configurable: true }); // on a Mac too
fakeModules({
  '../demo.ts': 'export const DemoBackend = {};',
});
const { chord, firstOf, groupOf, listDate, MOD } = await import('../../web/app/core.ts');
const { addrList, isAddr, splitList, toPeople } = await import('../../web/reply.ts');

// a sender's first name, as the board, the palette and {first_name} show it
for (const [name, address, first] of [
  ['Maya Lindqvist', 'maya@x.edu', 'Maya'],
  ['"Lindqvist, Maya"', 'maya@x.edu', 'Maya'],
  ['Virtanen, Matti, TkT', 'matti@x.fi', 'Matti'],
  ['Smith, Jr., John', 'js@x.com', 'Jr.'],
  ['', 'jun.park@x.com', 'Jun'],
]) {
  assert.strictEqual(firstOf({ name, address }), first, name);
}

const y = new Date().getFullYear();
assert.strictEqual(listDate(new Date(y - 1, 10, 5, 12).getTime()), `5 Nov ${y - 1}`);

// a list group's day is day first, as the rows' dates are, with no ordinal: 13 December, not December 13th
const two = new Date();
two.setDate(two.getDate() - 2);
assert.strictEqual(groupOf(two.getTime()), `${two.getDate()} ${two.toLocaleDateString('en-US', { month: 'long' })}`);

// Every row in the list asks for its date on each change (each j/k): a month name must not cost a new
// formatter per call (about 35 µs; 150 rows were 17 ms per key).
const t0 = Date.now() - 40 * 864e5;
let best = Infinity;
for (let round = 0; round < 3; round++) {
  const start = performance.now();
  for (let i = 0; i < 5000; i++) {
    listDate(t0 - (i % 300) * 864e5);
  }
  best = Math.min(best, ((performance.now() - start) / 5000) * 1000);
}
assert.ok(best < 10, `a list date takes ${best.toFixed(1)} µs`);
// a chord as the OS writes it: Ctrl+Shift+M, and on a Mac Apple's glyphs, ⌘⇧M (a key after a key keeps its +)
assert.strictEqual(chord([MOD, 'Shift', 'M']), 'Ctrl+Shift+M');
Object.defineProperty(globalThis, 'navigator', { value: { platform: 'MacIntel' }, configurable: true });
const mac: typeof import('../../web/app/core.ts') = await import(
  new URL('../../web/app/core.ts?mac', import.meta.url).href
);
assert.strictEqual(mac.chord([mac.MOD, 'Shift', 'M']), '⌘⇧M');
assert.strictEqual(mac.chord(['Ctrl', 'Shift', 'Tab']), '⌃⇧Tab');
assert.strictEqual(mac.chord(['G', 'D']), 'G+D');

// a name a To box holds comes back as it was: quoted when it must be, its " and \ escaped, never dropped
const hard = ['Doe, Jane', 'O"Neil', 'a\\b', 'x@y via List', '田中, 太郎', '\u202eevil', ' Lead', 'Bo Ek'].map(
  (name, i) => ({
    name,
    address: `p${i}@x.fi`,
  }),
);
for (const p of hard) {
  assert.deepStrictEqual(toPeople(addrList([p])), [p], addrList([p]));
}
assert.deepStrictEqual(toPeople(addrList(hard)), hard);
assert.strictEqual(addrList([hard[1]]), '"O\\"Neil" <p1@x.fi>');
assert.strictEqual(addrList([hard[7]]), 'Bo Ek <p7@x.fi>'); // a plain name stays bare
// a line break in a name (an encoded word can decode to one) is a space: the box is one line, the name one entry
assert.strictEqual(
  addrList([{ name: 'Evil\r\nBcc: spy@e.fi', address: 'evil@x.fi' }]),
  '"Evil Bcc: spy@e.fi" <evil@x.fi>',
);
assert.deepStrictEqual(toPeople('"a<b" <x@y.fi>'), [{ name: 'a<b', address: 'x@y.fi' }]); // the address is the last <…>
// a quote still being typed holds its commas: one entry till it closes
assert.deepStrictEqual(splitList('"Doe, Ja'), ['"Doe, Ja']);
assert.deepStrictEqual(splitList('a@x.fi, "Doe, Ja'), ['a@x.fi', '"Doe, Ja']);
assert.deepStrictEqual(splitList('O"Neil <o@x.fi>, b@y.fi'), ['O"Neil <o@x.fi>', 'b@y.fi']); // a " inside a name: a character
// a quote left open holds no address after an <address>: the entries after it are their own
assert.deepStrictEqual(splitList('b@y.fi, "Pat <p@x.fi>, c@z.fi'), ['b@y.fi', '"Pat <p@x.fi>', 'c@z.fi']);
// a paste of many < that never close is read in one pass, not once from each (100,000 took 3 s)
const lt = performance.now();
assert.strictEqual(splitList('<'.repeat(100000)).length, 1);
assert.ok(performance.now() - lt < 500, `${performance.now() - lt} ms`);
// a line break parts two entries, as a comma does (the row shows it as one)
assert.deepStrictEqual(splitList('a@x.fi\nb@y.fi\r\nc@z.fi'), ['a@x.fi', 'b@y.fi', 'c@z.fi']);
// what can go out: an address, after no name, a plain one or a wholly quoted one, a (comment) after it or not
for (const x of [
  'a@x.fi',
  '<a@x.fi>',
  'Jo Ek <a@x.fi>',
  '"Doe, Jane" <j@x.fi>',
  'Jane "JJ" Doe <j@x.fi>', // quoted words in a plain name: nodemailer sends it to j@x.fi
  '"a<b" <x@y.fi>',
  'Pat <p@x.fi> (work)',
  'a@x.fi (Al)',
  'list: a@x.fi', // a group's first, as typed (list: a@x.fi, b@y.fi;)
  '"j d"@x.fi',
]) {
  assert.ok(isAddr(x), x);
}
for (const x of [
  'Doe',
  'nope',
  '"Pat <p@x.fi>',
  'O"Neil <o@x.fi>',
  'undisclosed-recipients <>',
  'a@x.fi\u2028Bcc: s@e.fi',
  'Al <a@x.fi> <b@y.fi>', // a < or > in a plain name: the pill would say b@y.fi, nodemailer sends to a@x.fi
  'Jane <j@x.fi> and Bob <b@y.fi>',
]) {
  assert.ok(!isAddr(x), x);
}
assert.deepStrictEqual(toPeople('Pat <p@x.fi> (work)'), [{ name: 'Pat', address: 'p@x.fi' }]);
// someone with no address (a Bcc'd mail's undisclosed-recipients) isn't put in a box
assert.strictEqual(
  addrList([
    { name: 'undisclosed-recipients', address: '' },
    { name: 'Bob, Jr.', address: 'bob@x.fi' },
  ]),
  '"Bob, Jr." <bob@x.fi>',
);

console.log(`core ok (a list date ${best.toFixed(1)} µs)`);
