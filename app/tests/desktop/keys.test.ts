// Run: node tests/desktop/keys.test.ts
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { type Keyring, keyringFor, mergeKept, pack, unpack, Vault } from '../../desktop/keys.ts';
import type { Store } from '../../web/api.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dude-keys-')),
  file = path.join(dir, 'accounts.json'),
  picks = path.join(dir, 'keys.json'),
  TOKENS = JSON.stringify([{ email: 'me@x.fi', provider: 'microsoft', refresh: 'rt-ä€-secret' }]);

// a keyring that can come and go; what it writes starts like Chromium's (v11)
let up = false;
const ring: Keyring = {
  get available() {
    return up;
  },
  encrypt: (t) => Buffer.from(`v11${Buffer.from(t).toString('base64')}`),
  decrypt: (b) => {
    if (!up) {
      throw new Error('no keyring');
    }
    return Buffer.from(b.toString().slice(3), 'base64').toString();
  },
};
const fresh = (linux = true) => {
  const v = new Vault(file, ring, linux);
  return { v, text: v.open() };
};
const raw = () => fs.readFileSync(file, 'utf8');
const reset = () => fs.rmSync(dir, { recursive: true, force: true });

// Linux, no keyring, a plain file from before: it still opens as it is, nothing is rewritten, and the start asks
reset();
fs.mkdirSync(dir);
fs.writeFileSync(file, TOKENS);
let { v, text } = fresh();
assert.strictEqual(text, TOKENS);
assert.strictEqual(raw(), TOKENS);
assert.deepStrictEqual(v.status(), {
  store: 'plain',
  ring: false,
  locked: false,
  lost: false,
  aside: false,
  fromPlain: false,
  ask: true,
  choices: ['passphrase', 'plain'],
});
v.save(TOKENS); // a renewed token before anything is picked: plain, as before
assert.strictEqual(raw(), TOKENS);

// macOS and Windows never ask
assert.strictEqual(fresh(false).v.status().ask, false);
assert.deepStrictEqual(fresh(false).v.status().choices, []);

// a passphrase: the tokens move under it without a new sign-in, no plain copy is left, and each start waits for it
({ v } = fresh());
await assert.rejects(v.choose('passphrase', TOKENS, ''), /need passphrase/);
await v.choose('passphrase', TOKENS, 'correct horse');
assert.strictEqual(v.status().fromPlain, true); // AJ14: moved off plain text, as picked
assert.ok(!raw().includes('rt-'), 'the token shows through');
assert.deepStrictEqual(Object.keys(JSON.parse(raw())), ['v', 'kdf', 'N', 'r', 'p', 'salt', 'iv', 'tag', 'data']);
assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['accounts.json', 'keys.json']);
({ v, text } = fresh());
assert.strictEqual(text, null);
assert.deepStrictEqual([v.status().locked, v.status().ask, v.status().store], [true, false, 'passphrase']);
const locked = raw();
v.save('[]'); // nothing written over it while it waits
assert.strictEqual(raw(), locked);
await assert.rejects(v.choose('plain', '[]'), /locked/);
await assert.rejects(v.unlock('wrong horse'), /wrong passphrase/);
assert.strictEqual(await v.unlock('correct horse'), TOKENS);
assert.strictEqual(v.status().locked, false);
v.save(TOKENS.replace('rt-', 'rt2-')); // a renewed token: under the same passphrase
assert.ok(!raw().includes('rt2-'));
({ v } = fresh());
assert.strictEqual(await v.unlock('correct horse'), TOKENS.replace('rt-', 'rt2-'));

// a changed salt or cost reads as a wrong passphrase, not as some other text
const s = JSON.parse(raw());
fs.writeFileSync(file, JSON.stringify({ ...s, N: s.N / 2 }));
await assert.rejects(fresh().v.unlock('correct horse'), /wrong passphrase/);
fs.writeFileSync(file, JSON.stringify({ ...s, v: 2 }));
await assert.rejects(fresh().v.unlock('correct horse'), /unknown kind/);
fs.writeFileSync(file, JSON.stringify(s));

