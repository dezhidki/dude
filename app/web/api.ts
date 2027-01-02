// What the screens ask the mail engine, and the shapes that come back. desktop/main.ts answers
// these over IPC (desktop/preload.js passes them on as window.mail); web/demo.ts answers the subset
// a browser demo needs. Types only: nothing here exists at runtime.

export type Provider = 'microsoft' | 'google' | 'demo';
export type Answer = 'yes' | 'maybe' | 'no';
/** star / read flags, moves between folders, and copies (Gmail labels) */
export type Action =
  | 'done'
  | 'undone'
  | 'trash'
  | 'spam'
  | 'restore'
  | 'move'
  | 'copy'
  | 'star'
  | 'unstar'
  | 'read'
  | 'unread';

export interface Person {
  name: string;
  address: string;
}

/** someone on an invitation or event, with their answer (ACCEPTED, TENTATIVE, DECLINED, NEEDS-ACTION or '') */
export interface Guest {
  name: string;
  email: string;
  status: string;
  /** a room (Resources), not a person */
  room?: boolean;
}

export interface Account {
  email: string;
  provider: Provider;
  name?: string;
}

/** how the sign-in (the mail and calendar tokens) is kept on disk */
export type Store = 'keyring' | 'passphrase' | 'plain';

export interface KeyStatus {
  /** how it is kept now */
  store: Store;
  /** a system keyring answers */
  ring: boolean;
  /** kept under a passphrase, not typed yet this start */
  locked: boolean;
  /** kept in a keyring that does not answer now */
  lost: boolean;
  /** kept in a keyring that answers but can't read it (reset, another keyring, another machine): set aside this start,
   * as accounts.json.unread; sign in again */
  aside: boolean;
  /** moved off plain text in this run (at start, or as picked): backups from before still hold it */
  fromPlain: boolean;
  /** Linux with no keyring, and no other way picked: the start asks */
  ask: boolean;
  /** what Settings offers (Linux; macOS and Windows always use theirs) */
  choices: Store[];
}

/** an attached file as a list shows it */
export interface FileInfo {
  name: string;
  type: string;
  size: number;
  uid?: number;
  /** the folder of the mail it's on, when that isn't the row's (a search row spans folders), and its Message-ID */
  folder?: string;
  messageId?: string;
}

/** a conversation in a folder list */
export interface Thread {
  id: string;
  folder: string;
  subject: string;
  from: Person;
  to: Person[];
  date: number;
  unread: boolean;
  starred: boolean;
  list: boolean;
  count: number;
  snippet: string;
  atts?: FileInfo[];
  size: number;
  uid?: number;
  uids?: number[];
  /** each message's Message-ID, in the order of uids */
  mids?: string[];
  key?: string;
  threadId?: string;
  messageId?: string;
  /** Gmail: in the inbox too (All Mail, Gmail's Done, holds inbox mail); elsewhere the folder says */
  inbox?: boolean;
  /** in the Drafts folder: it opens to be written, not read (whatever list it shows in) */
  draft?: boolean;
}

/** a calendar invitation inside an email (parsed .ics, or an Outlook meeting request by its id) */
export interface Invite {
  method?: string;
  uid?: string;
  sequence?: number;
  title?: string;
  where?: string;
  start?: number | null;
  end?: number | null;
  allDay?: boolean;
  organizer?: { name: string; email: string } | null;
  attendees?: Guest[];
  cancelled?: boolean;
  /** Outlook: the meeting request's item id (details come from meeting()) */
  ews?: string;
  /** Google: the event's id */
  gid?: string;
  /** Outlook: details not read yet */
  pending?: boolean;
  /** Outlook: your answer so far */
  my?: string;
}

export interface Attachment {
  filename: string;
  type: string;
  size: number;
}

