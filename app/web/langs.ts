// The fixed set of languages the writing box and sent mail know, by fence name (```py).
import { cppLanguage } from '@codemirror/lang-cpp';
import { cssLanguage } from '@codemirror/lang-css';
import { goLanguage } from '@codemirror/lang-go';
import { htmlLanguage } from '@codemirror/lang-html';
import { javaLanguage } from '@codemirror/lang-java';
import { javascriptLanguage, jsxLanguage, tsxLanguage, typescriptLanguage } from '@codemirror/lang-javascript';
import { jsonLanguage } from '@codemirror/lang-json';
import { markdownLanguage } from '@codemirror/lang-markdown';
import { pythonLanguage } from '@codemirror/lang-python';
import { rustLanguage } from '@codemirror/lang-rust';
import { StandardSQL } from '@codemirror/lang-sql';
import { yamlLanguage } from '@codemirror/lang-yaml';
import { Language, StreamLanguage } from '@codemirror/language';
import { shell } from '@codemirror/legacy-modes/mode/shell';
import { type Input, NodeType, Parser, type PartialParse, Tree, type TreeFragment } from '@lezer/common';
import { type Tag, tags } from '@lezer/highlight';

const shLanguage = StreamLanguage.define(shell);

const LANGS: Record<string, Language> = {
  js: javascriptLanguage,
  javascript: javascriptLanguage,
  ts: typescriptLanguage,
  typescript: typescriptLanguage,
  jsx: jsxLanguage,
  tsx: tsxLanguage,
  py: pythonLanguage,
  python: pythonLanguage,
  java: javaLanguage,
  c: cppLanguage,
  cpp: cppLanguage,
  'c++': cppLanguage,
  h: cppLanguage,
  hpp: cppLanguage,
  rs: rustLanguage,
  rust: rustLanguage,
  go: goLanguage,
  golang: goLanguage,
  sql: StandardSQL.language,
  json: jsonLanguage,
  html: htmlLanguage,
  css: cssLanguage,
  sh: shLanguage,
  bash: shLanguage,
  shell: shLanguage,
  zsh: shLanguage,
  yaml: yamlLanguage,
  yml: yamlLanguage,
  md: markdownLanguage,
  markdown: markdownLanguage,
};

// Lezer reads a fence of at most FENCE characters. On hostile text one parse step can run for seconds, and no time
// check between steps stops it: lezer-markdown reads a paragraph in one step, in time that grows with its square
// (128 KB of ]* took 25 s), and Lezer cuts an LR stack 2800 deep in one step (0.3 to 0.9 s). Under 2000
// characters no stack gets that deep, and no step of 3,000 patterns in 15 languages took over 90 ms.
const FENCE = 2000;

// A parse that reads at most FENCE characters and never throws: a longer input, or one whose tree is too deep to
// build (1,200 [ in yaml overflow the stack), comes back as one plain node, so the code shows uncoloured.
class Capped extends Parser {
  inner: Parser;
  constructor(inner: Parser) {
    super();
    this.inner = inner;
  }
  createParse(input: Input, fragments: readonly TreeFragment[], ranges: readonly { from: number; to: number }[]) {
    const from = ranges[0].from,
      to = ranges[ranges.length - 1].to;
    let parse: PartialParse | null =
      ranges.reduce((n, r) => n + r.to - r.from, 0) > FENCE ? null : this.inner.createParse(input, fragments, ranges);
    return {
      get parsedPos() {
        return parse ? parse.parsedPos : to;
      },
      get stoppedAt() {
        return parse ? parse.stoppedAt : null;
      },
      stopAt: (pos: number) => parse?.stopAt(pos),
      advance: () => {
        try {
          if (parse) {
            return parse.advance();
          }
        } catch {
          parse = null;
        }
        return new Tree(NodeType.none, [], [], to - from);
      },
    };
  }
}
/** the language with its parse capped as above */
const capLang = (l: Language) => new Language(l.data, new Capped(l.parser), [], l.name);
const capped = new Map([...new Set(Object.values(LANGS))].map((l) => [l, capLang(l)]));

function langFor(info: string): Language | null {
  const k = info.trim().toLowerCase();
  return Object.hasOwn(LANGS, k) ? (capped.get(LANGS[k]) as Language) : null;
}

/** code colours by role: the writing box shows var(--hl-<role>), sent mail the light theme's colour */
const CODE_TAGS: [Tag[], 'kw' | 'str' | 'num' | 'com' | 'fn' | 'type' | 'tag'][] = [
  [
    [
      tags.keyword,
      tags.controlKeyword,
      tags.definitionKeyword,
      tags.moduleKeyword,
      tags.operatorKeyword,
      tags.bool,
      tags.null,
      tags.self,
    ],
    'kw',
  ],
  [[tags.string, tags.special(tags.string), tags.regexp, tags.character], 'str'],
  [[tags.number, tags.integer, tags.float], 'num'],
  [[tags.comment, tags.lineComment, tags.blockComment, tags.docComment], 'com'],
  [
    [
      tags.function(tags.variableName),
      tags.function(tags.propertyName),
      tags.function(tags.definition(tags.variableName)),
    ],
    'fn',
  ],
  [[tags.typeName, tags.className, tags.namespace], 'type'],
  [[tags.tagName, tags.propertyName, tags.attributeName], 'tag'],
];

export { CODE_TAGS, capLang, FENCE, langFor };
