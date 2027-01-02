// What each call from the window may take, checked in main before it runs: main trusted the window's TypeScript types
// alone. Each argument is checked at its top (a string, a number, an object, one of some words); what a call reads
// deeper into a request is checked where it is written (calshared.ts repeatOk).
import type { Action, AiEffort, AiProvider, Answer, Mail, Notes, Store, Updates } from '../web/api.ts';

/** the calls main answers: the page's Mail contract, less its events, with setUnread sent as unread */
export type Calls = Omit<Mail, 'onOpen' | 'onDo' | 'onAuth' | 'onMail' | 'setUnread'> & { unread: Mail['setUnread'] };

type Check = (v: unknown) => boolean;
const str: Check = (v) => typeof v === 'string';
const num: Check = (v) => typeof v === 'number' && Number.isFinite(v);
const bool: Check = (v) => typeof v === 'boolean';
const obj: Check = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const list =
  (c: Check): Check =>
  (v) =>
    Array.isArray(v) && v.every(c);
const one =
  (...words: unknown[]): Check =>
  (v) =>
    words.includes(v);
const opt =
  (c: Check): Check =>
  (v) =>
    v == null || c(v); // left out, or null
// every word of a type, as a record's keys: a word added to the type and not here fails tsc, not the app (the smoke's
// demo never comes through main)
const every = <W extends string>(words: Record<W, 0>): Check => one(...Object.keys(words));

type Checks<T extends unknown[]> = { [I in keyof T]-?: Check }; // one per parameter
/** one check per parameter of each call, no fewer and no more: a parameter added in api.ts and not here fails tsc */
export type ArgChecks = { [K in keyof Calls]: Checks<Parameters<Calls[K]>> };

const ARGS: ArgChecks = {
  accounts: [],
  signIn: [every<Parameters<Mail['signIn']>[0]>({ microsoft: 0, google: 0 }), str], // a calendar's: calConnect only
  signOut: [str],
  keyStatus: [],
  unlock: [str],
  keepAs: [every<Store>({ keyring: 0, passphrase: 0, plain: 0 }), opt(str)],
  forgetKeys: [],
  list: [str],
  listCached: [str],
  search: [str, opt(bool)],
  searchServer: [str],
  mailByMid: [str],
  indexStatus: [],
  indexRebuild: [],
  indexSet: [bool],
  indexPeople: [str],
  thread: [obj, opt(obj)],
  related: [obj, list(obj)],
  act: [
    obj,
    every<Action>({
      done: 0,
      undone: 0,
      trash: 0,
      spam: 0,
      restore: 0,
      move: 0,
      copy: 0,
      star: 0,
      unstar: 0,
      read: 0,
      unread: 0,
    }),
    opt(str),
  ],
  contacts: [],
  people: [str],
  calRooms: [],
  calRoomsFree: [list(str), num, num, opt(list(obj))],
  send: [obj],
  invite: [obj],
  saveDraft: [obj],
  deleteDraft: [(v) => v === null || num(v), opt(str)],
  folders: [],
  folderCreate: [str],
  calStatus: [],
  calConnect: [],
  calEvents: [num, num],
  calCreate: [obj],
  calDetail: [str],
  calUpdate: [str, obj],
  calDelete: [str],
  calSeries: [str],
  calUpdateSeries: [str, obj],
  calDeleteSeries: [str],
  rsvp: [obj, every<Answer>({ yes: 0, maybe: 0, no: 0 }), opt(str)],
  meeting: [str],
  attachmentData: [str, num, str, num, opt(str)],
  attachment: [str, num, str, num, every<Parameters<Mail['attachment']>[4]>({ open: 0, save: 0 }), opt(str)],
  notify: [obj],
  unread: [num],
  pushStatus: [],
  ai: [obj], // ai.ts checks what's inside (requestError)
  aiStop: [],
  aiSetup: [],
  aiKey: [str],
  aiModels: [every<AiProvider>({ openrouter: 0, claude: 0 })],
};

/** the efforts each provider takes (claude --help lists these five); none: its own. OpenRouter never xhigh nor max:
 * they think with some 95% of max_tokens, which leaves a plan's reply no room */
export const EFFORTS: Record<AiProvider, readonly AiEffort[]> = {
  claude: ['low', 'medium', 'high', 'xhigh', 'max'],
  openrouter: ['low', 'medium', 'high'],
};
/** a provider this dude does not know (a stored one from a later dude, a hand edit) takes none */
export const effortOk = (p: AiProvider, e: unknown): e is AiEffort => !!EFFORTS[p]?.includes(e as AiEffort);

/** OpenRouter's max_tokens at each effort. It thinks with some 20, 50 or 80% of max_tokens (its reasoning tokens doc),
 * and thinking counts toward it, so each leaves the reply its 8192. It routes only to providers that answer that long:
 * settings warns of a model whose top provider answers shorter */
export const OUT: Partial<Record<AiEffort, number>> = { low: 10240, medium: 16384, high: 40960 };

/** args are of the shapes a call with these checks takes, none past them */
const fits = (want: Check[], args: unknown[]) => args.length <= want.length && want.every((c, i) => c(args[i]));

/** the call is one main answers and its arguments are of the shapes it takes, none past them */
export const callOk = (name: string, args: unknown[]): name is keyof Calls =>
  Object.hasOwn(ARGS, name) && fits(ARGS[name as keyof Calls], args);

/** the notes calls main answers (notes.ts, notesync.ts): the page's Notes, less its events and the quit's save (its own
 * channel, with write's checks). No call names a folder: main keeps its own, and checks each note path inside it */
export type NoteCalls = Required<Omit<Notes, 'onChange' | 'saveNow' | 'onSync'>>;
const NOTE_ARGS: { [K in keyof NoteCalls]: Checks<Parameters<NoteCalls[K]>> } = {
  open: [],
  pick: [],
  useHome: [],
  write: [str, str, (v) => v === null || str(v)],
  create: [str, str],
  mkdir: [str],
  move: [str, str],
  trash: [str],
  image: [str],
  addImage: [str, (v) => v instanceof Uint8Array],
  syncStatus: [],
  syncSet: [str, str, str],
  syncNow: [],
  syncOff: [bool],
  noteHistory: [str],
  restoreVersion: [str, str],
};
export const noteCallOk = (name: string, args: unknown[]): name is keyof NoteCalls =>
  Object.hasOwn(NOTE_ARGS, name) && fits(NOTE_ARGS[name as keyof NoteCalls], args);

/** the update calls main answers (updates.ts): none takes an argument, so the window names no address, file or hash */
export type UpdateCalls = Omit<Updates, 'onProgress'>;
const UPDATE_ARGS: { [K in keyof UpdateCalls]: Checks<Parameters<UpdateCalls[K]>> } = {
  state: [],
  check: [],
  get: [],
  cancel: [],
  restart: [],
};
export const updateCallOk = (name: string, args: unknown[]): name is keyof UpdateCalls =>
  Object.hasOwn(UPDATE_ARGS, name) && fits(UPDATE_ARGS[name as keyof UpdateCalls], args);
