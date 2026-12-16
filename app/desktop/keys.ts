// How your sign-in (accounts.json: the mail and calendar tokens) is kept on disk: by the system keyring, under a
// passphrase you type at each start, or as plain text. The file's first byte says which: a JSON list is plain text, a
// JSON object is passphrase-locked (scrypt, then AES-256-GCM), anything else is the keyring's (Electron's safeStorage).
// What was picked is kept beside it (keys.json). Tested by tests/desktop/keys.test.ts.
import { execFileSync } from 'node:child_process';
import { createCipheriv, createDecipheriv, randomBytes, scrypt } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { KeyStatus, Store } from '../web/api.ts';

/** the system keyring, as Electron's safeStorage gives it */
export interface Keyring {
  readonly available: boolean;
  encrypt(text: string): Buffer;
  decrypt(raw: Buffer): string;
}

type Cost = { N: number; r: number; p: number };

/** a passphrase's key, and the salt and cost it was made with */
interface Lock {
  key: Buffer;
  salt: Buffer;
  cost: Cost;
}

/** a passphrase-locked file, version 1 */
interface Sealed extends Cost {
  v: 1;
  kdf: 'scrypt';
  salt: string;
  iv: string;
  tag: string;
  data: string;
}

// about 128 MiB and a third of a second, once a start
const COST: Cost = { N: 2 ** 17, r: 8, p: 1 };

export const WRONG = 'wrong passphrase';

const kindOf = (raw: Buffer): Store => (raw[0] === 0x5b ? 'plain' : raw[0] === 0x7b ? 'passphrase' : 'keyring'); // [ {

function lock(pass: string, salt = randomBytes(16), cost = COST): Promise<Lock> {
  return new Promise((ok, no) =>
    scrypt(pass.normalize('NFC'), salt, 32, { ...cost, maxmem: 256 * 1024 * 1024 }, (e, key) =>
      e ? no(e) : ok({ key, salt, cost }),
    ),
  );
}

// what the tag vouches for besides the text: a changed cost or salt reads as a wrong passphrase
const aad = (s: Cost & { salt: string }) => Buffer.from(`dude-keys:1:scrypt:${s.N}:${s.r}:${s.p}:${s.salt}`);

function seal(text: string, lk: Lock): Buffer {
  const head = { v: 1 as const, kdf: 'scrypt' as const, ...lk.cost, salt: lk.salt.toString('base64') },
    iv = randomBytes(12),
    c = createCipheriv('aes-256-gcm', lk.key, iv).setAAD(aad(head)),
    data = Buffer.concat([c.update(text, 'utf8'), c.final()]),
    s: Sealed = {
      ...head,
      iv: iv.toString('base64'),
      tag: c.getAuthTag().toString('base64'),
      data: data.toString('base64'),
    };
  return Buffer.from(JSON.stringify(s));
}

function sealed(raw: Buffer): Sealed {
  const s = JSON.parse(raw.toString()) as Sealed;
  if (s.v !== 1 || s.kdf !== 'scrypt') {
    throw new Error(`sign-in file of an unknown kind (${s.v} ${s.kdf}): from a newer dude?`);
  }
  return s;
}

function unseal(raw: Buffer, lk: Lock): string {
  const s = sealed(raw),
    d = createDecipheriv('aes-256-gcm', lk.key, Buffer.from(s.iv, 'base64'))
      .setAAD(aad(s))
      .setAuthTag(Buffer.from(s.tag, 'base64'));
  try {
    return Buffer.concat([d.update(Buffer.from(s.data, 'base64')), d.final()]).toString('utf8');
  } catch {
    throw new Error(WRONG);
  }
}

function decode(raw: Buffer, ring: Keyring, lk?: Lock): string {
  const kind = kindOf(raw);
  if (kind === 'plain') {
    return raw.toString();
  }
  if (kind === 'passphrase') {
    if (!lk) {
      throw new Error('locked');
    }
    return unseal(raw, lk);
  }
  return ring.decrypt(raw);
}

function write(file: string, text: string, how: Store, ring: Keyring, lk?: Lock): void {
  const raw = how === 'keyring' ? ring.encrypt(text) : how === 'passphrase' && lk ? seal(text, lk) : Buffer.from(text);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, raw, { mode: 0o600 });
  fs.renameSync(`${file}.tmp`, file);
}

export class Vault {
  private picked: Store | null = null;
  private kind: Store | null = null; // the file's (null: there is none)
  private lost = false;
  private lk: Lock | undefined;
  private readonly file: string;
  private readonly picks: string;
  private readonly ring: Keyring;
  private readonly linux: boolean;

  constructor(file: string, ring: Keyring, linux = process.platform === 'linux') {
    this.file = file;
    this.picks = path.join(path.dirname(file), 'keys.json');
    this.ring = ring;
    this.linux = linux;
  }

  /** at start: the sign-in's text, or null while it waits for a passphrase or a keyring that does not answer */
  open(): string | null {
    try {
      this.picked = (JSON.parse(fs.readFileSync(this.picks, 'utf8')) as { store: Store }).store;
    } catch {
      this.picked = null;
    }
    let raw: Buffer;
    try {
      raw = fs.readFileSync(this.file);
    } catch {
      this.picked = this.picked === 'passphrase' ? null : this.picked; // its file is gone: there is nothing to unlock
      return null;
    }
    this.kind = kindOf(raw);
    if (this.kind === 'passphrase') {
      this.picked = 'passphrase';
      return null;
    }
    try {
      const text = decode(raw, this.ring);
      this.settle(text);
      return text;
    } catch {
      this.lost = true; // the keyring's, and it does not answer (or another keyring's)
      return null;
    }
  }

