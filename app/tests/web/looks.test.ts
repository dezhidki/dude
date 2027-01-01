// Run: node tests/web/looks.test.ts
// The looks worker (looks-worker.ts) and the window's side of it (looks.ts), in a node worker thread behind the Web
// Worker API: what a box shows, what a mail sends, and that no answer is waited on past 1 s.
import assert from 'node:assert';
import { MessageChannel, Worker as NodeWorker } from 'node:worker_threads';
import { answer, type Marks } from '../../web/looks-worker.ts';
import { toHtml } from '../../web/markdown.ts';

// the box's looks of a text: each styled stretch as 'text:class'
const looks = (doc: string) => {
  const m = answer({ marks: doc }) as Marks,
    out: string[] = [];
  for (let i = 0; i < m.toks.length; i += 3) {
    out.push(`${doc.slice(m.toks[i], m.toks[i + 1])}:${m.cls[m.toks[i + 2] as number]}`);
  }
  return out;
};
const has = (doc: string, ...want: string[]) => {
  const got = looks(doc);
  for (const w of want) {
    assert.ok(got.includes(w), `${JSON.stringify(doc)}: no ${w} in ${got.join(' ')}`);
  }
};
// markdown marks, dimmed; a link's text link-coloured, its URL dimmed
has(
  '**b** and *i* and `c`',
  'b:md-strong',
  '**:md-strong md-dim',
  'i:md-em',
  '*:md-em md-dim',
  'c:md-mono',
  '`:md-dim',
);
has('# Head', '#:md-h1 md-dim', ' Head:md-h1');
has(
  '[site](https://a.fi) and https://b.fi',
  'site:md-link',
  '[:md-link md-dim',
  'https://a.fi:md-link md-dim',
  'https://b.fi:md-link',
);
// a note's live view: each piece as 'text:what' and, where it isn't the piece itself, what shows it raw
const live = (doc: string) => {
  const { live: l = [], cls } = answer({ marks: doc, live: true }) as Marks,
    out: string[] = [];
  for (let i = 0; i < l.length; i += 5) {
    const [a, b, raw] = [doc.slice(l[i], l[i + 1]), cls[l[i + 4] as number], doc.slice(l[i + 2], l[i + 3])];
    out.push(`${a}:${b}${raw === a ? '' : ` in ${raw}`}`);
  }
  return out;
};
const draws = (doc: string, ...want: string[]) => assert.deepStrictEqual(live(doc), want, JSON.stringify(doc));
assert.strictEqual((answer({ marks: '**b**' }) as Marks).live, undefined); // not asked: a mail's box pays nothing
draws('**b *i***', '**:hide in **b *i***', '*:hide in *i*', '*:hide in *i*', '**:hide in **b *i***');
draws('~~s~~', '~~s~~:md-strike', '~~:hide in ~~s~~', '~~:hide in ~~s~~');
draws('`c`', '`c`:md-code', '`:hide in `c`', '`:hide in `c`');
// a heading's marks go with their spaces, and its whole line shows them
draws('#  a b ##', '#  :hide in #  a b ##', ' ##:hide in #  a b ##');
// a quote's first > has the line's own bar; one further in, or in a list, gets one
draws('> a\n> > b', '> :hide in > a', '> :hide in > > b', '> :bar in > > b');
// a list's marker and the space after it are a column of their own, and so is what it is set in by
draws('- > q', '- :md-li1 in -', '-:bullet', ' :hide in -', '> :bar in - > q');
draws('1. b\n\n---', '1. :md-li1 in 1.', '---:rule');
draws(
  '- a\n    - b',
  ...['- :md-li1 in -', '-:bullet', ' :hide in -'],
  ...['    :md-ind in -', '- :md-li2 in -', '-:bullet', ' :hide in -'],
);
assert.ok(
  live(Array.from({ length: 9 }, (_, i) => `${'  '.repeat(i)}- a`).join('\n')).every((x) => !/md-li[7-9]/.test(x)),
);
draws(
  '- [x] b\n1. [ ] c',
  ...['- [x] :md-li1 in - [x]', '- [x]:box', ' b:md-done in - [x]', ' :hide in - [x]'],
  ...['1. :md-li1 in 1.', '[ ]:box', ' c:md-done in [ ]', ' :hide in [ ]'],
);
assert.ok(live('> - [x] q').includes('- [x]:box'));
draws('```js\nx\n```', '```:hide in ```js\nx\n```', 'js:md-lang', '```:hide in ```js\nx\n```');
draws('[a](b_(c) "t")', '[:hide in [a](b_(c) "t")', '](b_(c) "t"):hide in [a](b_(c) "t")');
draws('[[a]] [[a|b]]', '[[:hide in [[a]]', ']]:hide in [[a]]', '[[a|:hide in [[a|b]]', ']]:hide in [[a|b]]');
// left as written: a link with no words, one broken over lines, a picture, what is no link, and code
for (const doc of ['[](u)', '[[a|]]', '[a](\nu)', '![a *b*](c)', '![[p.png]]', '[a][b]', '<b>x</b>']) {
  draws(doc);
}
// no piece crosses a line, as a box can't draw one that does
for (const doc of ['`a\nb`', '~~a\nb~~', '- [x] a\n  b', '-\n  [ ] a', '[a\nb](c)']) {
  assert.ok(
    !live(doc).some((x) => (x.split(/:(?=[a-z-]+(?: in |$))/)[0] as string).includes('\n')),
    JSON.stringify(doc),
  );
}
// a known language's code is coloured, in a quote and a list too, where its lines' > and indent are not code
has('```js\nlet a = "s"; // c\n```', 'let:hl-kw', '"s":hl-str', '// c:hl-com');
has('> ```js\n> let a = 1;\n> let b = 2;\n> ```', 'let:hl-kw', '1:hl-num', '2:hl-num');
assert.strictEqual(looks('> ```js\n> let a = 1;\n> let b = 2;\n> ```').filter((l) => l === 'let:hl-kw').length, 2);
has('- ```py\n  def f(): pass\n  ```', 'def:hl-kw');
has('```ts\nlet a: Foo\n```', 'Foo:hl-type');
// HTML, and the JS in it
has('<div onclick="f(1)">x</div>', 'div:hl-tag', '1:hl-num');
// in code, an escape and a template's ${ } are their string's colour, not gaps in it (colour-bench 9.2); a markdown \*
// is no string
has(`\`\`\`js\nlet s = \`a \${b}\\n\`;\n\`\`\``, '${:hl-str', '}:hl-str', '\\n`:hl-str');
for (const lang of ['js', 'py', 'rust']) {
  has(`\`\`\`${lang}\ns = "a\\tb"\n\`\`\``, '"a\\tb":hl-str'); // one run, no gap
}
assert.ok(!looks('a \\*b\\* c').some((l) => l.includes('hl-')));
// AO17: nor in a md fence, in the box or in sent mail: markdown's \* is its own text, not a string's escape
assert.ok(!looks('```md\na \\*b\\* c \\@ \\(\n```').some((l) => l.includes('hl-str')));
assert.ok(!toHtml('```markdown\na \\*b\\* c\n```').includes('#38721c'));
assert.ok(toHtml('```js\nlet s = "a\\nb";\n```').includes('<span style="color:#38721c">&quot;a\\nb&quot;</span>'));
// nothing in code is dimmed as a markdown mark: a decorator's @ in a page's script keeps its code look
assert.ok(!looks('<script>\n@dec class A {}\n</script>').some((l) => l.includes('md-dim')));
// a block comment over two quoted lines is coloured on both, not on the > between
assert.deepStrictEqual(
  looks('> ```js\n> /* a\n> b */\n> ```').filter((l) => l.endsWith('hl-com')),
  ['/* a\n:hl-com', 'b */:hl-com'],
);
// an unknown language, and a yaml tree too deep to build, stay plain
assert.ok(!looks('```nope\nlet a\n```').some((l) => l.includes('hl-')));
assert.doesNotThrow(() => answer({ marks: `\`\`\`yaml\n${'['.repeat(1500)}\n\`\`\`` }));
// sent HTML is toHtml's
assert.strictEqual(answer({ html: 'a **b**\n```js\nlet a\n```' }), toHtml('a **b**\n```js\nlet a\n```'));
// a URL pasted over a selection makes a link in markdown only: not in a known language's code, nor over a link
const link = (doc: string, from: number, to: number) => answer({ link: doc, from, to });
assert.strictEqual(link('see this', 4, 8), true);
assert.strictEqual(link('```js\nlet a\n```', 10, 11), false);
assert.strictEqual(link('```\nlet a\n```', 8, 9), true); // a fence of no language is markdown to lang-markdown too
assert.strictEqual(link('[a](https://b.fi) c', 1, 2), false);
assert.strictEqual(link('**a b** c', 2, 5), true);
assert.strictEqual(link('**a b** c', 4, 9), false); // crosses the bold's end
assert.strictEqual(link('<div>x</div>', 5, 6), false); // HTML is not markdown

