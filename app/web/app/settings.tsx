// ---------- settings ----------

import { createSignal, For } from 'solid-js';
import type { AiEffort, AiProvider } from '../api.ts';
import { accent, css } from '../color.ts';
import { AiSection, readAi } from './ai.tsx';
import { setCalOpt } from './calendar.ts';
import { tip } from './commands.ts';
import { leaveCompose } from './compose.ts';
import { editor } from './composer.tsx';
import { ACCENTS, B, calOpt, carbon, LS, M, on, pickedAccent, root, S, setAccent, setTheme, toast } from './core.ts';
import { customSplits, readIndex, removeSplit } from './data.ts';
import { press } from './events.ts';
import { ic } from './icons.tsx';
import { keepAs, kept, NAMES, ONLY, openLock, readKeys } from './keys.tsx';
import { N } from './notes.ts';
import { schedulePoll } from './start.ts';
import { plainWarn, readSync, syncBad, syncLine, syncOff, syncSet } from './sync.ts';
import { closeThread } from './thread.ts';
import { readUpdate } from './updates.tsx';

/** what the settings page sets (kept in localStorage) */
export interface Prefs {
  signature: string;
  undoSeconds: number;
  pollSeconds?: number;
  notify?: 'important' | 'all' | 'off';
  sendAndDone?: boolean;
  rsvpAndDone?: boolean;
  /** senders and domains whose mail shows remote images (lowercase) */
  imagesFrom?: string[];
  /** who answers ai: commands; none: off */
  aiProvider?: AiProvider;
  /** the model picked for each provider */
  aiModels?: Partial<Record<AiProvider, string>>;
  /** the effort picked for each provider; none: its own */
  aiEfforts?: Partial<Record<AiProvider, AiEffort>>;
  /** the OpenRouter model picked, when its /models entry lists no reasoning: its runs send no effort */
  aiNoThink?: string;
  /** false: no daily look for a new dude */
  updates?: boolean;
}

export const SET = (): Prefs => ({ signature: '', undoSeconds: 3, ...LS.get<Partial<Prefs>>('settings', {}) });

export function setSetting<K extends keyof Prefs>(k: K, v: Prefs[K]) {
  LS.set('settings', { ...SET(), [k]: v });
}

export const sigBlock = () => {
  const sg = SET().signature.trim();
  return sg ? `\n\n${sg}` : '';
};

export function openSettings() {
  S.overlay = null; // Ctrl+, over the palette or an ai: run: settings takes its place
  if (S.screen === 'compose') {
    leaveCompose();
  }
  if (S.screen === 'thread') {
    closeThread(); // a todo's or event's mail brings its form back, typing and all: it waits out of sight (Pane)
  }
  if (S.screen !== 'settings') {
    M.back = { screen: 'list' };
  }
  S.screen = 'settings';
  S.menu = null;
  void readIndex();
  void readKeys();
  void readAi();
  void readSync();
  void readUpdate();
}

// One choice of a few: the button for what's set is on. data-<attr>=<value> is what events.js reads; the heading
// with id set-<attr> names the group.
export const Seg = <T extends string | number | boolean>(props: {
  attr: string;
  opts: [T, string][];
  cur: T;
  pick: (v: T) => void;
}) => (
  <fieldset class="seg" aria-labelledby={`set-${props.attr}`}>
    <For each={props.opts}>
      {([v, l]) => (
        <button
          {...{ [`data-${props.attr}`]: v }}
          class={{ on: String(v) === String(props.cur) }}
          aria-pressed={String(v) === String(props.cur) ? 'true' : 'false'}
          onClick={on(() => props.pick(v))}
        >
          {l}
        </button>
      )}
    </For>
  </fieldset>
);

// the accent: five to pick from, and one of your own (the system's colour picker)
function Swatches() {
  const own = () => !ACCENTS.some(([, c]) => c === pickedAccent());
  return (
    <fieldset class="swatches" aria-labelledby="set-accent">
      <For each={ACCENTS}>
        {([name, c]) => (
          <button
            data-accent={name}
            class={{ on: pickedAccent() === c }}
            aria-pressed={pickedAccent() === c ? 'true' : 'false'}
            onClick={on(() => setAccent(c))}
          >
            <span style={{ '--sw': css(accent(c, carbon())) }} />
            {name}
          </button>
        )}
      </For>
      <label class={{ on: own() }}>
        <span style={{ '--sw': own() ? 'var(--brand)' : 'transparent' }}>
          <ic.drop />
        </span>
        own
        <input
          type="color"
          data-accent="own"
          aria-label="Own color"
          value={pickedAccent()}
          onInput={on((e: InputEvent) => setAccent((e.currentTarget as HTMLInputElement).value))}
        />
      </label>
    </fieldset>
  );
}