// AJ16: a tag cut short opens nothing; AJ17: a file cut short says so, not a JSON error
const tag4 = Buffer.from(s.tag, 'base64').subarray(0, 4).toString('base64');
fs.writeFileSync(file, JSON.stringify({ ...s, tag: tag4 }));
await assert.rejects(fresh().v.unlock('correct horse'), /wrong passphrase/);
fs.writeFileSync(file, JSON.stringify(s).slice(0, 40));
await assert.rejects(fresh().v.unlock('correct horse'), /^Error: sign-in file broken\. forgot: sign in again\.$/);
fs.writeFileSync(file, JSON.stringify(s));

// AJ19: no account left (the last signed out) is no file: no start asks a passphrase to open nothing
({ v } = fresh());
await v.unlock('correct horse');
v.save('[]');
assert.ok(!fs.existsSync(file));
v.save(TOKENS); // signed in again in the same run: under the passphrase
assert.ok(!raw().includes('rt-'));
// AJ18: a way to keep it that isn't one is refused, not written as plain text
await assert.rejects(v.choose('x' as Store, TOKENS), /no such way/);
assert.ok(!raw().includes('rt-'));

// forgot: the sign-in goes, and the start asks again
({ v } = fresh());
v.forget();
assert.ok(!fs.existsSync(file) && !fs.existsSync(picks));
assert.deepStrictEqual([fresh().text, fresh().v.status().ask], [null, true]);

// AJ15: an empty file (a power cut after a rename) is no file: the start asks how to keep it, not for a keyring
fs.writeFileSync(file, '');
({ v, text } = fresh());
assert.deepStrictEqual([text, v.status().lost, v.status().ask, v.status().store], [null, false, true, 'plain']);
fs.rmSync(file);

// plain text picked: kept so, asked no more
await v.choose('plain', TOKENS);
assert.strictEqual(raw(), TOKENS);
assert.deepStrictEqual([fresh().text, fresh().v.status().ask], [TOKENS, false]);
// AK18: a save of the sign-in as it is writes nothing; a changed one is on the disk before it goes in (fsync), so a
// power cut after the rename leaves it whole, not empty
({ v } = fresh());
const ino = fs.statSync(file).ino;
v.save(TOKENS);
assert.strictEqual(fs.statSync(file).ino, ino, 'written again');
const wfs = fs.writeFileSync,
  flushed: unknown[] = [];
fs.writeFileSync = ((f: string, d: string, o?: { flush?: boolean }) => {
  flushed.push(o?.flush);
  wfs(f, d, o);
}) as typeof fs.writeFileSync;
v.save(TOKENS.replace('rt-', 'rt7-'));
fs.writeFileSync = wfs;
assert.deepStrictEqual([flushed, raw()], [[true], TOKENS.replace('rt-', 'rt7-')]);
v.save(TOKENS);

// a keyring that answers now: a plain file from before goes into it at start (nothing picked), still signed in
fs.rmSync(picks);
up = true;
({ v, text } = fresh());
assert.strictEqual(text, TOKENS);
assert.ok(raw().startsWith('v11'));
assert.deepStrictEqual(
  [v.status().store, v.status().ask, v.status().choices, v.status().fromPlain],
  ['keyring', false, ['keyring', 'passphrase', 'plain'], true], // AJ14: and backups from before still hold it
);
assert.strictEqual(fresh().v.status().fromPlain, false);
// the keyring gone at a start: asked, with what happened, and its file is not written over
up = false;
({ v, text } = fresh());
const inRing = raw();
assert.deepStrictEqual([text, v.status().lost, v.status().ask], [null, true, true]);
v.save('[]');
assert.strictEqual(raw(), inRing);
up = true;
assert.strictEqual(fresh().text, TOKENS);

// a new file that reads back wrong: the old one comes back, and nothing changes
const broken: Keyring = { ...ring, available: true, encrypt: () => Buffer.from('v11garbage') };
({ v } = fresh());
const bad = new Vault(file, broken, true);
bad.open();
await assert.rejects(bad.choose('keyring', TOKENS), /reads back wrong|Invalid|no keyring/);
assert.strictEqual(raw(), inRing);
assert.deepStrictEqual(fs.readdirSync(dir), ['accounts.json']); // no temp file or copy left

