// Notes sync with a WebDAV server (copyparty): connect(), the
// timer and the status run notepass.ts's passes, one at a time.
import fs from 'node:fs';
import path from 'node:path';
import type { NotesDiff, Store, SyncEvent, SyncSay, SyncStatus } from '../web/api.ts';
import type { DavCfg } from './dav.ts';
import * as dav from './dav.ts';
import { writeJson } from './files.ts';
import * as history from './history.ts';
import { deviceId, type PassOut, pass, saved, setDataDir as setPassDir, tempName } from './notepass.ts';
import * as inUse from './notes.ts';

let dataDir = '';
/** dude's data folder: notes-server.json here, and the pass's state file */
export function setDataDir(dir: string) {
  dataDir = dir;
  setPassDir(dir);
}

/** notes-server.json in dude's data folder. The password is never in it: it lives in the sign-in vault. refused: the
 * password kept is not to go there: the server refused it, or it was not yet saved for this server. It is never sent
 * again, across restarts, until a connect with one typed. unsaved: the vault could not keep this server's password (a
 * locked passphrase, a keyring not answering), so the one it holds may be another server's: never sent there, need
 * password, until the vault keeps the typed one */
export type Server = { url: string; user: string; on: boolean; refused?: true; unsaved?: true };
type Hooks = {
  send: (e: SyncEvent) => void;
  changed: (d: NotesDiff) => void;
  savePass: (pass: string) => boolean; // '': drop it from the vault. false: the vault could not keep it now
  kept: () => Store | null;
  log: (line: string) => void;
  open: () => void; // the notes folder read and put in use: a pass found none in use
};
type Fail = Error & {
  method?: string;
  diffs?: NotesDiff[];
  count?: number;
  folder?: string;
  code?: string;
  skipped?: string[];
};

const blank = (): SyncStatus => ({
  on: false,
  url: '',
  user: '',
  pass: false,
  kept: null,
  state: 'off',
  said: null,
  last: null,
  skipped: [],
  trash: 0,
  unread: null,
});
let hooks: Hooks = { send() {}, changed() {}, savePass: () => false, kept: () => null, log() {}, open() {} };
let st = blank();
let passNow = '';
let askWho = false; // the next pass first asks who the login is: once per server and password put live
let prunedAt = 0; // history.prune: at the first pass, then once a day
let historyFailing = false; // versions not kept on the last pass: logged once when it starts
let live: DavCfg | null = null; // the server passes run on; null: none run
let gen = 0; // bumped by configure, connect and off: a pass or check started before them changes nothing
let stopper = new AbortController(); // aborted with each gen: its passes and checks send no more requests
let running: Promise<void> | null = null;
let again = false; // a trigger came: one more pass
let trashNext = 0; // that pass may trash up to this many (Sync Notes while paused: the count shown)
let logged = ''; // the last line in dude.log: a failure that repeats each minute is logged once
let tick: ReturnType<typeof setInterval> | undefined;
let later: ReturnType<typeof setTimeout> | undefined;

const serverFile = () => path.join(dataDir, 'notes-server.json');
function server(): Server | null {
  try {
    const s = JSON.parse(fs.readFileSync(serverFile(), 'utf8'));
    return typeof s.url === 'string' && typeof s.user === 'string' && typeof s.on === 'boolean'
      ? {
          url: s.url,
          user: s.user,
          on: s.on,
          ...(s.refused === true && { refused: true }),
          ...(s.unsaved === true && { unsaved: true }),
        }
      : null;
  } catch {
    return null;
  }
}

export function setup(o: Hooks) {
  hooks = o;
}

export const status = (): SyncStatus => ({ ...st, kept: hooks.kept(), pass: !!passNow });

/** st changed by patch; sent when it changed, or with extra */
function set(patch: Partial<SyncStatus>, extra?: Omit<SyncEvent, 'status'>) {
  const was = JSON.stringify(st);
  st = { ...st, ...patch };
  if (extra || JSON.stringify(st) !== was) {
    hooks.send({ status: status(), ...extra });
  }
}

