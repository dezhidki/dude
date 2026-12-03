# Fixes batch: design

Date: 2026-12-03. Status: draft, waiting for approval.

## Why

Daily use turned up seven rough spots. Some are bugs (a key that can't fire on a Finnish layout, the caret landing after the signature). Some are missing pieces (all-day events, creating a folder). Some are about feel (board Tab, search help). All must keep dude's rule: everything has a sensible key, the code stays simple, and UI text stays caveman.

## Goals

1. Compose: Tab from the subject puts the caret at the very start of the message, before the signature.
2. Calendar: events can be all-day and span several days. The typed-time parser understands far more ways to write a time, a date and a range.
3. Board: past events count as done without a click.
4. Board: Tab and arrows move between cards (events too). A key, not a focus jump to the tick, marks done.
5. Compose: discard has a key that works on every keyboard layout.
6. Folders: make a new folder (Gmail: label) right from the move picker, and jump to any folder from the command palette.
7. Search: completions while typing search words: the words themselves, then people, folders and values.

## Non-goals

- Renaming or deleting folders. Do that in webmail.
- Local tags that only dude knows about. Folders are real server folders, so the phone sees them too.
- Search speed. It's a separate project: `2026-12-03-local-search-design.md`.
- Recurring events, time zones other than the computer's, and Finnish words (`huomenna`, `ke`) in the parser.
- US `12/9` slash dates. `d/m` versus `m/d` is a guess either way, so neither is supported (see the parser section).

## Anti-goals

- Remind, send later, jump to date and todo "when" must not change meaning for anything that works today. The parser test table pins this down. One deliberate exception, *the author's call*: a day length after a date (`dec 9 3 days`, `fri 2 days`) now means a length, as `tomorrow 2 pm 30 min` already does for minutes. So in remind it means its start (Dec 9), not Dec 12. Nobody writes that for a reminder, and one reading for every caller keeps `parseWhen` simple.
- No key that only works on a US layout.
- No new dependencies.

## Constraints

- Solid 2.0 rules from `AGENTS.md`. Read `app/node_modules/solid-js/skills/solid-2.0/SKILL.md` first.
- The app's patterns:
  - change `S` only inside `change()`, `on()` or `press()`;
  - buttons use `press('name')` with an `ACTIONS` entry;
  - text fields are read through `data-*` attributes by the `input` listener in `events.ts`;
  - settings go through `LS`.
- Every user-facing string is caveman (see `AGENTS.md`): lowercase, terse, full stops. Tooltips read `Action (Key)`. Palette commands stay in Title Case.
- Tests are plain `node:assert` scripts under `app/tests`, run by `npm test`. `npm run lint` and `npm run smoke` pass.
- README keys table, the in-app keys sheet (`render.tsx`) and palette entries (`commands.ts`) stay in step with any key change.

## Approaches

**Time parser** (the only real choice in this batch):

1. **Extend dude's own parser in `web/when.ts`, backed by a test table. Picked.** It's ~145 lines today and already encodes dude's rules ("8 am" means the next 8 am, bare `2h` and `3 days` are relative). Adding ranges, all-day and numeric dates keeps one place that owns the rules.
2. chrono-node. It's good at English ranges but doesn't read `9.12.`, `wed 9` or bare `2h` the way dude does. It would need wrappers and fix-ups, so it's a new dependency on top of the same amount of our own code. Not picked.

Every other fix has one sensible way, described below.

## 1. Compose: Tab from subject

**Today:** Tab from the subject (`[data-c="subject"]`, `render.tsx`) is the browser's own. The textarea's value was set by code, so the caret sits at the end, after the signature and any quote.

**Change:** in the composer branch of `onKey` (`events.ts`), handle Tab without Shift from the subject field:

- `preventDefault`;
- focus `[data-c="text"]`;
- `setSelectionRange(0, 0)`;
- scroll the textarea to the top.

`focusComposer('text')` already does the caret part, so reuse it. Shift+Tab and every other Tab stay the browser's. Clicking into the text keeps the caret where you clicked.

**Test:** a smoke step: new mail, type a subject, Tab, check `selectionStart === 0`.

## 2. Calendar: all-day, multi-day, a better parser

### Today

- `parseWhen(text, now, defaultHour)` returns `{ start, minutes }`.
- The event form (`eventTimes` in `calendar.ts`) turns that into a start and an end (30 min default).
- `1 day` and `N days` are read as "start N days from now", so they don't fail, but they never make an all-day event.
- Nothing on the way out knows all-day: `EventInput` (`api.ts`), Google and EWS `create` / `update` (`desktop/calendar.ts`), events kept here (`LS 'events'`), and the invitation mail (`desktop/ics.ts`).
- Reading all-day events already works: `allDay` on `CalEvent`, `isAllDay`, the `.cal-allday` strip, board cards.

### Parser

`parseWhen` returns `{ start, end?, minutes, allDay? }`:

- `end` is set when the text has a range or a length.
- `allDay` is set when the text names days but no time of day.

Callers that only want a start (remind, send later, jump to date, todo "when") keep using `start`. A range typed there means its start.

New things it reads. These go in the test table, with `now` = Thu 3 Dec 2026 10:15:

| Typed | Reads as |
|---|---|
| `all day`, `allday`, `whole day` | today, all day |
| `fri all day` | Fri 4 Dec, all day |
| `dec 9` (event form) | Wed 9 Dec, all day |
| `dec 9 - dec 11`, `dec 9 to dec 11`, `dec 9 – 11`, `9-11 dec`, `dec 9-11` | Wed 9 to Fri 11 Dec, all day (end is exclusive: 12 Dec 00:00) |
| `9.12. - 11.12.`, `9.12.-11.12.` | same |
| `9.12.`, `9.12.2026`, `9.12.26`, `2026-12-09` | Wed 9 Dec |
| `wed 9`, `9th`, `the 9th`, `dec 9th`, `9th of december`, `december 9` | Wed 9 Dec (a day number wins over a weekday that doesn't match; the readback shows the real weekday) |
| `wed 9 - fri 11` | Wed 9 to Fri 11 Dec, all day |
| `dec 9 for 3 days`, `dec 9 3 days` | Wed 9 to Fri 11 Dec, all day |
| `dec 9 10-12`, `dec 9 10:00 - 12:00`, `dec 9 10 am - noon` | Wed 9 Dec 10:00–12:00 |
| `2-3pm`, `2 pm - 3:30 pm`, `14-15`, `14.30-15` | today (or the next one, same rule as now) |
| `14.30`, `14:30` | 14:30 (`hh.mm` with no trailing dot is a time; `d.m.` with a trailing dot is a date) |
| `dec 9 10:00 - dec 11 14:00` | timed, across days |
| `midnight` | 00:00 |

Rules:

- Numbers right after or before a month name are days.
- Numbers with `am`/`pm`, `:mm` or `.mm` are times.
- Bare numbers in a range with nothing else are hours (`10-12`).
- A date in the past means next year, as today.
- A bare `3 days` (no date) keeps meaning "3 days from now", so remind and send later don't change. `dec 9 3 days` is a length because it follows a date. "A date" here is anything naming a day: a month day, a numeric date, a weekday, `today`, `tomorrow`, `next week`, `this weekend`.

Every row that passes in `tests/web/when.test.ts` today still passes.

### Event form

- `eventTimes` returns `{ ok, start, end, allDay }`. Timed events keep the 30 min default length.
- A date with no time in the event form is all-day. This is the one place where "no time" means all-day. Remind and the others keep `defaultHour`.
- `EventForm` carries `allDay`. `openEvent` copies it from the event, so saving without typing keeps an all-day event all-day.
- Readback under the field (`evParsed`, `week.tsx`), in the same date style as `fmtRange`:
  - `wed, dec 9 · all day`
  - `wed, dec 9 – fri, dec 11 · all day`
  - `wed, dec 9 10:00 – fri, dec 11 14:00`
- Bad time toast: `time? like “fri 2 pm 1 h” or “dec 9 - 11”`.

### Saving all-day

`EventInput` gains `allDay?: boolean`. For all-day, `start` is local midnight of the first day and `end` is local midnight after the last day.

- **Google** `create` / `update`: send `start: { date: 'YYYY-MM-DD' }`, `end: { date }`, using local dates with an exclusive end.
- **EWS** `create` / `update`: `<t:IsAllDayEvent>true</t:IsAllDayEvent>`, with start and end at local midnight in the event's own zone. *Author's call:*
  - Every request declares `TimeZoneContext` UTC (`soap()`), so an offset alone would likely land the event a day early.
  - Give all-day items `<t:StartTimeZone>` / `<t:EndTimeZone>` as a fixed-offset `TimeZoneDefinition`: the computer's offset on that date, with no daylight-saving rules. Windows zone names would need an IANA-to-Windows table, and the date is all that matters for an all-day event.
  - Leave `soap()`'s shared UTC context as it is.
- **Reading back, all providers:** an event marked all-day is drawn from local midnight of its first date to local midnight after its last date, whatever times the server sends. A UTC-midnight all-day event then never spills into an extra day (`dayEvents` checks `end > day start`).
- **Real-account check, done by the user** (the builder can't sign in): after building, create, change and delete an all-day and a multi-day event on a Microsoft 365 calendar and a Google calendar, and look at them in Outlook and Google Calendar on the web. This is the riskiest bit. The plan stops here and gives the user the exact steps.
- **Kept here** (`LS 'events'`): store `allDay`.
- **Invitation mail** (`ics.ts`): `DTSTART;VALUE=DATE:20261209`, `DTEND;VALUE=DATE:20261212`.

**Tests:**

- `when.test.ts` gets the table above.
- `ics.test.ts` gets an all-day invite.
- `calendar.test.ts` checks the Google request body and the EWS XML for all-day.

## 3. Board: past events are done

**Today:** an event is done only if ticked, stored as `day|id` in `LS 'todo:evdone'` (`todo.ts`).

**Change:**

- An event whose `end <= now()` is done by default.
- Unticking a past event stores `day|id` in a new `LS 'todo:evundone'`.
- `done = (evdone has it || past) && !evundone has it`.
- Ticking does the reverse. A past event goes back to the default: drop it from `evundone`. A future one goes into `evdone`.
- Existing ticks keep their meaning, so there's no migration.
- `now()` reads the clock tick, so a meeting turns done shortly after it ends without a reload.
- All-day events keep having no tick (as today). A past all-day event is drawn done (dimmed).

**Test:** a unit test of the done rule. Keep the rule a pure function in `todos.ts` or next to `evDone`, so it can be tested.

## 4. Board: Tab and keys on cards

**Today:** `boardKey` moves `S.todoSel` with arrows and J/K, but only over todos. Events can't be selected. The tick circles (`Ring`) are `<button>`s, so the browser's Tab lands on them.

**Change** (Superhuman feel: one selection that keys move, letter keys act on it):

- Selection covers every card in a day, in drawn order: events (all-day first, then by time), open todos, done todos. `S.todoSel` holds a card key (todo id, or `ev:day|id` for an event), or the selection gets a new field. Builder's call.
- `Tab` / `Shift Tab`: next / previous card in reading order, down the day and on into the next day's first card. Wraps at the ends. Empty days are skipped.
- `↑ ↓` / `J K`: within the day, now including events.
- `← →`: day, as today. It lands on the day's first card.
- `E` / `X`: done toggle for the selected card. Events use rule 3. Does nothing on all-day events.
- `Enter`: open. A todo opens in the pane; an event opens the event form (`openEvent`).
- `#` and `Shift ← →`: todos only, as today.
- Rings get `tabindex="-1"`, so the browser's Tab never stops on them. Mouse clicks still tick.
- The selected card has a visible selection style, events included, and scrolls into view.
- Board header buttons stay reachable by key (they all have keys or palette commands). Check that the label filter is in the palette. If not, add `Filter Board by Label…`.
- Event ring tooltip: `Done (E)` / `Not done (E)`, like todos.
- Keys sheet and README: add `Tab` / `Shift Tab` (next / previous card) to the board rows.

**Test:** a unit test for the card order and Tab stepping (pure function: days + cards → next key). Plus a smoke step: board, Tab twice, E, check the card is done.

## 5. Compose: discard key

**Today:** `Mod Shift ,` is matched as `k === ',' || k === '<'`. On a Finnish layout Shift+, is `;`, so it never fires.

**Change:** discard is `Mod Shift D` (`kl === 'd'`), the only discard key.

- Update `commands.ts` (`k: [MOD, 'Shift', 'D']`).
- Update the tooltip `Discard (${MOD}+Shift+D)` (`render.tsx`).
- Update the keys sheet row and the README keys table.
- `Mod Shift D` is free everywhere today.

Also check every other shifted-symbol key binding for the same trap: the key must match on `e.key` as typed, not on the unshifted symbol. The audit found only discard, but recheck while there.

## 6. Folders: make one, jump to one

**Today:** `V` (`openFolderPick('move')`) lists Inbox, Done, Spam, Trash and your own folders (`B.folders()`). `L` (Gmail) does the same for labels. `←` lists your folders. Nothing creates a folder.

**Change:**

- In the `V` and `L` picker, when the typed text matches no folder exactly, add a row `New Folder: <typed>` (`New Label: <typed>` in `L` on Gmail). Running it:
  - creates the folder on the server (new engine call `folderCreate(path)`: imapflow `mailboxCreate`, which on Gmail makes a label);
  - clears `S.folders`, so it refetches;
  - moves (or labels) the targets there, with the same toast and undo as any move.
  - On failure: `folder no make: <reason>`.
- Typed `a/b` makes a nested folder, using the server's delimiter.
- Command palette: one `Go to <Folder>` per own folder, same as the `←` menu entry does. Folders load the first time the palette needs them, as `openFolderPick` does.
- Demo (`web/demo.ts`): `folders` and `folderCreate` answer from memory, so the smoke test can click through it.
- README: one line under Triage: `move (V) to a folder, or make a new one there.`

**Test:**

- `mail.test.ts`: `folderCreate` calls `mailboxCreate` with the path.
- Smoke: `V`, type a new name, Enter, then the folder is in `←`.

## 7. Search completions

**Today:** the search page input (`.sq`) has no suggestions. The tips sit beside it. People suggestions exist for To/Cc (`people.ts`, `S.sugg`, `<Sugg>`), but their items are `Person`s and taking one writes `Name <addr>, `.

**Change:** while typing in `.sq`, suggest for the word under the caret:

| Word so far | Suggests |
|---|---|
| a bare prefix, 1+ letters (`f`) | search words starting with it: `from:` `filename:` … with a short hint each |
| `from:` `to:` `cc:` `bcc:` + text | people (`knownPeople` + contacts, as To/Cc), inserted as `from:addr@x.com ` |
| `in:` | only values today's search handles, per provider (*author's call*). Gmail: `inbox` `sent` `drafts` `spam` `trash` `anywhere`. Microsoft 365: `inbox` `done` `sent` `drafts` `spam` `trash` `all`, then own folders (quoted if they have spaces) |
| `label:` | Gmail only: own labels (quoted if they have spaces) |
| `is:` | `unread` `read` `starred` |
| `has:` | `attachment` |
| `domain:` + text | domains of known people |

- Hints are caveman, for example:
  - `from:` `who sent`
  - `to:` `who got it`
  - `subject:` `in subject`
  - `in:` `folder`
  - `label:` `gmail label`
  - `is:` `unread, read, starred`
  - `has:` `attachment`
  - `filename:` `file name`
  - `larger:` `size, like 5M`
  - `before:` `date, like 2025/06/01`
  - `older_than:` `like 3d`
  - `domain:` `sender's domain`
- Keys:
  - `↑ ↓` highlight; nothing is highlighted at first.
  - `Tab` takes the highlighted row, or the first.
  - `Enter` takes the highlighted row if you moved to one, else searches as today. Typing a plain word never gets hijacked.
  - `Esc` closes the list. A second `Esc` leaves search.
- Generalise `Sugg` so an item is a person or a plain `{ label, hint, insert }`. Taking a plain item swaps the word under the caret for `insert`. To/Cc behaviour is unchanged.
- Keep the matching (word under caret → items) a pure function in `web/search.ts`, next to `matchQuery`.
- Two small fixes in `toCriteria` (`desktop/mail.ts`), so every offered value works on Microsoft 365:
  - `in:` lowercases only role names. Own folder names keep their case, matched case-insensitively against the folder list.
  - `in:starred` searches Inbox with the starred filter, the same as `is:starred`.
  - Local search replaces this later.
- Once local search lands, people for `from:` and the like also come from the index. That's the other doc.

**Test:** `search.test.ts` gets cases for the completion function: `f` → `from:` and `filename:`; `from:ma` → people starting with ma; `in:` → folders.

## Left to the builder

- How `S.todoSel` grows to hold event cards.
- Exact names, and where small pure helpers live.
- Smoke-test step details.
- The order of tasks inside this batch. The parser and all-day work is the biggest. The rest are independent.
