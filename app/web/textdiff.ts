// What changed between two texts, as an ai: plan shows it: lines first, then words in the lines that are much the same.

/** a part of both texts (same; fold: one too long to show whole), of the old one (del) or of the new one (ins); block:
 * whole lines */
export interface Piece {
  is: 'same' | 'fold' | 'del' | 'ins';
  t: string;
  block?: boolean;
}

/** the longest common run of x and y, as pieces: same and del make x, same and ins make y */
function common(x: string[], y: string[]): Piece[] {
  let head = 0,
    tail = 0;
  while (head < x.length && head < y.length && x[head] === y[head]) {
    head++;
  }
  while (tail < x.length - head && tail < y.length - head && x[x.length - 1 - tail] === y[y.length - 1 - tail]) {
    tail++;
  }
  const out: Piece[] = [];
  let del = '',
    ins = '',
    gap = ''; // one space between two changed words: part of the change, if another follows
  const flush = () => {
      for (const [is, t] of [
        ['del', del],
        ['ins', ins],
        ['same', gap],
      ] as const) {
        if (t) {
          out.push({ is, t });
        }
      }
      del = ins = gap = '';
    },
    same = (t: string) => {
      if (t === ' ' && !gap && del && ins) {
        gap = t;
        return;
      }
      flush();
      const last = out.at(-1);
      if (last?.is === 'same') {
        last.t += t;
      } else if (t) {
        out.push({ is: 'same', t });
      }
    },
    changed = (d: string, i: string) => {
      del += gap + d;
      ins += gap + i;
      gap = '';
    };
  same(x.slice(0, head).join(''));
  const a = x.slice(head, x.length - tail),
    b = y.slice(head, y.length - tail),
    w = b.length + 1;
  if ((a.length + 1) * w > 4_000_000) {
    changed(a.join(''), b.join('')); // ponytail: O(n·m) table; too big for it, all of it is a change. Myers if that shows
  } else {
    const lcs = new Uint32Array((a.length + 1) * w), // lcs[i * w + j]: the longest common run of a from i and b from j
      at = (i: number, j: number) => lcs[i * w + j] ?? 0;
    for (let i = a.length - 1; i >= 0; i--) {
      for (let j = b.length - 1; j >= 0; j--) {
        lcs[i * w + j] = a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
      }
    }
    for (let i = 0, j = 0; i < a.length || j < b.length; ) {
      if (i < a.length && j < b.length && a[i] === b[j]) {
        same(a[i++] as string);
        j++;
      } else if (j >= b.length || (i < a.length && at(i + 1, j) >= at(i, j + 1))) {
        changed(a[i++] as string, '');
      } else {
        changed('', b[j++] as string);
      }
    }
  }
  flush();
  same(x.slice(x.length - tail).join(''));
  return out;
}

const lines = (t: string) => t.match(/[^\n]*\n|[^\n]+$/g) ?? [],
  words = (t: string) => t.match(/\n|[^\S\n]+|\S+/g) ?? [],
  size = (t: string) => t.replace(/\s+/g, '').length;
/** unchanged lines kept beside a change; a run is folded when that hides at least two */
const NEAR = 2;

/** what changed from a to b. Every word of both is in the pieces; [] when they are the same */
export function textDiff(a: string, b: string): Piece[] {
  if (a === b) {
    return [];
  }
  const out: Piece[] = [],
    byLine = common(lines(a), lines(b));
  for (const [i, p] of byLine.entries()) {
    const next = byLine[i + 1];
    if (p.is === 'same') {
      const l = lines(p.t),
        top = i ? NEAR : 0,
        end = l.length - (next ? NEAR : 0);
      if (end - top < 2) {
        out.push(p);
        continue;
      }
      for (const [is, t] of [
        ['same', l.slice(0, top)],
        ['fold', l.slice(top, end)],
        ['same', l.slice(end)],
      ] as const) {
        if (t.length) {
          out.push({ is, t: t.join('') });
        }
      }
    } else if (p.is === 'del' && next?.is === 'ins') {
      // word by word when at least a third stays; a rewrite reads better as the old lines, then the new
      const w = common(words(p.t), words(next.t)),
        kept = w.reduce((n, x) => n + (x.is === 'same' ? size(x.t) : 0), 0);
      if (kept * 3 >= Math.max(size(p.t), size(next.t))) {
        out.push(...w);
      } else {
        out.push({ ...p, block: true }, { ...next, block: true });
      }
    } else if (p.is === 'del' || byLine[i - 1]?.is !== 'del') {
      out.push({ ...p, block: true }); // lines only gone, or only new
    }
  }
  return out;
}
