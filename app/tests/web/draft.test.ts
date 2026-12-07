// Run: node tests/web/draft.test.ts
import assert from 'node:assert';

const { draftDelay } = await import('../../web/draft.ts');

assert.strictEqual(draftDelay(0, 0), 2000);
assert.strictEqual(draftDelay(1048576, 0), 2000); // 1 MB is not more than 1 MB
assert.strictEqual(draftDelay(1048577, 1000), 29000); // big: 30 s after the last save
assert.strictEqual(draftDelay(5e6, 40000), 2000); // long ago: the usual wait
assert.strictEqual(draftDelay(5e6, Date.now()), 2000); // never saved
console.log('draft ok');

const { lateFileSave } = await import('../../web/draft.ts');
assert.strictEqual(lateFileSave(false), true); // left, not sent: save with the file
assert.strictEqual(lateFileSave(true), false); // still open: the usual timer
assert.strictEqual(lateFileSave(false, true), false);
assert.strictEqual(lateFileSave(false, false, true), false);
console.log('late ok');
