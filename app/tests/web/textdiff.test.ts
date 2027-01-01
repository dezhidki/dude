import assert from 'node:assert/strict';
import { test } from 'node:test';
import { textDiff } from '../../web/textdiff.ts';

/** the pieces in short: -old- +new+ ~folded~, whole lines doubled */
const show = (a: string, b: string) =>
  textDiff(a, b)
    .map((p) => {
      const m = { same: '', fold: '~', del: '-', ins: '+' }[p.is].repeat(p.block ? 2 : 1);
      return m + p.t + m;
    })
    .join('');

test('textDiff: words in a line much the same, whole lines in a rewrite', () => {
  assert.equal(show('i recieve teh mail', 'i receive the mail'), 'i -recieve teh-+receive the+ mail');
  assert.equal(show('a big cat sat', 'a cat sat'), 'a -big -cat sat');
  assert.equal(show('see you then\nbye', 'I will be late\nbye'), '--see you then\n--++I will be late\n++bye');
  assert.equal(show('a\nphone 040\nb\n', 'a\nb\n'), 'a\n--phone 040\n--b\n');
  assert.equal(show('same', 'same'), '');
});

test('textDiff: spaces and line breaks are changes too', () => {
  assert.equal(show('- one long line', '  - one long line'), '+  +- one long line');
  assert.equal(show('one line\n\nanother', 'one line\nanother'), 'one line\n--\n--another');
});

test('textDiff: a long stretch not changed is folded, the lines by a change are not', () => {
  const ten = Array.from({ length: 10 }, (_, i) => `l${i}\n`);
  assert.equal(show(`${ten.join('')}x\n`, `${ten.join('')}y\n`), `~${ten.slice(0, 8).join('')}~l8\nl9\n--x\n--++y\n++`);
  assert.equal(
    show(`x\n${ten.join('')}x\n`, `y\n${ten.join('')}y\n`),
    `--x\n--++y\n++l0\nl1\n~${ten.slice(2, 8).join('')}~l8\nl9\n--x\n--++y\n++`,
  );
});

test('textDiff: nothing is left out, whatever the texts', () => {
  let seed = 7;
  const rnd = (n: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % n;
    },
    text = () =>
      Array.from({ length: rnd(40) }, () => ['a', 'bb', 'c.', ' ', ' ', '  ', '\n', '\n\n', '- '][rnd(9)]).join('');
  for (let i = 0; i < 20_000; i++) {
    const a = text(),
      b = rnd(2) ? text() : a.replace(['a', ' ', '\n'][rnd(3)] as string, ['', 'zz', '\n'][rnd(3)] as string),
      d = textDiff(a, b),
      of = (not: string) => d.flatMap((p) => (p.is === not ? [] : p.t)).join('');
    assert.equal(of('ins'), a === b ? '' : a);
    assert.equal(of('del'), a === b ? '' : b);
  }
});

test('textDiff: two long texts with nothing in common are quick', () => {
  const long = (c: string) => Array.from({ length: 9000 }, (_, i) => `${c}${i}`).join(' '),
    t0 = performance.now();
  assert.deepEqual(
    textDiff(long('a'), long('b')).map((p) => [p.is, p.block]),
    [
      ['del', true],
      ['ins', true],
    ],
  );
  assert.ok(performance.now() - t0 < 1000);
});
