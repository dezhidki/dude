// core.ts's list dates, loaded with just enough of a page (core imports no screen).
import assert from 'node:assert';
import { fakeModules } from '../desktop/fake-modules.ts';

Object.assign(globalThis, {
  window: globalThis,
  document: { getElementById: () => null, documentElement: { classList: { toggle: () => {} } } },
  localStorage: { getItem: () => null },
});
fakeModules({
  '../demo.ts': 'export const DemoBackend = {};',
  '../markdown.ts': 'export const esc = String; export const links = String;', // its languages want a page
});
const { chord, firstOf, listDate, MOD } = await import('../../web/app/core.ts');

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

console.log(`core ok (a list date ${best.toFixed(1)} µs)`);
