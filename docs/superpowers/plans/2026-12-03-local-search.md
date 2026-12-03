# Local Search Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every search answers from a local SQLite full-text index of all mail (headers, flags, folders or labels, and ~4 KB of each mail's own text). The index fills itself newest first and stays in step with the server.

**Architecture:** Four new desktop modules, one job each:
- `desktop/searchdb.ts`: the store and the query translation. Pure `node:sqlite`, tested in memory.
- `desktop/mailtext.ts`: pick, decode and trim a mail's text. Pure, tested.
- `desktop/indexer.ts`: the quiet IMAP connection that fills the index and keeps it in step.
- `desktop/local.ts`: glue per account (db + indexer, search with server fallback, the act hook, status). `main.ts` calls it.

The web side gets a progress line, a settings section, and people from the index for completions.

**Tech Stack:** Electron 45 (Node 24.22, SQLite 3.54), `node:sqlite` FTS5, imapflow 2.12, strict TypeScript, `node:assert` tests (plain Node 24.22, SQLite 3.53), Solid 2.0 for the two UI bits.

**Spec:** `docs/superpowers/specs/2026-12-03-local-search-design.md`. Read it first. This plan argues from it.

**Depends on:** `docs/superpowers/plans/2026-12-03-fixes.md` is done and merged into this branch, including the user's real-account check. Task 9 of that plan made `completions()` and `searchSuggest`.

## Global Constraints

- No new dependencies: `node:sqlite` is built in. Checked 2026-12-03: FTS5 `trigram remove_diacritics 1`, `unicode61 remove_diacritics 2` with `prefix`, and `contentless_delete=1` all work in Electron 45 and in Node 24.22.
- The engine runs in Electron's main process. `node:sqlite` is synchronous, so write in transactions of ≤ 500 rows and yield (`await` a timer) between batches. No main-process block over ~50 ms.
- Index files: `<userData>/search/<safe email>.db` (same safe-name rule as `cacheFile` in `mail.ts`), with directory mode `0700` and file mode `0600`. Deleted on sign-out.
- Mail text never leaves the computer. The index never stores attachment content.
- Gmail IMAP download limit is 2,500 MB/day. The indexer spends at most 1,000 MB a day on the first fill. Exchange `THROTTLED` / `BYE`: back off 60 s, doubling to 15 min.
- Search words and meanings as in `README.md` ("Search words") and the spec's Goals. Mail text matches whole words and word starts. Subject, people and file names match any part of a word. Accents fold.
- UI text is caveman (`AGENTS.md`). Exact strings are in the tasks.
- Every task leaves these passing in `app/`: `npm test`, `npm run lint`, `npm run smoke` (or `xvfb-run -a npm run smoke`).
- Commit after each task: one plain sentence, with the trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Branch `fixes-and-local-search`.

## Review Focus

1. **The same mail in two folders on Microsoft 365** (Inbox and a moved copy, or Sent plus a reply in Inbox) shows as one result whose `folder` / `uids` open and act correctly. Owned by Task 4.
2. **UIDVALIDITY changes, or a folder renamed or deleted on the server,** while dude is closed: the folder's rows go, and no result points at a vanished UID. Owned by Task 5.
3. **Gmail "done" from the inbox** (INBOX UIDs, but the index holds All Mail rows) must not leave `in:inbox` finding the mail for longer than one keep-in-step pass. Owned by Task 6.
4. **Quotes, operators and odd input** (`"`, `*`, `NEAR`, `(`, an unterminated `"`) typed as a search must never become an FTS5 syntax error. Words are always passed as quoted FTS strings. Owned by Task 3.
5. **Sign-out while the first fill runs:** the indexer stops, the connection closes, and the file is deleted, with no write after the delete. Owned by Task 7.

---

### Task 1: Mail text: pick, decode, trim

**Files:**
- Create: `app/desktop/mailtext.ts`
- Test: `app/tests/desktop/mailtext.test.ts`

**Interfaces:**
- Produces:

```ts
import type { MessageStructureObject } from 'imapflow';
export interface TextPart { key: string; encoding: string; charset: string; html: boolean }
/** the first text/plain part not marked attachment, else the first text/html; null if neither */
export function textPart(bs: MessageStructureObject | undefined): TextPart | null;
/** a possibly cut-off part: base64 (cut to whole 4-char groups), quoted-printable, 7bit/8bit; any TextDecoder
 *  charset (unknown → utf-8); html → text (drop <style>/<script>, tags, decode &amp; &lt; &gt; &quot; &#NN; &nbsp;) */
export function decodePart(buf: Buffer, p: TextPart): string;
/** the mail's own words: quoted replies removed, whitespace squeezed, at most 4096 chars */
export function ownText(text: string): string;
```