// The window's side, with the real worker in a thread
const boot = `
const { parentPort } = require('node:worker_threads');
const held = [];
globalThis.postMessage = (m, o) => parentPort.postMessage(m, o?.transfer);
parentPort.on('message', (data) => (globalThis.onmessage ? globalThis.onmessage({ data }) : held.push(data)));
import(${JSON.stringify(new URL('../../web/looks-worker.ts', import.meta.url).href)}).then(() => {
  parentPort.postMessage('up');
  for (const data of held) globalThis.onmessage({ data });
});`;
let started = 0,
  up = () => {};
const first = new Promise<void>((done) => {
  up = done;
}); // the first worker loaded: in node that takes 0.1 s to seconds on a busy machine (the app's bundle loads in 80 ms)
const posted: [number, unknown][] = []; // [which worker, what was asked]
globalThis.Worker = class {
  w = new NodeWorker(boot, { eval: true });
  onmessage: ((e: { data: unknown }) => void) | null = null;
  n = ++started;
  constructor() {
    this.w.on('message', (data) => (data === 'up' ? up() : this.onmessage?.({ data })));
  }
  postMessage(m: unknown) {
    posted.push([this.n, (m as { ask: unknown }).ask]);
    this.w.postMessage(m);
  }
  terminate() {
    void this.w.terminate();
  }
} as unknown as typeof Worker;
const { html, marks } = await import('../../web/looks.ts');
await first;