/** a failure's word, never a path: the log and the status show only this */
const wordOf = (e: Fail) => (/^[A-Z_]+$/.test(e.message) ? e.message : (e.code ?? e.name));

/** what a pass's or the check's failure says, and whether sync stops (a refused password is never sent again) */
function verdict(e: Fail): { state: 'stopped' | 'waiting'; said: SyncSay | null } {
  const w = wordOf(e);
  const stop = (said: SyncSay) => ({ state: 'stopped' as const, said });
  const wait = (said: SyncSay | null) => ({ state: 'waiting' as const, said });
  if (w === 'FORBIDDEN') {
    const need = ({ PUT: 'NEED_WRITE', MKCOL: 'NEED_WRITE', MOVE: 'NEED_MOVE', DELETE: 'NEED_DELETE' } as const)[
      e.method as 'PUT'
    ];
    return need ? stop(need) : wait('NO_FOLDER');
  }
  const stops: Record<string, SyncSay> = {
    AUTH: 'WRONG_PASSWORD',
    CERT: 'CERT',
    HTTPS_ONLY: 'HTTPS_ONLY',
    SHARE_LINK: 'SHARE_LINK',
  };
  const waits: Record<string, SyncSay> = {
    OFFLINE: 'OFFLINE',
    SERVER: 'OFFLINE',
    NOT_FOUND: 'NO_FOLDER',
    NO_NOTES: 'NO_NOTES',
    NOTES_PARTIAL: 'NOTES_PARTIAL',
  };
  return stops[w] ? stop(stops[w]) : wait(waits[w] ?? null);
}

/** whether copyparty took the login for anonymous (*): a wrong password, on a volume * may read. null: not known */
const anon = (c: DavCfg) =>
  dav.who(c).then(
    (a) => a === '*',
    (x: Error) => (x.message === 'AUTH' ? true : null),
  );
const refusedNow = () => Object.assign(new Error('AUTH'), { method: 'GET' });

const NEEDS: (SyncSay | null)[] = ['NEED_WRITE', 'NEED_MOVE', 'NEED_DELETE'];
/** a copyparty share link's login: s_ and 12 of its password's hash. A share never moves or deletes (copyparty 1.20) */
const SHARE = /^s_[\w-]{12}$/;
/** a missing right confirmed as the login's own: copyparty serves a wrong password as anonymous (*), who on a volume
 * * may read lists fine and is then refused a right; a share link lacks it for good. One request, only where a NEED_*
 * would be said */
async function sure(c: DavCfg, e: Fail): Promise<Fail> {
  if (!NEEDS.includes(verdict(e).said)) {
    return e;
  }
  const a = await dav.who(c).catch((x: Error) => (x.message === 'AUTH' ? '*' : ''));
  return a === '*' ? refusedNow() : SHARE.test(a) ? Object.assign(new Error('SHARE_LINK'), { method: 'GET' }) : e;
}

function stopTimers() {
  clearInterval(tick);
  clearTimeout(later);
}
/** what runs now stops: no timer, no pass, no request from a pass or check already started. The new gen */
function halt(): number {
  stopper.abort();
  stopper = new AbortController();
  live = null;
  logged = '';
  stopTimers();
  return ++gen;
}
function log(line: string) {
  if (line !== logged) {
    hooks.log(line);
  }
  logged = line;
}
function every() {
  stopTimers();
  tick = setInterval(() => void kick(), 60e3);
  tick.unref();
}
function after(ms: number) {
  clearTimeout(later);
  later = setTimeout(() => void kick(), ms);
  later.unref();
}

/** whether a pass may run: stopped runs none; paused only with upTo (the count shown) */
const mayRun = (upTo: number) => st.state !== 'stopped' && (st.state !== 'paused' || upTo > 0);