- [ ] **Step 1: Write the failing tests** in `mailtext.test.ts`. A single-part body has key `'1'`; nested multipart keys look like `'1.1'`.

```ts
assert.deepStrictEqual(textPart({ type: 'text/plain', part: '1', encoding: 'quoted-printable', parameters: { charset: 'iso-8859-1' } } as never),
  { key: '1', encoding: 'quoted-printable', charset: 'iso-8859-1', html: false });
const alt = { type: 'multipart/mixed', childNodes: [
  { type: 'multipart/alternative', part: '1', childNodes: [
    { type: 'text/plain', part: '1.1', encoding: 'base64', parameters: { charset: 'utf-8' } },
    { type: 'text/html', part: '1.2', encoding: 'base64' } ] },
  { type: 'text/plain', part: '2', disposition: 'attachment' } ] };
assert.strictEqual(textPart(alt as never)?.key, '1.1');
assert.strictEqual(textPart({ type: 'image/png', part: '1' } as never), null);
assert.strictEqual(decodePart(Buffer.from('aGVsbG8gd8O2cmxk'), { key: '1', encoding: 'base64', charset: 'utf-8', html: false }), 'hello wörld');
assert.strictEqual(decodePart(Buffer.from('aGVsbG8gd8O2cmxkIQ='), { key: '1', encoding: 'base64', charset: 'utf-8', html: false }), 'hello wörld'); // cut mid-group
assert.strictEqual(decodePart(Buffer.from('caf=E9 =\r\nau lait'), { key: '1', encoding: 'quoted-printable', charset: 'iso-8859-1', html: false }), 'café au lait');
assert.strictEqual(decodePart(Buffer.from('<style>p{}</style><p>Hi &amp; bye</p>'), { key: '1', encoding: '7bit', charset: 'utf-8', html: true }).trim(), 'Hi & bye');
assert.strictEqual(ownText('Sounds good.\n\nOn Tue, 1 Dec 2026, Maya wrote:\n> old text\n> more'), 'Sounds good.');
assert.strictEqual(ownText('Yes.\n> quoted\nAnd more.'), 'Yes. And more.');
assert.strictEqual(ownText('Ok\r\n\r\nFrom: Maya L\r\nSent: Tuesday\r\nTo: me\r\nSubject: x\r\n\r\nold'), 'Ok');
assert.strictEqual(ownText('Kiitos.\n\nti 1.12.2026 klo 10.00 Maya kirjoitti:\n> vanha'), 'Kiitos.');
assert.strictEqual(ownText('x'.repeat(5000)).length, 4096);
```

- [ ] **Step 2: Run `node tests/desktop/mailtext.test.ts`.** Expected: FAIL (module missing).
- [ ] **Step 3: Implement `mailtext.ts`.**
  - Stdlib only: `Buffer`, `TextDecoder`, regex.
  - Quote-start lines for `ownText`, case-insensitive, matched on one line:
    - `On … wrote:`;
    - `… kirjoitti:`;
    - `-----Original Message-----`;
    - a `From:` line followed within 4 lines by `Sent:` or `Date:`.
  - Everything from the first quote start down is dropped, and so are lines starting with `>`.
- [ ] **Step 4: Run `node tests/desktop/mailtext.test.ts` and `npm run lint`.** Expected: PASS.
- [ ] **Step 5: Commit** — "Mail text for the search index: pick, decode, drop quotes".

### Task 2: The store

**Files:**
- Create: `app/desktop/searchdb.ts`
- Test: `app/tests/desktop/searchdb.test.ts`

**Interfaces:**
- Consumes: `Item` from `desktop/threads.ts`.
- Produces:

