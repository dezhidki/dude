// How your sign-in (accounts.json: the mail and calendar tokens) is kept on disk: by the system keyring, under a
// passphrase you type at each start, or as plain text. The file's first byte says which: a JSON list is plain text, a
// JSON object is passphrase-locked (scrypt, then AES-256-GCM), anything else is the keyring's (Electron's safeStorage).
// What was picked is kept beside it (keys.json). The OpenRouter key and the notes server's password ride in the
// same file (pack). Tested by
// tests/desktop/keys.test.ts.
import { execFileSync } from 'node:child_process';
import { createCipheriv, createDecipheriv, randomBytes, scrypt } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { KeyStatus, Store } from '../web/api.ts';
import { writeFile, writeJson } from './files.ts';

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

const WRONG = 'wrong passphrase';
const BROKEN = 'sign-in file broken. forgot: sign in again.';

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
  let s: Sealed;
  try {
    s = JSON.parse(raw.toString());
  } catch {
    throw new Error(BROKEN); // cut short; a changed letter in it reads as a wrong passphrase, which GCM can't tell apart
  }
  if (s.v !== 1 || s.kdf !== 'scrypt') {
    throw new Error(`sign-in file of an unknown kind (${s.v} ${s.kdf}): from a newer dude?`);
  }
  return s;
}

