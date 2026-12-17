// What each call from the window may take, checked in main before it runs: main trusted the window's TypeScript types
// alone. Each argument is checked at its top (a string, a number, an object, one of some words); what a call reads
// deeper into a request is checked where it is written (calshared.ts repeatOk).
import type { Mail } from '../web/api.ts';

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
const ACTIONS = ['done', 'undone', 'trash', 'spam', 'restore', 'move', 'copy', 'star', 'unstar', 'read', 'unread'];

const ARGS: { [K in keyof Calls]: Check[] } = {
  accounts: [],
  signIn: [one('microsoft', 'google'), str], // the calendar's own sign-in only through calConnect
  signOut: [str],
  keyStatus: [],
  unlock: [str],
  keepAs: [one('keyring', 'passphrase', 'plain'), opt(str)],
  forgetKeys: [],
  list: [str],
  listCached: [str],
  search: [str],
  searchServer: [str],
  indexStatus: [],
  indexRebuild: [],
  indexSet: [bool],
  indexPeople: [str],
  thread: [obj, opt(obj)],
  related: [obj, list(obj)],
  act: [obj, one(...ACTIONS), opt(str)],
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
  rsvp: [obj, one('yes', 'maybe', 'no'), opt(str)],
  meeting: [str],
  attachmentData: [str, num, str, num, opt(str)],
  attachment: [str, num, str, num, one('open', 'save'), opt(str)],
  notify: [obj],
  unread: [num],
  pushStatus: [],
  sandboxed: [],
};

/** the call is one main answers and its arguments are of the shapes it takes, none past them */
export const callOk = (name: string, args: unknown[]): name is keyof Calls => {
  const want = Object.hasOwn(ARGS, name) ? ARGS[name as keyof Calls] : null;
  return !!want && args.length <= want.length && want.every((c, i) => c(args[i]));
};
