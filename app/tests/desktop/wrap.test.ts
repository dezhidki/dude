// Run: node tests/desktop/wrap.test.ts
import assert from 'node:assert';
import { wrap } from '../../desktop/wrap.ts';

const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
const long = words(40); // well over 78
const lines = (s: string) => s.split('\n');
const fits = (s: string) => lines(s).every((l) => l.length <= 78);

assert.strictEqual(wrap('short line\n\nsecond'), 'short line\n\nsecond');
assert.strictEqual(wrap('x'.repeat(78)), 'x'.repeat(78)); // exactly 78 stays
assert.ok(fits(wrap(long)) && wrap(long).replace(/\n/g, ' ') === long); // only breaks change
assert.ok(lines(wrap(`> ${long}`)).every((l) => l.startsWith('> ')));
assert.ok(lines(wrap(`> > ${long}`)).every((l) => l.startsWith('> > ')));
assert.ok(
  lines(wrap(`- ${long}`))
    .slice(1)
    .every((l) => /^ {2}\S/.test(l)),
);
assert.ok(
  lines(wrap(`12. ${long}`))
    .slice(1)
    .every((l) => /^ {4}\S/.test(l)),
);
assert.ok(
  lines(wrap(`    - ${long}`))
    .slice(1)
    .every((l) => /^ {6}\S/.test(l)),
);
assert.ok(
  lines(wrap(`- [ ] ${long}`))
    .slice(1)
    .every((l) => /^ {6}\S/.test(l)),
);
assert.ok(
  lines(wrap(`> - [ ] ${long}`))
    .slice(1)
    .every((l) => /^> {7}\S/.test(l)),
);
const code = `\`\`\`\n${'y'.repeat(120)}\n\`\`\``;
assert.strictEqual(wrap(code), code); // fenced code untouched
const url = `https://example.org/${'a'.repeat(100)}`;
assert.ok(lines(wrap(`see ${url} ok`)).includes(url)); // a long word is never broken
assert.strictEqual(wrap('-- \nMe'), '-- \nMe'); // the signature mark keeps its space
console.log('wrap ok');