/** one email in an open conversation */
export interface Msg {
  id: string;
  uid?: number;
  folder?: string;
  subject: string;
  date: number;
  from: Person;
  /** the From header is not one plain address (two lines, a list, a comment, a route): no "always from" for it */
  oddFrom?: boolean;
  /** an odd From's addresses, each shown: a second one in it is plain to see */
  froms?: string[];
  /** the server's id of the mail, the same in each folder it's in (Gmail's X-GM-MSGID) */
  emailId?: string;
  to: Person[];
  /** the demo leaves out cc, html and invite when there are none */
  cc?: Person[];
  /** only when the mail has a Reply-To header */
  replyTo?: Person[];
  /** only when the mail has a Bcc header (drafts) */
  bcc?: Person[];
  messageId?: string;
  inReplyTo?: string;
  references?: string;
  text: string;
  html?: string | null;
  invite?: Invite | null;
  unsub?: { url: string | null; mail: string | null } | null;
  /** the mailing list's address (List-Post) */
  list?: string;
  attachments: Attachment[];
  /** from the Drafts folder */
  draft?: boolean;
}

/** a file you attach, read in the window */
export interface OutFile {
  name: string;
  type: string;
  size?: number;
  data: string; // base64
  /** a forwarded file still coming: not sent yet */
  loading?: boolean;
  /** in its mail's copy in Drafts: it came from that copy (opened from Drafts), or the last save that came back
   * carried it */
  saved?: true;
}

/** an email to send or keep as a draft */
export interface OutMsg {
  to: string;
  cc?: string;
  bcc?: string;
  /** where replies go, same format as to */
  replyTo?: string;
  subject: string;
  text: string;
  html?: string;
  fromName?: string;
  inReplyTo?: string;
  references?: string;
  messageId?: string;
  files?: OutFile[];
  /** a calendar part (iMIP) and its METHOD */
  ics?: string;
  method?: string;
  /** a saved draft this one replaces */
  replaceUid?: number | null;
}

/** how an event shows on your calendar */
export type ShowAs = 'free' | 'maybe' | 'busy' | 'away' | 'elsewhere';

export type Weekday = 'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat';

/** how a series repeats; its first date is the event's own start/end */
export interface Repeat {
  every: 'day' | 'week' | 'month' | 'year';
  interval: number; // every 2 weeks: 2
  days?: Weekday[]; // week: which weekdays (default: the start's weekday)
  monthDay?: number; // month: on the 9th
  nth?: { n: 1 | 2 | 3 | 4 | -1; day: Weekday }; // month: the 2nd tuesday, the last friday
  until?: number; // last day (local midnight), inclusive
  count?: number; // or: this many times
  skip?: number[]; // occurrence dates left out (local midnight of the day)
  move?: { date: number; start: number; end: number }[]; // one occurrence at another time
}

/** an event you create or change */
export interface EventInput {
  id?: string;
  title: string;
  start: number;
  end: number;
  where?: string;
  notes?: string;
  guests: string[];
  /** whole days: start is local midnight of the first day, end local midnight after the last */
  allDay?: boolean;
  /** update(): who was invited before, with their answers */
  attendees?: Guest[];
  showAs?: ShowAs;
  /** a room to book: create books it; update: undefined leaves it, null frees it */
  room?: Person | null;
  /** a series: its rule; start/end are the first date */
  repeat?: Repeat;
}

/** an event in the week view */
export interface CalEvent {
  id: string;
  title: string;
  start: number;
  end: number;
  allDay?: boolean;
  where?: string;
  organizer?: string;
  response?: string;
  server?: boolean;
  isMeeting?: boolean;
  isOrganizer?: boolean;
  cancelled?: boolean;
  notes?: string;
  showAs?: ShowAs;
  /** the series this occurrence belongs to (EWS: its UID; Google: recurringEventId) */
  series?: string;
  /** Google's iCalUID, Exchange's UID: every date of a series has its series' */
  uid?: string;
}

/** a whole series; repeat null: a rule dude can't read */
interface CalSeries {
  title: string;
  start: number;
  end: number;
  allDay: boolean;
  where: string;
  showAs?: ShowAs;
  repeat: Repeat | null;
}

export interface CalDetail {
  notes: string;
  organizer: { name: string; email: string } | null;
  attendees: Guest[];
  /** calSeries() only */
  series?: CalSeries;
}

