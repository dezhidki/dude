// Run: node tests/web/writes.test.ts
// The screens' rule (core.ts at its store): code after an await writes a store inside change(), which shows it at once
// and bumps what reads ticks(). A setter (set…) called after an await in the same function, outside change(), breaks it.
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { parseAst } from 'rolldown/parseAst';

type Node = { type?: string; async?: boolean; start: number; callee?: { type: string; name?: string } };

const web = path.join(import.meta.dirname, '../../web'),
  found: string[] = [];
for (const f of fs.readdirSync(web, { recursive: true, encoding: 'utf8' }).filter((x) => /\.tsx?$/.test(x))) {
  const src = fs.readFileSync(path.join(web, f), 'utf8');
  // fn: the function this is in, and whether an await came before here; inChange: in change()'s argument
  const visit = (n: unknown, fn: { awaited: boolean } | null, inChange: boolean): void => {
    if (!n || typeof n !== 'object') {
      return;
    }
    const node = n as Node;
    if (/Function/.test(node.type ?? '')) {
      fn = { awaited: false };
      inChange = false;
    }
    if (node.type === 'CallExpression' && node.callee?.type === 'Identifier') {
      const name = node.callee.name ?? '';
      if (name === 'change') {
        inChange = true;
      } else if (fn?.awaited && !inChange && /^set[A-Z]/.test(name) && !/^set(Timeout|Interval)$/.test(name)) {
        found.push(`${f}:${src.slice(0, node.start).split('\n').length} ${name}`);
      }
    }
    for (const v of Object.values(n)) {
      if (Array.isArray(v)) {
        for (const x of v) {
          visit(x, fn, inChange);
        }
      } else {
        visit(v, fn, inChange);
      }
    }
    if (node.type === 'AwaitExpression' && fn) {
      fn.awaited = true;
    }
  };
  visit(parseAst(src, { lang: f.endsWith('x') ? 'tsx' : 'ts' }, f), null, false);
}
assert.deepStrictEqual(found, []);
