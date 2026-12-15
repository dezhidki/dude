// core.ts's list dates, loaded with just enough of a page.
import assert from 'node:assert';
import { fakeModules } from '../desktop/fake-modules.ts';

Object.assign(globalThis, {
  window: globalThis,
  document: { getElementById: () => null, documentElement: { classList: { toggle: () => {} } } },
  localStorage: { getItem: () => null },
});
fakeModules({
  './render.tsx': 'export const render = () => {}, renderLayer = () => {};',
  '../demo.ts': 'export const DemoBackend = {};',
});
const { listDate } = await import('../../web/app/core.ts');

const y = new Date().getFullYear();
assert.strictEqual(listDate(new Date(y - 1, 10, 5, 12).getTime()), `5 Nov ${y - 1}`);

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
console.log(`core ok (a list date ${best.toFixed(1)} µs)`);