export interface Folder {
  path: string;
  name: string;
}

export interface Contact extends Person {
  score: number;
  last: number;
}

export interface Ok {
  ok: boolean;
  id?: string;
}

/** a notification for new mail */
export interface Note {
  title: string;
  body: string;
  id?: string;
}

/** the app asks you to sign in again (desktop/main.ts askToSignIn) */
interface AuthInfo {
  email: string;
  provider: 'microsoft' | 'google';
  reason: string;
}

/** the local search index (pct is 0 to 100) */
export interface IndexStatus {
  on: boolean;
  mails: number;
  bytes: number;
  pct: number;
  done: boolean;
}

/** who answers an ai run: OpenRouter with your key, or Claude Code on this computer */
export type AiProvider = 'openrouter' | 'claude';

/** how hard the model thinks (Claude Code's --effort, OpenRouter's reasoning.effort); none: the provider's own */
export type AiEffort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

/** one turn of a run: your words (or what dude adds to them), or the model's earlier reply */
export interface AiTurn {
  role: 'user' | 'assistant';
  text: string;
}

/** a run as the window asks it; the key stays in main */
export interface AiRequest {
  provider: AiProvider;
  /** '' with Claude Code: its own default */
  model: string;
  /** only one the provider takes (ipcargs.ts EFFORTS); none: nothing sent */
  effort?: AiEffort;
  system: string;
  turns: AiTurn[];
  /** the reply's JSON schema */
  schema: Record<string, unknown>;
}

/** tokens in and out, dollars as the provider counts them (none if it doesn't), and the run's time */
export interface AiUsage {
  input: number;
  output: number;
  cost: number | null;
  ms: number;
}

export interface AiReply {
  json: unknown;
  usage: AiUsage;
}

/** a model the picker offers; price in dollars per 1M tokens */
export interface AiModel {
  id: string;
  name: string;
  price?: { input: number; output: number };
  /** OpenRouter: it takes reasoning.effort */
  thinks?: true;
  /** OpenRouter: the most tokens its top provider answers */
  maxOut?: number;
}

/** what OpenRouter says of the key set, in dollars (null: not said): it works, with what this key may still spend
 * (its own limit), what it spent, and the account's credits left; it does not (401); or it was not checked, and why */
export type AiKeyCheck =
  | { ok: true; keyLeft: number | null; used: number | null; left: number | null }
  | { ok: false }
  | { ok: null; why: string };

/** the picker's models, what OpenRouter says of the key set (null: no key, or Claude Code), and why there is no list */
export interface AiModelList {
  models: AiModel[];
  key: AiKeyCheck | null;
  listError?: string;
}

export interface AiSetup {
  /** an OpenRouter key is set (the window never gets it back) */
  key: boolean;
  /** how it is kept: as the sign-in is, or null: only until dude closes */
  kept: Store | null;
  /** Claude Code found here */
  claude: boolean;
}

