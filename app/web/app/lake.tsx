// Inbox zero: a forest lake under the sky of this hour, one SVG. Its shapes are made once; only their colors and the
// sun follow the day. The one picture in the app.

import { createSignal, type Element, onSettled } from 'solid-js';
import { css, lum, mix, type Rgb } from '../color.ts';
import { skyAt } from '../sky.ts';

const yearDay = (d: Date) => Math.round((d.getTime() - new Date(d.getFullYear(), 0, 1).getTime()) / 864e5) + 1;

// the same picture each time: a seeded random
let seed = 7;
const rnd = () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
const many = (n: number, f: (i: number) => string) => Array.from({ length: n }, (_, i) => f(i)).join('');

/** a spruce standing at x, y: down its right side and up its left, a tip and a notch a branch */
const spruce = (x: number, y: number, high: number) => {
  const steps = Math.max(4, Math.round(high / 9)),
    side = (s: number) =>
      Array.from({ length: steps }, (_, i) => {
        const p = (i + 1) / steps,
          out = s * high * 0.19 * p * (0.82 + rnd() * 0.36),
          at = y - high * (1 - p);
        return [
          `L${(x + out / 2).toFixed(1)} ${(at - high * 0.01).toFixed(1)}`,
          `L${(x + out).toFixed(1)} ${(at + high * 0.02).toFixed(1)}`,
        ];
      });
  return `M${x.toFixed(1)} ${(y - high).toFixed(1)}${side(1).flat().join('')}${side(-1).flat().reverse().join('')}Z`;
};
/** spruces along the water from x0 to the right edge */
const shore = (x0: number, high: number, gap: number) =>
  `M${x0} 160v${-high * 0.16}H1600V160Z${many(Math.ceil((1600 - x0) / gap), (i) => {
    const x = x0 + (i + rnd() * 0.8) * gap;
    return spruce(x, 160, high * (0.5 + rnd() * 0.6) * (0.75 + 0.35 * Math.sin(x * 0.011 + 2)));
  })}`;

// the land's box is 1600 wide, its waterline at 160
const HILL = 'M0 160V112C180 78 330 84 520 106S860 138 1040 104 1400 62 1600 96V160Z';
const FAR = shore(0, 42, 7);
const NEAR = shore(1000, 84, 11);
const STARS = many(110, () => `M${(rnd() * 1600).toFixed(1)} ${(rnd() ** 1.4 * 520).toFixed(1)}h0`);
const GLINTS = many(40, () => {
  const p = rnd() ** 0.7;
  return `M${(rnd() * 1600).toFixed(1)} ${(4 + p * 330).toFixed(1)}h${((20 + rnd() * 120) * (0.4 + p)).toFixed(1)}`;
});
const FRONT = `M1000 1000H480C650 975 800 930 1000 900Z${[
  [985, 620],
  [925, 500],
  [872, 340],
  [822, 240],
  [958, 300],
  [770, 130],
]
  .map(([x = 0, high = 0]) => spruce(x, 930 + (1000 - x) * 0.24, high))
  .join('')}`;

/** the picture, as the day goes by, with what stands on it; --sky-ink is the ink its words take */
export function Lake(props: { children: Element }) {
  const [now, setNow] = createSignal(new Date());
  onSettled(() => {
    const day = setInterval(() => setNow(new Date()), 5 * 60e3);
    return () => clearInterval(day);
  });
  const sky = () => skyAt(now().getHours() + now().getMinutes() / 60, yearDay(now()));
  const blend = (a: Rgb, b: Rgb, t: number) => css(mix(a, b, t));
  const up = () => Math.sin(Math.max(0, Math.min(1, sky().sun)) * Math.PI);
  return (
    <div class="lake" style={{ '--sky-ink': css(sky().ink) }}>
      <svg role="img" aria-label="A forest lake at this hour">
        <defs>
          <linearGradient id="lake-sky" x2="0" y2="1">
            <stop stop-color={css(sky().top)} />
            <stop offset="0.58" stop-color={css(sky().mid)} />
            <stop offset="1" stop-color={css(sky().low)} />
          </linearGradient>
          <linearGradient id="lake-water" x2="0" y2="1">
            <stop stop-color={blend(sky().low, sky().far, 0.3)} />
            <stop offset="1" stop-color={blend(sky().mid, sky().near, 0.7)} />
          </linearGradient>
          <radialGradient id="lake-sun">
            <stop offset="0.09" stop-color="#fff6e0" />
            <stop offset="0.095" stop-color="#fff0d0" stop-opacity="0.5" />
            <stop offset="0.32" stop-color="#ffe2b4" stop-opacity="0.18" />
            <stop offset="1" stop-color="#ffdcaa" stop-opacity="0" />
          </radialGradient>
        </defs>
        <rect width="100%" height="66.2%" fill="url(#lake-sky)" />
        <svg aria-hidden="true" width="100%" height="66%" viewBox="0 0 1600 660" preserveAspectRatio="xMidYMin slice">
          <path
            d={STARS}
            stroke="#ebf0ff"
            stroke-width="1.6"
            stroke-linecap="round"
            opacity={Math.max(0, 1 - lum(sky().top) / 0.05) * 0.6}
          />
        </svg>
        <circle
          cx={`${34 + sky().sun * 52}%`}
          cy={`${63 - up() * 17}%`}
          r="26%"
          fill="url(#lake-sun)"
          opacity={sky().sun > -0.06 && sky().sun < 1.06 ? 1 : 0}
        />
        <rect y="66%" width="100%" height="34%" fill="url(#lake-water)" />
        <svg
          aria-hidden="true"
          y="46%"
          width="100%"
          height="40%"
          viewBox="0 0 1600 320"
          preserveAspectRatio="xMaxYMid slice"
        >
          <g id="lake-land">
            <path d={HILL} fill={blend(sky().far, sky().low, 0.5)} />
            <path d={FAR} fill={blend(sky().far, sky().near, 0.38)} />
            <path d={NEAR} fill={blend(sky().far, sky().near, 0.74)} />
          </g>
          <use href="#lake-land" transform="matrix(1 0 0 -1 0 320)" opacity="0.4" />
        </svg>
        <svg
          aria-hidden="true"
          y="66%"
          width="100%"
          height="34%"
          viewBox="0 0 1600 340"
          preserveAspectRatio="xMidYMin slice"
        >
          <path d={GLINTS} stroke={blend(sky().low, [255, 255, 255], 0.3)} opacity="0.16" />
        </svg>
        <svg aria-hidden="true" width="100%" height="100%" viewBox="0 0 1000 1000" preserveAspectRatio="xMaxYMax meet">
          <path d={FRONT} fill={css(sky().near)} />
        </svg>
      </svg>
      {props.children}
    </div>
  );
}