export const Settings = () => (
  <div class="thread">
    <div class="thread-top">
      <button class="back" data-a="close-settings" onClick={press('close-settings')} title={tip('back')}>
        <ic.back />
      </button>
      <div class="tcol thead">
        <h1>settings</h1>
      </div>
    </div>
    <div class="tcol settings">
      <section>
        <div class="side">
          <h2>signature</h2>
          <p class="hint">goes under mail. **bold** *italic* `code` links ok.</p>
        </div>
        <div class="editor">
          <div
            ref={editor({
              attrs: { 'data-set': 'signature', 'aria-label': 'Signature' },
              placeholder: () => 'Best,\nYour name',
              text: () => SET().signature,
              set: (t) => setSetting('signature', t),
            })}
          />
        </div>
      </section>
      <section>
        <div class="side">
          <h2>name</h2>
          <p class="hint">name on your mail.</p>
        </div>
        {/* the name is kept trimmed: what's typed stays as typed (defaultValue) */}
        <input
          class="field"
          data-set="name"
          defaultValue={S.account?.name || ''}
          placeholder="name"
          aria-label="Name"
        />
      </section>
      <section>
        <div class="side">
          <h2 id="set-undo">undo send</h2>
          <p class="hint">time to hit Z after send, discard or an invite answer.</p>
        </div>
        <Seg
          attr="undo"
          pick={(v) => {
            setSetting('undoSeconds', +v);
          }}
          opts={[
            [0, 'off'],
            [3, '3 s'],
            [5, '5 s'],
            [10, '10 s'],
            [20, '20 s'],
          ]}
          cur={SET().undoSeconds}
        />
      </section>
      <section>
        <div class="side">
          <h2 id="set-poll">check mail</h2>
          <p class="hint">
            {S.pushLive === undefined
              ? 'server tells dude when mail lands. timer is backup.'
              : 'server tells dude when mail lands: '}
            {S.pushLive === true ? <b>live</b> : S.pushLive === false ? <b>not live now</b> : null}
            {S.pushLive === true ? '. timer is backup.' : S.pushLive === false ? ', checks on timer.' : null}
          </p>
        </div>
        <Seg
          attr="poll"
          pick={(v) => {
            setSetting('pollSeconds', +v);
            schedulePoll();
          }}
          opts={[
            [15, '15 s'],
            [30, '30 s'],
            [60, '1 min'],
            [120, '2 min'],
            [300, '5 min'],
          ]}
          cur={SET().pollSeconds || 60}
        />
      </section>
      <section>
        <div class="side">
          <h2 id="set-notify">notifications</h2>
          <p class="hint">on new mail, also while dude is in the tray.</p>
        </div>
        <Seg
          attr="notify"
          pick={(v) => {
            setSetting('notify', v);
          }}
          opts={[
            ['important', 'important'],
            ['all', 'all'],
            ['off', 'off'],
          ]}
          cur={SET().notify || 'important'}
        />
      </section>
      <section>
        <div class="side">
          <h2 id="set-theme">theme</h2>
        </div>
        <Seg
          attr="theme"
          pick={(v) => setTheme(v === 'carbon')}
          opts={[
            ['carbon', 'carbon'],
            ['light', 'light'],
          ]}
          cur={carbon() ? 'carbon' : 'light'}
        />
      </section>
      <section>
        <div class="side">
          <h2 id="set-accent">color</h2>
          <p class="hint">marks unread, now, today, events, todos and the main button.</p>
        </div>
        <Swatches />
      </section>
      <section>
        <div class="side">
          <h2 id="set-weekends">weekends</h2>
          <p class="hint">week and board.</p>
        </div>
        <Seg
          attr="weekends"
          pick={(v) => setCalOpt('weekends', v === 'show')}
          opts={[
            ['show', 'show'],
            ['hide', 'hide'],
          ]}
          cur={calOpt('weekends') ? 'show' : 'hide'}
        />
      </section>
      <section>
        <div class="side">
          <h2 id="set-declined">declined events</h2>
          <p class="hint">meetings you declined.</p>
        </div>
        <Seg
          attr="declined"
          pick={(v) => setCalOpt('declined', v === 'show')}
          opts={[
            ['show', 'show'],
            ['hide', 'hide'],
          ]}
          cur={calOpt('declined') ? 'show' : 'hide'}
        />
      </section>
      <section>
        <div class="side">
          <h2 id="set-monday">week starts</h2>
        </div>
        <Seg
          attr="monday"
          pick={(v) => setCalOpt('monday', v === 'mon')}
          opts={[
            ['sun', 'sunday'],
            ['mon', 'monday'],
          ]}
          cur={calOpt('monday') ? 'mon' : 'sun'}
        />
      </section>
      <section>
        <div class="side">
          <h2>splits</h2>
        </div>
        {customSplits().length ? (
          <For each={customSplits()}>
            {(sp) => (
              <div class="setrow">
                <span>
                  {`${sp.name} `}
                  <small>{sp.q}</small>
                </span>
                <button
                  data-rmsplit={sp.id}
                  onClick={on(() => {
                    removeSplit(sp.id);
                    S.screen = 'settings';
                  })}
                >
                  remove
                </button>
              </div>
            )}
          </For>
        ) : (
          <p class="hint">none. only Important and Other.</p>
        )}
        <button class="link" data-a="new-split" onClick={press('settings-new-split')}>
          new split
        </button>
      </section>
      <section>
        <div class="side">
          <h2>images</h2>
          <p class="hint">
            {SET().imagesFrom?.length
              ? 'remote images always show from these.'
              : 'remote images off. a mail shows them once or always.'}
          </p>
        </div>
        <For each={SET().imagesFrom || []}>
          {(w) => (
            <div class="setrow">
              <span>{w}</span>
              <button
                data-rmimages={w}
                onClick={on(() =>
                  setSetting(
                    'imagesFrom',
                    (SET().imagesFrom || []).filter((x) => x !== w),
                  ),
                )}
              >
                remove
              </button>
            </div>
          )}
        </For>
      </section>
      {B.indexStatus && S.index ? (
        <section>
          <div class="side">
            <h2 id="set-index">search index</h2>
            <p class="hint">
              {S.index.on
                ? `${S.index.mails.toLocaleString()} mails · ${Math.round(S.index.bytes / 1e6)} MB${S.index.done ? '. all here.' : ` · ${S.index.pct}%. old mail still coming.`}`
                : 'off. search asks the server.'}
            </p>
          </div>
          <Seg
            attr="index"
            pick={(v) => {
              void B.indexSet?.(v === 'on')
                .then(readIndex)
                .then(() => v === 'off' && toast('index off. its file removed.'));
            }}
            opts={[
              ['on', 'on'],
              ['off', 'off'],
            ]}
            cur={S.index.on ? 'on' : 'off'}
          />
          {S.index.on ? (
            <button class="link" data-a="index-rebuild" onClick={press('index-rebuild')}>
              rebuild
            </button>
          ) : null}
        </section>
      ) : null}
      <section>
        <div class="side">
          <h2>notes</h2>
          <p class="hint" data-a="notes-dir">
            {S.notes?.dir ?? (S.notes ? 'no folder yet.' : 'open notes (4) to see it.')}
          </p>
        </div>
        <button class="link" data-a="settings-notes-pick" onClick={press('pick-notes-folder')}>
          pick folder
        </button>
        <div class="notesync">{N.syncStatus ? <SyncSection /> : <p class="hint">no webdav sync in demo.</p>}</div>
      </section>
      <section>
        <div class="side">
          <h2>account</h2>
        </div>
        <div class="setrow">
          <span>{S.account?.email || ''}</span>
          {B.demo ? null : (
            <button data-a="signout" onClick={press('sign-out')}>
              sign out
            </button>
          )}
        </div>
      </section>
      {S.keys?.choices.length ? (
        <section>
          <div class="side">
            <h2 id="set-keep">sign-in</h2>
            <p class="hint">{kept(S.keys.store)}</p>
          </div>
          <Seg
            attr="keep"
            pick={(v) => (v === 'passphrase' ? openLock({ step: 'set' }) : void keepAs(v))}
            opts={S.keys.choices.map((c) => [c, NAMES[c]])}
            cur={S.keys.store}
          />
          <p class="hint">{ONLY}</p>
        </section>
      ) : null}
      <AiSection />
      {S.update ? (
        <section>
          <div class="side">
            <h2 id="set-updates">updates</h2>
            <p class="hint">
              {`this is ${S.update.version}. ${SET().updates === false ? 'dude does not ask github.' : 'dude asks github once a day.'}`}
            </p>
          </div>
          <Seg
            attr="updates"
            pick={(v) => setSetting('updates', v === 'on')}
            opts={[
              ['on', 'on'],
              ['off', 'off'],
            ]}
            cur={SET().updates === false ? 'off' : 'on'}
          />
          <button class="link" data-a="check-updates" onClick={press('check-updates')}>
            check now
          </button>
        </section>
      ) : null}
      <section>
        <div class="side">
          <h2>keys</h2>
        </div>
        <button class="link" data-a="keys" onClick={press('keyboard-shortcuts')}>
          all keys
        </button>
      </section>
    </div>
  </div>
);

