# Local search: design

Date: 2026-12-03. Status: draft, waiting for approval.

## Why

Search goes to the server every time, and it's often slow:

- **Microsoft 365:** one search is three IMAP searches in a row (Inbox, Done, Sent). Each runs over the single shared connection, behind whatever else is using it.
- **Gmail:** faster, but it still waits on the network.

The on-disk cache holds only the newest ~200 mails per folder, so it can't answer a search. The user wants every search to be instant and to cover all mail, text included, all the way back.

## Goals

- Every search answers from a local index in well under 100 ms, including searches for a word in a mail's text.
- The index covers all mail in all folders, all the way back: headers, flags, folder or Gmail labels, and the first ~4 KB of each mail's own text (quoted replies removed, since those are indexed in the original mail). No attachment content.
- The index fills by itself, newest mail first, so recent mail is searchable within minutes of the first start. It then stays in step: new mail goes in, mail moved or deleted elsewhere comes out, read and starred state stays current.
- Every search word dude knows today works locally, with the same meaning (see `README.md`):
  - `from:` `to:` `cc:` `bcc:` `subject:` `domain:`;
  - `"phrase"`, `-word`;
  - `in:` `label:`;
  - `is:unread` `is:read` `is:starred`;
  - `has:attachment` `filename:` `larger:` `smaller:`;
  - `before:` `after:` `older_than:` `newer_than:`.