/** a pass now, or one more after the one running */
function kick(upTo = 0): Promise<void> {
  if (live && mayRun(upTo)) {
    again = true;
    trashNext = Math.max(trashNext, upTo);
    running ??= loop();
  }
  return running ?? Promise.resolve();
}

async function loop() {
  try {
    while (again && live && mayRun(trashNext)) {
      const upTo = trashNext;
      again = false;
      trashNext = 0;
      try {
        await one(live, upTo);
      } catch (e) {
        log(`notes sync ${wordOf(e as Fail)}`); // a hook failed: the next trigger runs again
      }
    }
  } finally {
    again = false;
    trashNext = 0;
    running = null;
  }
}

async function one(c: DavCfg, upTo: number) {
  const g = gen;
  set({ state: 'syncing' });
  let out: PassOut | undefined;
  let err: Fail | undefined;
  const toWindow = (ds: NotesDiff[]) => {
    for (const d of ds) {
      hooks.changed(d.images ? { ...d, images: inUse.pictures() } : d); // one added here during the pass stays
    }
  };
  try {
    // a wrong password lists fine as anonymous where * may read, and with nothing to upload nothing else says so
    if (askWho) {
      const a = await anon(c);
      if (a) {
        throw refusedNow();
      }
      if (a === false && g === gen) {
        askWho = false; // a login's name; null (who failed) asks again next pass
      }
    }
    if (!inUse.folderNow()) {
      hooks.open();
    }
    out = await pass(c, upTo, toWindow);
  } catch (e) {
    err = e as Fail;
  }
  // the local changes reach the window either way; a pass cut by a folder switch made them in the old folder
  toWindow(out?.diffs ?? (err?.message === 'FOLDER_CHANGED' ? [] : (err?.diffs ?? [])));
  if (out?.odd) {
    hooks.log(`notes sync local ${out.odd}`); // a code alone: no note, no path
  }
  if (out && !!out.historyFails !== historyFailing) {
    historyFailing = !historyFailing;
    if (historyFailing) {
      hooks.log('notes sync history FAILS'); // versions not kept (a full disk): the sync goes on
    }
  }
  if (Date.now() - prunedAt >= 86400e3) {
    prunedAt = Date.now();
    try {
      history.prune();
    } catch (e) {
      hooks.log(`notes sync history ${(e as Fail).code ?? 'DAMAGED'}`); // kept as it is, versions still kept
    }
  }
  if (err) {
    err = await sure(c, err);
  }
  if (g !== gen) {
    return; // off or a new connect since: their status stands
  }
  if (out) {
    logged = '';
    set(
      { state: 'idle', said: null, last: Date.now(), skipped: out.skipped.map((x) => x.path), trash: 0, unread: null },
      {
        ...(out.first && { first: { up: out.up, down: out.down, copies: out.copies.length } }),
        ...(out.copies.length > 0 && { copies: out.copies }),
      },
    );
    return;
  }
  const f = err as Fail;
  if (f.message === 'FOLDER_CHANGED') {
    again = true; // fresh, on the folder now in use
    return;
  }
  if (f.message === 'WOULD_TRASH') {
    set({ state: 'paused', said: 'WOULD_TRASH', skipped: [], trash: f.count ?? 0, unread: null });
    return;
  }
  const v = verdict(f);
  if (v.state === 'stopped' || !v.said) {
    log(`notes sync ${f.method ?? '-'} ${wordOf(f)}`); // the method and the word: no note, no server path
  }
  const kept = server();
  if (v.said === 'WRONG_PASSWORD' && kept) {
    writeJson(serverFile(), { ...kept, refused: true } satisfies Server); // not sent again after a restart either
  }
  set({
    ...v,
    skipped: f.skipped ?? [], // a pass that failed knows no list: the last pass's may be wrong now
    trash: 0,
    unread: f.message === 'NOTES_PARTIAL' ? (f.folder ?? '') : null,
  });
}