```ts
export interface Row extends Item { folder: string; labels: string[] }      // labels: Gmail, normalized (see below)
export interface FolderState { folder: string; validity: string; low: number | null; high: number; modseq: string | null; done: boolean; total: number }
export const SCHEMA = 1;
export function dbFile(dir: string, email: string): string;
export function gLabel(l: string): string; // Gmail label, normalized: '\\Inbox' → 'inbox', '\\Draft' → 'drafts', 'Work/Keep Me' → 'work-keep-me'
export class SearchDb {
  constructor(file: string);                                 // ':memory:' in tests; creates the schema; a different SCHEMA drops all and recreates
  put(rows: (Row & { text: string })[]): void;               // upsert by (folder, uid), one transaction
  drop(folder: string, uids?: number[]): void;               // no uids: the whole folder and its state
  flags(folder: string, uids: number[], f: { unread?: boolean; starred?: boolean; labels?: string[] }): void;
  uids(folder: string): number[];
  state(folder: string): FolderState | null;
  setState(s: FolderState): void;
  folders(): string[];                                       // folders that have state
  spent(day: string, add?: number): number;                  // bytes fetched on a local day ('YYYY-MM-DD'); adds, returns total
  stats(): { mails: number; bytes: number };                 // bytes: page_count * page_size
  close(): void;
}
```

Schema (`SCHEMA = 1`):
- `meta(k TEXT PRIMARY KEY, v TEXT)`.
- `msgs`, one row per message per folder:
  - `id INTEGER PRIMARY KEY`, `folder`, `uid`, `UNIQUE(folder, uid)`;
  - `mid`, `tid`, `chain` (JSON);
  - `subject`, `from_name`, `from_addr`, `people` (JSON `Person[]`, to and cc);
  - `date`, `unread`, `starred`, `list`, `size`;
  - `atts` (JSON);
  - `labels`: text `|a|b|`, so a label matches with `LIKE '%|x|%'`;
  - `snippet`.
  - Index on `date DESC`.
- `short`: FTS5 with columns `subject, sender, recips, files` and `tokenize='trigram remove_diacritics 1'`. Content is stored, since it's small. `rowid` = `msgs.id`.
- `body`: FTS5 with column `text`, options `content='', contentless_delete=1, prefix='2 3 4', tokenize='unicode61 remove_diacritics 2'`. `rowid` = `msgs.id`.
- `folders`: the `FolderState` columns.

- [ ] **Step 1: Write the failing tests** in `searchdb.test.ts`. Use `new SearchDb(':memory:')`:
  - put 3 rows in `INBOX` and 1 in `Sent`, with texts;
  - check `uids('INBOX')` is sorted;
  - re-`put` one row with a new subject and check the count is unchanged;
  - `flags` flips `unread` and `starred`;
  - `drop('INBOX', [2])` removes a row and its FTS rows. A `body MATCH` for its word finds nothing;
  - `drop('Sent')` removes the folder and its state;
  - `setState` / `state` round-trip;
  - `spent('2026-12-03', 500)` then `spent('2026-12-03', 300)` returns 800;
  - `gLabel` cases: `'\\Inbox'` → `'inbox'`, `'\\Draft'` → `'drafts'`, `'Work/Keep Me'` → `'work-keep-me'`;
  - a file db: open, put, close, reopen, and the row is there. With `meta.schema` set to `0`, reopening empties it.
- [ ] **Step 2: Run `node tests/desktop/searchdb.test.ts`.** Expected: FAIL.
- [ ] **Step 3: Implement `SearchDb`** with `DatabaseSync`. Use `PRAGMA journal_mode=WAL` for file dbs. Create the dir with `0700` and the file with `0600` (`fs.chmodSync` after open).
- [ ] **Step 4: Run `node tests/desktop/searchdb.test.ts` and `npm run lint`.** Expected: PASS.
- [ ] **Step 5: Commit** — "Search index store on node:sqlite".

### Task 3: Search words → query

**Files:**
- Modify: `app/desktop/searchdb.ts`
- Test: `app/tests/desktop/searchdb.test.ts`

**Interfaces:**
- Produces, on `SearchDb`:

```ts
query(q: string, o: { gmail: boolean; roles: Record<string, string | undefined>; limit?: number }):
  { rows: Row[]; unknown: boolean }; // newest first, at most limit (default 2000) message rows
people(q: string, limit?: number): Person[]; // senders and recipients whose name or address word starts with q, most mails first; '' → top
```

`roles` is `Conn.folders` from `mail.ts` (`inbox`, `done`, `sent`, `drafts`, `trash`, `spam`, `all`).

