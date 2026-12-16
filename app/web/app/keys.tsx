// How the sign-in (the mail and calendar tokens) is kept on disk (desktop/keys.ts). On Linux with no keyring the start
// asks: get a keyring (K), a passphrase each start (P), or plain text (T). A passphrase is typed here at each start.
// Settings changes it.

import type { Store } from '../api.ts';
import { errText } from '../errors.ts';
import { B, change, type Lock, layer, on, S, toast } from './core.ts';
import { closeLayer, renderLayer } from './layer.tsx';
import { opened } from './start.ts';

/** how each way keeps it, and what it keeps it safe from, and what not */
const HOW: Record<Store, string> = {
  keyring: 'kept in keyring.',
  passphrase: 'kept under passphrase, asked each start.',
  plain: 'kept as plain text.',
};
const SAFE: Record<Store, string> = {
  keyring: 'safe from stolen disk, backup, other users. not from apps you run.',
  passphrase:
    'safe from stolen disk, backup, other users. not from apps you run while dude open. weak passphrase easy to guess.',
  plain: 'only your user can read it. not safe from stolen disk, backup, apps you run.',
};
export const kept = (s: Store) => `${HOW[s]} ${SAFE[s]}`;
export const NAMES: Record<Store, string> = { keyring: 'keyring', passphrase: 'passphrase', plain: 'plain text' };
export const ONLY = 'only sign-in. mail cache and search index stay plain on disk.';

export function openLock(o: Omit<Lock, 'kind'>) {
  change(() => {
    S.overlay = { kind: 'lock', ...o };
  });
  renderLayer(true);
  setTimeout(() => layer.querySelector<HTMLInputElement>('.lock input')?.focus());
}

export async function readKeys() {
  const st = await B.keyStatus?.().catch(() => null);
  change(() => {
    S.keys = st ?? null;
  });
}

const lock = () => (S.overlay?.kind === 'lock' ? S.overlay : null);
const field = (a: string) => layer.querySelector<HTMLInputElement>(`.lock input[data-a="${a}"]`);
const fail = (err: string) => change(() => Object.assign(lock() ?? {}, { err }));

export async function keepAs(store: Store, pass?: string) {
  try {
    await B.keepAs?.(store, pass);
    if (lock()) {
      change(closeLayer);
    }
    toast(`sign-in now ${NAMES[store]}.`);
  } catch (e) {
    fail(`no change: ${errText(e)}`);
    toast(`no change: ${errText(e)}`);
  }
  await readKeys();
}

async function setPass() {
  const a = field('pass')?.value ?? '',
    b = field('again')?.value ?? '';
  if (!a || a !== b) {
    fail(a ? 'not same. type again.' : 'need passphrase.');
  } else {
    await keepAs('passphrase', a);
  }
}

async function unlock() {
  const el = field('pass');
  try {
    const acc = (await B.unlock?.(el?.value ?? '')) ?? [];
    change(closeLayer);
    opened(acc);
  } catch (e) {
    if (el) {
      el.value = '';
    }
    fail(/wrong passphrase/.test(errText(e)) ? 'wrong passphrase.' : errText(e));
  }
}

async function forgot() {
  await B.forgetKeys?.();
  change(closeLayer);
  const st = await B.keyStatus?.();
  opened([]);
  if (st?.ask) {
    openLock({ step: 'ask' });
  }
  toast('sign-in dropped. sign in again.');
}

/** the dialog's keys; true: taken */
export function lockKey(e: KeyboardEvent, o: Lock): boolean {
  const k = e.key.toLowerCase(),
    back = () => (o.back ? openLock({ step: o.back }) : closeLayer());
  if (o.step === 'ask' && (k === 'k' || k === 'p' || k === 't')) {
    if (k === 't') {
      void keepAs('plain');
    } else {
      openLock({ step: k === 'k' ? 'guide' : 'set', back: 'ask' });
    }
  } else if (e.key === 'Enter' && (o.step === 'set' || o.step === 'unlock') && e.target instanceof HTMLInputElement) {
    void (o.step === 'set' ? setPass() : unlock());
  } else if (e.key === 'Escape' && o.step !== 'unlock') {
    if (o.step === 'ask') {
      toast('ask again next start.');
    }
    back();
  } else {
    return false;
  }
  e.preventDefault();
  return true;
}

