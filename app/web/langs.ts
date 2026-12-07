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
import { type Language, StreamLanguage } from '@codemirror/language';
import { shell } from '@codemirror/legacy-modes/mode/shell';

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

function langFor(info: string): Language | null {
  return Object.hasOwn(LANGS, info.trim().toLowerCase()) ? LANGS[info.trim().toLowerCase()] : null;
}

export { langFor };
