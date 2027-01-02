<p align="center"><img src="app/desktop/assets/icon.png" width="96" alt="dude logo"></p>

# dude

No super. Just email. Keyboard-first desktop client for Gmail and Microsoft 365.

[![AI License](https://oss.korext.com/api/ai-license-badge/dezhidki/dude)](AI-LICENSE)

https://github.com/user-attachments/assets/83fb94ba-ffca-4114-b55c-4f458a61f87e


## Download

- Stable: [latest release](https://github.com/dezhidki/dude/releases/latest)
- Nightly: [rolling prerelease](https://github.com/dezhidki/dude/releases/tag/nightly), built from every push to `main`. May be broken.

| OS | File |
|---|---|
| Linux | `dude-<version>-linux-x86_64.AppImage` |
| macOS, Apple silicon | `dude-<version>-mac-arm64.dmg` |
| macOS, Intel | `dude-<version>-mac-x64.dmg` |
| Windows | `dude-<version>-win-x64.exe` (installer) |

Builds are unsigned. First run:

- **macOS**: drag to Applications, then `xattr -cr /Applications/dude.app`. Or right-click the app, then **Open**.
- **Windows**: SmartScreen warns. Click **More info**, then **Run anyway**.
- **Linux**: `chmod +x dude-*.AppImage`, then run it.
  - Ubuntu 23.10 and later block Chromium's sandbox for an AppImage. dude still runs, without it. Without the sandbox, a bug in Chromium could reach your files. To turn it on, lift Ubuntu's block. It lifts it for every app, not only dude:

    ```sh
    sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0   # until reboot
    echo 'kernel.apparmor_restrict_unprivileged_userns = 0' | sudo tee /etc/sysctl.d/60-userns.conf   # every boot
    ```

    Then restart dude.

### Updates

dude asks GitHub once a day if a new release is out. New one: the key bar says so, like `1.3.0 is out.`. Click it, or `Mod K`, then **Check for Updates**: shows what changed in each version you missed.

- **Linux**: **get it** downloads the new AppImage, **restart** puts it in place of the old one. Same file name, same folder. dude must be able to write that folder, else it only links the release page.
- **Windows**: **get it** downloads the installer, **restart** runs it, no questions. dude comes back by itself, without the arguments you started it with. Needs 1 GB free. Not installed, only unpacked: dude only links the release page.
- **macOS**: dude only tells. **release page** opens it. Builds are unsigned, so you swap the app by hand.
- Nothing downloads or installs until you say so. A downloaded file is checked against the size and SHA-256 GitHub lists. Not the same: thrown away, old dude stays.
- A send or an invite answer still waiting, or an event not saved: no restart until it is done.
- Quit with no **restart**: the file is thrown away. Get it again.
- Narrow window: no key bar, so a dot on `⋯` says it. **Check for Updates** is first there.
- Nightly is never offered. Only releases.
- Off: Settings, updates. **Check for Updates** still works by hand.

## Features

- **Sign-in**: Gmail or Microsoft 365 over OAuth (code + PKCE). Uses Thunderbird's public OAuth client registrations. Works where your org allows only Thunderbird.
- **Mail**: IMAP + SMTP with XOAUTH2. Conversations grouped by Gmail thread id or reply chain, never by subject alone.
- **Fast**: folder lists cached on disk, open instantly. IMAP IDLE push: new mail in seconds. Timer check as backup (15 s to 5 min).
- **Split inbox**: Important / Other (mailing lists go to Other). Add custom splits from a search query.
- **Triage**: done, remind me (snooze), star, read/unread, trash, spam, move, label (Gmail), mute, block sender, unsubscribe, "Get Me To Zero" bulk done.
- **Folders**: move (V) to a folder, or make a new one there. Go to any folder from the palette.
- **Compose**: markdown (bold, italic, code, lists, links), signature, To/Cc suggestions from your mail, each address a pill (the caret opens one as its text), snippets, attachments up to 25 MB each, drafts saved to the server.
- **Undo send and discard**: off, 3, 5, 10 or 20 s. Discard keeps the Drafts copy till then. An answer to an invite waits too: `Z` takes it back. Quit before then: organizer not told.
- **Send later**: kept locally. App must be open when due. No attachments.
- **Typed times** for remind, send later, events, jump to date: `8 am`, `2h`, `3 days`, `mon 9:30`, `aug 7`, `next week`, `this weekend`, `tomorrow 2 pm 30 min`, `dec 9 - 11`, `9.12.`, `dec 9 2027`, `all day`, `2-3pm`.
- **Calendar**: day pane beside mail, week view, create/edit/delete events, all-day and multi-day events. Guests get real invites.
  - Connect: Google uses its Calendar API, no extra step. Microsoft 365: run **Connect Calendar** once (Exchange Web Services). Not connected: events kept on this computer, invites sent as iCalendar mail.
  - Show as: free, maybe, busy, away, elsewhere. Google: free and busy only.
  - Rooms (Microsoft 365): type a letter or digit in where. Names with a word starting with it come first. An empty where shows rooms you booked here. Each room shows free or busy. `↓` then `Enter` picks one. Saving books it.
  - Repeats: a when that starts with every makes one series, one invite. `every tue 13.30 until feb 2`, `every weekday 9-10 10 times`, `every 2 weeks on mon`, `every month on the last fri`. Open one date, then **Edit Series** or **Delete Series**. Needs a connected calendar. A room on a series needs an end.
  - Mail on events: open or make one, then `Mod Shift M` attaches a mail. Kept here only, never on the server. A series' mail is on every date, and in Edit Series.
- **Todo board**: week as columns, one per day, plus someday. Todos carry labels, tasks, notes and mail. `D` on a mail makes one. Drag a card to move it. Filter by label. Settings: weekends, declined events, week start, for week and board.
- **Notes**: plain `.md` files in one folder (`~/Notes`, or pick one). Other apps open them too. A note reads as a page: bold is bold, checkboxes tick by click. Markdown shows only where you edit. Folders, `[[links]]` by name, notes linked from, search over all notes. Saves as you type. Another app's change shows; when both changed, both are kept. Trash is a folder.
  - Pictures show in the note: `![[pic.png]]`, `![[pic.png|300]]` (300 px wide), `![words](path/pic.png)`, or an `https` address. Cursor on one shows its text. Paste or drop one while editing, or `Mod K`, then **Add Picture**: dude saves it in `images` in the notes folder. 20 MB max each.
  - Tables show as tables: type in a cell. `Tab` goes to the next cell, past the last adds a row. Type a header line and a line of dashes (`| a | b |`, then `|--|--|`), or `Mod K`, then **Add Table**. `+` at the edge adds a column or row. `Mod K` has the rest: move, align, remove. Cells pasted from a sheet fill cells. The file keeps plain markdown.
  - Links to mail, events, todos and people: `Mod K`, then **Copy Link** or **Add to Note**, links the open mail, event or todo. `@` in a note links a person. What is linked shows `in notes:`.
  - Todo links, and links to events kept here (no calendar connected), work only on the computer they were made on.
- **WebDAV sync**: notes sync both ways with your WebDAV server. see [WebDAV sync](#webdav-sync).
- **Invites**: RSVP yes/maybe/no from the mail. Answered in your calendar when connected, else by iCalendar reply mail.
- **Files**: PDF and image viewer inside the app. Open or save to Downloads. A file that can run code (`.exe`, `.js`, `.lnk`, `.docm`…): save only.
- **Desktop**: tray icon with unread count, new-mail notifications (important / all / off), close hides to tray, one instance only.
- **Command palette**: every action, searchable by name.
- **Themes**: carbon or light. Color: blue, mint, lime, peach, rose, or your own.
- **Key bar**: bottom of every screen. Shows what keys do to what is picked. Click works too.

Search words: `/` opens search. empty box lists your recent searches, then the common words. completions show as you type. `Tab` takes one. `Enter` on a recent one runs it. `from:` `to:` `cc:` `bcc:` `subject:` `domain:` `"phrase"` `-word` `in:` `label:` `is:unread` `is:read` `is:starred` `has:attachment` `filename:` `larger:5M` `smaller:` `before:2025/06/01` `after:` `older_than:3d` `newer_than:`. Search runs on a local index of all your mail. While it fills, the server helps: Gmail gets the query as is. Microsoft 365 without `in:` searches Inbox, Done and Sent.

### WebDAV sync

notes, and pictures in their folder, sync both ways with any WebDAV server that gives read, write, move and delete. copyparty is the one tested.

- turn on: Settings, notes, webdav sync. type server folder, user, password, then `Enter`.
- `Mod K`, then **Sync Notes**: syncs now.
- `Mod K`, then **Note History**: versions sync kept of the open note, never of pictures. `Enter` brings one back beside it, never over it. versions stay on this computer, 90 days or 200 MB, whichever cuts first.
- password kept like sign-in. no keyring and start question not answered: kept only until dude closes, then settings asks again.
- plain `http` only inside home network.
- remove forgets server and password. it touches no note.

Server side:

- one folder only for notes. the login needs read, write, move and delete on it.
- dude's server trash is `.trash/` in that folder. empty it by hand.
- a pass that would trash many notes or pictures pauses. **Sync Notes** goes on.
- a picture over 20 MB, a note over 5 MB: not synced. Settings names it.

copyparty, for example:

- one volume only for notes, and an account with `rwmd` on it: `-v /srv/notes:notes:rwmd,me`. dude needs no volume flag.
- an account, not a share link. a copyparty share never moves or deletes, whatever boxes are ticked.
- phone or desktop WebDAV app that sends no `X-OC-Mtime`: give the volume `daw`, or its edits land as `Plan.md-<time>-<random>.md` copies.
- not on that volume: `rand`, `lifetime`, upload hooks that move files.
- with `dedup`, add `davrt`.
- to see `.trash/` in copyparty, give the account the `.` right.

downgrade to 0.5.19 or older: remove the WebDAV server in Settings first. old dude reads saved sync password as an account.

## Keys

`Mod` = `Ctrl`, or `⌘` on macOS. macOS shows chords its way: `⌘⇧M`. `?` shows all keys in the app, from the same list as the palette.

| Key | Action |
|---|---|
| `Mod K` | command palette |
| `J` / `K` | next / previous conversation |
| `↓` `↑` or `N` `P` | next / previous message (in a thread) |
| `Enter` | open. In a thread: expand message, else reply all |
| `Esc` | back |
| `←` | folder menu |
| `→` | into the side pane (the day's events, or the sender's other mail): `↓` `↑` or `J` `K` move, `Enter` opens, `←` or `Esc` back |
| `Tab` / `Shift Tab` | next / previous split |
| `Backspace` | in an empty new split prompt: back to the palette |
| `/` | search |
| `E` / `Shift E` | mark done / not done |
| `H` | remind me |
| `S` / `U` | star / read-unread |
| `#` / `!` | trash / spam |
| `V` / `L` | move / label (Gmail) |
| `X` / `Mod A` / `Mod Shift A` | select / select all / select all from here |
| `Z` | undo (also undo send, discard) |
| `O` / `Shift O` | expand message / all messages |
| `Shift N` | show new messages in thread |
| `C` / `R` / `F` | compose / reply / forward. `C` brings back a kept draft first |
| `Shift C` | new mail. always blank, kept drafts stay kept |
| `;` | insert snippet |
| `Tab` / `Shift Tab` | in composer: into / out of quoted text (reply, forward) |
| `Mod Enter` | send. In event or todo form: save. `Enter` in their notes: new line |
| `Mod Shift L` | send later |
| `Mod Shift C` / `Mod Shift B` | change Cc / Bcc |
| `Backspace` / `Mod Backspace` | in To, Cc, Bcc: open the last address / remove the open or last address |
| `Mod Shift A` | attach (in composer) |
| `Mod Shift D` | discard draft |
| `Mod B` / `Mod I` / `Mod E` | bold / italic / code (composer) |
| `Tab` / `Shift Tab` | in a composer list or code block: indent / outdent |
| `Ctrl Tab` / `Ctrl Shift Tab` | next / previous field (`Ctrl` on macOS too) |
| `Esc` / `Enter` | in composer: leave field, mail stays open, other keys work / back to writing at caret. `Esc` again: close. empty reply goes, `Z` undo |
| `S` | open file: save to Downloads |
| `Mod ,` | settings |
| `G` then `I` `O` `S` `D` `T` `E` `H` `A` `!` `#` | Important, Other, Starred, Drafts, Sent, Done, Reminders, All Mail, Spam, Trash |
| `0` | day calendar beside mail. on board: its month. a narrow window hides it until `0`. |
| `2` / `1` | week view / back to mail |
| `B` | create event |
| `-` / `+` | previous / next day (`=` works too). Week view and board: previous / next week, week view also `←` `→` |
| `J` / `K` or `↓` `↑` | week view: next / previous event. `Enter` opens it |
| `T` | today (week view) |
| `Y` / `M` / `N` | rsvp yes / maybe / no: an event open in its form, an invite open or picked in the list. No invite: `N` is next |
| `3` | todo board |
| `Tab` / `Shift Tab` (board) | next / previous card |
| `D` | new todo. On a mail: todo with that mail |
| `Enter` / `E` or `X` / `#` (board) | open / done / delete the todo (`E` and `X` tick an event too) |
| `→` `←` / `↓` `↑` or `J` `K` (board) | day after / before, card below / above |
| `Shift →` / `Shift ←` (board) | todo a day later / earlier |
| `Mod Shift M` | in an open todo or event: attach a mail |
| `Enter` or `,` / `Backspace` | in an open todo's labels: add / remove the last |
| `Tab` then `Space` | in an open todo: tick a task |
| `Tab` then `Enter` | in an open todo or event: open its mail |
| `4` | notes |
| `J` / `K` (notes) | next / previous note |
| `↓` `↑` / `←` `→` (notes) | scroll the note / fold, unfold its folder |
| `Enter` / `Esc` (notes) | edit / stop editing |
| `Tab` / `Shift Tab` (notes) | next / previous link or checkbox, then the notes linked from. `Enter` follows, or ticks |
| `Tab` / `Shift Tab` / `Enter` | in a note's table: next cell (past the last: new row) / previous cell / cell below. `Enter` on an empty last row leaves the table |
| `Alt Enter` / `Mod Enter` | in a note: follow the link at the caret / tick or untick the box on the line |
| `Alt ←` / `Alt →` | back / forward through links followed |
| `C` / `Mod O` / `/` (notes) | new note / open note by name (any screen) / search all notes |
| `V` / `F2` / `#` (notes) | move / rename (links follow) / trash. `Z` undoes these and ai: note steps, on the notes only |
| `[[` | in a note: link a note by name |
| `↑` / `↓` | in an ai: ask or revise field: older / newer line sent. on the field's first / last line only. `↓` past the newest: your text back |
| `Shift Enter` | in an ai: ask or revise field: new line. `Enter` sends |
| `@` (notes, editing) | suggests people once a letter follows. `Enter` links one |

## Try it in a browser

Web build runs a mock demo mailbox. No account needed.

```sh
(cd app && npm ci && npm run build)        # builds app/web into app/dist (Vite)
python3 -m http.server -d app/dist 8000    # or: npx serve app/dist
```

Open the page, click **go**, then **try demo**. Real mail needs the desktop app.

## Run / build from source

```sh
(cd app && npm ci)  # the UI's build tools
cd app/desktop
npm ci
npm start           # builds the UI, starts Electron
npm run package     # installer for the current OS, into app/desktop/dist
```

- Code: strict [TypeScript](https://www.typescriptlang.org). `app/web` is the UI ([Solid](https://docs.solidjs.com) 2 components, built with [Vite](https://vite.dev)), `app/desktop` the Electron app and mail engine (Electron runs its `.ts` files as they are), `app/web/api.ts` what the two say to each other. Tests in `app/tests`, images in each part's `assets`.
- Tests: `cd app && npm test` (plain Node 24; the mail engine's tests need `app/desktop` installed).
- Lint, format and types: `cd app && npm ci && npm run lint` ([Biome](https://biomejs.dev), then `tsc`). `npm run fix` applies Biome's fixes.
- UI smoke test: `cd app && npm run smoke` (needs `app/desktop` installed). Clicks through the demo in a hidden window and fails on any warning.
- Separate profile: `DUDE_PROFILE=/some/folder npm start`.

## Release

- CI: `.github/workflows/build.yml`. Builds Linux, macOS, Windows on every push to `main`. Lint, types, tests and the UI smoke test run first.
- Push to `main` replaces the `nightly` prerelease.
- Versioned release: push a tag. Version comes from the tag.

```sh
git tag v0.4.0 && git push --tags
```

## Privacy

- Note versions stay on this computer, in dude's data folder.
- No dude server. App talks only to Google or Microsoft: sign-in, IMAP, SMTP, calendar. And the AI you turn on, if any, and your WebDAV server, if WebDAV sync is on. And GitHub, for updates.
- Updates: once a day dude asks GitHub's public API for dude's list of releases. A failed ask tries again next hour. The file comes from GitHub too, only when you press **get it**. Sent: the name `dude`, nothing of you, your mail or your version. GitHub sees your IP address, as any site does. Settings turns the daily ask off.
- AI: off by default. Settings picks one: OpenRouter (only providers that say they don't collect your data), or Claude Code on this computer, on your Claude plan (no tools, no MCP, no settings). OpenRouter key: kept like the sign-in tokens, never shown again, never in the log. dude checks the key at once on OpenRouter's key call: what it may still spend, or what it used, and the account's credits. No keyring and start question not answered: key kept only until dude closes, never as plain text. ai: commands (Ctrl+K) send only what the window shows, and read only a message, file, event's notes and guests, or todo's notes and tasks from it. On notes: the open note whole, and of other notes only the titles the list shows. A plan runs only when you accept it, and shows in full what each step writes. A change to your draft or note shows as a diff: what goes red and struck, what comes green, long stretches not changed as a line count. When you ask, a plan makes a note, adds to the end of a note you name, or changes the open note. Never over another note, and not if the note changed since ai saw it. It never reads the note it only adds to. `Z` on notes undoes, unless the note changed since. A web picture ai adds to a note becomes a plain link: a picture loads by itself and could tell its server things. Sends and deletes need Ctrl+Enter (⌘ Enter on a Mac). A plan mails people (send, RSVP, invites, event changes, cancellations) only when what you type tells dude to send: send on its own or after and or then, like `ok, send it` or `invite them and send`. Send in the mail's own words (`ask her to send the slides`), in a question, or with a no beside it (don't send, skip sending) does not count. A revision can say send, or take it back with don't send. Only ai: Ask and ai: Draft Reply take typed words, so only they can mail anyone. Each such step names who gets mail, an event's guests as the calendar has them, and stops if it would mail anyone else. No send said: a new event with guests, or a change to a meeting, opens filled in its form, one form a plan, and mail goes only when you save it. A meeting is not deleted with no send said. Lines you send (asks, revisions) kept on this computer only, last 50, for `↑` `↓`. The list never goes to the model. **ai: Clear History** drops them.
- Tokens: encrypted with the OS keychain (Electron `safeStorage`), in a file only your user can read (mode `0600`). Linux on a desktop Chromium doesn't know (sway, i3, …): dude asks the Secret Service (gnome-keyring, KeePassXC) or KWallet itself, when one is on the session bus. No keyring at all? dude asks at start:
  - `K` get a keyring: install guide for Ubuntu, Debian, Fedora, Arch, and the sway step.
  - `P` passphrase each start: scrypt, then AES-256-GCM. Safe from a stolen disk, a backup, other users. Not from apps you run while dude is open, nor a weak passphrase. Forgot it: sign in again.
  - `T` plain text: only your user can read it. Not safe from a stolen disk, a backup, apps you run.
  - Settings changes it. Your sign-in moves over, no new sign-in. macOS and Windows always use their keychain and never ask.
  - Only the tokens. Folder-list cache and search index stay plain on disk.
- Folder-list cache, reminders, snippets, todos, settings, `dude.log`: local, in the profile folder.
- Search index: headers and the first words of each mail kept on this computer for fast search (profile folder, only your user can read it). Gone on sign out. Off in settings.
- HTML mail renders in a sandboxed frame. It reaches no local files. Remote images and backgrounds stay off: `I` or `show` loads them once, `always from` for a sender or domain (settings lists these, each removable). Images inside the mail always show.

## License

MIT. See [LICENSE](LICENSE).

Built with AI (Claude Code). Provenance: [AI-LICENSE](AI-LICENSE), [.ai-attestation.yaml](.ai-attestation.yaml). Refresh before a release:

```sh
npx @korext/ai-attestation scan && npx @korext/ai-license generate
```