function unseal(raw: Buffer, lk: Lock): string {
  const s = sealed(raw);
  try {
    const d = createDecipheriv('aes-256-gcm', lk.key, Buffer.from(s.iv, 'base64'), { authTagLength: 16 }) // whole tag
      .setAAD(aad(s))
      .setAuthTag(Buffer.from(s.tag, 'base64'));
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

/** text kept the way picked; it goes in only once it reads back the same, so a file that doesn't never replaces one that
 * does. No account is no file: no start asks a passphrase, or a keyring, to open nothing. The file's kind after */
function write(file: string, text: string, how: Store, ring: Keyring, lk?: Lock): Store | null {
  if (text === '[]') {
    fs.rmSync(file, { force: true });
    return null;
  }
  const raw = how === 'keyring' ? ring.encrypt(text) : how === 'passphrase' && lk ? seal(text, lk) : Buffer.from(text);
  writeFile(file, raw, (tmp) => {
    if (decode(fs.readFileSync(tmp), ring, lk) !== text) {
      throw new Error('the new sign-in file reads back wrong');
    }
  });
  return how;
}

/** what the sign-in file holds: the accounts, then the OpenRouter key and the notes server's password as last entries.
 * Still a list, so a plain file still starts with [ ; no account, no key and no password is '[]', which is no file */
export const pack = <A>(list: A[], extra: { aiKey: string; davPass: string }) =>
  JSON.stringify([
    ...list,
    ...(extra.aiKey ? [{ openrouter: extra.aiKey }] : []),
    ...(extra.davPass ? [{ webdav: extra.davPass }] : []),
  ]);

/** on unlock: a key or password the user set or cleared while the vault was locked (memory: a string, '' is cleared)
 * beats the file's; null is untouched since start and takes the file's. save: memory holds something the file does not */
export function mergeKept(
  mem: { aiKey: string | null; davPass: string | null },
  file: { aiKey: string; davPass: string },
) {
  const aiKey = mem.aiKey ?? file.aiKey,
    davPass = mem.davPass ?? file.davPass;
  return { aiKey, davPass, save: aiKey !== file.aiKey || davPass !== file.davPass };
}

/** the accounts, the key and the password, as pack wrote them; a file that doesn't read holds none */
export function unpack<A>(text: string | null): { list: A[]; aiKey: string; davPass: string } {
  let all: unknown;
  try {
    all = JSON.parse(text ?? '[]');
  } catch {}
  const list: unknown[] = Array.isArray(all) ? all : [],
    entry = (name: string) =>
      list.find((x) => typeof x === 'object' && x !== null && name in x) as Record<string, unknown> | undefined,
    k = entry('openrouter'),
    w = entry('webdav');
  return {
    list: list.filter((x) => x !== k && x !== w) as A[],
    aiKey: typeof k?.openrouter === 'string' ? k.openrouter : '',
    davPass: typeof w?.webdav === 'string' ? w.webdav : '',
  };
}

export class Vault {
  private picked: Store | null = null;
  private kind: Store | null = null; // the file's (null: there is none)
  private text: string | null = null; // what it holds, as read or written here
  private lost = false;
  private aside = false;
  private fromPlain = false;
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
    const unread = `${this.file}.unread`;
    if (!fs.existsSync(this.file) && fs.existsSync(unread)) {
      try {
        this.ring.decrypt(fs.readFileSync(unread)); // set aside at a start its keyring was late or locked: it reads now
        fs.renameSync(unread, this.file);
      } catch {}
    }
    let raw: Buffer;
    try {
      raw = fs.readFileSync(this.file);
      if (!raw.length) {
        throw new Error('empty'); // a power cut after a rename: none
      }
    } catch {
      this.picked = this.picked === 'passphrase' ? null : this.picked; // its file is gone: there is nothing to unlock
      return null;
    }
    this.kind = kindOf(raw);
    if (this.kind === 'passphrase') {
      this.picked = 'passphrase';
      return null;
    }
    if (this.picked === 'passphrase') {
      this.picked = null; // a switch off it cut short: its file isn't locked, there is nothing to unlock
    }
    try {
      const text = decode(raw, this.ring);
      this.text = text;
      this.settle(text);
      return text;
    } catch {
      if (this.ring.available) {
        try {
          const back = this.ring.decrypt(fs.readFileSync(unread)); // its key went back to the set-aside file's: swap them
          fs.renameSync(unread, this.file);
          fs.writeFileSync(unread, raw); // no third name for a crash to leave behind: only this, which doesn't read here
          this.text = back;
          this.settle(back);
          return back;
        } catch {}
        this.setAside(); // a keyring that answers with another key: it never reads here, and a new sign-in saves
        this.aside = true;
      } else {
        this.lost = true; // the keyring's, and it does not answer now
      }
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
    this.text = text;
    this.settle(text);
    return text;
  }

  /** the sign-in kept the way picked; as it is already, nothing is written. A write that fails (a keyring that can't
   * read back what it wrote) throws, and the file before stays */
  save(text: string): void {
    const how = this.how();
    if (how && !(text === this.text && how === this.kind)) {
      if (!unpack(text).list.length && unpack(this.text).list.length && this.kind) {
        fs.rmSync(`${this.file}.unread`, { force: true }); // the last account signed out: the set-aside one too
      }
      this.kind = write(this.file, text, how, this.ring, this.lk);
      this.text = text;
    }
  }

  /** keep it another way from now on; the old file stays unless the new one reads back the same */
  async choose(store: Store, text: string, pass = ''): Promise<void> {
    if (this.kind === 'passphrase' && !this.lk) {
      throw new Error('locked');
    }
    if (!['keyring', 'passphrase', 'plain'].includes(store)) {
      throw new Error('no such way to keep it'); // the window asks, and isn't trusted
    }
    if (store === 'keyring' && !this.ring.available) {
      throw new Error('no keyring');
    }
    if (store === 'passphrase' && !pass) {
      throw new Error('need passphrase');
    }
    const lk = store === 'passphrase' ? await lock(pass) : undefined;
    if (this.lost) {
      this.setAside(); // the keyring's, late this start: kept for when it answers
    }
    const kind = write(this.file, text, store, this.ring, lk);
    writeJson(this.picks, { store });
    Object.assign(this, {
      picked: store,
      fromPlain: this.kind === 'plain' && !!kind && kind !== 'plain',
      kind,
      text,
      lk,
      lost: false,
    });
  }

  /** a forgotten passphrase: the sign-in goes, and the start asks again */
  forget(): void {
    for (const f of [this.file, `${this.file}.unread`, this.picks]) {
      fs.rmSync(f, { force: true });
    }
    Object.assign(this, { picked: null, kind: null, text: null, lk: undefined, lost: false });
  }

  /** a save keeps the OpenRouter key now: the way the sign-in is kept, plain text only when picked. False while nothing
   * is picked and there is no keyring (the start's ask not answered), or a passphrase or keyring that has the file
   * doesn't answer: the key stays in memory */
  get keepsKey(): boolean {
    const how = this.how();
    return !!how && (how !== 'plain' || this.picked === 'plain');
  }

  status(): KeyStatus {
    const ring = this.ring.available;
    return {
      store: this.kind ?? this.how() ?? 'plain',
      ring,
      locked: this.kind === 'passphrase' && !this.lk,
      lost: this.lost,
      aside: this.aside,
      fromPlain: this.fromPlain,
      ask: this.linux && !ring && this.picked !== 'passphrase' && this.picked !== 'plain',
      choices: this.linux ? (['keyring', 'passphrase', 'plain'] as const).filter((s) => s !== 'keyring' || ring) : [],
    };
  }

  /** a file no keyring here reads: never deleted, set aside (the newest one), and dude goes on as if there were none */
  private setAside(): void {
    fs.renameSync(this.file, `${this.file}.unread`);
    Object.assign(this, { kind: null, lost: false });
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
    return s === 'plain' || this.kind !== 'keyring' ? 'plain' : null; // nothing picked and no keyring: plain, as sign-in was kept before a way could be picked
  }

  /** read: it goes the way picked (plain from before, with a keyring now: into it), or stays as it was */
  private settle(text: string): void {
    const how = this.how();
    if (how && how !== this.kind) {
      try {
        const was = this.kind;
        this.kind = write(this.file, text, how, this.ring, this.lk);
        this.fromPlain = was === 'plain' && !!this.kind;
      } catch {}
    }
  }
}

type BusList = 'ListNames' | 'ListActivatableNames';

// Chromium picks a keyring by the desktop it knows; any other (sway, i3, Hyprland, MATE, …) gets none, so the sign-in
// would be plain text even with a keyring running. There, the Secret Service (gnome-keyring, KeePassXC, …) running or
// started on demand, or KDE's wallet running, is asked for by name: a wallet merely installed (KDE apps bring it) would
// open its own setup at start. KDE keeps Chromium's pick (its wallet), so a file it wrote still opens; the bus isn't
// asked there.
export function keyringFor(env: NodeJS.ProcessEnv, bus: (list: BusList) => string[]): string | null {
  const kde =
    /(^|:)kde($|:)/i.test(env.XDG_CURRENT_DESKTOP || '') ||
    /^(kde|kde4|kde-plasma|plasma)/i.test(env.DESKTOP_SESSION || '') ||
    !!env.KDE_FULL_SESSION;
  if (kde) {
    return null;
  }
  const running = bus('ListNames');
  return [...running, ...bus('ListActivatableNames')].includes('org.freedesktop.secrets')
    ? 'gnome-libsecret'
    : running.includes('org.kde.kwalletd6')
      ? 'kwallet6'
      : running.includes('org.kde.kwalletd5')
        ? 'kwallet5'
        : null;
}

/** the session bus's names on one list, running or started on demand (dbus-send, else gdbus); none if neither answers */
export function busNames(list: BusList): string[] {
  const ask = (cmd: string, args: string[]) => {
    try {
      return execFileSync(cmd, args, { encoding: 'utf8', timeout: 1500, stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      return null;
    }
  };
  const call = `org.freedesktop.DBus.${list}`,
    out =
      ask('dbus-send', ['--session', '--print-reply', '--dest=org.freedesktop.DBus', '/org/freedesktop/DBus', call]) ??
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
}
