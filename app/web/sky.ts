// The sky over the inbox's lake at an hour of a day of the year: its colours, and the ink that reads on it.
import { contrast, hex, mix, type Rgb } from './color.ts';

// a January day in the south of Finland, sun up 9:20 to 15:20: hour, sky (top, middle, at the trees), far and near trees
const DAY: [number, string, string, string, string, string][] = [
  [0, '070b18', '0d1528', '1a2740', '141d30', '060910'],
  [7, '0a1022', '14203c', '2b3d5e', '1a2640', '070b14'],
  [8.5, '24365e', '6a6f96', 'e0a08c', '4a5276', '10162a'],
  [9.5, '6f95c0', 'c3bccb', 'ffc890', '7d84a2', '1b2238'],
  [11, '86b2dc', 'bcd6ea', 'f6e6cc', '8ea6bd', '20303f'],
  [13, '84b0da', 'bdd6e8', 'f8e4c4', '8da4ba', '20303e'],
  [14.7, '7196c2', 'd3bfc6', 'ffbd7c', '7f84a2', '1c2338'],
  [15.6, '2f3f72', 'a0688a', 'f58a5e', '57507a', '12142a'],
  [16.6, '141f42', '33406e', '8a6f92', '2e3458', '0a0e1e'],
  [18, '090e1f', '111b34', '233250', '172138', '060912'],
  [24, '070b18', '0d1528', '1a2740', '141d30', '060910'],
];
const NOON = 12.3,
  HALF = 3.1; // that day's, from noon to sunset

/** the hour of that January day that looks as this one does: the sun's hours stretched to the day's own length.
 * ponytail: always the lake's latitude and no summer time, an hour off at most; ask for a place if anyone minds */
export function januaryHour(h: number, yearDay: number): number {
  const tilt = -0.4093 * Math.cos((2 * Math.PI * (yearDay + 10)) / 365),
    half = (Math.acos(Math.max(-1, Math.min(1, -Math.tan(1.0507) * Math.tan(tilt)))) * 12) / Math.PI, // at 60.2° north
    d = h - NOON,
    off = Math.abs(d),
    end = d < 0 ? NOON : 24 - NOON;
  return (
    NOON + Math.sign(d) * (off <= half ? (off / half) * HALF : HALF + ((off - half) / (end - half)) * (end - HALF))
  );
}

export interface Sky {
  top: Rgb;
  mid: Rgb;
  low: Rgb;
  far: Rgb;
  near: Rgb;
  ink: Rgb;
  /** the sun's way from sunrise (0) to sunset (1) */
  sun: number;
}

const WHITE: Rgb = [255, 255, 255],
  INK: Rgb = [11, 15, 22];

/** the worst the words read over the stretch of sky behind them */
export const reads = (s: Pick<Sky, 'top' | 'mid' | 'ink'>) =>
  Math.min(contrast(s.top, s.ink), contrast(mix(s.top, s.mid, 0.65), s.ink));

export function skyAt(hour: number, yearDay: number): Sky {
  const h = januaryHour(hour, yearDay),
    n = Math.max(
      1,
      DAY.findIndex((x) => x[0] > h),
    ),
    a = DAY[n - 1],
    b = DAY[n],
    t = (h - a[0]) / (b[0] - a[0]),
    at = (i: 1 | 2 | 3 | 4 | 5) => mix(hex(a[i]), hex(b[i]), t),
    s = {
      top: at(1),
      mid: at(2),
      low: at(3),
      far: at(4),
      near: at(5),
      ink: WHITE,
      sun: (h - NOON + HALF) / (2 * HALF),
    };
  s.ink = reads(s) > reads({ ...s, ink: INK }) ? WHITE : INK;
  // at dusk neither ink reads well: the sky gives way till one does
  for (let k = 0; k < 30 && reads(s) < 4.55; k++) {
    const to: Rgb = s.ink === WHITE ? [0, 0, 0] : WHITE;
    s.top = mix(s.top, to, 0.05);
    s.mid = mix(s.mid, to, 0.03);
  }
  return s;
}