/** the vault keeps pw now; false: it could not (locked, a keyring not answering), or it threw */
function keepPass(pw: string): boolean {
  try {
    return hooks.savePass(pw) === true;
  } catch {
    return false;
  }
}

/** at start and after an unlock, with the vault's password ('' none): notes-server.json read, the first pass in 3 s.
 * A server whose password the vault could not keep runs only on the one typed this session, once the vault keeps it */
export function configure(pw: string) {
  const typed = passNow;
  passNow = pw;
  halt();
  let s = server();
  if (s?.unsaved) {
    if (pw && pw === typed && keepPass(pw)) {
      const { unsaved: _, ...kept } = s;
      writeJson(serverFile(), kept satisfies Server);
      s = kept;
    } else {
      passNow = ''; // the vault's may be another server's
    }
  }
  st = { ...blank(), on: !!s?.on, url: s?.url ?? '', user: s?.user ?? '' };
  if (s?.on) {
    // the file is dude's own, but a hand edit must not send the password in the clear either
    const no: SyncSay | null = !dav.plainOk(s.url)
      ? 'HTTPS_ONLY'
      : s.refused
        ? 'WRONG_PASSWORD'
        : !passNow
          ? 'NEED_PASSWORD'
          : null;
    if (no) {
      st = { ...st, state: 'stopped', said: no };
    } else {
      st = { ...st, state: 'idle' };
      live = { url: s.url, user: s.user, pass: pw, signal: stopper.signal };
      askWho = true;
      every();
      after(3e3);
    }
  }
  hooks.send({ status: status() });
}

const NO_PROBE_LEFT: SyncSay[] = ['WRONG_PASSWORD', 'NEED_DELETE', 'NEED_WRITE', 'SHARE_LINK'];
/** the server checked before the first pass: the folder there, then each right sync needs (w, d, m). null: all good */
async function check(c: DavCfg): Promise<SyncSay | null> {
  try {
    if (!(await dav.list(c, '', 0)).some((e) => e.dir)) {
      return 'NO_FOLDER';
    }
  } catch (e) {
    return verdict(e as Fail).said ?? 'NO_FOLDER'; // a 403 on PROPFIND: no such folder
  }
  const device = deviceId();
  const probe = tempName(device, '0'.repeat(16));
  try {
    const t = Date.now();
    await dav.putTemp(c, probe, Buffer.from('dude'), t);
    // over a file only with d: without it copyparty keeps the first and saves this one as a stray copy
    const second = Buffer.from('dude, again');
    await dav.putTemp(c, probe, second, t);
    if ((await dav.list(c, probe, 0))[0]?.size !== second.length) {
      throw Object.assign(new Error('FORBIDDEN'), { method: 'DELETE' });
    }
    const moved = tempName(device, 'f'.repeat(16));
    await dav.move(c, probe, moved, true);
    await dav.dropTemp(c, moved);
    return null;
  } catch (e) {
    const v = verdict(await sure(c, e as Fail)).said ?? 'OFFLINE';
    // no probe left behind where d is there. Not where none was written (no w), nor where d or the password is refused
    if (!NO_PROBE_LEFT.includes(v)) {
      await dav.dropTemp(c, probe).catch(() => {});
    }
    return v;
  }
}

