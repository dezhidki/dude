// Run: node tests/web/notelinks.test.ts
// The notes' rules over their texts: names a file can take, the links Obsidian writes, which note a link reaches,
// links put right after a rename or move, and search.
import assert from 'node:assert';
import {
  dudeLink,
  evKey,
  findNotes,
  linksIn,
  linkTo,
  notesLinking,
  pictureKind,
  pictureLink,
  picturesIn,
  relink,
  resolve,
  safeName,
  titleError,
} from '../../web/notelinks.ts';

// names: those that break files on some systems or break links are refused, in dude's words
assert.strictEqual(titleError('Plan Q1'), null);
assert.strictEqual(titleError('Kokous ääkkösillä'), null);
assert.strictEqual(titleError('  '), 'need a name.');
for (const t of ['a/b', 'a\\b', 'a:b', 'a*', 'a?', 'a"b', 'a<b', 'a>b', 'a|b', 'a#b', 'a^b', 'a[b', 'a]b', 'a\tb']) {
  assert.strictEqual(titleError(t), 'no / \\ : * ? " < > | # ^ [ ] in names.', t);
}
assert.strictEqual(titleError('.hidden'), 'no dot first.');
for (const t of ['CON', 'nul', 'Com1', 'LPT9', 'aux.txt']) {
  assert.strictEqual(titleError(t), 'windows says no to that name.', t);
}
assert.strictEqual(titleError('console'), null);
assert.strictEqual(titleError('ä'.repeat(118)), null); // 236 + 3 bytes
assert.strictEqual(titleError('ä'.repeat(119)), 'name too long.');

// links: dude's and Obsidian's forms; none in code
const text = [
  'ask [[Maya]] and [[people/Maya|her]]', //            0
  'see [[Plan#Goals]], [[Plan^b1]] and ![[Chart]]',
  'md [q](Other%20Note.md) [w](../up.md#top) [x](https://x.org/a) [img](a.png)',
  'bare https://dude.example/x. done',
  '`[[not a link]]` and [[#Heading]]',
  '```',
  '[[in code]] https://no.example',
  '```',
  '[[last]]',
].join('\n');
const got = linksIn(text).map((l) => [text.slice(l.from, l.to), l.target ?? l.url, !!l.md]);
assert.deepStrictEqual(got, [
  ['[[Maya]]', 'Maya', false],
  ['[[people/Maya|her]]', 'people/Maya', false],
  ['[[Plan#Goals]]', 'Plan', false],
  ['[[Plan^b1]]', 'Plan', false],
  ['![[Chart]]', 'Chart', false],
  ['[q](Other%20Note.md)', 'Other Note', true],
  ['[w](../up.md#top)', '../up', true],
  ['[x](https://x.org/a)', 'https://x.org/a', false],
  ['https://dude.example/x', 'https://dude.example/x', false],
  ['[[last]]', 'last', false],
]);
assert.deepStrictEqual(linksIn('[[Name.md]]')[0]?.target, 'Name');

// which note: by name anywhere, the shortest path when two share it, a path from the top, a md link from its folder;
// never the trash
const paths = ['people/Maya.md', 'old/people/Maya.md', 'work/Plan.md', 'Other Note.md', 'up.md', '.trash/Gone.md'];
const res = (s: string, at = 'work/Weekly.md') => resolve(linksIn(s)[0], at, paths);
assert.strictEqual(res('[[Maya]]'), 'people/Maya.md');
assert.strictEqual(res('[[maya]]'), 'people/Maya.md');
assert.strictEqual(res('[[old/people/Maya]]'), 'old/people/Maya.md');
assert.strictEqual(res('[[people/Maya]]'), 'people/Maya.md');
assert.strictEqual(res('[[Plan#Goals|the plan]]'), 'work/Plan.md');
assert.strictEqual(res('[a](../up.md)'), 'up.md');
assert.strictEqual(res('[a](Plan.md)'), 'work/Plan.md');
assert.strictEqual(res('[a](Other%20Note.md)'), 'Other Note.md');
assert.strictEqual(res('[[Gone]]'), null);
assert.strictEqual(res('[[Nobody]]'), null);