Meaning of each word (token regex as `toCriteria`: `/-?\w+:"[^"]*"|-?\w+:\S+|-?"[^"]*"|\S+/g`; a leading `-` negates):

| Word | Matches |
|---|---|
| plain `w`, `"phrase"` | `short` (any column) trigram, or `body` word-start (`"w"*`; a phrase as a phrase). A word under 3 chars: `LIKE` on subject/from, or `body` `"w"*`. |
| `from:` | `short` column `sender` (under 3 chars: `LIKE` on from_name/from_addr) |
| `to:` `cc:` `bcc:` | `short` column `recips` |
| `subject:` | `short` column `subject` |
| `filename:` | `short` column `files` |
| `domain:x` | from_addr ends `@x` or `.x` (not `badx`) |
| `is:unread` `is:read` `is:starred` `is:list` | the flags |
| `has:attachment(s)` | `atts != '[]'` |
| `larger:` `smaller:` | size, with `k` `m` `g` units as today |
| `before:` `after:` `older_than:` `newer_than:` | date, with the same day and `Nd/w/m/y` rules as `toCriteria` |
| `in:` / `label:` (Gmail) | role names map to labels: `inbox` → `|inbox|`, `sent` → `|sent|`, `drafts`, `starred` (= `is:starred`), `important`. `spam` / `trash` → those folders. `anywhere` → also spam and trash. Other values → `gLabel(v)` in `labels`. |
| `in:` / `label:` (Microsoft 365) | role names (`inbox done sent drafts spam trash`) → `folder = roles[x]`. `starred` = `is:starred`. `all` = no folder filter. Others → folder path or its last segment, `COLLATE NOCASE`. |
| no `in:` | everything except `roles.spam` and `roles.trash` |
| any other `key:` | `unknown: true` (the caller asks the server) |

Every user value reaches FTS5 only as a double-quoted string, with `"` doubled. It never reaches SQL except as a bound parameter.

- [ ] **Step 1: Write the failing tests.** In `searchdb.test.ts`, use a small fixture of six rows:
  - Maya Isomöttönen → me, in INBOX: "Poster v2" with a pdf; text "the poster looks great, see you tomorrow";
  - me → Maya, in Sent: a reply with the same Message-ID chain;
  - a newsletter, `list`, in INBOX, unread;
  - a mail in `Work/Keep Me`;
  - a mail in Spam;
  - an old mail dated 2024-05-01.

`ids(q)` returns the matching subjects, sorted. Assert:

```ts
assert.deepStrictEqual(ids('mott'), ['Poster v2']);              // sender, any part of a word
assert.deepStrictEqual(ids('isomött'), ['Poster v2']);           // accents fold
assert.deepStrictEqual(ids('tomor'), ['Poster v2']);             // text: word start
assert.deepStrictEqual(ids('morrow'), []);                       // text: not mid-word
assert.deepStrictEqual(ids('"looks great"'), ['Poster v2']);
assert.deepStrictEqual(ids('from:maya -has:attachment'), []);
assert.deepStrictEqual(ids('filename:pdf'), ['Poster v2']);
assert.deepStrictEqual(ids('is:unread is:list'), ['Weekly news']);
assert.deepStrictEqual(ids('in:"work/keep me"'), ['Keep this']);
assert.deepStrictEqual(ids('cheap'), []);                         // spam left out by default
assert.deepStrictEqual(ids('in:spam cheap'), ['Cheap pills']);
assert.deepStrictEqual(ids('before:2025/01/01'), ['Old one']);
assert.deepStrictEqual(ids('domain:example.edu'), ['Poster v2']);
assert.strictEqual(db.query('category:social', o).unknown, true);
for (const odd of ['"', 'a"b', 'NEAR(x y)', '(', '*', 'poster*', 'AND OR NOT'])
  assert.doesNotThrow(() => db.query(odd, o), odd);
assert.strictEqual(db.people('ma')[0].address, 'maya@example.edu');
```

Add the Gmail variant with `gmail: true`. Label `|inbox|` on one row: `in:inbox` finds it, and `label:work-keep-me` finds the labelled row.
- [ ] **Step 2: Run `node tests/desktop/searchdb.test.ts`.** Expected: FAIL.
- [ ] **Step 3: Implement `query` and `people`.**
  - Build one `SELECT … FROM msgs WHERE … ORDER BY date DESC LIMIT ?` with `id IN (SELECT rowid FROM short WHERE short MATCH ?)` sub-selects.
  - Map rows back to `Row`: parse the JSON columns, and split `labels` on `|`.
