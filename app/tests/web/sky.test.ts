// The inbox's lake: its words read at every hour of every day, and its day is as long as the real one.
import assert from 'node:assert';
import { januaryHour, reads, skyAt } from '../../web/sky.ts';

for (let day = 1; day <= 366; day += 5) {
  for (let h = 0; h < 24; h += 0.25) {
    const r = reads(skyAt(h, day));
    assert.ok(r >= 4.5, `day ${day}, ${h}: ${r.toFixed(2)}`);
  }
}
const up = (h: number, day: number) => skyAt(h, day).sun > 0 && skyAt(h, day).sun < 1;
assert.ok(up(12, 5) && !up(8, 5) && !up(17, 5)); // January: a short day
assert.ok(up(5, 172) && up(21, 172) && !up(0.5, 172)); // midsummer: light at 5 and at 21, dark at night
// an hour later is never earlier in the picture
for (const day of [5, 80, 172, 266]) {
  for (let h = 0.25; h < 24; h += 0.25) {
    assert.ok(januaryHour(h, day) > januaryHour(h - 0.25, day), `day ${day}, ${h}`);
  }
}