// AJ10: a plain file moving into a keyring that can't read back what it wrote stays as it was, and opens next start
reset();
fs.mkdirSync(dir);
fs.writeFileSync(file, TOKENS);
const deaf: Keyring = {
  available: true,
  encrypt: ring.encrypt,
  decrypt: () => {
    throw new Error('no read back');
  },
};
assert.strictEqual(new Vault(file, deaf, true).open(), TOKENS);
assert.strictEqual(raw(), TOKENS);
assert.strictEqual(new Vault(file, deaf, true).open(), TOKENS);
assert.deepStrictEqual(fs.readdirSync(dir), ['accounts.json']); // no temp file or copy left
// AM6: a save there throws, so a sign-in or sign-out that isn't kept says so (main logs it only after a mail call that
// worked, AK19); the file stays
const dv = new Vault(file, deaf, true);
dv.open();
assert.throws(() => dv.save(TOKENS.replace('rt-', 'rt9-')), /no read back/);
assert.strictEqual(raw(), TOKENS);
assert.deepStrictEqual(fs.readdirSync(dir), ['accounts.json']);
// AJ11: a switch off the passphrase cut short after the new file went in: a pick of passphrase with a file it doesn't
// lock has nothing to unlock, and a renewed token still saves
fs.writeFileSync(picks, JSON.stringify({ store: 'passphrase' }));
up = false;
({ v, text } = fresh());
assert.deepStrictEqual([text, v.status().locked], [TOKENS, false]);
v.save(TOKENS.replace('rt-', 'rt3-'));
assert.strictEqual(raw(), TOKENS.replace('rt-', 'rt3-'));

// AJ1: a keyring that answers with another key (a reset keyring, another keyring, another machine): the file it can't
// read is set aside, not deleted, and a new sign-in saves; said once. On Linux and elsewhere
const other: Keyring = {
  available: true,
  encrypt: (t) => Buffer.from(`v12${Buffer.from(t).toString('base64')}`),
  decrypt: (b) => {
    if (!b.toString().startsWith('v12')) {
      throw new Error('another key');
    }
    return Buffer.from(b.toString().slice(3), 'base64').toString();
  },
};
const unread = `${file}.unread`,
  ringFile = ring.encrypt(TOKENS).toString();
for (const linux of [true, false]) {
  reset();
  fs.mkdirSync(dir);
  fs.writeFileSync(file, ringFile);
  v = new Vault(file, other, linux);
  assert.strictEqual(v.open(), null);
  assert.deepStrictEqual([v.status().aside, v.status().lost, v.status().ask], [true, false, false]);
  assert.strictEqual(fs.readFileSync(unread, 'utf8'), ringFile);
  v.save(TOKENS.replace('rt-', 'rt4-')); // the new sign-in
  v = new Vault(file, other, linux);
  assert.strictEqual(v.open(), TOKENS.replace('rt-', 'rt4-'));
  assert.strictEqual(v.status().aside, false);
}
// none there, and the keyring reads the one set aside again (it was late, or locked, that start): it comes back
fs.rmSync(file);
up = true;
assert.strictEqual(new Vault(file, ring, true).open(), TOKENS);
assert.ok(!fs.existsSync(unread));
// the keyring late at a start, then P or T: its file is set aside, not written over
up = false;
({ v } = fresh());
assert.strictEqual(v.status().lost, true);
await v.choose('plain', '[]');
assert.strictEqual(fs.readFileSync(unread, 'utf8'), ringFile);
assert.ok(!fs.existsSync(file));
// AK3: then a sign-in, and a sign-out of the last account, ends the sign-in set aside too: no start brings it back
v.save(TOKENS.replace('rt-', 'rt5-'));
up = true;
assert.strictEqual(fresh().text, TOKENS.replace('rt-', 'rt5-'));
fresh().v.save('[]');
assert.deepStrictEqual([fresh().text, fs.existsSync(unread)], [null, false]);
// and so does forgot.
fs.writeFileSync(file, TOKENS);
fs.writeFileSync(unread, ringFile);
fresh().v.forget();
assert.deepStrictEqual([fresh().text, fs.existsSync(unread)], [null, false]);
// a keyring whose key went back to the one the set-aside file was written with: that file opens, and the other is set
// aside in its place, not lost
fs.writeFileSync(file, ringFile);
fs.writeFileSync(unread, other.encrypt(TOKENS.replace('rt-', 'rt6-')));
v = new Vault(file, other, true);
assert.deepStrictEqual([v.open(), v.status().aside], [TOKENS.replace('rt-', 'rt6-'), false]);
assert.strictEqual(fs.readFileSync(unread, 'utf8'), ringFile);
assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['accounts.json', 'accounts.json.unread']); // no copy left
// AM8: a crash at any step of that swap leaves no file that forgot. misses
for (let k = 1; k <= 3; k++) {
  fs.writeFileSync(file, ringFile);
  fs.writeFileSync(unread, other.encrypt(TOKENS));
  const { renameSync, writeFileSync } = fs;
  let n = 0;
  const step =
    <F extends (...a: never[]) => unknown>(f: F) =>
    (...a: Parameters<F>) => {
      if (++n === k) {
        throw new Error('crash');
      }
      return f(...a);
    };
  Object.assign(fs, { renameSync: step(renameSync), writeFileSync: step(writeFileSync) });
  try {
    new Vault(file, other, true).open();
  } catch {}
  Object.assign(fs, { renameSync, writeFileSync });
  new Vault(file, other, true).forget();
  assert.deepStrictEqual(fs.readdirSync(dir), [], `crash at step ${k}`);
}