/** everything window.mail offers (desktop/preload.js) */
export interface Mail {
  accounts(): Promise<Account[]>;
  signIn(provider: 'microsoft' | 'google', email: string): Promise<Account>;
  signOut(email: string): Promise<void>;
  keyStatus(): Promise<KeyStatus>;
  /** the sign-in kept under a passphrase: the accounts, or "wrong passphrase" */
  unlock(pass: string): Promise<Account[]>;
  keepAs(store: Store, pass?: string): Promise<KeyStatus>;
  /** a forgotten passphrase: the sign-in goes */
  forgetKeys(): Promise<void>;
  list(view: string): Promise<Thread[]>;
  listCached(view: string): Promise<Thread[]>;
  /** partial: the local index's hits while it still fills; searchServer has the rest */
  search(q: string, exact?: boolean): Promise<{ threads: Thread[]; partial: boolean }>;
  /** the server's hits alone (desktop only) */
  searchServer(q: string): Promise<Thread[]>;
  /** the conversation row holding the mail with this Message-ID (with its <>), null: none; unsure: none, but a folder
   * did not answer */
  mailByMid(id: string): Promise<Thread | null | 'unsure'>;
  indexStatus(): Promise<IndexStatus>;
  indexRebuild(): Promise<void>;
  indexSet(on: boolean): Promise<void>;
  indexPeople(q: string): Promise<Person[]>;
  thread(t: Thread, opts?: { peek?: boolean; unread?: boolean }): Promise<Msg[]>;
  related(t: Thread, have: Msg[]): Promise<Msg[]>;
  act(t: Thread, action: Action, folder?: string): Promise<Thread>;
  contacts(): Promise<Contact[]>;
  people(q: string): Promise<Person[]>;
  /** your organisation's rooms (Microsoft 365, calendar connected), else none */
  calRooms(): Promise<Person[]>;
  /** which of up to 8 rooms are free or busy over start..end, keyed by lowercased address; a room left out is unknown.
   * With spans, every date of a series is checked: busy if any clashes */
  calRoomsFree(
    addresses: string[],
    start: number,
    end: number,
    spans?: { start: number; end: number }[],
  ): Promise<Record<string, 'free' | 'busy'>>;
  send(msg: OutMsg): Promise<Ok>;
  invite(ev: EventInput): Promise<Ok>;
  saveDraft(msg: OutMsg): Promise<{ uid: number | null }>;
  /** key: every other copy of that draft too */
  deleteDraft(uid: number | null, key?: string): Promise<void>;
  folders(): Promise<Folder[]>;
  folderCreate(path: string): Promise<Folder>;
  calStatus(): Promise<{ connected: boolean; canConnect: boolean }>;
  calConnect(): Promise<{ connected: boolean }>;
  calEvents(from: number, to: number): Promise<CalEvent[]>;
  /** series: a new series' key on its dates (CalItem.series): Google's id, Outlook's UID; none when it wasn't read */
  calCreate(ev: EventInput): Promise<{ id: string; series?: string }>;
  calDetail(id: string): Promise<CalDetail | null>;
  /** guests left out: the guest list stays as it is */
  calUpdate(id: string, ev: Omit<EventInput, 'guests'> & { guests?: string[] }): Promise<Ok>;
  calDelete(id: string): Promise<Ok>;
  /** the series an occurrence belongs to: its notes, organizer, guests and `series` */
  calSeries(id: string): Promise<CalDetail | null>;
  /** changes the whole series; start, end and allDay go only with repeat */
  calUpdateSeries(id: string, ev: Partial<EventInput>): Promise<Ok>;
  calDeleteSeries(id: string): Promise<Ok>;
  rsvp(inv: Invite, answer: Answer, fromName?: string): Promise<{ via: 'calendar' | 'mail' }>;
  meeting(id: string): Promise<Invite | null>;
  /** messageId: the mail's, which finds it if it moved since folder and uid were read */
  attachmentData(
    folder: string,
    uid: number,
    name: string,
    index: number,
    messageId?: string,
  ): Promise<{ name: string; type: string; data: string }>;
  attachment(
    folder: string,
    uid: number,
    name: string,
    index: number,
    mode: 'open' | 'save',
    messageId?: string,
  ): Promise<{ path: string; name: string }>;
  notify(n: Note): Promise<void>;
  setUnread(n: number): Promise<void>;
  pushStatus(): Promise<{ live: boolean }>;
  /** an ai run, asked in main (the key never comes here); fails in dude's words, or with `ai stopped.` */
  ai(req: AiRequest): Promise<AiReply>;
  /** stops every ai run going */
  aiStop(): Promise<void>;
  aiSetup(): Promise<AiSetup>;
  /** sets the OpenRouter key; '' removes it */
  aiKey(key: string): Promise<AiSetup>;
  aiModels(provider: AiProvider): Promise<AiModelList>;
  onOpen(cb: (id: string) => void): void;
  onDo(cb: (what: string) => void): void;
  onAuth(cb: (info: AuthInfo) => void): void;
  onMail(cb: () => void): void;
}

