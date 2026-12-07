import assert from 'node:assert';
import { langFor } from '../../web/langs.ts';

for (const k of [
  'js',
  'TS',
  'tsx',
  'python',
  'py',
  'java',
  'c',
  'c++',
  'rust',
  'go',
  'sql',
  'json',
  'html',
  'css',
  'bash',
  'sh',
  'yaml',
  'yml',
  'md',
]) {
  assert.ok(langFor(k), k);
}
assert.strictEqual(langFor(''), null);
assert.strictEqual(langFor('brainfuck'), null);
assert.strictEqual(langFor(' py '), langFor('python'));
