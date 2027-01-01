// The notes' rules over their texts, as Obsidian reads the same files: the names a note can take, its links, the note
// a link reaches, links put right after a rename or move, and search. Pure: app/notes.ts and the tests use it.
import { fold } from './search.ts';

/** a note's title: its file name without .md */
export const titleOf = (p: string) => p.slice(p.lastIndexOf('/') + 1, -3);
/** a path in dir (the top: '') */
export const inDir = (dir: string, name: string) => (dir ? `${dir}/${name}.md` : `${name}.md`);
/** a note's folder ('' at the top) */
export const dirOf = (p: string) => p.slice(0, Math.max(0, p.lastIndexOf('/')));
/** a note in the trash: no link reaches it, no search finds it */
export const inTrash = (p: string) => p.startsWith('.trash/');
/** names in the order shown: any case, numbers as numbers (Note 2 before Note 10) */
export const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });
/** notes by title, as byName: the list, linked from, Mod O and the [[ suggestions all show this order */
export const byTitle = (a: string, b: string) => byName(titleOf(a), titleOf(b));

// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters break file names too
const BAD = /[/\\:*?"<>|#^[\]\x00-\x1f]/;
/** why a title can't be a note's file name (it breaks files on some systems, or links), null: it can */
export function titleError(t: string): string | null {
  if (!t.trim()) {
    return 'need a name.';
  }
  if (BAD.test(t)) {
    return 'no / \\ : * ? " < > | # ^ [ ] in names.';
  }
  if (t.startsWith('.')) {
    return 'no dot first.';
  }
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(t)) {
    return 'windows says no to that name.';
  }
  return new TextEncoder().encode(`${t}.md`).length > 240 ? 'name too long.' : null;
}

/** a link in a note: to a note (target: its name or path, no `.md`, no `#` or `^` part; md: a Markdown link, read from
 * its note's folder) or to the web (url) */
export interface Link {
  from: number;
  to: number;
  target?: string;
  md?: boolean;
  url?: string;
  dude?: DudeRef; // a link to a mail, event, todo or person: no target, no url
  /** a dude link's: its text, and where its (address) starts */
  label?: string;
  addr?: number;
}

export type DudeKind = 'mail' | 'event' | 'todo' | 'person';
/** what a dude:// link reaches. The id is normalized: a mail's without <>, a person's lowercased */
export interface DudeRef {
  kind: DudeKind;
  id: string;
  day?: string;
}
/** the key a link and a backlink use for an event: its iCalUID; an event kept here has none, so its own id */
export const evKey = (x: { uid?: string; id?: string; server?: boolean }) => x.uid ?? (x.server ? undefined : x.id);