- [ ] **Step 4: Run `node tests/desktop/searchdb.test.ts` and `npm run lint`.** Expected: PASS.
- [ ] **Step 5: Commit** — "Search words become one local query".

### Task 4: One result per conversation across folders

**Files:**
- Modify: `app/desktop/threads.ts`
- Test: `app/tests/desktop/threads.test.ts`

**Interfaces:**
- Produces: `groupAcross(rows: (Item & { folder: string })[], rank: (folder: string) => number): Thread[]`.
  - The same union-find as `group()`, but keyed `` `${folder}|${uid}` ``. Gmail thread id, else Message-ID plus chain, never subject alone.
  - Each conversation gets `folder` = its lowest-rank folder, and `uids` = its UIDs in that folder.
  - `count` = distinct Message-IDs. `date`, `from`, `subject`, `snippet` and `key` come from the newest message. `unread` and `starred` are true if any message has them. `atts` are merged as in `group()`.
  - `id` = `` `${folder}:${uids.join(',')}` ``, newest first.
  - Factor the union-find out of `group()`, so both share it. `group()`'s output is unchanged (its tests prove it).

- [ ] **Step 1: Write the failing tests** in `threads.test.ts`.
  - Rows `INBOX` uid 5 (`<a@x>`), `Sent` uid 5 (`<b@x>`, In-Reply-To `<a@x>`), `Archive` uid 9 (`<c@x>`, unrelated).
  - `rank`: INBOX 0, Archive 2, Sent 3.
  - Expect 2 threads.
  - The first (newest) has `folder: 'INBOX'`, `uids: [5]`, `count: 2`.
  - The Sent uid 5 and the INBOX uid 5 are not merged as the same message: same uid, different folder, so count is 2, not 1.
- [ ] **Step 2: Run `node tests/desktop/threads.test.ts`.** Expected: FAIL.
- [ ] **Step 3: Implement `groupAcross`.**
- [ ] **Step 4: Run `node tests/desktop/threads.test.ts` and `npm run lint`.** Expected: PASS.
- [ ] **Step 5: Commit** — "Group search results into one row per conversation across folders".

### Task 5: The indexer: first fill

**Files:**
- Create: `app/desktop/indexer.ts`
- Modify: `app/desktop/mail.ts`. Export `imapClient`, `roles(acct): Promise<Folders>` (the `connect()` folder map), and `mailFolders(acct): Promise<string[]>` (role folders plus own folders, minus `notMail`). Extract `itemOf(m: FetchMessageObject, snippet: string): Item` from `toItem`, unchanged behaviour.
- Test: `app/tests/desktop/indexer.test.ts` (fake IMAP as in `mail.test.ts`)

**Interfaces:**
- Consumes: `SearchDb` (Tasks 2–3); `textPart`, `decodePart`, `ownText` (Task 1); `imapClient`, `roles`, `mailFolders`, `itemOf` (this task).
- Produces:

```ts
export interface Indexer { poke(folder?: string): void; stop(): Promise<void>; progress(): { mails: number; pct: number; done: boolean } }
export function startIndexer(acct: Acct, db: SearchDb, log: (line: string) => void, o?: { batch?: number; paceMs?: number }): Indexer;
```

What it does:
- **Its own connection** via `imapClient(acct)`, reconnecting like `watch()`: 10 s after a close, 60 s after a failed start.
- **Folders:**
  - Gmail: `roles.all`, `roles.spam`, `roles.trash`;
  - Microsoft 365: `mailFolders(acct)`.
- **On a folder open:**
  - a UIDVALIDITY that differs from `state.validity` → `db.drop(folder)`, a fresh state;
  - `total` = `mailbox.exists`.
- **First fill:**
  - round-robin over folders not `done`;
  - each turn takes the next `batch` (default 200) UIDs below `low` (or the newest, when `low` is null), from a `search({ all: true }, { uid: true })` list kept per folder for the session.