// what dude writes: the name, or the path when the name alone reaches another
assert.strictEqual(linkTo('work/Plan.md', paths), 'Plan');
assert.strictEqual(linkTo('old/people/Maya.md', paths), 'old/people/Maya');

// a rename puts right the links that reached the note, and only those: [[Plan]] reaches the top Plan.md, the shorter
const was = ['Plan.md', 'work/Plan.md', 'Weekly.md'],
  now = ['Plan.md', 'work/Plan Q1.md', 'Weekly.md'],
  re = (t: string, at = 'Weekly.md') => relink(t, at, was, now, 'work/Plan.md', 'work/Plan Q1.md');
assert.strictEqual(
  re('see [[work/Plan]] and [[work/Plan#Goals|goals]] and ![[work/Plan]], not [[Plan]]'),
  'see [[Plan Q1]] and [[Plan Q1#Goals|goals]] and ![[Plan Q1]], not [[Plan]]',
);
assert.strictEqual(re('[a](work/Plan.md) [b](Plan.md#x)', 'work/x.md'), '[a](work/Plan%20Q1.md) [b](Plan%20Q1.md#x)');
// in a table the | is written \| (Obsidian's way): the name has no \, and a rename keeps the \|
assert.strictEqual(linksIn('| [[work/Plan\\|the plan]] |')[0]?.target, 'work/Plan');
assert.strictEqual(re('| [[work/Plan\\|the plan]] | x |'), '| [[Plan Q1\\|the plan]] | x |');
// and back (Z): the same rule the other way; the name alone reaches the top Plan.md, so the path
assert.strictEqual(
  relink('see [[Plan Q1]]', 'Weekly.md', now, was, 'work/Plan Q1.md', 'work/Plan.md'),
  'see [[work/Plan]]',
);
// the shorter one renamed: [[Plan]] would reach the other now, so it is put right
assert.strictEqual(
  relink('[[Plan]]', 'Weekly.md', was, ['Root Plan.md', 'work/Plan.md', 'Weekly.md'], 'Plan.md', 'Root Plan.md'),
  '[[Root Plan]]',
);
// moved: a name that still reaches it stays; a path is put right
const was2 = ['work/Plan Q1.md', 'Weekly.md'],
  now2 = ['done/Plan Q1.md', 'Weekly.md'];
assert.strictEqual(
  relink(
    '[[Plan Q1]] [[work/Plan Q1]] [m](work/Plan%20Q1.md)',
    'Weekly.md',
    was2,
    now2,
    'work/Plan Q1.md',
    'done/Plan Q1.md',
  ),
  '[[Plan Q1]] [[Plan Q1]] [m](done/Plan%20Q1.md)',
);
const unchanged = 'nothing here';
assert.strictEqual(re(unchanged), unchanged);

// search: every word, case and accents left out; title hits first, then by how often; a line around the first hit
const files = [
  { path: 'Budget.md', text: 'numbers\nfor maya' },
  { path: 'Weekly.md', text: 'talk to Maya about the budget\nMaya said budget again' },
  { path: 'Kahvila.md', text: 'Pääkallo kävi' },
  { path: 'Big.md', text: null },
  { path: '.trash/Budget old.md', text: 'budget maya' },
];
const hits = findNotes('BUDGET maya', files);
assert.deepStrictEqual(
  hits.map((h) => h.path),
  ['Budget.md', 'Weekly.md'],
);
assert.deepStrictEqual(hits[1], { path: 'Weekly.md', line: 'talk to Maya about the budget', at: 8 });
assert.deepStrictEqual(hits[0], { path: 'Budget.md', line: 'for maya', at: 12 });
assert.deepStrictEqual(
  findNotes('paakallo', files).map((h) => [h.path, h.at]),
  [['Kahvila.md', 0]],
);
assert.deepStrictEqual(findNotes('  ', files), []);
assert.deepStrictEqual(findNotes('maya zebra', files), []);

