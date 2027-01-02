// Run: node tests/desktop/ipcargs.test.ts
// SEC-11: main takes from the window only calls of the shapes they take, and writes a series' rule into a calendar
// request only with its own words and whole numbers.
import assert from 'node:assert';
import type { ArgChecks } from '../../desktop/ipcargs.ts';
import type { Repeat } from '../../web/api.ts';
import { fakeModules } from './fake-modules.ts';

fakeModules({ './oauth.ts': "export const freshToken = async () => 't';" }); // no Electron here
const { callOk, effortOk, noteCallOk, updateCallOk } = await import('../../desktop/ipcargs.ts');
const { recurrenceXml } = await import('../../desktop/ews.ts');
const { gRecurrence } = await import('../../desktop/gcal.ts');

const t = { id: 'INBOX:1', folder: 'INBOX', uids: [1] };
for (const [name, ...args] of [
  ['list', 'inbox'],
  ['thread', t, {}],
  ['act', t, 'copy', 'Work'],
  ['act', t, 'done'],
  ['attachment', 'INBOX', 1, 'a.pdf', 0, 'open', undefined],
  ['attachment', 'INBOX', 1, 'a.pdf', 0, 'save', '<1@x>'],
  ['deleteDraft', null, 'k'],
  ['search', 'q'],
  ['searchServer', 'q'],
  ['mailByMid', '<a@b>'],
  ['signIn', 'google', 'me@gmail.com'],
  ['keepAs', 'plain'],
  ['calRoomsFree', ['room@x.com'], 1, 2],
  ['unread', 3],
  ['accounts'],
  ['ai', { provider: 'claude', model: '', system: 's', turns: [], schema: {} }], // ai.ts checks what's inside
  ['aiStop'],
  ['aiSetup'],
  ['aiKey', 'sk-or-1'],
  ['aiKey', ''],
  ['aiModels', 'openrouter'],
  ['aiModels', 'claude'],
] as [string, ...unknown[]][]) {
  assert.ok(callOk(name, args), `${name} refused`);
}
for (const [name, ...args] of [
  ['signIn', 'microsoft-calendar', 'me@outlook.com'], // the calendar's sign-in goes through calConnect only
  ['signIn', '__proto__', 'x'],
  ['attachment', 'INBOX', 1, 'a.exe', 0, 'run'], // only open or save
  ['act', t, 'expunge'],
  ['thread', 'INBOX:1'],
  ['unread', '3'],
  ['calEvents', '1', 2],
  ['calDetail', { id: 'x' }],
  ['list', 'inbox', 'more'], // one past what it takes
  ['search', 'q', { server: true }],
  ['mailByMid', 42],
  ['mailByMid', null],
  ['toString'],
  ['__proto__'],
  ['nothing'],
  ['ai', 'x'],
  ['ai', [{}]],
  ['aiKey', 3],
  ['aiKey', { key: 'x' }],
  ['aiModels', 'gpt'],
  ['aiStop', 1],
] as [string, ...unknown[]][]) {
  assert.ok(!callOk(name, args), `${name} ${JSON.stringify(args)} taken`);
}

// the notes calls: note paths and texts only, never a folder for main to use (it keeps its own); main checks each path
for (const [name, ...args] of [
  ['open'],
  ['pick'],
  ['useHome'],
  ['write', 'a.md', 't', null],
  ['write', 'work/a.md', 't', 'base'],
  ['create', 'a.md', ''],
  ['mkdir', 'work'],
  ['move', 'a.md', 'work/a.md'],
  ['trash', 'a.md'],
  ['image', 'a.png'],
  ['addImage', 'a.png', new Uint8Array(1)],
  ['syncStatus'],
  ['syncSet', 'u', 'n', 'p'],
  ['syncNow'],
  ['syncOff', true],
  ['noteHistory', 'a.md'],
  ['restoreVersion', 'a.md', 'h'],
] as [string, ...unknown[]][]) {
  assert.ok(noteCallOk(name, args), `notes ${name} refused`);
}
for (const [name, ...args] of [
  ['open', '/home'],
  ['pick', '/etc'],
  ['useHome', '/'],
  ['write', 'a.md', 1, null],
  ['write', 'a.md', 't'], // base left out: null says made new
  ['write', 'a.md', 't', null, 'x'],
  ['create', { path: 'a.md' }, ''],
  ['move', 'a.md'],
  ['trash', ['a.md']],
  ['image'],
  ['addImage', 'a.png', 'bytes'],
  ['addImage', 'a.png', [1]],
  ['saveNow', 'a.md', 't', null], // the quit's own channel, not this one
  ['onChange'],
  ['list'],
  ['__proto__'],
  ['syncSet', 'u', 'n'],
  ['syncOff', 'yes'],
  ['noteHistory', 1],
  ['restoreVersion', 'a.md'],
  ['onSync'],
] as [string, ...unknown[]][]) {
  assert.ok(!noteCallOk(name, args), `notes ${name} ${JSON.stringify(args)} taken`);
}

