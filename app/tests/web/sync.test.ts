// The notes sync status in one line, as Settings shows it and a stop or pause is toasted (sync.ts syncLine).
import assert from 'node:assert';
import type { SyncStatus } from '../../web/api.ts';
import { fakeModules } from '../desktop/fake-modules.ts';

fakeModules({
  './core.ts':
    "export const S = {}, change = (f) => f(), toast = () => {}, fold = (s) => s.toLowerCase(), fmtTime = (t) => new Date(t).toISOString().slice(11, 16) + ' PM', MONTHS = [];",
  './notes.ts': 'export const N = {}, applyDiff = () => {}, noteErr = String;',
  './layer.tsx': 'export const openCmd = () => {};',
});
const { syncLine, plainWarn } = await import('../../web/app/sync.ts');

const base: SyncStatus = {
  on: true,
  url: 'https://nas.example/notes/',
  user: 'me',
  pass: true,
  kept: 'keyring',
  state: 'idle',
  said: null,
  last: null,
  skipped: [],
  trash: 0,
  unread: null,
};
const line = (s: Partial<SyncStatus>) => syncLine({ ...base, ...s });

assert.strictEqual(line({}), ''); // never synced, nothing said
assert.strictEqual(line({ last: Date.UTC(2026, 0, 1, 14, 2) }), 'synced 14:02 pm.');
assert.strictEqual(line({ state: 'syncing' }), 'syncing.');
assert.strictEqual(
  line({ state: 'paused', said: 'WOULD_TRASH', trash: 14 }),
  'sync paused: would trash 14 notes or pictures. run Sync Notes to go on.',
);
assert.strictEqual(line({ state: 'stopped', said: 'WRONG_PASSWORD' }), 'wrong password. sync stopped.');
assert.strictEqual(line({ state: 'stopped', said: 'NEED_PASSWORD' }), 'need password.');
assert.strictEqual(line({ state: 'stopped', said: 'BAD_URL' }), 'server folder: no login, ? or # in it.');
assert.strictEqual(line({ state: 'stopped' }), 'sync stopped.');
assert.strictEqual(line({ state: 'waiting' }), 'sync fail. try again soon.');
assert.strictEqual(
  line({ state: 'waiting', said: 'NOTES_PARTIAL', unread: 'work' }),
  'folder not readable: work. sync waits.',
);
assert.strictEqual(line({ state: 'waiting', said: 'NOTES_PARTIAL' }), 'notes folder not readable. sync waits.');
// a word from main wins over the state's own line
assert.strictEqual(line({ state: 'syncing', said: 'OFFLINE', last: 1 }), 'offline. try again soon.');

// a kept http URL off this computer: the password goes in clear, said in Settings. Loopback and https say nothing
for (const u of [
  'http://192.168.1.10:3923/notes/',
  'http://nas.local/notes/',
  'http://100.64.0.1/n/',
  'http://10.0.0.2/',
  'http://127.nas.example/', // a name, not loopback
]) {
  assert.strictEqual(plainWarn(u), 'http: password goes in clear. use https.', u);
}
for (const u of [
  'https://nas.example/notes/',
  'http://localhost:3923/notes/',
  'http://127.0.0.1:3923/',
  'http://[::1]/',
  '',
  'nope',
]) {
  assert.strictEqual(plainWarn(u), '', u);
}
assert.strictEqual(
  line({ state: 'stopped', said: 'NEW_FOLDER', on: false }),
  'new notes folder. sync off. turn on again to sync it.',
);