// dude:// links to mail, events, todos and people
assert.deepStrictEqual(linksIn('[Budget](dude://mail/CAF1x2@mail.gmail.com)')[0].dude, {
  kind: 'mail',
  id: 'CAF1x2@mail.gmail.com',
});
assert.deepStrictEqual(linksIn('[x](dude://event/abc?day=2026-12-21)')[0].dude, {
  kind: 'event',
  id: 'abc',
  day: '2026-12-21',
});
assert.strictEqual(linksIn('[x](dude://person/Ann@Aalto.FI)')[0].dude?.id, 'ann@aalto.fi');
for (const id of ['a(b)c@x', 'a/b?c%d+e=f@x', 'ÄÖ id', '040000008200E00074C5B7101A82E008']) {
  for (const kind of ['mail', 'event', 'todo', 'person'] as const) {
    assert.strictEqual(
      linksIn(dudeLink('t', { kind, id }))[0].dude?.id,
      kind === 'person' ? id.toLowerCase() : id,
      `${kind} ${id}`,
    );
  }
}
assert.strictEqual(
  dudeLink('[lab] Bucket\nquota', { kind: 'mail', id: 'm@x' }),
  '[(lab) Bucket quota](dude://mail/m@x)',
);
assert.strictEqual(dudeLink('C:\\ \\\n', { kind: 'todo', id: '1' }), '[C:](dude://todo/1)'); // no \ escapes the ]
assert.strictEqual(linksIn(dudeLink('a\\', { kind: 'todo', id: '1' })).length, 1);
for (const t of [
  '[a](dude://mail/)',
  '[a](dude://folder/x)',
  '`[a](dude://todo/1)`',
  '[a](dude://todo/%zz)',
  '[a](dude://todo/1?day=2026-12-21)', // ?day= on an event only
  '[a](dude://mail/%3C%3E)', // an empty id
  '[a](dude://mail/<>)',
]) {
  assert.deepStrictEqual(linksIn(t), [], t);
}
{
  const t = '[d](dude://todo/1) [[Plan]]';
  assert.strictEqual(
    relink(t, 'x.md', ['Plan.md'], ['Plan2.md'], 'Plan.md', 'Plan2.md'),
    '[d](dude://todo/1) [[Plan2]]',
  );
}
assert.deepStrictEqual(
  notesLinking(
    {
      'a.md': '[x](dude://todo/t1)',
      '.trash/b.md': '[x](dude://todo/t1)',
      'c.md': '[x](dude://todo/t2)',
      'Z.md': null,
    },
    { kind: 'todo', ids: ['t1', 't2'] },
  ),
  ['a.md', 'c.md'],
);
// notesLinking reads ids as the links do: a mail's with its <>, a person's in any case
assert.deepStrictEqual(
  notesLinking(
    { 'm.md': '[x](dude://mail/m@x)', 'p.md': '[x](dude://person/ann@x.fi)' },
    { kind: 'mail', ids: ['<m@x>'] },
  ),
  ['m.md'],
);
assert.deepStrictEqual(
  notesLinking(
    { 'm.md': '[x](dude://mail/m@x)', 'p.md': '[x](dude://person/ann@x.fi)' },
    { kind: 'person', ids: ['Ann@X.fi'] },
  ),
  ['p.md'],
);
// an event's link key: its iCalUID; one kept here its own id; a server's with no uid yet, none
assert.strictEqual(evKey({ uid: 'u', id: 'i', server: true }), 'u');
assert.strictEqual(evKey({ id: 'i' }), 'i');
assert.strictEqual(evKey({ id: 'i', server: true }), undefined);