const Choice = (props: { k: string; t: string; d: string; run: () => void }) => (
  <button class="lock-c" data-lock={props.k} onClick={on(props.run)}>
    <span class="key">{props.k.toUpperCase()}</span>
    <span>
      <b>{props.t}</b>
      <span class="hint">{props.d}</span>
    </span>
  </button>
);

const Cmd = (props: { who: string; c: string }) => (
  <div class="lock-cmd">
    <span>{props.who}</span>
    <code>{props.c}</code>
  </div>
);

export const LockDialog = (props: { o: Lock }) => (
  <div class="scrim dim">
    <div class="dlg lock" role="dialog" aria-label="sign-in lock" style="width:560px">
      {props.o.step === 'ask' ? (
        <>
          <h2>{props.o.lost ? 'keyring not answer.' : 'no keyring.'}</h2>
          <p class="hint">
            {props.o.lost
              ? 'sign-in kept in keyring, but keyring not answer now. start it, then restart dude. or pick other way and sign in again.'
              : 'no keyring answer. sign-in (mail and calendar tokens) kept as plain text now. pick how to keep it.'}
          </p>
          <Choice k="k" t="get a keyring" d={SAFE.keyring} run={() => openLock({ step: 'guide', back: 'ask' })} />
          <Choice
            k="p"
            t="passphrase each start"
            d={SAFE.passphrase}
            run={() => openLock({ step: 'set', back: 'ask' })}
          />
          <Choice k="t" t="plain text" d={SAFE.plain} run={() => void keepAs('plain')} />
          <p class="hint">{ONLY} Esc: ask next start. settings can change it.</p>
        </>
      ) : props.o.step === 'guide' ? (
        <>
          <h2>get a keyring.</h2>
          <p class="hint">install one, then restart dude. dude find it by itself.</p>
          <Cmd who="ubuntu, debian" c="sudo apt install gnome-keyring libsecret-1-0" />
          <Cmd who="fedora" c="sudo dnf install gnome-keyring libsecret" />
          <Cmd who="arch" c="sudo pacman -S gnome-keyring libsecret" />
          <p class="hint">
            sway, i3, other bare wm: nothing start it. put in your config (sway: ~/.config/sway/config):
          </p>
          <pre class="lock-cmd">
            {
              'exec dbus-update-activation-environment --systemd --all\nexec gnome-keyring-daemon --start --components=secrets'
            }
          </pre>
          <p class="hint">kde: kwallet come with plasma. Esc: back.</p>
        </>
      ) : (
        <>
          <h2>{props.o.step === 'set' ? 'set passphrase.' : 'passphrase.'}</h2>
          <p class="hint">
            {props.o.step === 'set'
              ? `dude ask it each start. ${SAFE.passphrase} forget it: sign in again.`
              : 'sign-in locked. type passphrase.'}
          </p>
          <input type="password" data-a="pass" placeholder="passphrase" aria-label="passphrase" autocomplete="off" />
          {props.o.step === 'set' ? (
            <input
              type="password"
              data-a="again"
              placeholder="again"
              aria-label="passphrase again"
              autocomplete="off"
            />
          ) : null}
          {props.o.err ? (
            <p class="lock-err" role="alert">
              {props.o.err}
            </p>
          ) : null}
          <p class="hint">
            Enter: {props.o.step === 'set' ? 'set' : 'open'}.{props.o.step === 'set' ? ' Esc: back.' : ''}
          </p>
          {props.o.step === 'unlock' ? (
            <button class="link" data-a="forgot" onClick={on(() => void forgot())}>
              forgot. drop sign-in, sign in again.
            </button>
          ) : null}
        </>
      )}
    </div>
  </div>
);