/** the calls a browser demo can answer too; the rest only exist on the desktop */
type Always =
  | 'accounts'
  | 'signIn'
  | 'signOut'
  | 'list'
  | 'search'
  | 'mailByMid'
  | 'thread'
  | 'act'
  | 'send'
  | 'invite'
  | 'folders'
  | 'folderCreate'
  | 'rsvp'
  | 'calStatus'
  | 'calRooms'
  | 'calRoomsFree'
  | 'calEvents'
  | 'calCreate'
  | 'calDetail'
  | 'calUpdate'
  | 'calDelete'
  | 'calSeries'
  | 'calUpdateSeries'
  | 'calDeleteSeries'
  | 'attachmentData';

/** what the screens talk to: the desktop engine or the demo */
export type Backend = Pick<Mail, Always> & Partial<Omit<Mail, Always>> & { demo?: boolean };

/** why a note opens read only: its file isn't UTF-8 (a save would lose its bytes), or is marked read only */
export type NoteLock = 'NOT_UTF8' | 'READ_ONLY';
/** main's word for a notes call it refused: a bad path, a note another app removed, a name taken, a note too big, the
 * folder not there, or a NoteLock */
export type NoteFail = 'BAD_PATH' | 'GONE' | 'TAKEN' | 'TOO_BIG' | 'NO_FOLDER' | NoteLock;

/** a kept version of a note: when it was kept, its text's sha256 and its size in bytes */
export type NoteVersion = { t: number; hash: string; size: number; label: string }; // label: 14 Dec 14.02, as restored

/** a note as main reads it: its path in the notes folder (`work/Plan Q1.md`, `/` between folders; `.trash/` for the
 * trash) and its text (null: over 5 MB, never opened) */
export interface NoteFile {
  path: string;
  text: string | null;
  /** read only, and why; none: it can be written */
  lock?: NoteLock;
}

/** what changed in the notes folder: notes new or changed, paths gone, and the folders when they changed */
export interface NotesDiff {
  files: NoteFile[];
  gone: string[];
  dirs?: string[];
  /** the folder's pictures whole, when any changed */
  images?: Images;
}

/** the pictures in the notes folder (never the trash's): a path and its stamp, another one each time its bytes change */
export type Images = Record<string, string>;

/** the notes folder read whole: dir as shown (null: none picked yet), its notes and its folders */
export interface NotesFolder {
  dir: string | null;
  files: NoteFile[];
  dirs: string[];
  images: Images;
}

/** why notes sync stopped or waits. SHARE_LINK: a copyparty share link, which never has move or delete.
 * NOTES_PARTIAL: a folder in the notes folder not readable (SyncStatus.unread). NEW_FOLDER: the notes folder switched,
 * so sync went off */
export type SyncSay =
  | 'WRONG_PASSWORD'
  | 'NEED_PASSWORD'
  | 'NO_FOLDER'
  | 'BAD_URL'
  | 'CERT'
  | 'NEED_WRITE'
  | 'NEED_MOVE'
  | 'NEED_DELETE'
  | 'SHARE_LINK'
  | 'HTTPS_ONLY'
  | 'OFFLINE'
  | 'NO_NOTES'
  | 'NOTES_PARTIAL'
  | 'WOULD_TRASH'
  | 'NEW_FOLDER';

/** notes sync with the server (desktop/notesync.ts). stopped: nothing runs until a connect; paused: a pass would trash
 * many notes, only Sync Notes goes on */
export interface SyncStatus {
  on: boolean;
  url: string;
  user: string;
  /** a password in use (the window never gets it) */
  pass: boolean;
  /** how the password is kept: as the sign-in is, or null: only until dude closes */
  kept: Store | null;
  state: 'off' | 'idle' | 'syncing' | 'waiting' | 'stopped' | 'paused';
  said: SyncSay | null;
  /** the last good pass's time */
  last: number | null;
  /** notes the last pass left alone (a bad name, a twin, over 5 MB) */
  skipped: string[];
  /** the notes a paused pass would trash, else 0 */
  trash: number;
  /** with NOTES_PARTIAL: the folder not readable, in the notes folder ('' the notes folder itself) */
  unread: string | null;
}