- **Per batch:**
  1. Fetch `{ uid, flags, envelope, internalDate, bodyStructure, size, threadId: gmail, labels: gmail, headers: [list-id, list-unsubscribe, precedence, auto-submitted, references, in-reply-to, thread-index] }`.
  2. `textPart()` for each mail.
  3. Group the UIDs by part key, and fetch `bodyParts: [{ key, maxLength: 8192 }]` per group.
  4. `decodePart` → `ownText` → `text`; `snippet` = `text.slice(0, 200)`.
  5. `itemOf(m, snippet)`, plus `folder`, plus `labels.map(gLabel)` → `db.put`.
  6. Update `low` and `high`. `done` when no UIDs are left below `low`.
  7. Count the bytes (parts plus 1 KB per mail) into `db.spent(today)`.
  8. `await` a `paceMs` timer (default 250).
- **Budget:** Gmail stops the first fill for the day once `spent(today) > 1e9`.
- **Throttling:** an error matching `/THROTTL|BYE|Too many/i` → wait 60 s, doubling up to 15 min, then go on.
- **Log** one line per batch: `` `index ${folder} +${n} ${Math.round(bytes / 1024)} KB ${ms} ms put ${putMs} ms` ``. `log` goes to `dude.log` (Task 7 wires it).
- **`progress()`:** `mails` = `stats().mails`; `pct` = `mails / Σ total`; `done` = every folder `done`.

- [ ] **Step 1: Write the failing tests** in `indexer.test.ts`. Use the `mail.test.ts` fake, extended:
  - `fetch` honours `bodyParts` and returns a `bodyParts` Map;
  - `mailbox.uidValidity` is settable;
  - `search` returns UIDs.

  Run `startIndexer` with `{ batch: 2, paceMs: 0 }` on 5 INBOX mails and poll until `progress().done`. Assert:
  - all 5 rows are in the db;
  - the first `put` held the two newest (record the `put` order through a spy);
  - row text comes from the part, with the quote dropped;
  - after a restart with a new indexer on the same db, nothing is refetched (the fetch count is unchanged);
  - changing `uidValidity` refills the folder;
  - a fetch that throws `THROTTLED` once is retried and the run finishes. Pass a `sleep` override in `o` so the backoff doesn't really wait;
  - `stop()` resolves and no `put` happens after it.
- [ ] **Step 2: Run `node tests/desktop/indexer.test.ts`.** Expected: FAIL.
- [ ] **Step 3: Implement** `indexer.ts` and the `mail.ts` exports.
- [ ] **Step 4: Run `npm test` and `npm run lint`.** Expected: PASS. `mail.test.ts` proves `toItem` didn't change.
- [ ] **Step 5: Commit** — "Indexer fills the search index newest first".

### Task 6: The indexer: keeping in step

**Files:**
- Modify: `app/desktop/indexer.ts`
- Test: `app/tests/desktop/indexer.test.ts`

**Interfaces:**
- Produces: `poke(folder?: string)`, which runs a keep-in-step pass for that folder (or all) within ~2 s.

A pass for a folder:
- **New mail:** UIDs above `high`, fetched as in a batch.
- **Gone mail:** `search all` UIDs compared with `db.uids(folder)`, and the missing ones dropped. Every pass for Inbox and Gmail All Mail; hourly for other folders.
- **Flags:**
  - with CONDSTORE (`client.enabled.has('CONDSTORE')` or the mailbox has `highestModseq`): `fetch('1:*', { uid, flags, labels: gmail }, { changedSince: modseq })` → `db.flags`, then save the new `modseq`;
  - without it: flags for the newest 2,000 UIDs every pass, all of them hourly.
- **Schedule:** every 60 s for Inbox (Gmail: All Mail), every 15 min for others, plus on `poke`.

- [ ] **Step 1: Write the failing tests.** On a filled fake folder:
  - add a mail, `poke()` → it's in the db;
  - remove one → gone after the next pass;
  - flip `\Seen` → `unread` changes;
  - Gmail fake with `highestModseq` and a changed label → `labels` updated with `changedSince` used (spy on the fetch options).
- [ ] **Step 2: Run `node tests/desktop/indexer.test.ts`.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run `npm test` and `npm run lint`.** Expected: PASS.
- [ ] **Step 5: Commit** — "Indexer keeps the search index in step with the server".

### Task 7: Wire it in: local search, act hook, status, sign-out

**Files:**
- Create: `app/desktop/local.ts`
- Modify: `app/desktop/main.ts` (handlers `search`, `act`, `signOut`, `signIn`, startup, `mailChanged`; new handlers below; `logError` gets a sibling `logLine(text)`)
- Modify: `app/desktop/preload.js`
- Modify: `app/web/api.ts`
- Test: `app/tests/desktop/local.test.ts`

