// The accent reads in both themes, whatever colour is picked.
import assert from 'node:assert';
import { accent, contrast, hex, inkOn } from '../../web/color.ts';

const picks = [
  '#a9c8f2',
  '#9bdcc6',
  '#c8f135',
  '#f3b690',
  '#f0aec4',
  '#000000',
  '#ffffff',
  '#808080',
  '#ff0000',
  '#0000ff',
];
for (let r = 0; r < 256; r += 51) {
  for (let g = 0; g < 256; g += 51) {
    for (let b = 0; b < 256; b += 51) {
      picks.push(`#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`);
    }
  }
}
for (const dark of [true, false]) {
  for (const p of picks) {
    const c = accent(p, dark),
      at = `${p} ${dark ? 'carbon' : 'light'}`;
    assert.ok(contrast(c, hex(dark ? '#252526' : '#eeeeed')) >= 4.5, `${at} on a selected row`);
    assert.ok(contrast(c, inkOn(c)) >= 4.5, `${at} under its own text`);
  }
}
// one that reads already is left as picked
assert.deepStrictEqual(accent('#a9c8f2', true), hex('#a9c8f2'));
// made deeper, a pastel keeps its hue: blue stays blue, not grey
const [r, , b] = accent('#a9c8f2', false);
assert.ok(b - r > 80, `blue in light is ${accent('#a9c8f2', false).map(Math.round)}`);