/** a status push; first: the first good pass for this folder and server; copies: the notes a pass kept both texts of */
export interface SyncEvent {
  status: SyncStatus;
  first?: { up: number; down: number; copies: number };
  copies?: string[];
}

/** the notes folder, from main (desktop/notes.ts through preload.js) or the demo's store. Paths are inside the folder;
 * a failure's message is its word: a NoteFail, or the disk's code (ENOSPC) */
export interface Notes {
  /** the folder main keeps, read whole and watched (dir null: none picked yet) */
  open(): Promise<NotesFolder>;
  /** main's folder dialog: the folder picked, kept and opened; null: closed with none */
  pick(): Promise<NotesFolder | null>;
  /** ~/Notes, made if missing, kept and opened */
  useHome(): Promise<NotesFolder>;
  /** text saved over the note, written from base (null: made, or made again). Another app's text is kept beside it */
  write(path: string, text: string, base: string | null): Promise<NotesDiff>;
  /** a new note, under a free name (path, else `Name 2.md`…) */
  create(path: string, text: string): Promise<NotesDiff>;
  mkdir(path: string): Promise<NotesDiff>;
  /** moved or renamed, never over another note (TAKEN) */
  move(from: string, to: string): Promise<NotesDiff>;
  /** into the trash folder */
  trash(path: string): Promise<NotesDiff>;
  /** a picture's bytes. GONE, TOO_BIG, or BAD_PATH for a file that's no picture */
  image(path: string): Promise<Uint8Array<ArrayBuffer>>;
  /** bytes pasted or dropped, saved as a new picture under a free name (path, else `Name 2.png`…): the path it took */
  addImage(path: string, data: Uint8Array<ArrayBuffer>): Promise<{ path: string; diff: NotesDiff }>;
  /** write, synchronous: the save at quit. 'ok' or the failure's word */
  saveNow(path: string, text: string, base: string | null): string;
  /** another app's changes, as they come */
  onChange(cb: (d: NotesDiff) => void): void;
  // sync with the server (desktop/notesync.ts) and the versions it kept: main only, none in the demo
  syncStatus?(): Promise<SyncStatus>;
  /** the server checked, kept and synced; pass '': the one in use */
  syncSet?(url: string, user: string, pass: string): Promise<SyncStatus>;
  /** a pass now (Sync Notes) */
  syncNow?(): Promise<SyncStatus>;
  /** sync off; forget: the server and its password dropped too */
  syncOff?(forget: boolean): Promise<SyncStatus>;
  /** a note's kept versions, newest first */
  noteHistory?(path: string): Promise<NoteVersion[]>;
  /** a kept version saved as a new note beside it (history.versionName) */
  restoreVersion?(path: string, hash: string): Promise<NotesDiff>;
  /** sync's status, as it changes */
  onSync?(cb: (e: SyncEvent) => void): void;
}

/** what main knows of dude's releases (desktop/updates.ts) */
export interface UpdateInfo {
  /** the one running */
  version: string;
  /** GitHub was asked since dude started: before that there is only the version */
  checked: boolean;
  /** the newest release, when it is newer than the one running */
  newest: string | null;
  /** each newer release's notes (markdown, '' none), newest first; with none newer, the running one's */
  notes: { version: string; notes: string }[];
  /** the newest's page on GitHub, or the running one's */
  url: string;
  /** dude can get the newest and put it in place here */
  install: boolean;
  /** the newest is here and checked: a restart puts it in */
  ready: boolean;
}

/** new releases, from main through preload.js. The browser demo has none */
export interface Updates {
  /** what is known, with nothing asked of GitHub */
  state(): Promise<UpdateInfo>;
  check(): Promise<UpdateInfo>;
  /** the newest got and checked; fails with STOPPED after a cancel */
  get(): Promise<UpdateInfo>;
  cancel(): Promise<void>;
  /** dude quits, and comes back as the new one */
  restart(): Promise<void>;
  onProgress(cb: (p: { got: number; size: number }) => void): void;
}

declare global {
  interface Window {
    mail?: Mail;
    notes?: Notes;
    updates?: Updates;
  }
}