**Interfaces:**
- Consumes: `SearchDb`, `startIndexer`, `groupAcross`, `mail.roles`.
- Produces:

```ts
// local.ts
export interface IndexStatus { on: boolean; mails: number; bytes: number; pct: number; done: boolean }
export function setDir(dir: string): void;
export function start(acct: Acct, log: (l: string) => void): void;          // no-op when off or already running
export async function stop(email: string, wipe?: boolean): Promise<void>;  // wipe: delete the db file (and -wal/-shm) and the off-flag
export async function search(acct: Acct, q: string, server: () => Promise<Thread[]>): Promise<Thread[]>;
export function afterAct(acct: Acct, t: Thread, action: Action): void;
export function poke(email: string): void;
export function status(email: string): IndexStatus;
export async function rebuild(acct: Acct, log: (l: string) => void): Promise<void>;
export async function setOn(acct: Acct, on: boolean, log: (l: string) => void): Promise<void>; // off: stop + delete file; flag file `<dir>/<safe email>.off`
export function people(email: string, q: string): Person[];
```

```ts
// api.ts, Mail (desktop only: not in Always)
search(q: string, o?: { server?: boolean }): Promise<Thread[]>;   // server: today's server search
indexStatus(): Promise<IndexStatus>;
indexRebuild(): Promise<void>;
indexSet(on: boolean): Promise<void>;
indexPeople(q: string): Promise<Person[]>;
```

What `local.search` does:
- index off or not started → `server()`;
- `query().unknown` → `server()`;
- else `groupAcross(rows, rank)`, capped at 300. Rank: Inbox 0, own folders 1, Done 2, Sent 3, Drafts 4, Spam 5, Trash 6.

`afterAct`:
- `star` / `unstar` / `read` / `unread` → `db.flags(t.folder, t.uids, …)`;
- `done` / `undone` / `trash` / `spam` / `move` → `db.drop(t.folder, t.uids)`;
- then `poke`.

`main.ts`:
- `search: (q, o) => o?.server ? mail.search(active(), q) : local.search(active(), q, () => mail.search(active(), q))`;
- `act` calls `local.afterAct` after success;
- `signOut` awaits `local.stop(email, true)` first;
- start the index after `loadAccounts` and after `signIn`;
- `mailChanged` also calls `local.poke`;
- `setDir(path.join(userData, 'search'))`.

- [ ] **Step 1: Write the failing tests** in `local.test.ts`. Use a fake `mail.ts` through `fakeModules` (a `roles` stub) and a temp dir:
  - `search` with the index off calls `server`;
  - after `put`ting rows straight into the db (`start` with a stub indexer, or a test-only `open(email)` export), `search` returns grouped threads and never calls `server`;
  - an unknown word calls `server`;
  - `afterAct(read)` flips `unread`;
  - `afterAct(move)` drops the rows;
  - `stop(email, true)` deletes the file, and a following `status` says `mails: 0`;
  - `setOn(false)` leaves the off-flag, and `start` then does nothing.
- [ ] **Step 2: Run `node tests/desktop/local.test.ts`.** Expected: FAIL.
- [ ] **Step 3: Implement `local.ts` and the wiring.** Also wire `main.ts`, `preload.js` and `api.ts`.
- [ ] **Step 4: Run `npm test`, `npm run lint` and `npm run smoke`.** Expected: PASS. The demo is untouched, because `search`'s second argument is optional.
- [ ] **Step 5: Commit** — "Search answers from the local index; server only while it fills or for unknown words".

### Task 8: Checkpoint: the user measures on real accounts

- [ ] **Step 1: Stop and hand the user these steps.** Wait for their numbers before Task 9.
  1. **Start dude from this branch** (`cd app/desktop && npm start`), signed in to Microsoft 365. Leave it open for 20 minutes.
  2. **Report the `index …` lines** from `dude.log` in the profile folder (Linux: `~/.config/dude/dude.log` or the "Kestrel Mail" folder). Pick a typical batch: KB, ms, and the `put` ms.
  3. **Report** any line with `THROTTL`, `BYE` or `Too many`.
  4. **Report the size of `search/<email>.db`** and its mail count (`sqlite3 search/<email>.db 'select count(*) from msgs'`, or the count in Task 9's settings row if that's already built).
