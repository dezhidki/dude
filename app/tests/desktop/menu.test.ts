// Run: node tests/desktop/menu.test.ts
import assert from 'node:assert';
import { menuFor } from '../../desktop/menu.ts';

const flags = { canCut: true, canCopy: false, canPaste: true };
const base = { linkURL: '', isEditable: false, selectionText: '', dictionarySuggestions: [], editFlags: flags };
const calls: string[] = [];
const act = {
  open: (u: string) => calls.push(`open ${u}`),
  copy: (t: string) => calls.push(`copy ${t}`),
  replace: (w: string) => calls.push(`replace ${w}`),
};
const labels = (p: object) => menuFor({ ...base, ...p }, act).map((i) => i.label ?? i.type ?? i.role);
const click = (p: object, label: string) => {
  calls.length = 0;
  const item = menuFor({ ...base, ...p }, act).find((i) => i.label === label);
  assert.ok(item);
  (item.click as () => void)();
  return calls[0];
};

assert.deepEqual(labels({ linkURL: 'https://x.y/a' }), ['Open Link', 'Copy Link']);
assert.equal(click({ linkURL: 'https://x.y/a' }, 'Copy Link'), 'copy https://x.y/a');
assert.equal(click({ linkURL: 'https://x.y/a' }, 'Open Link'), 'open https://x.y/a');
assert.equal(click({ linkURL: 'mailto:a@b.c?subject=hi' }, 'Copy Link'), 'copy a@b.c');
const mailto: [string, string][] = [
  ['mailto:j%C3%B6@x.fi', 'jö@x.fi'],
  ['mailto:a%40b.c', 'a@b.c'],
  ['mailto:a@b.c#x', 'a@b.c'],
  ['mailto:?to=a@b.c', 'mailto:?to=a@b.c'],
  ['mailto:', 'mailto:'],
  ['mailto:a@b.c,d@e.f', 'a@b.c,d@e.f'],
  ['mailto:a%ZZ@b.c', 'a%ZZ@b.c'],
];
for (const [url, want] of mailto) {
  assert.equal(click({ linkURL: url }, 'Copy Link'), `copy ${want}`);
}
assert.deepEqual(labels({ linkURL: 'javascript:alert(1)' }), []);
assert.deepEqual(labels({ linkURL: 'file:///etc/passwd' }), []);

const ed = { isEditable: true, dictionarySuggestions: ['the', 'then'] };
assert.deepEqual(labels(ed), ['the', 'then', 'separator', 'Cut', 'Copy', 'Paste']);
assert.equal(click(ed, 'then'), 'replace then');
const items = menuFor({ ...base, ...ed }, act);
assert.deepEqual(
  items.slice(-3).map((i) => i.enabled),
  [true, false, true],
);
assert.deepEqual(labels({ isEditable: true }), ['Cut', 'Copy', 'Paste']);
assert.deepEqual(labels({ linkURL: 'https://x.y', selectionText: 'hi' }), [
  'Open Link',
  'Copy Link',
  'separator',
  'Copy',
]);

assert.deepEqual(labels({ selectionText: ' hi ' }), ['Copy']);
assert.equal(click({ selectionText: ' hi ' }, 'Copy'), 'copy  hi ');
assert.deepEqual(labels({ selectionText: '  ' }), []);
assert.deepEqual(labels({}), []);