// a series' rule: text where a number or a word goes never reaches the EWS XML or the RRULE
const t0 = new Date(2026, 0, 5, 9).getTime();
const bad = [
  { every: 'week', interval: '1</t:Interval><t:x>' },
  { every: 'month', interval: 1, nth: { n: '1;RDATE=20260101', day: 'mon' } },
  { every: 'month', interval: 1, monthDay: '9;COUNT=1' },
  { every: 'week', interval: 1, days: ['mon;X=1'] },
  { every: 'day', interval: 1, count: 0 },
  { every: 'day', interval: 1, until: 'x' },
  { every: 'day', interval: 1, skip: ['x'] },
  { every: 'hour', interval: 1 },
  { every: 'day' },
] as unknown as Repeat[];
for (const r of bad) {
  assert.throws(() => recurrenceXml(r, t0), /bad repeat/, JSON.stringify(r));
  assert.throws(() => gRecurrence(r, t0, false, 'Europe/Helsinki'), /bad repeat/, JSON.stringify(r));
}
const good: Repeat[] = [
  { every: 'week', interval: 2, days: ['mon', 'wed'], count: 5 },
  { every: 'month', interval: 1, nth: { n: -1, day: 'fri' }, until: t0 + 90 * 86400e3 },
  { every: 'month', interval: 1, monthDay: 9, skip: [t0] },
];
for (const r of good) {
  assert.ok(recurrenceXml(r, t0).startsWith('<t:Recurrence>'));
  assert.ok(gRecurrence(r, t0, false, 'Europe/Helsinki')[0]?.startsWith('RRULE:'));
}
// AN3: one check per parameter of the call in api.ts, so a parameter added there and not here fails tsc (npm run lint),
// not every such call in the real app ("bad call")
const any = () => true;
// @ts-expect-error signOut takes one
export const short: ArgChecks['signOut'] = [];
// @ts-expect-error signOut takes one, not two
export const long: ArgChecks['signOut'] = [any, any];
export const right: ArgChecks['signOut'] = [any];
// an effort only from the provider's list: what settings sends and main takes. A level kept for Claude Code (xhigh,
// max) is none on OpenRouter after a switch: the field shows default and the run sends none
for (const e of ['low', 'medium', 'high', 'xhigh', 'max']) {
  assert.ok(effortOk('claude', e), e);
  assert.strictEqual(effortOk('openrouter', e), !['xhigh', 'max'].includes(e), e);
}
for (const e of [undefined, '', 'default', 'minimal', 'HIGH', '--x', 2]) {
  assert.ok(!effortOk('claude', e) && !effortOk('openrouter', e), String(e));
}
// EF5: a provider this dude does not know (a later dude's, a hand edit) takes none, and does not throw
assert.strictEqual(effortOk('ollama' as never, 'high'), false);

// an update call takes nothing: the window can't name what main gets or runs
for (const name of ['state', 'check', 'get', 'cancel', 'restart']) {
  assert.ok(updateCallOk(name, []), name);
  assert.ok(!updateCallOk(name, ['https://evil.example/x']), name);
}
assert.ok(!updateCallOk('quit', []));
assert.ok(!updateCallOk('constructor', []));
console.log('ipcargs ok');