- [ ] **Step 2: Check the numbers against the spec:**
  - size per 100k mails = `db bytes / mails × 100000`, which must be ≤ 1 GB, else lower `ownText`'s cap to 2048 and `maxLength` to 4096, and tell the user;
  - `put` ms ≤ 50, else move the indexer to a `worker_threads` worker before going on;
  - the Inbox, Done and Sent last-30-days part reached within ~5 min.

  Write the measured numbers into the spec's "Risks to check first" section, then commit.

### Task 9: UI: progress, settings, people from the index, merge while filling

**Files:**
- Modify: `app/web/app/data.ts` (`load('search')`)
- Modify: `app/web/app/render.tsx` (search tips line)
- Modify: `app/web/app/settings.tsx` (new section)
- Modify: `app/web/app/events.ts` (`ACTIONS` for `index-rebuild`)
- Modify: `app/web/app/people.ts` (`searchSuggest` adds `B.indexPeople`)
- Modify: `README.md` (Privacy; Search words line)
- Test: `app/tests/ui/smoke.ts`

**Interfaces:**
- Consumes: `B.search(q, { server: true })`, `B.indexStatus`, `B.indexRebuild`, `B.indexSet`, `B.indexPeople` (Task 7); `searchSuggest` (fixes plan, Task 9).

What to build:
- **`load('search')`:** after the local list is shown, if `B.indexStatus` reports `on && !done`, call `B.search(q, { server: true })`. Merge its threads in, skipping any whose `key` is already there, and redraw if still on that search.
- **Search tips (`TIPS` side):**
  - on, filling: `` `index: ${n.toLocaleString()} mails. ${pct}%. old mail come too.` ``;
  - on, done: `` `index: ${n.toLocaleString()} mails. all here.` ``;
  - off: nothing.
  - Read `B.indexStatus` when the search page opens.
- **Settings:** a section after "splits":
  - `<h3>search index</h3>`;
  - hint:
    - on: `` `${n} mails · ${mb} MB${done ? '. all here.' : ` · ${pct}%. old mail come too.`}` ``;
    - off: `off. search ask server.`;
  - a `Seg` `on` / `off`. Off toasts `index off. file gone.`;
  - a `rebuild` button (`data-a="index-rebuild"`), which toasts `index gone. fill again.`
  - Hidden in the demo (`B.indexStatus` missing).
- **`searchSuggest`:** for `from:` `to:` `cc:` `bcc:` values, after the local list, ask `B.indexPeople(value)` (250 ms debounce, as `suggest()` does with `B.people`) and merge in people not already listed, up to 8.
- **README:**
  - Privacy: `- Search index: headers and the first words of each mail kept on this computer for fast search (profile folder, only your user can read it). Gone on logout. Off in settings.`
  - Search words: `Search runs on a local index of all your mail. While it fills, the server helps.`

- [ ] **Step 1: Add a guard smoke step,** after `settings`: the demo shows no `search index` section (`![...document.querySelectorAll('h3')].some((h) => h.textContent === 'search index')`). It passes before and after this task, and catches the section leaking into the demo. Desktop behaviour is covered by Task 10's user check.
- [ ] **Step 2: Run `npm run smoke`.** Expected: PASS.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run `npm test`, `npm run lint` and `npm run smoke`.** Expected: PASS.
- [ ] **Step 5: Commit** — "Search index: progress, settings, people, server help while filling".

### Task 10: Final checks and the user's real-account check

- [ ] **Step 1: Run `npm test`, `npm run lint` and `npm run smoke` in `app/`.** Expected: all PASS. Paste the output tails in the handoff.
- [ ] **Step 2: Hand the user these checks**, on both accounts if they have both:
  1. **Search with the index filling** (`/`, `from:someone`, Enter): results show at once, more may arrive.
  2. **Once settings says `all here.`,** search for a word you know is only in an old mail's text. It's found with no wait.
  3. **On Microsoft 365, search a thread you replied to:** one row, not one for Inbox and one for Sent.
  4. **Mark one result done (`E`),** then search again with `in:inbox`: it's gone within a minute.
  5. **Settings → search index → `off`:** the file in `search/` is gone, and search still works (slower). Back `on`: it fills again.
  6. **Logout:** `search/` has no file for that account.
- [ ] **Step 3: Commit** any fixes from their report, each with its own test.