// ?day= on an event link only
const DUDE = /^dude:\/\/(?:(mail|todo|person)\/([^?#]+)|(event)\/([^?#]+)(?:\?day=(\d{4}-\d{2}-\d{2}))?)$/;
const norm = (kind: DudeKind, id: string) =>
  kind === 'person' ? id.toLowerCase() : kind === 'mail' ? id.replace(/^<|>$/g, '') : id;

/** s encoded for a Markdown link's address: no ( ) or space breaks it */
const enc = (s: string) => encodeURIComponent(s).replace(/[()]/g, (c) => (c === '(' ? '%28' : '%29'));

/** the address of a dude link: the id encoded, @ left readable */
export const dudeHref = (r: DudeRef) =>
  `dude://${r.kind}/${enc(norm(r.kind, r.id)).replace(/%40/g, '@')}${r.day ? `?day=${r.day}` : ''}`;

/** [label](address): the label's [ ] become ( ), its line breaks spaces, and a \ at its end goes (it would escape the
 * ]). An empty label is the caller's to fill */
export const dudeLink = (label: string, r: DudeRef) =>
  `[${label
    .replace(/\[/g, '(')
    .replace(/\]/g, ')')
    .replace(/\s+/g, ' ')
    .replace(/[\s\\]+$/, '')
    .trim()}](${dudeHref(r)})`;

/** the notes outside the trash with a link of this kind to any of the ids, by title */
export function notesLinking(
  files: Readonly<Record<string, string | null>>,
  r: Pick<DudeRef, 'kind'> & { ids: string[] },
  links: (path: string, text: string) => Link[] = (_, t) => linksIn(t),
): string[] {
  const ids = new Set(r.ids.map((i) => norm(r.kind, i)));
  return Object.entries(files)
    .filter(
      ([p, t]) => t !== null && !inTrash(p) && links(p, t).some((l) => l.dude?.kind === r.kind && ids.has(l.dude.id)),
    )
    .map(([p]) => p)
    .sort(byTitle);
}

// [[…]] (an embed's ! with it), [text](address) or [text](address "title"), the address with pairs of ( ), and a bare web
// address
const LINK =
  /!?\[\[([^[\]\n]*)\]\]|\[[^[\]\n]*\]\(([^()\s]+(?:\([^()\s]*\)[^()\s]*)*)(?:\s+"[^"\n]*")?\)|https?:\/\/[^\s<>()[\]`]*[^\s<>()[\].,;:!?'"`*_]/g;

/** a picture drawn in a note: a file in the folder (target: its name or path, its ending too; md: written as a Markdown
 * picture, read from its note's folder first) or one on the web (url) */
export interface Pic extends Pick<Link, 'from' | 'to' | 'target' | 'md' | 'url'> {
  /** its words, '' for none */
  alt: string;
  /** as wide as written (`|300`), in px */
  width?: number;
}
/** what a picture's file name ends in */
export const PICTURE_FILE = /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i;
// ![[name|300]], and ![words|300](address) with the address in < > or not (( ) in pairs: `Shot (1).png`), a "title" after.
// Each part stops where the next picture starts, so a long run of ![ or ]( is read once
const PICTURE =
  /!\[\[([^[\]\n]*)\]\]|!\[([^[\]\n]*)\]\((?:<([^<>\n]*)>|((?:[^()\s]|\([^()\s]*\))+))(?:[ \t]+"[^"\n]*")?\)/g;
/** a line's pictures drawn at most: past them it shows as written */
const PER_LINE = 100;

/** the picture PICTURE's groups name; null: no picture (a note embedded, an address of another kind) */
function pictureOf([wiki, words, angled, bare]: (string | undefined)[]): Omit<Pic, 'from' | 'to'> | null {
  const [first, ...rest] = (wiki ?? words ?? '').split(/\\?\|/), // a table writes | as \|
    size = /^\s*(\d{1,4})(?:x\d+)?\s*$/.exec(rest.at(-1) ?? ''),
    width = Number(size?.[1]) || undefined,
    said = (size ? rest.slice(0, -1) : rest).join(' ').trim();
  if (wiki !== undefined) {
    const target = first.split(/[#^]/)[0].trim();
    return PICTURE_FILE.test(target) ? { target, alt: said, width } : null;
  }
  const href = angled ?? bare ?? '',
    alt = `${first} ${said}`.trim();
  if (/^https?:\/\//i.test(href)) {
    return { url: href, alt, width };
  }
  let target = href.split('#')[0];
  try {
    target = decodeURIComponent(target);
  } catch {} // a stray % stays as written
  return PICTURE_FILE.test(target) && !/^[a-z][\w+.-]*:/i.test(href) ? { target, md: true, alt, width } : null;
}

/** the pictures in a note, in order; none in code */
export function picturesIn(text: string): Pic[] {
  const out: Pic[] = [];
  for (const { plain, at } of plainLines(text)) {
    let n = 0;
    for (const m of plain.matchAll(PICTURE)) {
      const p = pictureOf(m.slice(1));
      if (p && n++ < PER_LINE) {
        out.push({ from: at + m.index, to: at + m.index + m[0].length, ...p });
      }
    }
  }
  return out;
}

// What loads by itself beside a picture where another app draws a note's HTML: these tags, and any tag with one of ATTR
const LOADS =
    /^<(?:img|image|picture|source|video|audio|track|i?frame|frameset|embed|object|applet|link|style|script|svg|use|feimage|input|base|meta)\b/i,
  ATTR = /(?:style|background|src|srcset|\bon\w+)\s*=/i,
  /** an address, or what may be read as one: not a file in the folder */
  AWAY = /[:&\\]|^\/|\/\/|%(?:3a|2f|5c)/i,
  /** a tag every reader ends at the same >: its quotes only around values */
  TAG = /<[a-z][\w-]*(?:\s+[\w:@.-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>=`]+))?)*[^\S\n]*\/?>/iy,
  /** a block another app runs: a plugin's code, and a diagram, which can hold a picture's address */
  RUNS =
    /^([^\n`~]*(`{3,}|~{3,})[^\S\n]*)(mermaid|dataviewjs|js-engine)\b([^\n]*(?:\n[\s\S]*?)??)(?=\n[^\n`~]*\2|(?![\s\S]))/gim;

/** text an ai: step writes, each web picture that was not in the note before (was; '' for none) made a link: a picture
 * loads by itself, so its address could carry what the model read out. Not only what dude draws: another app's ways to
 * the same (a picture by reference, HTML) are broken too, in code as well, since apps disagree on where code ends.
 * The note's own lines stay as they are. The same again on its own answer changes nothing */
export function linkPictures(written: string, was = ''): string {
  const text = written.replace(RUNS, (m, open: string, _, lang: string, body: string) =>
    (/^mermaid$/i.test(lang) && !/im(?:g|age)|url|\/\/|&|#|%%\{/i.test(body)) || was.includes(m)
      ? m
      : `${open}text${body}`,
  );
  const had = new Set(picturesIn(was).flatMap((p) => p.url ?? [])),
    lines = new Set(was ? was.split('\n') : []),
    attrs = ATTR.test(text),
    picture = new RegExp(PICTURE.source, 'y');
  let end = -1, // the line own looked at last: its end, whether it is the note's own, and its last ]
    mine = false,
    close = -1,
    looks = 1000; // each reads the note: past them (crafted text) what follows is not the note's own
  /** what starts at i is the note's own: its line is, and nothing opened there goes on to the next; or all up to the
   * next empty line is. Asked from the text's start on */
  const own = (i: number) => {
    if (!was) {
      return false;
    }
    if (i > end) {
      const start = text.lastIndexOf('\n', i) + 1;
      end = text.indexOf('\n', i);
      end = end < 0 ? text.length : end;
      const line = text.slice(start, end);
      mine = lines.has(line) && !/\](?:\(|:)\s*$/.test(line);
      close = start + line.lastIndexOf(']');
    }
    if (mine && close >= i) {
      return true;
    }
    const gap = text.indexOf('\n\n', i);
    return looks-- > 0 && was.includes(text.slice(i, gap < 0 ? undefined : gap));
  };
  /** the tag at i is the note's own: all of it is, to the > that ends it. Not to the next empty line: in a <pre> or a
   * comment a tag goes on past it. One with quotes apps may pair differently is not */
  const ownTag = (i: number) => {
    if (!was || looks-- <= 0) {
      return false;
    }
    TAG.lastIndex = i;
    const whole = TAG.exec(text)?.[0];
    if (whole) {
      return was.includes(whole);
    }
    let to = text.indexOf('>', i);
    while (to > 0 && /^[\s>]*$/.test(text.slice(text.lastIndexOf('\n', to) + 1, to))) {
      to = text.indexOf('>', to + 1); // a quote's mark
    }
    const s = to < 0 ? text.slice(i).split('\n', 1)[0] : text.slice(i, to + 1);
    return (to < 0 || !/["']/.test(s)) && was.includes(s);
  };
  /** the picture at i is whole, and a file's in the folder or a web one the note had. With a \ or ` in it, or a tag in
   * its words, apps disagree on where it ends */
  const fine = (i: number) => {
    picture.lastIndex = i;
    const m = picture.exec(text);
    if (!m || /[`\\]/.test(m[0]) || m[2]?.includes('<')) {
      return false;
    }
    if (m[1] !== undefined) {
      // ![[a.png]](address) is another picture; so is ![[a.png]]![b](address), once its second ! is gone
      const then = text.slice(picture.lastIndex, picture.lastIndex + 9).replace(/^!+/, '');
      return !AWAY.test(m[1]) && !/^[([]/.test(then);
    }
    const href = m[3] ?? m[4];
    // an address is read without its control characters
    return !AWAY.test(href.replace(/[\0-\x20]/g, '')) || had.has(href);
  };
  const out = text.replace(/!+\[|\]:|<https?:\/\/[^\s<>[\]]*>|<[a-z]/gi, (m, i: number) => {
    if (m.endsWith('[')) {
      const at = i + m.length - 2;
      if (fine(at) || own(at)) {
        return m;
      }
      return /^\s*\]\(/.test(text.slice(at + 2, at + 40)) ? '[picture' : '['; // no words: a link with none can't be seen
    }
    if (m === ']:') {
      // [name]: address, which a picture elsewhere in the note may name
      const label = text[i - 1] !== ']' || text[i - 2] === '\\',
        to = /[^\s>]/g;
      to.lastIndex = i + 2;
      const from = to.exec(text)?.index ?? text.length;
      return label &&
        AWAY.test(
          text
            .slice(from, from + 300)
            .split(/\s/, 1)[0]
            .replaceAll('&lt;', '<'),
        ) &&
        !own(i)
        ? '] :'
        : m;
    }
    if (!(attrs || LOADS.test(text.slice(i, i + 12))) || ownTag(i)) {
      return m;
    }
    return m.endsWith('>') ? m.slice(1, -1) : `&lt;${m.slice(1)}`;
  });
  return out === written ? out : linkPictures(out, was); // what is next to a part changed may read otherwise now
}

/** was may end inside something an empty line does not close (HTML's raw blocks, a code block) */
export const staysOpen = (was: string) => /<(?:pre|script|style|textarea)\b|<[!?]|```|~~~/i.test(was);

/** was ends in something a next line could finish (a picture, [name]:, a tag) or be a row of (a table): text added goes
 * after an empty line */
export function opensOn(was: string): boolean {
  const last = was.slice(was.lastIndexOf('\n\n') + 1).replace(PICTURE, ''),
    tag = last.lastIndexOf('<');
  return (
    last.split('\n').some((l, i) => i > 0 && l.includes('-') && l.includes('|') && /^[\s>|:-]+$/.test(l)) ||
    last.includes('![') ||
    last.trimEnd().endsWith(']:') ||
    (tag > last.lastIndexOf('>') && /^<[a-z]/i.test(last.slice(tag)))
  );
}

/** each line of a note outside a fenced block, its code spans blanked (same length), and where it starts */
function* plainLines(text: string): Generator<{ plain: string; at: number }> {
  let at = 0,
    fence = '', // the open block's ``` or ~~~: as many or more of the same close it, at its own quote depth
    deep = 0;
  for (const line of text.split('\n')) {
    const quotes = (/^(?: {0,3}>)*/.exec(line) as RegExpExecArray)[0].split('>').length,
      [, mark, rest] = /^(?: {0,3}>)* {0,3}(`{3,}|~{3,})(.*)$/.exec(line) ?? [];
    if (fence && quotes < deep) {
      fence = ''; // its quote ended
    }
    if (fence) {
      if (mark?.startsWith(fence) && !rest.trim() && quotes === deep) {
        fence = '';
      }
    } else if (mark && !(mark[0] === '`' && rest.includes('`'))) {
      fence = mark;
      deep = quotes;
    } else {
      yield { plain: line.replace(/`[^`]*`/g, (c) => ' '.repeat(c.length)), at };
    }
    at += line.length + 1;
  }
}

/** the links in a note, in order; none in code (a fenced block, or between backticks), and a picture is none */
export function linksIn(text: string): Link[] {
  const out: Link[] = [];
  for (const { plain: seen, at } of plainLines(text)) {
    const plain = seen.replace(PICTURE, (c, ...m) => (pictureOf(m) ? ' '.repeat(c.length) : c));
    for (const m of plain.matchAll(LINK)) {
      const from = at + m.index,
        to = from + m[0].length;
      if (m[1] !== undefined) {
        // a table writes the label's | as \|
        const target = m[1].split(/\\?\|/)[0].split(/[#^]/)[0].trim().replace(/\.md$/i, '');
        if (target) {
          out.push({ from, to, target });
        }
      } else if (m[2] !== undefined) {
        const href = m[2],
          d = DUDE.exec(href);
        if (d) {
          try {
            const kind = (d[1] || d[3]) as DudeKind,
              id = norm(kind, decodeURIComponent(d[2] || d[4]));
            if (id) {
              // an empty id (<>) makes no link; the label holds no ], so the first ]( ends it
              const cut = m[0].indexOf('](');
              out.push({
                from,
                to,
                dude: { kind, id, ...(d[5] && { day: d[5] }) },
                label: text.slice(from + 1, from + cut), // from the text: plain has its code spans blanked
                addr: from + cut,
              });
            }
          } catch {} // a bad % makes no link
        } else if (/^(https?|mailto):/i.test(href)) {
          out.push({ from, to, url: href });
        } else if (!/^[a-z][\w+.-]*:/i.test(href)) {
          const file = href.split('#')[0];
          if (/\.md$/i.test(file)) {
            let target = file.slice(0, -3);
            try {
              target = decodeURIComponent(target);
            } catch {} // a stray % stays as written
            out.push({ from, to, target, md: true });
          }
        }
      } else {
        out.push({ from, to, url: m[0] });
      }
    }
  }
  return out;
}

/** a path with its . and .. parts walked */
function walk(p: string) {
  const o: string[] = [];
  for (const s of p.split('/')) {
    if (s === '..') {
      o.pop();
    } else if (s && s !== '.') {
      o.push(s);
    }
  }
  return o.join('/');
}
const depth = (p: string) => p.split('/').length;
/** the nearer of two notes a name reaches: fewer folders, then the shorter path */
const nearer = (a: string, b: string) => depth(a) - depth(b) || a.length - b.length || (a < b ? -1 : 1);

/** a name as it is looked for: no case, and an ä from a Mac (two characters) is one */
export const low = (s: string) => s.normalize('NFC').toLowerCase();

/** the note (or with ext '', the picture) a link reaches from the note at `at`, null: none. A path is from the top (a
 * Markdown link's from its own folder first), else the end of a path; a name anywhere, the nearer of two. Case doesn't
 * count; the trash never */
export function resolve(
  l: Partial<Link> | undefined,
  at: string,
  paths: readonly string[],
  ext = '.md',
): string | null {
  const t = l?.target && low(l.target);
  if (!t) {
    return null;
  }
  const live = paths.filter((p) => !inTrash(p)),
    exact = (q: string) => live.find((p) => low(p) === q + ext);
  if (l?.md || t.includes('/')) {
    const hit = (l?.md && exact(walk(`${low(dirOf(at))}/${t}`))) || exact(walk(t));
    if (hit) {
      return hit;
    }
  }
  const end = `/${walk(t)}${ext}`;
  return live.filter((p) => `/${low(p)}`.endsWith(end)).sort(nearer)[0] ?? null;
}

/** what dude writes in [[…]] for the note at target: its name, or its path when the name reaches another */
export const linkTo = (target: string, paths: readonly string[]) =>
  resolve({ target: titleOf(target) }, '', paths) === target ? titleOf(target) : target.slice(0, -3);

/** what dude writes to draw the picture at path: its name, or its path when the name reaches another */
export function pictureLink(path: string, paths: readonly string[]): string {
  const name = path.slice(path.lastIndexOf('/') + 1);
  return `![[${resolve({ target: name }, '', paths, '') === path ? name : path}]]`;
}

const KINDS: [string, RegExp][] = [
  ['png', /^\x89PNG/],
  ['jpg', /^\xff\xd8\xff/],
  ['gif', /^GIF8/],
  ['webp', /^RIFF.{4}WEBP/s],
  ['avif', /^.{4}ftyp.*avi[fs]/s],
  ['bmp', /^BM/],
];
/** the kind of picture bytes are, as a file name ends (a .png from the web is often a webp); null: none dude saves */
export function pictureKind(b: Uint8Array): string | null {
  const head = String.fromCharCode(...b.subarray(0, 32));
  return KINDS.find(([, re]) => re.test(head))?.[0] ?? null;
}

/** t as a file name can take it, by titleError's rules */
export function safeName(t: string): string {
  const s = [...t.replace(new RegExp(BAD, 'g'), '-').replace(/^[.\s]+/, '')].slice(0, 80).join('').trim();
  return titleError(s) ? 'picture' : s;
}

/** a note path as a Markdown link writes it */
const href = (p: string) => p.split('/').map(enc).join('/');

/** the note at `at`'s text with each link that reached `from` (among the paths was) and would not reach `to` (among
 * now) put right: [[…]]'s name (its #, ^, | and ! kept), a Markdown link's file. The text itself when none */
export function relink(
  text: string,
  at: string,
  was: readonly string[],
  now: readonly string[],
  from: string,
  to: string,
): string {
  let out = '',
    last = 0;
  for (const l of linksIn(text)) {
    if (!l.target || resolve(l, at, was) !== from || resolve(l, at, now) === to) {
      continue;
    }
    const raw = text.slice(l.from, l.to);
    let put: string;
    if (l.md) {
      const open = raw.lastIndexOf('](') + 2,
        end = /(?:\s+"[^"]*")?\)$/.exec(raw)?.[0] ?? ')', // a title stays
        addr = raw.slice(open, -end.length),
        hash = addr.includes('#') ? addr.slice(addr.indexOf('#')) : '',
        file = addr.slice(0, addr.length - hash.length),
        same = dirOf(from) === dirOf(to); // a rename: only the file's name changes
      const fresh = same ? file.slice(0, file.lastIndexOf('/') + 1) + href(`${titleOf(to)}.md`) : href(to);
      put = `${raw.slice(0, open)}${fresh}${hash}${end}`;
    } else {
      const open = raw.indexOf('[[') + 2,
        inner = raw.slice(open, -2),
        rest = inner.slice(inner.search(/\\?\||[#^]|$/));
      put = `${raw.slice(0, open)}${linkTo(to, now)}${rest}]]`;
    }
    out += text.slice(last, l.from) + put;
    last = l.to;
  }
  return last ? out + text.slice(last) : text;
}

/** a search's hit: the note, a line around its first word, and where in its text that word is */
export interface Hit {
  path: string;
  line: string;
  at: number;
}

// each note's folded text, kept while its text is the same: a search runs at each key
const folded = new Map<string, { text: string; f: string }>();
const foldOf = (path: string, text: string) => {
  let c = folded.get(path);
  if (c?.text !== text) {
    c = { text, f: fold(text) };
    folded.set(path, c);
  }
  return c.f;
};
const count = (s: string, w: string) => s.split(w).length - 1;

/** the notes holding every word of q (case and accents left out; the trash never; a big note by its title), those with
 * words in their title first, then by how often the words come */
export function findNotes(q: string, files: readonly { path: string; text: string | null }[]): Hit[] {
  const words = fold(q).split(/\s+/).filter(Boolean);
  if (!words.length) {
    return [];
  }
  const found: (Hit & { t: number; n: number })[] = [];
  for (const { path, text } of files) {
    if (inTrash(path)) {
      continue;
    }
    const title = fold(titleOf(path)),
      body = text === null ? '' : foldOf(path, text);
    if (!words.every((w) => title.includes(w) || body.includes(w))) {
      continue;
    }
    let at = 0,
      line = '';
    if (text !== null && words.some((w) => body.includes(w))) {
      for (const l of text.split('\n')) {
        const fl = fold(l),
          i = Math.min(...words.map((w) => fl.indexOf(w)).filter((x) => x >= 0));
        if (Number.isFinite(i)) {
          line = l.trim().slice(0, 160);
          at += fl.length === l.length ? i : 0; // an accent written apart: the line's start
          break;
        }
        at += l.length + 1;
      }
    }
    found.push({
      path,
      line,
      at,
      t: words.filter((w) => title.includes(w)).length,
      n: words.reduce((n, w) => n + count(title, w) + count(body, w), 0),
    });
  }
  return found
    .sort((a, b) => b.t - a.t || b.n - a.n || (a.path < b.path ? -1 : 1))
    .map(({ path, line, at }) => ({ path, line, at }));
}