assert.strictEqual(await html('a **b**'), toHtml('a **b**'));
assert.ok(((await marks('**b**')) as Marks).cls.includes('md-strong'));
assert.strictEqual(started, 1);

// Code whose Lezer parse takes seconds (each froze the window for 0.3 s to minutes before the worker), all asked at once:
// each answer is null 1 s after it was asked, and its mail goes as plain text. A job asked meanwhile goes to a new
// worker, inside its own 1 s. Then every worker is ended (else node waits on it).
const rep = (u: string, n = 200_000) => u.repeat(Math.ceil(n / u.length)).slice(0, n);
const q = (s: string, d = 1) => s.replace(/^/gm, `${'>'.repeat(d)} `);
const f = (lang: string, body: string) => `\`\`\`${lang}\n${body}\n\`\`\``;
const fences = (k: number, lang: string, body: string) => Array(k).fill(f(lang, body)).join('\n');
const cpu0 = process.threadCpuUsage(), // AO12: the window's own thread, which a 1 s timer on it can't see freeze
  t0 = performance.now(),
  slow = [
    q(f('js', rep('(*'))), // Lezer's error recovery: 64 KB took 32 s
    q(fences(100, 'js', rep('--...', 2000))),
    q(f('ts', rep('--='))), // a stack 2800 deep
    q(f('js', rep('+'))),
    q(f('js', rep('-'))),
    q(f('md', rep(']*'))), // lezer-markdown: one step per paragraph, 128 KB took 25 s
    q(fences(99, 'md', rep(']*', 2000))),
    q(`${f('js', rep('+', 9000))}\n${fences(95, 'md', rep(']*', 2000))}`),
    q(f('md', rep('>'))), // its quotes nested 5000 deep overflowed the stack
  ].map((s) => html(s).then((out) => [s, out, performance.now() - t0] as const)),
  box = marks(rep(']*')).then((out) => [']*', out, performance.now() - t0] as const), // the same in a box
  later = new Promise<readonly [string | null, number]>((done) =>
    setTimeout(() => {
      const t = performance.now();
      void html('a **b**').then((out) => done([out, performance.now() - t]));
    }, 500),
  ),
  // a 1 s timer set after the jobs': when it fires is when theirs could, on a machine with more work than cores
  due = new Promise<number>((done) => setTimeout(() => done(performance.now() - t0), 1000));
