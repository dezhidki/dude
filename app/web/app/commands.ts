// ---------- commands ----------
// The command table: each screen's commands (commands/*.ts) in one list, found by id; the palette's order of them;
// and runCommand, which runs one with inputs, as a plan step does.

import type { GivenIds, Offer, Refusal } from '../aiplan.ts';
import { type Kind, schemaError, type Values, valuesError } from '../inputs.ts';
import { buildContext } from './aicontext.ts';
import { AI } from './commands/ai.ts';
import { APP } from './commands/app.ts';
import { CALENDAR } from './commands/calendar.ts';
import type { Before, Command, Row } from './commands/command.ts';
import { COMPOSE } from './commands/compose.ts';
import { MAIL } from './commands/mail.ts';
import { NOTES } from './commands/notes.ts';
import { TODO } from './commands/todo.ts';
import { B, change, chord, DESKTOP, MOD, S } from './core.ts';

export const COMMANDS: readonly Command[] = [...MAIL, ...COMPOSE, ...CALENDAR, ...TODO, ...NOTES, ...APP, ...AI];
type OwnId<C> = C extends { id: infer I } ? (string extends I ? never : I) : never;
export type CommandId = OwnId<
  | (typeof MAIL)[number]
  | (typeof COMPOSE)[number]
  | (typeof CALENDAR)[number]
  | (typeof TODO)[number]
  | (typeof NOTES)[number]
  | (typeof APP)[number]
  | (typeof AI)[number]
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
  new-mail edit-event send rsvp-event-yes rsvp-event-maybe rsvp-event-no load-images always-load-images-sender
  always-load-images-domain save-attachment change-text save-event edit-todo mark-event-done todo-from-event
  save-todo ai-test open-notes create-note open-note change-note rename-note move-note trash-note search-notes create-folder
  pick-notes-folder sync-notes note-history show-all-people mail-from-sender mail-from-sender-domain ai-ask ai-fix-typos ai-event-from-mail
  ai-todo-from-mail ai-summarize ai-draft-reply ai-clear-history copy-link add-to-note add-picture
  add-table add-row add-column remove-row remove-column move-row-up move-row-down move-column-left move-column-right
  align-column remove-table check-updates`
  .trim()
  .split(/\s+/);
// each command once: one left out would never show in the palette
if (ORDER.length !== COMMANDS.length + 1 || !ORDER.includes(DYN) || COMMANDS.some((c) => !ORDER.includes(c.id))) {
  throw new Error(
    `ORDER: each command once, and DYN. not in it: ${COMMANDS.filter((c) => !ORDER.includes(c.id)).map((c) => c.id)}`,
  );
}

/**
 * Keys that are no command (the palette has no row for them): moving about, the side pane's, the writing box's and the
 * board's. With the commands' keys they make the keys sheet and the tooltips. A key that does what another row's does
 * has a row of the same name, and the sheet shows both keys on one line. These also work and are not shown: = as +,
 * Shift+B and Shift+T as B and T, and the keys inside a list (the palette, the folder menu, suggestions). An empty
 * split prompt says its Backspace. The smoke's "keys shown" checks the screens' key tables against these.
 */
export const KEYS = [
  { id: 'next-conversation', t: 'Next Conversation', k: ['J'] },
  { id: 'previous-conversation', t: 'Previous Conversation', k: ['K'] },
  { id: 'next-message', t: 'Next Message', k: ['↓'] },
  { id: 'next-message-n', t: 'Next Message', k: ['N'] },
  { id: 'previous-message', t: 'Previous Message', k: ['↑'] },
  { id: 'previous-message-p', t: 'Previous Message', k: ['P'] },
  { id: 'open', t: 'Open', k: ['Enter'] },
  { id: 'back', t: 'Back', k: ['Esc'] },
  { id: 'pane-next', t: 'Next in Side Pane', k: ['↓'] },
  { id: 'pane-next-j', t: 'Next in Side Pane', k: ['J'] },
  { id: 'pane-previous', t: 'Previous in Side Pane', k: ['↑'] },
  { id: 'pane-previous-k', t: 'Previous in Side Pane', k: ['K'] },
  { id: 'pane-open', t: 'Open from Side Pane', k: ['Enter'] },
  { id: 'pane-leave', t: 'Leave Side Pane', k: ['←'] },
  { id: 'pane-leave-esc', t: 'Leave Side Pane', k: ['Esc'] },
  { id: 'command', t: 'Command', k: [MOD, 'K'] },
  { id: 'show-new', t: 'Show New Messages', k: ['Shift', 'N'] },
  { id: 'save-file', t: 'Save Open File', k: ['S'] },
  { id: 'quoted-text', t: 'Show Quoted Text', k: ['Tab'] },
  { id: 'leave-quote', t: 'Leave Quoted Text', k: ['Shift', 'Tab'] },
  { id: 'next-field', t: 'Next Field', k: ['Ctrl', 'Tab'] }, // Ctrl on a Mac too: ⌘ Tab is the system's
  { id: 'previous-field', t: 'Previous Field', k: ['Ctrl', 'Shift', 'Tab'] },
  { id: 'leave-field', t: 'Leave Field', k: ['Esc'] },
  { id: 'back-to-writing', t: 'Back to Writing', k: ['Enter'] },
  { id: 'bold', t: 'Bold', k: [MOD, 'B'] },
  { id: 'italic', t: 'Italic', k: [MOD, 'I'] },
  { id: 'code', t: 'Code', k: [MOD, 'E'] },
  { id: 'indent', t: 'Indent List or Code', k: ['Tab'] },
  { id: 'outdent', t: 'Outdent List or Code', k: ['Shift', 'Tab'] },
  { id: 'next-week-right', t: 'Next Week', k: ['→'] },
  { id: 'previous-week-left', t: 'Previous Week', k: ['←'] },
  { id: 'next-event-down', t: 'Next Event', k: ['↓'] },
  { id: 'previous-event-up', t: 'Previous Event', k: ['↑'] },
  { id: 'next-card', t: 'Next Card', k: ['Tab'] },
  { id: 'previous-card', t: 'Previous Card', k: ['Shift', 'Tab'] },
  { id: 'card-below', t: 'Card Below', k: ['↓'] },
  { id: 'card-below-j', t: 'Card Below', k: ['J'] },
  { id: 'card-above', t: 'Card Above', k: ['↑'] },
  { id: 'card-above-k', t: 'Card Above', k: ['K'] },
  { id: 'mark-todo-done-x', t: 'Mark Todo Done', k: ['X'] },
  { id: 'mark-event-done-x', t: 'Mark Event Done', k: ['X'] },
  { id: 'day-after', t: 'Day After', k: ['→'] },
  { id: 'day-before', t: 'Day Before', k: ['←'] },
  { id: 'todo-later', t: 'Todo a Day Later', k: ['Shift', '→'] },
  { id: 'todo-earlier', t: 'Todo a Day Earlier', k: ['Shift', '←'] },
  { id: 'add-label', t: 'Add Label', k: ['Enter'] },
  { id: 'add-label-comma', t: 'Add Label', k: [','] },
  { id: 'remove-label', t: 'Remove Last Label', k: ['Backspace'] },
  { id: 'tick-task', t: 'Tick Task', k: ['Space'] },
  { id: 'open-mail', t: 'Open Mail', k: ['Enter'] },
  { id: 'next-note', t: 'Next Note', k: ['J'] },
  { id: 'previous-note', t: 'Previous Note', k: ['K'] },
  { id: 'scroll-down', t: 'Scroll Down', k: ['↓'] },
  { id: 'scroll-up', t: 'Scroll Up', k: ['↑'] },
  { id: 'fold-folder', t: 'Fold Folder', k: ['←'] },
  { id: 'unfold-folder', t: 'Unfold Folder', k: ['→'] },
  { id: 'edit-note', t: 'Edit Note', k: ['Enter'] },
  { id: 'stop-editing', t: 'Stop Editing', k: ['Esc'] },
  { id: 'next-link', t: 'Next Link or Box', k: ['Tab'] },
  { id: 'previous-link', t: 'Previous Link or Box', k: ['Shift', 'Tab'] },
  { id: 'follow-link', t: 'Follow Link or Tick Box', k: ['Enter'] },
  { id: 'follow-link-alt', t: 'Follow Link', k: ['Alt', 'Enter'] },
  { id: 'note-back', t: 'Back Through Links', k: ['Alt', '←'] },
  { id: 'note-forward', t: 'Forward Through Links', k: ['Alt', '→'] },
  { id: 'tick-box', t: 'Tick or Untick', k: [MOD, 'Enter'] },
  { id: 'next-cell', t: 'Next Cell', k: ['Tab'] },
  { id: 'previous-cell', t: 'Previous Cell', k: ['Shift', 'Tab'] },
  { id: 'cell-below', t: 'Cell Below', k: ['Enter'] },
  { id: 'ai-older', t: 'Older Line Sent', k: ['↑'] },
  { id: 'ai-newer', t: 'Newer Line Sent', k: ['↓'] },
  { id: 'ai-new-line', t: 'New Line', k: ['Shift', 'Enter'] },
] as const satisfies readonly (Keyed & { id: string })[];
type KeyId = (typeof KEYS)[number]['id'];
/** what the keys sheet and a tooltip show of a row */
type Keyed = Pick<Row, 't' | 'k'>;

/** a command's or a plain key's row, by id (the keys sheet's are checked below) */
export const keyRow = (id: string) => (COMMANDS.find((c) => c.id === id) ?? KEYS.find((r) => r.id === id)) as Keyed;

/** a button's tooltip from the table: the name and its key, as `Mark Done (E)` */
export function tip(id: CommandId | KeyId): string {
  const r = keyRow(id);
  return r.k ? `${r.t} (${chord(r.k)})` : r.t;
}

/** the keys sheet (?): its groups, each a list of ids from COMMANDS and KEYS */
export const SHEET = (
  [
    [
      'go',
      `next-conversation previous-conversation next-message next-message-n previous-message previous-message-p open
      back go-to-folder go-to-side-pane pane-next pane-next-j pane-previous pane-previous-k pane-open pane-leave
      pane-leave-esc next-split previous-split search command keyboard-shortcuts settings back-to-mail toggle-calendar
      previous-day next-day open-week open-board open-notes show-new`,
    ],
    [
      'mail',
      `mark-done mark-not-done remind-me star mark-read trash mark-spam move label select-conversation select-all
      select-all-from-here expand-message expand-all load-images save-file todo-from-mail rsvp-yes rsvp-maybe rsvp-no undo`,
    ],
    [
      'writing',
      `reply-all reply forward compose new-mail send send-later discard-draft change-cc change-bcc replies-to-all
      attach-files use-snippet quoted-text leave-quote next-field previous-field leave-field back-to-writing bold italic
      code indent outdent`,
    ],
    [
      'folders',
      `go-to-important go-to-other go-to-starred go-to-drafts go-to-sent go-to-done go-to-reminders go-to-spam
      go-to-trash go-to-all-mail`,
    ],
    [
      'calendar',
      `create-event today previous-week previous-week-left next-week next-week-right next-event next-event-down
      previous-event previous-event-up edit-event create-todo save-event attach-mail-to-event rsvp-event-yes
      rsvp-event-maybe rsvp-event-no`,
    ],
    [
      'board',
      `create-todo edit-todo mark-todo-done mark-todo-done-x mark-event-done mark-event-done-x delete-todo next-card
      previous-card card-below card-below-j card-above card-above-k day-after day-before todo-later todo-earlier today
      previous-week next-week save-todo attach-mail-to-todo add-label add-label-comma remove-label tick-task open-mail`,
    ],
    [
      'notes',
      `next-note previous-note scroll-down scroll-up fold-folder unfold-folder edit-note stop-editing next-link
      previous-link follow-link follow-link-alt note-back note-forward create-note open-note search-notes move-note
      rename-note trash-note tick-box next-cell previous-cell cell-below`,
    ],
    ['ai', 'ai-older ai-newer ai-new-line'],
  ] as const
).map(([g, ids]) => [g, ids.trim().split(/\s+/)] as const);
// every key in the sheet: a command's key left out of it would be known only to the code
{
  const ids = SHEET.flatMap(([, l]) => l),
    out = [...COMMANDS.filter((c) => c.k), ...KEYS].filter((r) => !ids.includes(r.id)).map((r) => r.id),
    noKey = ids.filter((id) => !keyRow(id)?.k);
  if (out.length || noKey.length) {
    throw new Error(`SHEET: every key, each with a key. not in it: ${out}. no key: ${noKey}`);
  }
}

/** who a step of command id mails once the steps before it ran (to null: people not loaded yet), or null when it mails
 * no one */
export function mailsOf(id: string, v: Values, before: Before = []): { what: string; to: string[] | null } | null {
  const m = COMMANDS.find((x) => x.id === id)?.mails,
    to = m ? m.to(v, before) : [];
  return m && (m.always || to === null || to.length) ? { what: m.what, to } : null;
}

/** fetches who a step of command id mails (Mails.load); a failure throws */
export const loadMails = async (id: string, v: Values) => COMMANDS.find((x) => x.id === id)?.mails?.load?.(v);

/** what a step of command id puts right in its inputs before the plan shows it (Command.ready); a failure throws */
export const readyStep = async (id: string, v: Values, before: Before) =>
  COMMANDS.find((x) => x.id === id)?.ready?.(v, before);

/** with no send said, a step that would mail is made ready for the user (its prepare) in place of running */
const prepared = (send: boolean, id: string, v: Values, before: Before = []) =>
  !send && !!COMMANDS.find((x) => x.id === id)?.prepare && !!mailsOf(id, v, before);

/** why a plan step can't be in the plan (null: it can): with no send said, one that mails and has no prepare, or a
 * second one prepared (one form open at a time) */
export function mailRefusal(send: boolean, id: string, v: Values, before: Before = []): Refusal | null {
  const c = COMMANDS.find((x) => x.id === id),
    m = !send && mailsOf(id, v, before);
  if (!c || !m) {
    return null;
  }
  if (!c.prepare) {
    return {
      model: `${id} sends ${m.what}, and the user did not say send. leave it out.`,
      user: `${c.t} sends ${m.what}. say "ok, send it" to do it.`,
    };
  }
  return before.some((s, i) => prepared(send, s.command, s.inputs, before.slice(0, i)))
    ? {
        model: `${id} only opens its form with no send said, and an earlier step opens one. one form a plan.`,
        user: 'one event form at a time. say "ok, send it", or ask again.',
      }
    : null;
}

/** run a command by its id with these inputs, as a plan step does: bad inputs throw before it runs, and a command
 * with no inputs never runs (its run() would act on the selection). send: the typed line said send; with no send, a
 * step that would mail people is prepared for the user instead, or refused. shown: who the plan said it mails (after
 * loadMails); one it would mail besides them stops it, as does one not loaded */
export function runCommand(id: string, v: Values = {}, send = true, shown?: string[]): unknown {
  const c = COMMANDS.find((x) => x.id === id);
  if (!c) {
    throw new Error(`no command “${id}”.`);
  }
  if (!c.inputs || !c.apply) {
    throw new Error(`no direct run for “${id}”.`);
  }
  const err = valuesError(c.inputs, v);
  if (err) {
    throw new Error(err);
  }
  const no = mailRefusal(send, id, v);
  if (no) {
    throw new Error(no.user);
  }
  const m = shown && send ? mailsOf(id, v) : null;
  if (m?.to === null) {
    throw new Error('cannot load guests. try again.');
  }
  const seen = new Set(shown?.map((a) => a.toLowerCase())),
    unseen = m?.to?.filter((a) => !seen.has(a.toLowerCase())) ?? [];
  if (unseen.length) {
    throw new Error(`would mail ${unseen.join(', ')}, not in plan. stopped.`);
  }
  return change(() => (prepared(send, id, v) ? c.prepare?.(v) : c.apply?.(v)));
}

/** the kind of thing a command acts on: its target's, or its mail's */
const refKind = (c: (typeof COMMANDS)[number]) =>
  ((c.inputs?.properties.target ?? c.inputs?.properties.mail) as { ref?: Kind } | undefined)?.ref;

/** the commands offered: those that run here, make something new, act on a kind of thing given out, or that the ai:
 * command adds (also) */
export function offers(given: GivenIds, also: readonly string[] = [], send = true): Offer[] {
  const kinds = new Set([...given.values()].map((g) => g.kind));
  return COMMANDS.flatMap((c) => {
    const k = refKind(c);
    return c.inputs &&
      (send || !c.mails?.always) &&
      (!c.when || c.when() || c.creates || (k && kinds.has(k)) || also.includes(c.id))
      ? [{ id: c.id, t: c.t, inputs: c.inputs }]
      : [];
  });
}

// the smoke test runs commands by id with these (tests/ui/smoke.ts): a plan step's (__run) and a key's (__press)
if (!DESKTOP) {
  Object.assign(window, {
    __run: runCommand,
    __press: (id: CommandId) => change(() => command(id).run()),
    __S: S,
    __B: B,
    __change: change,
    __commands: () =>
      COMMANDS.map((c) => ({
        id: c.id,
        t: c.t,
        err: c.inputs ? schemaError(c.inputs) : null,
        inputs: !!c.inputs,
        creates: !!c.creates,
        marked: !!c.marked,
        target: (c.inputs?.properties.target as { ref?: string } | undefined)?.ref ?? null,
        descs: Object.values(c.inputs?.properties ?? {}).map((p) => (p as { description?: string }).description ?? ''),
      })),
    __aiContext: () => {
      const c = buildContext();
      return {
        view: c.view,
        text: c.text,
        ids: [...c.given.keys()],
        offers: offers(c.given).map((o) => o.id),
        read: (id: string) => c.readers.get(id)?.() ?? null,
      };
    },
    __keys: () => [...COMMANDS, ...KEYS].flatMap((r) => (r.k ? [{ t: r.t, k: chord(r.k) }] : [])),
  });
}
