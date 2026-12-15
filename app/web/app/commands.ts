// ---------- commands ----------

import { schema, schemaError, type Values, valuesError } from '../inputs.ts';
import { undo } from './actions.ts';
import { CALENDAR } from './commands/calendar.ts';
import { type Command, table } from './commands/command.ts';
import { COMPOSE } from './commands/compose.ts';
import { MAIL } from './commands/mail.ts';
import { TODO } from './commands/todo.ts';
import { B, change, DESKTOP, MOD, S, setBackend, setTheme, toast } from './core.ts';
import { render, renderLayer } from './render.tsx';
import { openSettings, SET, setSetting } from './settings.tsx';

const TABLE = table([
  { id: 'undo', t: 'Undo', k: ['Z'], run: () => undo() },
  {
    id: 'switch-theme',
    t: 'Switch Theme',
    a: ['dark', 'light', 'carbon', 'appearance'],
    run: () => setTheme(!document.documentElement.classList.contains('carbon')),
  },
  {
    id: 'settings',
    t: 'Settings',
    k: [MOD, ','],
    a: ['preferences', 'signature', 'signatures', 'undo send', 'theme'],
    run: () => openSettings(),
  },
  {
    id: 'theme-carbon',
    t: 'Set Theme: Carbon',
    a: ['dark theme', 'dark mode'],
    run: () => setTheme(true),
  },
  {
    id: 'theme-light',
    t: 'Set Theme: Light',
    a: ['light theme', 'light mode', 'snow'],
    run: () => setTheme(false),
  },
  ...(
    [
      ['important', 'Important Only'],
      ['all', 'All Mail'],
      ['off', 'Off'],
    ] as const
  ).map(([v, l]) => ({
    id: `notifications-${v}`,
    t: `Notifications: ${l}`,
    a: ['notification settings', 'alerts'],
    when: () => (SET().notify || 'important') !== v,
    run: () => {
      setSetting('notify', v);
      toast(`notifications ${v}.`);
    },
  })),
  {
    id: 'keyboard-shortcuts',
    t: 'Keyboard Shortcuts',
    k: ['?'],
    a: ['help', 'keys'],
    run: () => {
      S.overlay = { kind: 'keys' };
      renderLayer();
    },
  },
  {
    id: 'sign-out',
    t: 'Sign Out',
    a: ['logout', 'account'],
    when: () => !B.demo,
    run: async () => {
      await B.signOut(S.account?.email ?? '');
      change(() => {
        S.account = null;
        S.screen = 'signin';
        S.more = false;
        render();
      });
    },
  },
  {
    id: 'leave-demo',
    t: 'Leave Demo',
    when: () => !!B.demo,
    run: () => {
      if (window.mail) {
        setBackend(window.mail);
      }
      S.account = null;
      S.screen = 'signin';
      S.more = false;
      render();
    },
  },
]);
export const COMMANDS: readonly Command[] = [...TABLE, ...MAIL, ...COMPOSE, ...TODO, ...CALENDAR];
type OwnId<C> = C extends { id: infer I } ? (string extends I ? never : I) : never;
export type CommandId = OwnId<
  | (typeof TABLE)[number]
  | (typeof MAIL)[number]
  | (typeof COMPOSE)[number]
  | (typeof TODO)[number]
  | (typeof CALENDAR)[number]
>;
export const command = (id: CommandId) => COMMANDS.find((c) => c.id === id) as Command;

/** where the palette puts the rows made from your splits, snippets, folders and board labels */
export const DYN = '…dyn';
/**
 * The palette's rows, top to bottom, by id. A typed word and Enter run the first row that has the word, so a new
 * command takes its place here on purpose: after DYN, below every other row, when it must not take over a word
 * that an older row (a folder's too) answers.
 */
export const ORDER = `
  mark-done remind-me star mark-read mark-not-done trash mark-spam reply-all reply forward compose search
  create-event open-week back-to-mail open-board create-todo todo-from-mail attach-mail-to-todo
  attach-mail-to-event mark-todo-done move-todo-to-tomorrow move-todo-to-someday delete-todo today next-week
  previous-week toggle-weekends toggle-declined toggle-week-start delete-event edit-series delete-series
  toggle-calendar next-split previous-split new-split send-later discard-draft go-to-important go-to-other
  go-to-starred go-to-drafts go-to-sent go-to-done go-to-reminders go-to-spam go-to-trash go-to-all-mail
  select-conversation undo refresh switch-theme settings go-to-folder go-to-scheduled connect-calendar rsvp-yes
  rsvp-maybe rsvp-no toggle-rsvp-and-done move label mute unmute block-sender unblock-sender remove-reminder
  unsubscribe unsubscribe-and-mark-done get-me-to-zero toggle-unread-only select-all select-all-from-here
  expand-all expand-message copy-subject copy-recipients copy-message copy-conversation copy-to-new-draft
  open-attachment print compose-to-sender instant-intro send-and-mark-done toggle-send-and-done attach-files
  change-to replies-to-all change-cc change-bcc change-subject use-snippet create-snippet jump-to-date
  close-calendar theme-carbon theme-light notifications-important notifications-all notifications-off
  refresh-calendar keyboard-shortcuts sign-out leave-demo
  ${DYN}
  edit-event send rsvp-event-yes rsvp-event-maybe rsvp-event-no load-images always-load-images-sender
  always-load-images-domain save-attachment change-text save-event edit-todo mark-event-done todo-from-event
  save-todo`
  .trim()
  .split(/\s+/);
// each command once: one left out would never show in the palette
if (ORDER.length !== COMMANDS.length + 1 || !ORDER.includes(DYN) || COMMANDS.some((c) => !ORDER.includes(c.id))) {
  throw new Error('ORDER: each command once, and DYN.');
}

/** run a command by its id with these inputs, as a plan step does: bad inputs throw before it runs */
export function runCommand(id: string, v: Values = {}): unknown {
  const c = COMMANDS.find((x) => x.id === id);
  if (!c) {
    throw new Error(`no command “${id}”.`);
  }
  const err = valuesError(c.inputs ?? schema({}), v);
  if (err) {
    throw new Error(err);
  }
  return change(() => c.run(v));
}

// ---------- more commands ----------

// the smoke test runs commands by id with these (tests/ui/smoke.ts)
if (!DESKTOP) {
  Object.assign(window, {
    __run: runCommand,
    __S: S,
    __B: B,
    __commands: () =>
      COMMANDS.map((c) => ({
        id: c.id,
        t: c.t,
        err: c.inputs ? schemaError(c.inputs) : null,
        inputs: !!c.inputs,
        creates: !!c.creates,
        marked: !!c.marked,
        target: (c.inputs?.properties.target as { ref?: string } | undefined)?.ref ?? null,
      })),
  });
}