function origin(url: string) {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

/** the server checked, then kept (on) and synced. pass '': the one in use, only for the kept server's origin and user,
 * and not once the server refused it (the window is not trusted: it never sends the password to another host). Any
 * failure leaves sync stopped, saying it. An off or another connect meanwhile wins: this one then changes nothing */
export async function connect(url: string, user: string, given: string): Promise<SyncStatus> {
  const u = url.endsWith('/') ? url : `${url}/`;
  const k = server();
  const kept = !!k && !k.refused && !k.unsaved && k.user === user && origin(u) !== '' && origin(k.url) === origin(u);
  const pw = given || (kept ? passNow : '');
  const g = halt();
  const signal = stopper.signal;
  await running; // a pass on the old server ends first, at its next request
  if (g !== gen) {
    return status();
  }
  // another server failed: the old one, stopped above, is kept off, so the next start syncs neither
  const other = !!k?.on && (k.url !== u || k.user !== user);
  const stop = (said: SyncSay) => {
    const was = server(); // read again: a refused just written stays
    if (other && was) {
      writeJson(serverFile(), { ...was, on: false } satisfies Server);
    }
    set({ state: 'stopped', said, url: u, user, trash: 0, unread: null, ...(other && { on: false }) });
    return status();
  };
  const parsed = URL.canParse(u) ? new URL(u) : null;
  if (parsed && (parsed.username || parsed.password || parsed.search || parsed.hash)) {
    return stop('BAD_URL'); // a login, a ?query or a #part in it: not a folder URL
  }
  if (!pw) {
    return stop('NEED_PASSWORD');
  }
  if (!dav.plainOk(u)) {
    return stop('HTTPS_ONLY');
  }
  const c = { url: u, user, pass: pw, signal };
  const bad = await check(c);
  if (g !== gen) {
    return status();
  }
  if (bad) {
    hooks.log(`notes sync connect ${bad}`);
    if (bad === 'WRONG_PASSWORD' && !given && k) {
      writeJson(serverFile(), { ...k, refused: true } satisfies Server); // the kept one: never sent again
    }
    return stop(bad);
  }
  let unsaved = false;
  if (pw !== passNow || k?.unsaved) {
    // the new server first, off and not to get the vault's password: a crash or a failed save before the password
    // is saved never sends the old server's password to the new one
    writeJson(serverFile(), { url: u, user, on: false, refused: true } satisfies Server);
    try {
      unsaved = !hooks.savePass(pw);
    } catch (e) {
      set({ on: false, state: 'stopped', said: null, url: u, user, trash: 0, unread: null }); // the window shows it
      throw e;
    }
    passNow = pw;
  }
  writeJson(serverFile(), { url: u, user, on: true, ...(unsaved && { unsaved: true }) } satisfies Server);
  live = c;
  askWho = true;
  st = { ...blank(), on: true, url: u, user, state: 'idle' };
  every();
  void kick();
  return status();
}

/** a pass now (Sync Notes). Paused by the trash guard: this one pass may trash the count shown; more pauses again */
export async function now(): Promise<SyncStatus> {
  await kick(st.state === 'paused' ? st.trash : 0);
  return status();
}

/** 5 s after the last local edit */
export function soon() {
  if (live) {
    after(5e3);
  }
}

/** woken, or the network back */
export function wake() {
  void kick();
}

/** the notes folder switched: sync on for another folder goes off and says so, so the new folder is never merged with
 * the server unasked (the spec's first sync runs once turned on again). The same folder, or none open (the kept one
 * not mounted: use ~/Notes opens nothing): a pass soon, as a wake */
export function folderSwitched() {
  const was = saved().folder,
    folder = inUse.folderNow();
  if (!server()?.on || !was || !folder || was === folder) {
    wake();
    return;
  }
  off(false);
  set({ state: 'stopped', said: 'NEW_FOLDER' });
}

/** sync off: forget false keeps the server (on: false); true removes it and drops the password. No note is touched */
export function off(forget: boolean): SyncStatus {
  halt();
  const s = server();
  if (forget) {
    fs.rmSync(serverFile(), { force: true });
    hooks.savePass('');
    passNow = '';
    st = blank();
  } else {
    if (s) {
      writeJson(serverFile(), { ...s, on: false } satisfies Server);
    }
    st = { ...blank(), url: s?.url ?? st.url, user: s?.user ?? st.user };
  }
  hooks.send({ status: status() });
  return status();
}