// the demo's events carry uids as the servers' do: a series' dates its id, a single event its own
{
  const { DemoBackend } = await import('../../web/demo.ts');
  const t = Date.now();
  await DemoBackend.calCreate({
    title: 'Daily',
    start: t,
    end: t + 36e5,
    guests: [],
    repeat: { every: 'day', interval: 1, count: 3 },
  });
  const evs = await DemoBackend.calEvents(t - 60 * 864e5, t + 60 * 864e5);
  assert.strictEqual(evs.find((e) => e.title === 'Lunch with Jun')?.uid, 'cl');
  const dates = evs.filter((e) => e.title === 'Daily');
  assert.strictEqual(dates.length, 3, 'the series made');
  // each date its own id, one uid: the series'
  assert.strictEqual(new Set(dates.map((e) => e.id)).size, 3);
  assert.deepStrictEqual(new Set(dates.map((e) => e.uid)), new Set([dates[0].series]));
  // the demo's mailByMid takes an id with its <> or without
  const row = (await DemoBackend.search('Bucket quota')).threads[0],
    id = row.mids?.[0] as string;
  const idOf = async (x: string) => {
    const r = await DemoBackend.mailByMid(x);
    return r === 'unsure' ? r : r?.id;
  };
  assert.strictEqual(await idOf(id), row.id);
  assert.strictEqual(await idOf(id.slice(1, -1)), row.id);
}

console.log('notelinks ok');
// an address with ( ) in it, and one with a title
assert.deepStrictEqual(
  linksIn('[a](https://x.fi/a_(b)) [c](https://y.fi "t") [d](e.md "t")').map((l) => l.url ?? l.target),
  ['https://x.fi/a_(b)', 'https://y.fi', 'e'],
);
assert.strictEqual(
  relink('[d](e.md "t")', 'a.md', ['a.md', 'e.md'], ['a.md', 'f.md'], 'e.md', 'f.md'),
  '[d](f.md "t")',
);
// a dude link carries its label and where its address starts
{
  const l = linksIn('see [@Pat](dude://person/p@x.fi) now')[0];
  assert.strictEqual(l.label, '@Pat');
  assert.strictEqual(l.addr, 9);
  // a code span in the label keeps its text
  assert.strictEqual(linksIn('[`Pat`](dude://person/p@x.fi)')[0].label, '`Pat`');
}