// webdav sync: notes with a WebDAV server (sync.ts): off or on, the server, the user and the password; Enter connects
function SyncSection() {
  /** on picked with no server kept yet: the fields show before any connect */
  const [want, setWant] = createSignal(false);
  let url: HTMLInputElement | undefined, user: HTMLInputElement | undefined, pass: HTMLInputElement | undefined;
  const connect = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' || e.ctrlKey || e.metaKey || e.altKey) {
      return;
    }
    e.preventDefault();
    const u = url?.value.trim() ?? '';
    if (!u) {
      toast('need server folder.');
      url?.focus();
      return;
    }
    syncSet(u, user?.value.trim() ?? '', pass?.value ?? '');
    if (pass) {
      pass.value = '';
    }
  };
  const cur = () => (S.sync?.on || want() ? 'on' : 'off');
  return (
    <>
      <h2 id="set-sync">webdav sync</h2>
      <Seg
        attr="sync"
        pick={(v) => {
          if (v === cur()) {
            return; // already so: no check of the server again
          }
          setWant(v === 'on');
          if (v === 'off') {
            syncOff(false);
          } else if (S.sync?.url) {
            syncSet(S.sync.url, S.sync.user, '');
          }
        }}
        opts={[
          ['off', 'off'],
          ['on', 'on'],
        ]}
        cur={cur()}
      />
      {S.sync && cur() === 'on' ? (
        <div class="syncform">
          <input
            class="field"
            data-a="sync-url"
            type="url"
            aria-label="Server folder"
            placeholder="https://cloud.example/notes/"
            value={S.sync.url}
            ref={(el) => {
              url = el;
            }}
            onKeyDown={connect}
          />
          <input
            class="field"
            data-a="sync-user"
            aria-label="User"
            placeholder="user"
            value={S.sync.user}
            ref={(el) => {
              user = el;
            }}
            onKeyDown={connect}
          />
          <input
            class="field"
            data-a="sync-pass"
            type="password"
            autocomplete="off"
            aria-label="Password"
            placeholder={S.sync.pass ? 'password set. paste new one to change.' : 'password'}
            ref={(el) => {
              pass = el;
            }}
            onKeyDown={connect}
          />
          <p class="hint">
            {S.sync.kept ? 'password kept with sign-in.' : 'password kept until dude closes. pick how sign-in is kept.'}
          </p>
          {plainWarn(S.sync.url) ? (
            <p class="hint syncsaid bad" data-a="sync-http">
              {plainWarn(S.sync.url)}
            </p>
          ) : null}
          {!S.sync.on || S.sync.state === 'stopped' ? <p class="hint">Enter: connect.</p> : null}
          {syncLine(S.sync) ? (
            <p
              class={['hint', 'syncsaid', { bad: syncBad(S.sync) }]}
              data-a="sync-status"
              role={syncBad(S.sync) ? 'status' : undefined} // a pass each minute: only a stop or pause is said
            >
              {syncLine(S.sync)}
            </p>
          ) : null}
          {S.sync.skipped.length ? (
            <p class="hint syncsaid" data-a="sync-skipped">
              {`not synced: ${S.sync.skipped.slice(0, 5).join(', ')}${S.sync.skipped.length > 5 ? ` and ${S.sync.skipped.length - 5} more` : ''}. bad name, name clash, too big (note 5 MB, picture 20 MB), or server or disk said no.`}
            </p>
          ) : null}
        </div>
      ) : null}
      {S.sync?.url ? (
        <div class="setrow syncbtns">
          {S.sync.on ? (
            <button data-a="sync-now" onClick={press('sync-notes')} title={tip('sync-notes')}>
              sync now
            </button>
          ) : null}
          <button
            data-a="sync-remove"
            onClick={on(() => {
              setWant(false);
              root.querySelector<HTMLElement>('[data-sync="off"]')?.focus(); // this button goes once main answers
              syncOff(true);
            })}
          >
            remove
          </button>
        </div>
      ) : null}
    </>
  );
}
