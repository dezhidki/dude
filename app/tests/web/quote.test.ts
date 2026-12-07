// Run: node tests/web/quote.test.ts
import assert from 'node:assert';

const { quoteTail } = await import('../../web/quote.ts');

assert.strictEqual(quoteTail('On Mon, X wrote:\n> hi'), '\n\nOn Mon, X wrote:\n> hi'); // what is in the box goes out
assert.strictEqual(quoteTail('edited'), '\n\nedited');
assert.strictEqual(quoteTail(''), ''); // emptied
assert.strictEqual(quoteTail('  \n '), '');
assert.strictEqual(quoteTail(undefined), ''); // no quote at all
console.log('quote ok');