// pictures: Obsidian's and markdown's forms, the width, the web's; none in code, and a note embedded is none
{
  const t = [
    '![[pic.png]] ![[a/Pic One.JPG|300]] ![[x.webp|my words|40x20]] ![[x.gif\\|20]]',
    '![words](img/Pic%20One.png) ![w|120](<two words.jpg>) ![](Shot%20(1).png "title") ![s](../up.svg#x)',
    '![web](https://x.org/a?b=1) ![old](http://x.org/a.png)',
    '![[Chart]] ![[Chart#png]] ![n](Note.md) ![f](file:///a.png) ![d](data:image/png;base64,AA) [[pic.png]]',
    '`![[code.png]]`',
    '```',
    '![[fenced.png]]',
    '```',
  ].join('\n');
  const pics = picturesIn(t);
  assert.deepStrictEqual(
    pics.map((p) => [p.target ?? p.url, p.width, p.alt]),
    [
      ['pic.png', undefined, ''],
      ['a/Pic One.JPG', 300, ''],
      ['x.webp', 40, 'my words'],
      ['x.gif', 20, ''],
      ['img/Pic One.png', undefined, 'words'],
      ['two words.jpg', 120, 'w'],
      ['Shot (1).png', undefined, ''],
      ['../up.svg', undefined, 's'],
      ['https://x.org/a?b=1', undefined, 'web'],
      ['http://x.org/a.png', undefined, 'old'],
    ],
  );
  assert.strictEqual(t.slice(pics[6].from, pics[6].to), '![](Shot%20(1).png "title")');
  // a picture is no link (Tab, linked from, the notes not made); what it stands in is as it was
  assert.deepStrictEqual(
    linksIn(t).map((l) => l.target ?? l.url),
    ['Chart', 'Chart', 'Note', 'pic.png'],
  );
  assert.deepStrictEqual(
    linksIn('[![b](https://x.org/b.png)](https://x.org/go)').map((l) => l.url),
    ['https://x.org/go'],
  );
}
// which file: as a link's note, with its ending
{
  const shots = ['images/Shot.png', 'work/img/Shot.png', 'work/plan.jpg', 'plan.jpg', 'Shot.jpg', '.trash/gone.png'],
    at = (s: string) => resolve(picturesIn(s)[0], 'work/Plan.md', shots, '');
  assert.strictEqual(at('![[shot.PNG]]'), 'images/Shot.png');
  assert.strictEqual(at('![[img/shot.png]]'), 'work/img/Shot.png');
  assert.strictEqual(at('![a](img/Shot.png)'), 'work/img/Shot.png');
  assert.strictEqual(at('![a](plan.jpg)'), 'work/plan.jpg');
  assert.strictEqual(at('![a](../plan.jpg)'), 'plan.jpg');
  assert.strictEqual(at('![[gone.png]]'), null);
  assert.strictEqual(pictureLink('images/Shot.png', shots), '![[Shot.png]]');
  assert.strictEqual(pictureLink('work/img/Shot.png', shots), '![[work/img/Shot.png]]');
}
// a rename or move leaves pictures as written, one named as the note too
{
  const t = '![[Plan.png]] ![p](Plan.png) ![m](work/Plan.md) [[Plan]]';
  assert.strictEqual(
    relink(t, 'x.md', ['work/Plan.md'], ['Goal.md'], 'work/Plan.md', 'Goal.md'),
    '![[Plan.png]] ![p](Plan.png) ![m](Goal.md) [[Goal]]',
  );
}
// a new picture's name and kind
assert.strictEqual(safeName('..a/b:c|d#[1]'), 'a-b-c-d--1-');
assert.strictEqual(safeName(' con'), 'picture');
assert.strictEqual(safeName('😀'.repeat(90)), 'picture');
const bytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
assert.strictEqual(pictureKind(bytes('\x89PNG\r\n\x1a\n')), 'png');
assert.strictEqual(pictureKind(bytes('RIFF\x0a\0\0\0WEBPVP8 ')), 'webp');
assert.strictEqual(pictureKind(bytes('\0\0\0\x20ftypavif\0\0\0\0')), 'avif');
assert.strictEqual(pictureKind(bytes('<svg xmlns="x"/>')), null);
// crafted text is read in time that grows with its length, not its square
for (const s of [
  '![',
  '](',
  '![](',
  '![](a(',
  '![](a ',
  '![](a "',
  '![](<',
  '![[',
  '![a](b(c)',
  '![](a\t\t\t',
  '![[a|',
]) {
  const t = s.repeat(200_000 / s.length),
    t0 = performance.now();
  picturesIn(t);
  linksIn(t);
  assert.ok(performance.now() - t0 < 1000, `${s} took ${performance.now() - t0} ms`);
}

// a code block ends at its own mark only: as many of the same or more, as deep in quotes
{
  const seen = (t: string) => [...linksIn(t), ...picturesIn(t)].map((l) => l.target).join();
  assert.strictEqual(seen('```\n~~~\n[[a]]\n```\n[[b]]'), 'b');
  assert.strictEqual(seen('````\n```\n![[a.png]]\n```\n````\n![[b.png]]'), 'b.png');
  assert.strictEqual(seen('> ```\n> [[a]]\n> ```\n> [[b]]'), 'b');
  assert.strictEqual(seen('> ```\n> [[a]]\n\n[[b]]'), 'b'); // its quote ended, so it did
  assert.strictEqual(seen('```\n> ```\n[[a]]\n```\n[[b]]'), 'b');
  assert.strictEqual(seen('```js\n[[a]]\n``` x\n[[a]]\n```\n[[b]]'), 'b');
  assert.strictEqual(seen('``` a ``` [[b]]'), 'b'); // a code span
}

// an ä from a Mac's file name is two characters, typed it is one: the same name
assert.strictEqual(
  resolve({ target: 'N\u00e4yt\u00f6.png' }, '', ['images/Na\u0308yto\u0308.png'], ''),
  'images/Na\u0308yto\u0308.png',
);
