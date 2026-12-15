// ---------- commands ----------
// The command table: each screen's commands (commands/*.ts) in one list, found by id; the palette's order of them;
// and runCommand, which runs one with inputs, as a plan step does.

import { schema, schemaError, type Values, valuesError } from '../inputs.ts';
import { APP } from './commands/app.ts';
import { CALENDAR } from './commands/calendar.ts';
import type { Command } from './commands/command.ts';
import { COMPOSE } from './commands/compose.ts';
import { MAIL } from './commands/mail.ts';
import { TODO } from './commands/todo.ts';
import { B, change, DESKTOP, S } from './core.ts';

export const COMMANDS: readonly Command[] = [...MAIL, ...COMPOSE, ...CALENDAR, ...TODO, ...APP];
type OwnId<C> = C extends { id: infer I } ? (string extends I ? never : I) : never;
export type CommandId = OwnId<
  | (typeof MAIL)[number]
  | (typeof COMPOSE)[number]
  | (typeof CALENDAR)[number]
  | (typeof TODO)[number]
  | (typeof APP)[number]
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
  previous-week next-event previous-event toggle-weekends toggle-declined toggle-week-start delete-event edit-series delete-series
  toggle-calendar next-split previous-split new-split send-later discard-draft go-to-important go-to-other
  go-to-starred go-to-drafts go-to-sent go-to-done go-to-reminders go-to-spam go-to-trash go-to-all-mail
  select-conversation undo refresh settings go-to-folder go-to-scheduled go-to-side-pane connect-calendar rsvp-yes
  rsvp-maybe rsvp-no toggle-rsvp-and-done move label mute unmute block-sender unblock-sender remove-reminder
  unsubscribe unsubscribe-and-mark-done get-me-to-zero toggle-unread-only select-all select-all-from-here
  expand-all expand-message copy-subject copy-recipients copy-message copy-conversation copy-to-new-draft
  open-attachment print compose-to-sender instant-intro send-and-mark-done toggle-send-and-done attach-files
  change-to replies-to-all change-cc change-bcc change-subject use-snippet create-snippet jump-to-date
  theme-carbon theme-light notifications-important notifications-all notifications-off
  refresh-calendar next-day previous-day keyboard-shortcuts sign-out leave-demo
  ${DYN}
  edit-event send rsvp-event-yes rsvp-event-maybe rsvp-event-no load-images always-load-images-sender
  always-load-images-domain save-attachment change-text save-event edit-todo mark-event-done todo-from-event
  save-todo`
  .trim()
  .split(/\s+/);
// each command once: one left out would never show in the palette
if (ORDER.length !== COMMANDS.length + 1 || !ORDER.includes(DYN) || COMMANDS.some((c) => !ORDER.includes(c.id))) {
  throw new Error(
    `ORDER: each command once, and DYN. not in it: ${COMMANDS.filter((c) => !ORDER.includes(c.id)).map((c) => c.id)}`,
  );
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
