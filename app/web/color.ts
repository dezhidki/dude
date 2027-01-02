// Colours as numbers: how well one reads on another, and the accent made to read in either theme.

export type Rgb = readonly [number, number, number];

export const hex = (s: string): Rgb => {
  const n = Number.parseInt(s.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
export const css = (c: Rgb, a = 1) => `rgba(${c.map(Math.round)},${a})`;
export const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

const linear = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
const gamma = (v: number) =>
  255 * Math.min(1, Math.max(0, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));

/** WCAG's relative luminance, 0 to 1 */
export const lum = (c: Rgb) => 0.2126 * linear(c[0]) + 0.7152 * linear(c[1]) + 0.0722 * linear(c[2]);
/** WCAG's contrast of two colours, 1 to 21 */
export const contrast = (a: Rgb, b: Rgb) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

// OKLab (bottosson.github.io/posts/oklab): lightness changes there keep the hue
function toLab(c: Rgb): Rgb {
  const [r, g, b] = c.map(linear),
    l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b),
    m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b),
    s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
function fromLab([L, a, b]: Rgb): Rgb {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3,
    m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3,
    s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    gamma(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    gamma(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    gamma(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

/** a selected row, the palest (carbon) or darkest (light) surface the accent is text on: style.css --hi */
const ROW = { carbon: hex('#252526'), light: hex('#eeeeed') };

/** the accent a picked colour gives in a theme: itself, or as much lighter (carbon) or deeper (light) as 4.5:1 takes */
export function accent(picked: string, dark: boolean): Rgb {
  const row = dark ? ROW.carbon : ROW.light,
    c = hex(picked);
  if (contrast(c, row) >= 4.5) {
    return c;
  }
  const [L, a, b] = toLab(c),
    chroma = Math.hypot(a, b),
    k = dark || !chroma ? 1 : Math.min(chroma * 1.8, 0.15) / chroma; // a pastel made deep needs more colour, or it is grey
  for (let l = L; l > 0 && l < 1; l += dark ? 0.01 : -0.01) {
    const o = fromLab([l, a * k, b * k]);
    if (contrast(o, row) >= 4.5) {
      return o;
    }
  }
  return dark ? [255, 255, 255] : [0, 0, 0];
}

const INK: Rgb = [17, 18, 20],
  WHITE: Rgb = [255, 255, 255];
/** text on a fill of this colour: dark or white, whichever reads better */
export const inkOn = (c: Rgb) => (contrast(c, INK) >= contrast(c, WHITE) ? INK : WHITE);