const dueMs = await due,
  { user, system } = process.threadCpuUsage(cpu0);
assert.ok(
  (user + system) / 1000 < 300,
  `the window's thread ran ${Math.round((user + system) / 1000)} ms in that second`,
);
for (const [s, out, ms] of await Promise.all([...slow, box])) {
  assert.strictEqual(out, null, JSON.stringify(s.slice(0, 20)));
  assert.ok(
    ms < dueMs + 150,
    `${JSON.stringify(s.slice(0, 20))}: answered after ${Math.round(ms)} ms, a 1 s timer at ${Math.round(dueMs)}`,
  );
}
// the job asked meanwhile went to a new worker, with what was left of its own 1 s: answered there, or (that worker still
// starting on a busy machine) null at its own deadline, never at the slow jobs'
const [again, againMs] = await later;
assert.ok(
  again === toHtml('a **b**') || (again === null && againMs >= 995),
  `answered ${again} after ${Math.round(againMs)} ms`,
);
assert.ok(started > 1, 'a slow job ended its worker');
assert.ok(
  posted.some(([n, a]) => n > 1 && (a as { html?: string }).html === 'a **b**'),
  'not asked again of a new worker',
);
// AL6: a worker that fails to load (its file missing from a build) answers its jobs at once, not each at its deadline
globalThis.Worker = class {
  onerror: ((e: unknown) => void) | null = null;
  constructor() {
    setTimeout(() => this.onerror?.({ message: 'no such file' }), 10);
  }
  postMessage() {}
  terminate() {}
} as unknown as typeof Worker;
const broken: typeof import('../../web/looks.ts') = await import(`${'../../web/looks.ts'}?broken`), // a fresh copy
  tb = performance.now();
assert.strictEqual(await broken.html('a **b**'), null);
assert.ok(
  performance.now() - tb < 900,
  `a broken worker's job answered after ${Math.round(performance.now() - tb)} ms`,
);
// AO1: the desktop app's window starts no worker: its jobs, those asked before it too, go by the port main sends to the
// looks process (desktop/looks.ts), and a job that runs out stops that process. A crafted text's parse never grows the
// window
let made = 0;
globalThis.Worker = class {
  constructor() {
    made++;
  }
  postMessage() {}
  terminate() {}
} as unknown as typeof Worker;
const onMsg: ((e: unknown) => void)[] = [];
globalThis.window = { mail: {}, addEventListener: (_: string, on: (e: unknown) => void) => onMsg.push(on) } as never;
const desk: typeof import('../../web/looks.ts') = await import(`${'../../web/looks.ts'}?desktop`),
  early = desk.html('a **b**'),
  sent: unknown[] = [],
  { port1, port2 } = new MessageChannel();
port2.on('message', (m: 'stop' | { id: number; ask: { html: string } }) => {
  sent.push(m);
  if (m !== 'stop' && m.ask.html !== 'slow') {
    port2.postMessage({ id: m.id, out: toHtml(m.ask.html) });
  }
});
for (const on of onMsg) {
  on({ source: globalThis.window, data: 'dude:looks', ports: [port1] });
}
assert.strictEqual(await early, toHtml('a **b**'));
assert.strictEqual(await desk.html('slow'), null);
assert.strictEqual(await desk.html('*i*'), toHtml('*i*'));
assert.ok(sent.indexOf('stop') === 2, JSON.stringify(sent)); // after the slow job, before the next
assert.strictEqual(made, 0);
port2.close();
console.log('looks ok', started, 'workers');
process.exit(0);