- Accents fold: `isomott` finds `Isomöttönen`.
- **How words match (the user's choice, option (a)):**
  - Mail text matches whole words and word starts, like Gmail and Outlook search: `isomött` finds Isomöttönen, `mott` doesn't.
  - Subject, people and file names match any part of a word, like today's `includes()`: `mott` finds a mail from Isomöttönen.
- **Disk:** about 0.3–0.6 GB per 100k mails (estimate, checked in the first spike). A reviewer measured ~3.8 GB per 100k for "any part of a word over 10 KB of text", which is why mail text is word-matched and capped.
- Search completions (from the fixes batch) also offer everyone in the index for `from:` and the like.

## Non-goals

- Relevance ranking or typo tolerance. Results are newest first, as today.
- Searching inside attachments.
- Finnish stemming.
- Replacing the folder-list cache. It stays as it is. Merging the two is a possible later step.
- The web demo. It keeps searching its fake mailbox with `matchQuery`.

## Anti-goals (a failure even if search works)

- The inbox, opening mail or sending gets slower, or the UI stutters while the index fills.
- dude hits Gmail's IMAP download limit (2,500 MB a day) or gets the account throttled by Exchange. The first fill must stay well inside both.
- Mail text leaves the computer, or stays on disk after sign-out.
- Search gets worse while the index is filling. Until then, server results still come in.

## Constraints

- No new dependencies. `node:sqlite` is built into Electron 45 (Node 24.22), and FTS5 with `tokenize='trigram remove_diacritics 1'` works there (checked 2026-12-03). Tests run under plain Node 24, which has the same module.
- The mail engine runs in Electron's main process (`app/desktop/mail.ts`). `node:sqlite` is synchronous, so writes go in short transactions and the UI never waits more than ~50 ms on the index.
- Same privacy treatment as the list cache:
  - one file per account in the profile folder, mode `0600`;
  - deleted on sign-out;
  - README's Privacy section says the index holds mail text.
- Caveman UI text (`AGENTS.md`).

## Approaches

1. **SQLite full-text index (`node:sqlite` FTS5) in the profile folder, filled by a quiet extra IMAP connection. Picked.** It's built in, stores on disk, queries in milliseconds over 100k+ mails, its trigram tokenizer matches substrings like today's `includes()` semantics, and it folds accents.
2. **JavaScript in-memory index (MiniSearch, FlexSearch), saved to disk.** Holds the whole mailbox's text in RAM and slows startup while it loads. Doesn't scale to years of mail. Not picked.
3. **External engine (Tantivy, Meilisearch).** Native binaries for three OSes and painful packaging, for no speed gain at this size. Not picked.

## Design

### Store

- One database per account: `<profile>/search/<email>.db`, file name made safe as in `cacheFile`.
- One row per message per folder, keyed by `(folder, uid)`, with:
  - UIDVALIDITY;
  - Message-ID, Gmail thread id, the reply chain (`chainIds`);
  - subject, from (name + address), to and cc, date;
  - unread, starred, list, size;
  - attachment names and types;
  - Gmail labels;
  - snippet (200 chars, as the list shows). The text itself is not stored, only indexed.
- Two FTS5 tables:
  - **short fields:** subject, people (names and addresses of from, to, cc) and file names, with `tokenize='trigram remove_diacritics 1'`, for any-part matching;
  - **text:** the mail's own text (up to ~4 KB, quoted replies removed), with `tokenize='unicode61 remove_diacritics 2'` and a prefix index. It's contentless or external-content, so the text isn't stored twice.
- Per-folder sync state: UIDVALIDITY, lowest UID indexed so far (the first fill walks down from the top), highest UID seen, and the MODSEQ where the server has CONDSTORE.
- A schema version. When it changes, drop the file and fill again.

Exact schema and indexes are the builder's call.

### Indexer

- One quiet IMAP connection per account, like the IDLE watcher (`watch()` in `mail.ts`), so it never waits on, or blocks, the UI's connection.
- **Which folders:**
  - Gmail: `[Gmail]/All Mail`, Spam and Trash. Labels come from `X-GM-LABELS`, so `in:` and `label:` work without walking every label.
  - Microsoft 365: every mail folder `folders()` lists, plus the special ones (Inbox, Done/Archive, Sent, Drafts, Spam, Trash).
- **First fill:** newest first, in batches of ~200 UIDs per folder, round-robin across folders so Inbox, Done and Sent are searchable early.
  - For each mail: envelope, flags, bodystructure, the list headers, and enough of the body to pull ~4 KB of the mail's own text.
  - Reuse `toItem`'s parsing where it fits. Fetch only the text part, capped (imapflow `bodyParts` with a byte limit, or `download()` with `maxBytes`, which decodes the transfer encoding and charset), rather than whole messages.
  - Keep the per-mail download under ~8 KB on average. 100k mails is then ~0.8 GB, spread over days if needed.
  - Remove quoted replies before indexing: lines starting with `>`, and everything from an `On … wrote:`-style line (and Outlook's `From:`/`Sent:` header block) down. Then cap at ~4 KB.
  - Pace it: a daily byte budget well under Gmail's limit, and back off on throttling errors (Exchange `NO [THROTTLED]`, `BYE`). Resume from the saved sync state after restart, sleep or sign-in.
- **Keeping in step:**
  - **New mail:** on the existing refresh tick and IDLE ping, fetch UIDs above the highest seen. Inbox within a minute; other folders within ~15 min.
  - **Gone mail:** compare `UID SEARCH ALL` against stored UIDs per folder. Inbox often; big folders rarely, e.g. hourly. Drop what's gone.
  - **Flags:** with CONDSTORE (Gmail), `CHANGEDSINCE`. Without it (Exchange), refetch flags for the newest ~2,000 in each folder on each pass, and all of them rarely.
  - **dude's own actions** (`act()`: done, move, trash, star, read) update the index at once:
    - flag changes write the new flags;
    - moves delete the old `(folder, uid)` row, and the target folder's next sync adds the new one.
  - **UIDVALIDITY change:** drop that folder's rows and fill it again.
- **Sign-out:** stop the indexer, close the connection, delete the file.

### Query

- Translate the search words into SQL plus an FTS `MATCH`, in one pure function (`web/search.ts` parses tokens today; `toCriteria` in `mail.ts` does the IMAP side). Same tokenizer as today, so quoting and `-` behave the same.
- Plain words and `"phrases"` match subject, people and file names anywhere in a word (trigram), or the mail text by word start (`word*` in the text table).
- Trigram needs 3+ characters, so a 1–2 character word falls back to `LIKE` on subject and people, plus a word-start match in the text.
- `in:` / `label:`:
  - Gmail: by label;
  - Microsoft 365: by folder, accepting the role names (`inbox`, `done`, `sent`, `drafts`, `spam`, `trash`, `starred`) and own folder names, case-insensitive.
- **Default scope (no `in:`):** everything except Spam and Trash. On Microsoft 365 that's wider than today (all folders, not only Inbox, Done and Sent), which is intended.
- Dates use the mail's `Date` header, falling back to INTERNALDATE.
- Results are grouped into conversations with the existing `group()` rules (Gmail thread id, else reply chain, never subject alone), newest first, capped at 300 conversations. On Gmail, results point at All Mail, as the server search does now.
- **One row per conversation, even when it spans folders** (Microsoft 365). *Builder's call by the author.* Today a conversation in Inbox, Done and Sent can show up to three times.
  - Group each folder with `group(msgs, folder)` as today. UIDs repeat across folders, so never mix folders in one `group()` call.
  - Then merge the rows that share a thread id or reply chain. Keep the row from the best folder: Inbox, then own folders, then Done, then Sent, Drafts last.
  - The kept row keeps that folder's `folder` and `uids`, so `Thread`, `thread()` and `act()` need no change. Opening it already pulls in the Sent and Done messages, as `thread()` does for an Inbox row.
  - `E` (done) acts on that folder's messages, the same as on an Inbox row today.
- **Unknown words** (Gmail extras like `category:`, `list:`, `around`): run the server search as today and say nothing.

### While the index is filling

- Search shows local results at once, then runs today's server search and merges what it finds (deduplicated by Message-ID).
- Once every folder has reached its oldest mail, server search stops being asked.
- The search page's tips column shows one line: `index: 41 200 mails. 63%. old mail come too.` Once it's done: `index: 112 000 mails. all here.`

### Settings

One row in Settings:

- `search index: 112 000 mails · 450 MB`
- a `rebuild` button: drops the file and fills again;
- an on/off switch. Turning it off deletes the file and goes back to server search.

On by default.

## Performance targets

- Search: < 100 ms for 100k mails, including grouping.
- UI: no main-process block over ~50 ms from the indexer. Write in transactions of ≤ 500 rows and yield between batches. If parsing or writes still stall the UI, move the indexer to a `worker_threads` worker; that's the builder's call after measuring.
- First fill: Inbox, Done and Sent for the last 30 days searchable within ~5 minutes of first start on a normal connection.

## Tests

- **Query translation:** every search word in the Goals list against an in-memory `node:sqlite` database with a handful of rows. Plain Node 24, in `app/tests/desktop/`. Include the matching rules: `mott` finds a sender Isomöttönen but not the word in the text; `isomött` finds both.
- **Quote stripping:** a reply with `>` lines and an `On … wrote:` block indexes only the new text.
- **Sync logic** with the fake IMAP client style of `mail.test.ts`:
  - first fill walks newest first and resumes from saved state;
  - new UIDs are added; gone UIDs are removed;
  - UIDVALIDITY change refills;
  - a move via `act()` updates the index.
- **Merge while filling:** local plus server results deduplicate by Message-ID.
- Smoke test still passes. The demo has no index.

## Risks to check first

These should be a short spike at the start of the plan, each against a real account:

1. Fetching only the text part, capped, from Microsoft 365 IMAP. Does imapflow's partial `bodyParts` or `download()` return decoded text reliably, and how fast is it per batch of 200?
2. Exchange throttling on a long first fill. What pace avoids `THROTTLED`?
3. Index size per 10k mails, to check the 0.3–0.6 GB per 100k estimate. If it comes out well over 1 GB per 100k, lower the text cap before going further and tell the user.

The user runs these on their own accounts. The builder can't sign in. The plan stops at each real-account check and gives the user exact steps: what to run or click, and what to look for.

## Left to the builder

- Schema, indexes, batch sizes and pacing numbers, within the targets above.
- Whether the indexer runs in the main process or a worker (measure first).
- Exact settings UI layout, using the existing settings rows.
- How the tips-column progress line updates (polling or a push event over IPC).
