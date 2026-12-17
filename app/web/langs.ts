// The fixed set of languages the writing box and sent mail know, by fence name (```py), and codeRuns, which colours
// them. Only the looks worker (looks-worker.ts) loads this: no parse of code runs on the window's thread.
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
import { type Language, StreamLanguage } from '@codemirror/language';
import { shell } from '@codemirror/legacy-modes/mode/shell';
import { highlightTree, styleTags, type Tag, tagHighlighter, tags } from '@lezer/highlight';

const shLanguage = StreamLanguage.define(shell);
const rust = rustLanguage.configure({ props: [styleTags({ Escape: tags.escape })] }); // its \n is tagged as no other's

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
  rs: rust,
  rust,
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

function langFor(info: string): Language | null {
  const k = info.trim().toLowerCase();
  return Object.hasOwn(LANGS, k) ? (LANGS[k] as Language) : null;
}

type Role = 'kw' | 'str' | 'num' | 'com' | 'fn' | 'type' | 'tag';

/** code colours by role: the writing box shows var(--hl-<role>), sent mail the light theme's colour */
const CODE_TAGS: [Tag[], Role][] = [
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

// in code, an escape (\n) and a template's ${ } are their string's colour; not in the box's markdown, where \* is an
// escape too (looks-worker.ts takes CODE_TAGS alone)
const roles = tagHighlighter(
  [...CODE_TAGS, [[tags.escape, tags.special(tags.brace)], 'str'] as const].map(([tag, role]) => ({
    tag,
    class: role,
  })),
);
// a md fence's escape (\*) is markdown's own, its text: no string's colour
const mdRoles = tagHighlighter(CODE_TAGS.map(([tag, role]) => ({ tag, class: role })));

/** code's coloured runs, [from, to, role] in order: none for a language not known here, or for code whose tree is too
 * deep to build or walk. The one code colourer, for a box's code fences (looks-worker.ts) and sent mail's (markdown.ts).
 * No limit on size or time: it runs in the looks worker, where a job past 1 s stops (its box plain, its mail plain text) */
function codeRuns(code: string, info: string): [number, number, Role][] {
  const lang = langFor(info),
    runs: [number, number, Role][] = [];
  if (!lang) {
    return runs;
  }
  try {
    highlightTree(lang.parser.parse(code), lang === markdownLanguage ? mdRoles : roles, (from, to, role) => {
      runs.push([from, to, role as Role]);
    });
  } catch {
    return [];
  }
  return runs;
}

export { CODE_TAGS, codeRuns, langFor };