// Chromium's own pick stays on KDE, and the bus is not asked there; elsewhere a keyring on the bus is asked for by name:
// the Secret Service running or started on demand, KDE's wallet only running (AJ9: one merely installed opens its own
// setup at start)
const asked: string[] = [];
const bus =
  (running: string[], startable: string[] = []) =>
  (m: 'ListNames' | 'ListActivatableNames') => {
    asked.push(m);
    return m === 'ListNames' ? running : startable;
  };
const names = ['org.freedesktop.DBus', 'org.freedesktop.secrets', 'org.kde.kwalletd6'];
assert.strictEqual(keyringFor({ XDG_CURRENT_DESKTOP: 'sway' }, bus(names)), 'gnome-libsecret');
assert.strictEqual(
  keyringFor({ XDG_CURRENT_DESKTOP: 'sway' }, bus(['x'], ['org.freedesktop.secrets'])),
  'gnome-libsecret',
);
assert.strictEqual(keyringFor({ XDG_CURRENT_DESKTOP: 'sway' }, bus(names.slice(2))), 'kwallet6');
assert.strictEqual(keyringFor({ XDG_CURRENT_DESKTOP: 'i3' }, bus(['org.kde.kwalletd5'])), 'kwallet5');
assert.strictEqual(
  keyringFor({ XDG_CURRENT_DESKTOP: 'sway' }, bus([], ['org.kde.kwalletd5', 'org.kde.kwalletd6'])),
  null,
);
assert.strictEqual(keyringFor({ XDG_CURRENT_DESKTOP: 'Hyprland' }, bus(['org.freedesktop.DBus'])), null);
assert.strictEqual(keyringFor({ XDG_CURRENT_DESKTOP: 'ubuntu:GNOME' }, bus(names)), 'gnome-libsecret'); // Chromium's own pick
asked.length = 0;
assert.strictEqual(keyringFor({ XDG_CURRENT_DESKTOP: 'KDE' }, bus(names)), null);
assert.strictEqual(keyringFor({ DESKTOP_SESSION: 'plasma' }, bus(names)), null);
assert.deepStrictEqual(asked, []);

