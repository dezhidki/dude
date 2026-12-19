// What each call from the window may take, checked in main before it runs: main trusted the window's TypeScript types
// alone. Each argument is checked at its top (a string, a number, an object, one of some words); what a call reads
// deeper into a request is checked where it is written (calshared.ts repeatOk).
import type { Action, AiProvider, Answer, Mail, Store } from '../web/api.ts';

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
  sandboxed: [],
  ai: [obj], // ai.ts checks what's inside (requestError)
  aiStop: [],
  aiSetup: [],
  aiKey: [str],
  aiModels: [every<AiProvider>({ openrouter: 0, claude: 0 })],
};

/** the call is one main answers and its arguments are of the shapes it takes, none past them */
export const callOk = (name: string, args: unknown[]): name is keyof Calls => {
  const want: Check[] | null = Object.hasOwn(ARGS, name) ? ARGS[name as keyof Calls] : null;
  return !!want && args.length <= want.length && want.every((c, i) => c(args[i]));
};
