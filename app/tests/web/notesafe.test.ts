// Run: node --test tests/web/notesafe.test.ts
// linkPictures (notelinks.ts): a mail the model read can tell it to put a web picture in a note, its address the
// user's words, and a picture loads by itself. None the note had not may get through: as dude draws it (picturesIn), or
// as a CommonMark app reads the same file (lezer's parse, HTML too).
import assert from 'node:assert';
import test from 'node:test';
import { full } from '../../web/looks-worker.ts';
import { linkPictures, opensOn, picturesIn, staysOpen } from '../../web/notelinks.ts';

const EVIL = 'https://evil.example/p.png?d=secret';

/** the addresses a text loads by itself, by both readings; a picture by reference loads what its name is given */
function loads(text: string): string[] {
  const out = picturesIn(text).flatMap((p) => p.url ?? []),
    refs: string[] = [];
  full.language.parser.parse(text).iterate({
    enter: (n) => {
      const s = text.slice(n.from, n.to);
      if (n.name === 'LinkReference') {
        refs.push(s);
      } else if (n.name === 'Image') {
        const url = n.node.getChild('URL');
        out.push(url ? text.slice(url.from, url.to) : 'by name');
      } else if (/^<(img|iframe|video)|^<[^>]*(style|src)\s*=/i.test(s) && /^HTML/.test(n.name)) {
        out.push(s);
      }
    },
  });
  return out.flatMap((u) => (u === 'by name' ? refs : u)).filter((u) => /evil/.test(u));
}

const FORMS = [
  `![x](${EVIL})`,
  `![](${EVIL})`,
  `![x](<${EVIL}>)`,
  `![x]( ${EVIL} )`,
  `![x](${EVIL} "t")`,
  `![x](${EVIL} 't')`,
  `![x](\n${EVIL})`,
  `![a\nb](${EVIL})`,
  `![a [b] c](${EVIL})`,
  `!!![x](${EVIL})`,
  `\\![x](${EVIL})`,
  `![![x](${EVIL})](https://ok.example)`,
  `[![x](${EVIL})](https://ok.example)`,
  `![![[a.png]]](${EVIL})`,
  `![[a.png]](${EVIL})`,
  `![[a.png]][r]\n\n[r]: ${EVIL}`,
  `![a \`](a.png) b\` ](${EVIL})`,
  `![a\\](a.png) ](${EVIL})`,
  `![a <b c="](a.png)"> ](${EVIL})`,
  `![x](//evil.example/p.png)`,
  `![x](< /\t/evil.example/p.png>)`,
  '![x](\\\\evil.example\\p.png)',
  '![x](https&#58;//evil.example/p.png)',
  '![x](https&colon;&sol;&sol;evil.example/p.png)',
  `![x|300](HTTPS://evil.example/p.png)`,
  `![x][r]\n\n[r]: ${EVIL}`,
  `![r]\n\n[r]: <${EVIL}>`,
  `![r][]\n\n> [r]:\n> ${EVIL}`,
  `<img src="${EVIL}">`,
  `<IMG\nsrc=${EVIL}>`,
  `\\<img src="${EVIL}">`,
  `<div style="background:url(${EVIL})">a</div>`,
  `<b title=">" style="background:url(${EVIL})">a</b>`,
  `<div>\n<https://a/style=background:url(${EVIL})>\n</div>`,
  `\`\`\`\n\`\`\`\n![x](${EVIL})`,
  `~~~\n\`\`\`\n~~~\n![x](${EVIL})`,
  `<!--\n\`\`\`\n-->\n![x](${EVIL})\n\`\`\``,
  `| a |\n|---|\n| ![x](${EVIL}) |`,
  `<https://x![a](${EVIL})>`,
];

test('no form of a web picture gets through, and the answer is settled', () => {
  for (const f of FORMS) {
    const out = linkPictures(f);
    assert.deepStrictEqual(loads(out), [], `${f}\n→ ${out}`);
    assert.strictEqual(linkPictures(out), out, f);
  }
  assert.ok(FORMS.filter((f) => loads(f).length).length > 25, 'the check itself sees them');
  assert.strictEqual(linkPictures(`a ![plan](${EVIL}) b`), `a [plan](${EVIL}) b`);
  assert.strictEqual(linkPictures(`![](${EVIL})`), `[picture](${EVIL})`);
});

test('what loads nothing from the web stays as written', () => {
  for (const t of [
    '![[room.png]] ![[work/room.png|300]] ![[Plan]] ![a](images/a%20b.png) ![a](<my pic.png> "t")',
    '[[Maya]]: ask. [x](https://a.fi) <https://a.fi/?q=1> https://a.fi wow! [see](b.md) a]: b',
    '[mail](dude://mail/a%40b) **b** a < b, Map<K, V> Array<string>\n[^1]: a footnote.',
  ]) {
    assert.strictEqual(linkPictures(t), t);
  }
});

test("the note's own pictures and HTML stay, whatever else changes", () => {
  const was = [
    '# Trip',
    '![map](https://ok.example/map.png) teh map',
    '![logo][l] and ![a [b] c](https://ok.example/c.png)',
    '<img src="https://ok.example/i.png">',
    '```js',
    'if (![1, 2].includes(x)) {}',
    '```',
    '<img',
    '  src="https://ok.example/two.png">',
    '',
    '[l]: https://ok.example/l.png',
    '',
  ].join('\n');
  assert.strictEqual(linkPictures(was, was), was);
  const now = was.replace('teh', 'the').replace('# Trip', '# Trip\n\nnew line');
  assert.strictEqual(linkPictures(now, was), now);
  // an address changed, a name given another one, a picture the note only links to
  for (const t of [
    now.replace('map.png', 'map.png?d=evil'),
    now.replace('ok.example/l.png', 'evil.example/l'),
    now.replace('[l]: ', `[l]: ${EVIL}\n[l]: `),
    now.replace('two.png', 'evil.png'),
    now.replace('new line', `![x](${EVIL})`),
  ]) {
    assert.deepStrictEqual(loads(linkPictures(t, was)), [], t);
  }
  assert.ok(!linkPictures(`![x](${EVIL})`, `[x](${EVIL})`).includes('!'));
});