// The OpenRouter key and the notes server's password ride in the sign-in file as its last entries: kept the way the
// sign-in is, in no file of their own. Only the password: the server's URL and user are in notes-server.json
{
  const a = { email: 'me@x.fi', provider: 'microsoft' },
    k = (aiKey: string, davPass = '') => ({ aiKey, davPass }),
    both = pack([a], k('sk-or-1'));
  assert.strictEqual(pack([], k('')), '[]'); // no account and no key: no file
  assert.notStrictEqual(pack([], k('sk-or-1')), '[]'); // the key alone keeps it
  assert.notStrictEqual(pack([], k('', 'pw')), '[]'); // the password alone too
  assert.strictEqual(pack([a], k('')), JSON.stringify([a]));
  assert.strictEqual(pack([a], k('', 'pw')), JSON.stringify([a, { webdav: 'pw' }]));
  assert.ok(both.startsWith('[')); // a plain file still reads as plain
  assert.deepStrictEqual(unpack(both), { list: [a], aiKey: 'sk-or-1', davPass: '' });
  assert.deepStrictEqual(unpack(pack([a], k('k', 'pw'))), { list: [a], aiKey: 'k', davPass: 'pw' });
  assert.deepStrictEqual(unpack(pack([], k('sk-or-1'))), { list: [], aiKey: 'sk-or-1', davPass: '' });
  // a file from before sync: no password in it
  assert.deepStrictEqual(unpack(JSON.stringify([a, { openrouter: 'k' }])), { list: [a], aiKey: 'k', davPass: '' });
  assert.deepStrictEqual(unpack('[{"webdav":1}]'), { list: [], aiKey: '', davPass: '' });
  for (const t of [null, 'x', '{}']) {
    assert.deepStrictEqual(unpack(t), { list: [], aiKey: '', davPass: '' });
  }
  reset();
  fs.mkdirSync(dir);
  up = false;
  // AS2: no keyring and nothing picked (the start's ask closed), on Linux or elsewhere: the key is not kept, as it would
  // go plain; plain text picked: it is
  fs.writeFileSync(file, TOKENS);
  ({ v } = fresh());
  assert.deepStrictEqual([v.status().ask, v.keepsKey, fresh(false).v.keepsKey], [true, false, false]);
  await v.choose('plain', both);
  assert.deepStrictEqual([v.status().ask, v.keepsKey], [false, true]);
  ({ v } = fresh());
  await v.choose('passphrase', both, 'pw');
  assert.ok(!raw().includes('sk-or-1'));
  ({ v } = fresh());
  assert.strictEqual(v.keepsKey, false); // not unlocked yet: a save writes nothing
  assert.deepStrictEqual(unpack(await v.unlock('pw')), { list: [a], aiKey: 'sk-or-1', davPass: '' });
  assert.strictEqual(v.keepsKey, true);
  up = true;
  await v.choose('keyring', both);
  assert.ok(!raw().includes('sk-or-1'));
  up = false;
  ({ v } = fresh()); // its keyring does not answer: lost, and a save writes nothing
  assert.deepStrictEqual([v.status().lost, v.keepsKey], [true, false]);
  up = true;
  assert.strictEqual(unpack(fresh().text).aiKey, 'sk-or-1');
  // AS1: with a key set, a sign-out of the last account still ends the sign-in set aside (AK3); a key saved before any
  // sign-in leaves it, for a keyring that reads it later
  for (const signIn of [true, false]) {
    reset();
    fs.mkdirSync(dir);
    fs.writeFileSync(file, ringFile);
    v = new Vault(file, other, true);
    v.open();
    if (signIn) {
      v.save(pack([a], k('sk-or-1')));
    }
    v.save(pack([], k('sk-or-1')));
    assert.strictEqual(fs.existsSync(unread), !signIn, signIn ? 'set-aside sign-in kept' : 'set-aside sign-in gone');
  }
}

reset();
console.log('keys ok');

// unlock: memory (set or cleared) wins over the file, null (untouched) takes the file
{
  const k = (aiKey: string | null, davPass: string | null) => ({ aiKey, davPass });
  const f = (aiKey: string, davPass: string) => ({ aiKey, davPass });
  assert.deepStrictEqual(mergeKept(k(null, 'new'), f('sk', 'old')), { aiKey: 'sk', davPass: 'new', save: true });
  assert.deepStrictEqual(mergeKept(k(null, null), f('sk', 'old')), { aiKey: 'sk', davPass: 'old', save: false });
  assert.deepStrictEqual(mergeKept(k(null, null), f('', '')), { aiKey: '', davPass: '', save: false });
  assert.deepStrictEqual(mergeKept(k('', ''), f('sk', 'old')), { aiKey: '', davPass: '', save: true }, 'cleared stays');
  assert.deepStrictEqual(mergeKept(k('', null), f('sk', 'old')), { aiKey: '', davPass: 'old', save: true });
  assert.strictEqual(mergeKept(k('sk', 'old'), f('sk', 'old')).save, false);
}