  /** the sign-in kept under a passphrase, opened with it */
  async unlock(pass: string): Promise<string> {
    const raw = fs.readFileSync(this.file),
      s = sealed(raw),
      lk = await lock(pass, Buffer.from(s.salt, 'base64'), { N: s.N, r: s.r, p: s.p }),
      text = decode(raw, this.ring, lk);
    this.lk = lk;
    this.settle(text);
    return text;
  }

  save(text: string): void {
    const how = this.how();
    if (how) {
      write(this.file, text, how, this.ring, this.lk);
      this.kind = how;
    }
  }

  /** keep it another way from now on. The old file stays as .bak until the new one reads back the same, and comes
   * back if it doesn't. */
  async choose(store: Store, text: string, pass = ''): Promise<void> {
    if (this.kind === 'passphrase' && !this.lk) {
      throw new Error('locked');
    }
    if (store === 'keyring' && !this.ring.available) {
      throw new Error('no keyring');
    }
    if (store === 'passphrase' && !pass) {
      throw new Error('need passphrase');
    }
    const lk = store === 'passphrase' ? await lock(pass) : undefined,
      bak = `${this.file}.bak`,
      had = fs.existsSync(this.file);
    if (had) {
      fs.copyFileSync(this.file, bak);
    }
    try {
      write(this.file, text, store, this.ring, lk);
      if (decode(fs.readFileSync(this.file), this.ring, lk) !== text) {
        throw new Error('the new sign-in file reads back wrong');
      }
    } catch (e) {
      if (had) {
        fs.renameSync(bak, this.file);
      } else {
        fs.rmSync(this.file, { force: true });
      }
      throw e;
    }
    fs.rmSync(bak, { force: true });
    fs.writeFileSync(this.picks, JSON.stringify({ store }), { mode: 0o600 });
    Object.assign(this, { picked: store, kind: store, lk, lost: false });
  }

  /** a forgotten passphrase: the sign-in goes, and the start asks again */
  forget(): void {
    for (const f of [this.file, `${this.file}.bak`, this.picks]) {
      fs.rmSync(f, { force: true });
    }
    Object.assign(this, { picked: null, kind: null, lk: undefined, lost: false });
  }

  status(): KeyStatus {
    const ring = this.ring.available;
    return {
      store: this.kind ?? this.how() ?? 'plain',
      ring,
      locked: this.kind === 'passphrase' && !this.lk,
      lost: this.lost,
      ask: this.linux && !ring && this.picked !== 'passphrase' && this.picked !== 'plain',
      choices: this.linux ? (['keyring', 'passphrase', 'plain'] as const).filter((s) => s !== 'keyring' || ring) : [],
    };
  }

  /** how a save writes; null: not at all (it would hide the sign-in from the passphrase or keyring that has it) */
  private how(): Store | null {
    const s = this.picked ?? (this.ring.available ? 'keyring' : null);
    if (s === 'keyring') {
      return this.ring.available && !this.lost ? 'keyring' : null;
    }
    if (s === 'passphrase') {
      return this.lk ? 'passphrase' : null;
    }
    return s === 'plain' || this.kind !== 'keyring' ? 'plain' : null; // nothing picked, no keyring: plain, as before
  }

  /** read: it goes the way picked (plain from before, with a keyring now: into it), and an old backup goes */
  private settle(text: string): void {
    const how = this.how();
    if (how && how !== this.kind) {
      try {
        write(this.file, text, how, this.ring, this.lk);
        if (decode(fs.readFileSync(this.file), this.ring, this.lk) === text) {
          this.kind = how;
        } else {
          write(this.file, text, this.kind as Store, this.ring, this.lk);
        }
      } catch {}
    }
    fs.rmSync(`${this.file}.bak`, { force: true });
  }
}

// Chromium picks a keyring by the desktop it knows; any other (sway, i3, Hyprland, MATE, …) gets none, so the sign-in
// would be plain text even with a keyring running. There, the Secret Service (gnome-keyring, KeePassXC, …) or KDE's
// wallet is asked for by name when it is on the session bus. KDE keeps Chromium's pick (its wallet), so a file it wrote
// still opens.
export function keyringFor(env: NodeJS.ProcessEnv, names: string[]): string | null {
  const kde =
    /(^|:)kde($|:)/i.test(env.XDG_CURRENT_DESKTOP || '') ||
    /^(kde|kde4|kde-plasma|plasma)/i.test(env.DESKTOP_SESSION || '') ||
    !!env.KDE_FULL_SESSION;
  if (kde) {
    return null;
  }
  return names.includes('org.freedesktop.secrets')
    ? 'gnome-libsecret'
    : names.includes('org.kde.kwalletd6')
      ? 'kwallet6'
      : names.includes('org.kde.kwalletd5')
        ? 'kwallet5'
        : null;
}

/** the session bus's names, running or started on demand (dbus-send, else gdbus); none if neither answers */
export function busNames(): string[] {
  const ask = (cmd: string, args: string[]) => {
    try {
      return execFileSync(cmd, args, { encoding: 'utf8', timeout: 1500, stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      return null;
    }
  };
  return ['ListNames', 'ListActivatableNames'].flatMap((m) => {
    const call = `org.freedesktop.DBus.${m}`,
      out =
        ask('dbus-send', [
          '--session',
          '--print-reply',
          '--dest=org.freedesktop.DBus',
          '/org/freedesktop/DBus',
          call,
        ]) ??
        ask('gdbus', [
          'call',
          '--session',
          '--dest',
          'org.freedesktop.DBus',
          '--object-path',
          '/org/freedesktop/DBus',
          '--method',
          call,
        ]) ??
        '';
    return [...out.matchAll(/["']([\w.-]+)["']/g)].map((x) => x[1] as string);
  });
}