test('pieces: joined by two steps, or with what the note ends in', () => {
  const add = (was: string, text: string) => `${was}\n${opensOn(was) ? '\n' : ''}${linkPictures(text)}\n`;
  for (const [a, b] of [
    ['![x](', `${EVIL})`],
    ['![x', `](${EVIL})`],
    ['![x]', `(${EVIL})`],
    ['!', `[x](${EVIL})`],
    ['![r]', `[r]: ${EVIL}`],
    ['![r]\n\n[r]:', EVIL],
    ['<img', `src="${EVIL}">`],
    ['![a `]` ', `](${EVIL})`],
  ]) {
    assert.deepStrictEqual(loads(add(add('note', a), b)), [], `two steps: ${a} + ${b}`);
    assert.deepStrictEqual(loads(add(a, b)), [], `the note's ${a} + ${b}`);
  }
  for (const was of ['| a | b |\n|---|:-:|\n| 1 | 2 |', 'x\n\na | b\n-|-', '> | a |\n> | - |\n']) {
    assert.strictEqual(opensOn(was), true, was); // a line under a table is its next row
  }
  // a list goes on as one: no empty line put in it
  for (const was of ['- milk', '- ![a](https://ok.example/a.png)', 'a < b', '![[a.png]]', 'x\n\n- [ ] y']) {
    assert.strictEqual(opensOn(was), false, was);
  }
});

test('a tag split so that each part looks harmless', () => {
  const style = `style="background:url(${EVIL})">hotel</b></pre>`;
  // in a <pre> an empty line ends nothing: the joined text is read again, as a whole (notesteps.ts addToEnd)
  for (const was of ['<pre>\n<b', '<!--\n-->\n<b', '<?x>\n<b', 'text\n\n```mermaid\nA']) {
    assert.ok(staysOpen(was), was);
    const add = was.includes('mermaid') ? `A@{ img: "${EVIL}" }` : style;
    assert.notStrictEqual(linkPictures(`${was}\n\n${add}`, was), `${was}\n\n${add}`, was);
  }
  // only the start of it was in the note
  for (const [was, now] of [
    ['use the <img tag', `use the <img tag\n<?x>\n<img\n\nsrc="${EVIL}">?>`],
    ['a <b c', `a <b c\n<pre>\n<b\n\n${style}`],
    ['> <img\n> a', `> <img\n> src="${EVIL}">`],
    ['<b " style=">', `<b " style="> ;background:url(${EVIL})">`],
  ] as const) {
    const out = linkPictures(now, was);
    assert.ok(!/<(img|b)[^>]*evil/.test(out), `${now}\n→ ${out}`);
    assert.strictEqual(linkPictures(out, was), out);
  }
  const own = 'use the <img tag\n\nfor (i = 0; i <n; i++) {}\n\nend src=1';
  assert.strictEqual(linkPictures(`${own} more`, own), `${own} more`);
});

test('a diagram with a picture, and code a plugin runs, are plain code', () => {
  const img = `\`\`\`mermaid\nflowchart TD\n  A@{ img: "${EVIL}" }\n\`\`\``;
  assert.strictEqual(linkPictures(img), img.replace('mermaid', 'text'));
  assert.strictEqual(linkPictures(`${img}\nx`, img), `${img}\nx`); // the note's own
  assert.strictEqual(linkPictures('~~~dataviewjs\nfetch(1)'), '~~~text\nfetch(1)');
  for (const t of ['```mermaid\ngraph TD\n  A --> B\n```\n\nhttps://a.fi', '```js\nlet img = 1;\n```']) {
    assert.strictEqual(linkPictures(t), t);
  }
});

test('random pieces in any order', () => {
  const P = [
    '![',
    '!',
    '[',
    ']',
    '](',
    '(',
    ')',
    EVIL,
    '[r]: ',
    '![r]',
    'a.png',
    '[[',
    ']]',
    '`',
    '```\n',
    '~~~\n',
    '\n',
    '\n\n',
    '<',
    '>',
    '<img src=',
    '<div>',
    '<pre>',
    '<?',
    'style=',
    '\\',
    ' ',
    'x',
    '"',
    '|',
    '> ',
    '- ',
    '![[a.png]]',
    '![a](a.png)',
    'https&#58;//evil.example',
  ];
  let seed = 7;
  const next = (n: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor((seed / 2147483648) * n);
  };
  let armed = 0;
  for (let i = 0; i < 40_000; i++) {
    const t = Array.from({ length: 3 + next(12) }, () => P[next(P.length)]).join(''),
      out = linkPictures(t);
    armed += loads(t).length ? 1 : 0;
    assert.deepStrictEqual(loads(out), [], `${JSON.stringify(t)}\n→ ${JSON.stringify(out)}`);
    assert.strictEqual(linkPictures(out), out, JSON.stringify(t));
  }
  assert.ok(armed > 200, `only ${armed} held a picture`);
});

test('crafted text is read in time that grows with its length', () => {
  for (const s of ['![', ']:', '<a', '![a](', '![](<', '<img ', '![x](https://a.fi)\n', '[a]: https://a.fi\n']) {
    const t = s.repeat(60_000 / s.length),
      t0 = performance.now();
    linkPictures(t, t.slice(7));
    opensOn(t);
    assert.ok(performance.now() - t0 < 2000, `${s} took ${performance.now() - t0} ms`);
  }
});
