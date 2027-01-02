import fs from 'node:fs';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  MessageChannelMain,
  Notification,
  nativeImage,
  net,
  powerMonitor,
  safeStorage,
  session,
  shell,
  Tray,
} from 'electron';
import type { AiSetup, Msg, Note, NotesDiff } from '../web/api.ts';
import * as ai from './ai.ts';
import { calendarSaidNo, isAuthError, tryAgain } from './auth-errors.ts';
import './ca.ts';
import * as calendar from './calendar.ts';
import { download } from './files.ts';
import * as history from './history.ts';
import { type Calls, callOk, type NoteCalls, noteCallOk, type UpdateCalls, updateCallOk } from './ipcargs.ts';
import { busNames, keyringFor, mergeKept, pack, unpack, Vault } from './keys.ts';
import * as local from './local.ts';
import { looksProcess } from './looks.ts';
import * as mail from './mail.ts';
import { menuFor } from './menu.ts';
import * as notes from './notes.ts';
import * as notesync from './notesync.ts';
import type { Acct } from './oauth.ts';
import * as oauth from './oauth.ts';
import { placeOf, STOPPED, updater } from './updates.ts';

type Fn = (...args: unknown[]) => unknown;

// The screens are local files: never serve an older cached copy after an update.
app.commandLine.appendSwitch('disable-http-cache');
// Where dude keeps your sign-in and settings. Before the rename the app was "Kestrel Mail":
// its folder is kept, so you stay signed in. DUDE_PROFILE=/some/folder gives a separate test profile.
const legacy = path.join(app.getPath('appData'), 'Kestrel Mail');
const profile = process.env.DUDE_PROFILE;

if (profile) {
  app.setPath('userData', profile);
} else if (fs.existsSync(legacy)) {
  app.setPath('userData', legacy);
}

app.setAppUserModelId('sh.deni.dude');

// One dude at a time: starting it again brings the running one forward.
if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

app.on('second-instance', () => showWindow());

// Linux: a keyring the desktop doesn't name to Chromium (sway, i3, …) is used when it is on the session bus (keys.ts)
if (process.platform === 'linux' && !app.commandLine.hasSwitch('password-store')) {
  const ring = keyringFor(process.env, busNames);
  if (ring) {
    app.commandLine.appendSwitch('password-store', ring);
  }
}

// win is set once the app is ready; anything that can run before that uses win?.
let win!: BrowserWindow,
  tray: Tray | null | undefined,
  quitting = false;

const img = (name: string) => nativeImage.createFromPath(path.join(import.meta.dirname, 'assets', name));

function showWindow() {
  if (!win) {
    return;
  }
  if (win.isMinimized()) {
    win.restore();
  }
  win.show();
  win.focus();
}

// Tray icon: shows unread mail, opens the window, quits. Closing the window keeps dude here so
// new-mail notifications keep coming.
function createTray() {
  tray = new Tray(img('tray.png').resize({ width: 22, height: 22 }));
  tray.setToolTip('dude');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'open dude', click: showWindow },
      {
        label: 'new mail',
        click: () => {
          showWindow();
          win.webContents.send('dude:do', 'compose');
        },
      },
      { type: 'separator' },
      {
        label: 'quit',
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    ]),
  );
  tray.on('click', () => (win.isVisible() && win.isFocused() ? win.hide() : showWindow()));
}

function setUnread(n: number) {
  if (!tray) {
    return;
  }
  tray.setImage(img(n ? 'tray-unread.png' : 'tray.png').resize({ width: 22, height: 22 }));
  tray.setToolTip(n ? `dude — ${n} unread` : 'dude');
  app.setBadgeCount(n);
}

function notify({ title, body, id }: Note) {
  if (!Notification.isSupported()) {
    return;
  }
  const n = new Notification({
    title,
    body,
    icon: path.join(import.meta.dirname, 'assets', 'icon.png'),
    silent: false,
  });
  n.on('click', () => {
    showWindow();
    if (id) {
      win.webContents.send('dude:open', id);
    }
  });
  n.show();
}

const store = () => path.join(app.getPath('userData'), 'accounts.json');
mail.setCacheDir(path.join(app.getPath('userData'), 'mailcache'));
calendar.setRoomsDir(path.join(app.getPath('userData'), 'mailcache'));
local.setDir(path.join(app.getPath('userData'), 'search'));
notes.setHome(app.getPath('userData'), app.getPath('home'));
notesync.setDataDir(app.getPath('userData'));
history.setDir(path.join(app.getPath('userData'), 'notes-history'));

// Tokens are kept by the system keychain when one answers, else under a passphrase or as plain text, as picked
// (keys.ts). On Linux with no keyring Electron reports none (its basic_text store has a key built into Chromium).
let vault!: Vault;
/** the OpenRouter key: kept with the accounts in the sign-in file (keys.ts pack); never sent to the window or logged.
 * null: untouched since start (a locked vault's file may hold one); '': cleared by the user (keys.ts mergeKept) */
let aiKey: string | null = null;
/** the notes server's password, kept as the key is. notesync.ts has the one in use */
let davPass: string | null = null;
/** the key and the password as pack keeps them ('' none) */
const secrets = () => ({ aiKey: aiKey ?? '', davPass: davPass ?? '' });

function loadAccounts(): Acct[] {
  vault = new Vault(store(), {
    get available() {
      return safeStorage.isEncryptionAvailable();
    },
    encrypt: (t) => safeStorage.encryptString(t),
    decrypt: (b) => safeStorage.decryptString(b),
  });
  let text: string | null = null;
  try {
    text = vault.open();
  } catch {}
  const kept = unpack<Acct>(text);
  aiKey = kept.aiKey || null;
  davPass = kept.davPass || null;
  return kept.list;
}

/** the accounts as they are kept: a sign-in, sign-out or calendar connect that can't be saved fails, and says so. The
 * key and the password go in only the way the user picked (vault.keepsKey) */
const saveAccounts = (list: Acct[]) => vault.save(pack(list, vault.keepsKey ? secrets() : { aiKey: '', davPass: '' }));

/** a token renewed by a mail or calendar call that worked: a save that fails goes to the log, as the call isn't failed
 * for it, nor sent again */
function keepTokens() {
  try {
    saveAccounts(accounts);
  } catch (e) {
    logError('save sign-in', e);
  }
}

let accounts: Acct[] = [];

const active = () => {
  if (!accounts[0]) {
    throw new Error('not signed in');
  }
  return accounts[0];
};

const shown = (a: Acct) => ({ email: a.email, provider: a.provider });

/** the ai runs going: a stop (Esc in the window) or a quit ends each, and kills a Claude Code still running */
const runs = new Set<AbortController>();
const stopRuns = () => {
  for (const c of runs) {
    c.abort();
  }
};
const aiSetup = (): AiSetup => ({
  key: !!aiKey,
  kept: aiKey && vault.keepsKey ? vault.status().store : null,
  claude: !!ai.findClaude(),
});

const handlers = {
  accounts: () => accounts.map(shown),
  signIn: async (provider, email) => {
    const a = await oauth.signIn(provider, email, win);
    mail.forget(a.email); // reconnect with the new sign-in
    const all = [a, ...accounts.filter((x) => x.email !== a.email)];
    saveAccounts(all);
    accounts = all;
    await local.stop(a.email); // the running indexer holds the old sign-in
    local.start(a, logLine);
    return shown(a);
  },
  listCached: (view) => mail.listCached(active(), view),
  keyStatus: () => vault.status(),
  unlock: async (pass) => {
    const kept = unpack<Acct>(await vault.unlock(pass));
    accounts = kept.list;
    // a key or password set while the vault was locked lived in memory only: it stays, and is kept now
    const m = mergeKept({ aiKey, davPass }, kept);
    aiKey = m.aiKey;
    davPass = m.davPass;
    if (m.save) {
      keepTokens();
    }
    if (accounts[0]) {
      local.start(accounts[0], logLine);
    }
    startSync();
    return accounts.map(shown);
  },
  keepAs: async (how, pass) => {
    await vault.choose(how, pack(accounts, secrets()), pass);
    startSync(); // a notes password the vault could not keep before is kept now: sync stops asking for it
    return vault.status();
  },
  forgetKeys: () => {
    vault.forget(); // sync belongs to no account: it runs on, its password kept only until dude closes
    accounts = [];
    aiKey = '';
    win?.webContents.send('dude:sync', { status: notesync.status() }); // Settings shows the password no longer kept
  },
  signOut: async (email) => {
    await local.stop(email, true);
    mail.unwatch(email);
    mail.forget(email);
    mail.dropCache(email);
    calendar.dropRooms(email);
    accounts = accounts.filter((a) => a.email !== email);
    saveAccounts(accounts); // gone for this run; a save that fails says it is back at the next start
  },
  list: async (view) => {
    const r = await mail.list(active(), view);
    void mail.warm(active());
    startPush();
    return r;
  },
  pushStatus: () => ({ live: !!accounts[0] && mail.pushLive(accounts[0].email) }),
  search: (q, exact) => local.search(active(), q, () => mail.search(active(), q), exact),
  searchServer: (q) => mail.search(active(), q),
  mailByMid: (id) => mail.byMid(active(), id),
  indexStatus: () => local.status(active().email),
  indexRebuild: () => local.rebuild(active(), logLine),
  indexSet: (on) => local.setOn(active(), !!on, logLine),
  indexPeople: (q) => local.people(active().email, String(q)),
  thread: (t, opts) => mail.thread(active(), t, opts),
  // preload.js sends only the reply-chain fields of the messages
  related: (t, have: Pick<Msg, 'messageId' | 'inReplyTo' | 'references' | 'uid'>[]) => mail.related(active(), t, have),
  act: async (t, action, folder) => {
    const r = await mail.act(active(), t, action, folder);
    local.afterAct(active(), t, action, r);
    return r;
  },
  contacts: () => mail.contacts(active()),
  people: async (q) => {
    try {
      return await calendarCall((a) => calendar.people(a, q));
    } catch {
      return [];
    }
  },
  calRooms: async () => calendarCall((a) => calendar.rooms(a)),
  calRoomsFree: async (addr, s, e, sp) => calendarCall((a) => calendar.roomsFree(a, addr, s, e, sp)),
  send: (msg) => mail.send(active(), msg),
  invite: (ev) => mail.invite(active(), ev),
  saveDraft: (msg) => mail.saveDraft(active(), msg),
  deleteDraft: (uid, key) => mail.deleteDraft(active(), uid, key),
  folders: () => mail.folders(active()),
  folderCreate: (p) => mail.folderCreate(active(), p),
  attachment: async (folder, uid, name, index, mode, id) => {
    const f = await mail.attachment(active(), folder, uid, name, index, id);
    // apps installed as snaps can't read temporary or hidden folders
    const target = download(app.getPath('downloads'), f.name, f.content, mode);
    if (mode === 'save') {
      shell.showItemInFolder(target);
    } else {
      const err = await shell.openPath(target);
      if (err) {
        throw new Error(err);
      }
    }
    return { path: target, name: path.basename(target) };
  },
  // ---- calendar ----
  calStatus: () => {
    const a = accounts[0];
    return { connected: !!a && (a.provider === 'google' || !!a.cal), canConnect: !!a && a.provider === 'microsoft' };
  },
  calConnect: async () => {
    const a = active();
    const tok = await oauth.signIn('microsoft-calendar', a.email, win);
    const cal = {
      email: a.email,
      provider: 'microsoft-calendar' as const,
      access: tok.access,
      refresh: tok.refresh,
      expires: tok.expires,
    };
    saveAccounts(accounts.map((x) => (x === a ? { ...x, cal } : x)));
    a.cal = cal;
    return { connected: true };
  },
  calEvents: async (from, to) => calendarCall((a) => calendar.events(a, from, to)),
  calCreate: async (ev) => calendarCall((a) => calendar.create(a, ev)),
  calDetail: async (id) => calendarCall((a) => calendar.detail(a, id)),
  calUpdate: async (id, ev) => calendarCall((a) => calendar.update(a, id, ev)),
  calDelete: async (id) => calendarCall((a) => calendar.remove(a, id)),
  calSeries: async (id) => calendarCall((a) => calendar.detail(a, id, true)),
  calUpdateSeries: async (id, ev) => calendarCall((a) => calendar.update(a, id, ev, true)),
  calDeleteSeries: async (id) => calendarCall((a) => calendar.remove(a, id, true)),
  meeting: async (id) => calendarCall((a) => calendar.meeting(a, id)),
  // Answering an invitation: in your calendar when it's connected (so it's marked there too), else by mail. By mail
  // only when the calendar said no: an answer lost on a dropped line may have been taken, and the organiser hears once.
  rsvp: async (inv, answer, fromName) => {
    const a = active();
    let calErr = null;
    if (a.provider === 'google' || a.cal) {
      try {
        if (await calendarCall((x) => calendar.respond(x, inv, answer))) {
          return { via: 'calendar' };
        }
      } catch (e) {
        if (!calendarSaidNo(e)) {
          throw e;
        }
        calErr = e;
        logError('rsvp via calendar', e);
      }
    }
    // by mail to the organiser instead; if that isn't possible either, say why the calendar refused
    if (!inv?.organizer?.email) {
      throw calErr || new Error('no organiser to answer');
    }
    try {
      await mail.rsvp(a, inv, answer, fromName);
    } catch (e) {
      throw new Error(
        calErr ? `calendar: ${(calErr as Error).message}; mail: ${(e as Error).message}` : (e as Error).message,
      );
    }
    return { via: 'mail' };
  },
  // ---- a file's bytes, for dude's own viewer (PDFs, pictures) ----
  attachmentData: async (folder, uid, name, index, id) => {
    const f = await mail.attachment(active(), folder, uid, name, index, id);
    if (f.content.length > 40 * 1048576) {
      throw new Error('too big to preview');
    }
    return { name: f.name, type: f.type, data: f.content.toString('base64') };
  },
  notify: (n) => notify(n),
  unread: (n) => setUnread(Math.max(0, +n || 0)),
  // ---- ai (ai.ts): the key stays here ----
  ai: async (req) => {
    const c = new AbortController();
    runs.add(c);
    try {
      return await ai.ask(req, { key: aiKey ?? '', signal: c.signal, log: logLine });
    } finally {
      runs.delete(c);
    }
  },
  aiStop: () => stopRuns(),
  aiSetup: () => aiSetup(),
  aiKey: (key) => {
    const was = aiKey;
    aiKey = key.trim();
    try {
      saveAccounts(accounts);
    } catch (e) {
      aiKey = was; // not saved: the key in use stays the old one
      throw e;
    }
    return aiSetup();
  },
  aiModels: (provider) => ai.models(provider, aiKey ?? ''),
} satisfies {
  [K in keyof Calls]: (...args: Parameters<Calls[K]>) => ReturnType<Calls[K]> | Awaited<ReturnType<Calls[K]>>;
};

// Staying signed in: a call to the mail server is tried once more after its dropped line is reopened or its
// refused token renewed ('retry'), or only after a renewed token ('no-resend': never risk sending twice after
// a dropped line). If the server still says no, the window is told to ask you to sign in again (calls fail
// with SIGNIN_NEEDED until then). Every other call fails as it is: a calendar call handles a refused calendar
// sign-in itself (calendarCall).
const MAIL: { [K in keyof Calls]?: 'retry' | 'no-resend' } = {
  list: 'retry',
  search: 'retry',
  searchServer: 'retry',
  mailByMid: 'retry',
  thread: 'retry',
  related: 'retry',
  act: 'retry',
  contacts: 'retry',
  deleteDraft: 'retry',
  folders: 'retry',
  folderCreate: 'retry',
  attachment: 'retry',
  attachmentData: 'retry',
  send: 'no-resend',
  invite: 'no-resend',
  saveDraft: 'no-resend',
  rsvp: 'no-resend',
};

/** failures the window expects (offline, no calendar), and ai runs (ai.ts logs its own line): not logged */
const QUIET = new Set<keyof Calls>(['calEvents', 'meeting', 'contacts', 'calRooms', 'calRoomsFree', 'ai']);

function askToSignIn(a: Acct, e: unknown) {
  win?.webContents.send('dude:auth', {
    email: a.email,
    provider: a.provider,
    reason: String((e as Error | undefined)?.message || e || '').slice(0, 200),
  });
}

// Errors and index notes are kept in dude.log in the app's data folder (newest last, about 200 KB at most).
function logLine(text: string) {
  try {
    const f = path.join(app.getPath('userData'), 'dude.log');
    if (fs.existsSync(f) && fs.statSync(f).size > 200e3) {
      fs.writeFileSync(f, fs.readFileSync(f, 'utf8').slice(-100e3), { mode: 0o600 });
    }
    fs.appendFileSync(f, `${new Date().toISOString()} ${text}\n`, { mode: 0o600 });
  } catch {}
}

function logError(where: string, e: unknown) {
  logLine(
    `${where}: ${String((e as Error | undefined)?.stack || e)
      .split('\n')
      .slice(0, 3)
      .join(' | ')}`,
  );
}

async function run(name: keyof Calls, args: unknown[]) {
  const policy = MAIL[name],
    a = accounts[0]; // the account it runs as: tried again as this one, or not at all
  const call = async () => {
    const r = await (handlers[name] as Fn)(...args);
    if (policy) {
      keepTokens();
    }
    return r;
  };
  try {
    return await call();
  } catch (e) {
    if (!QUIET.has(name)) {
      logError(name, e);
    }
    if (!policy || !a) {
      throw e;
    }
    const again = tryAgain(e, policy === 'retry', accounts[0] === a);
    if (!again) {
      throw e;
    }
    mail.forget(a.email);
    if (again === 'auth') {
      a.expires = 0; // renew the access token before trying again
    }
    try {
      return await call();
    } catch (e2) {
      if (isAuthError(e2)) {
        askToSignIn(a, e2);
        throw new Error(`SIGNIN_NEEDED ${(e2 as Error).message || e2}`);
      }
      throw e2;
    }
  }
}

// Calendar calls: a refused calendar sign-in only disconnects the calendar (mail stays signed in).
async function calendarCall<T>(fn: (a: Acct) => Promise<T>): Promise<T> {
  const a = active();
  try {
    const r = await fn(a);
    if (a.cal) {
      keepTokens();
    }
    return r;
  } catch (e) {
    if (isAuthError(e) && a.provider === 'microsoft') {
      a.cal = null;
      keepTokens();
      throw new Error(`CAL_SIGNIN_NEEDED ${(e as Error).message}`);
    }
    throw e;
  }
}

// New mail is pushed by the server: tell the window to look now.
const mailChanged = () => {
  win?.webContents.send('dude:mail');
  if (accounts[0]) {
    local.poke(accounts[0].email, 'INBOX');
  }
};

function startPush() {
  const a = accounts[0];
  if (a) {
    mail.watch(a, mailChanged);
  }
}

app.whenReady().then(() =>
  powerMonitor.on('resume', () => {
    const a = accounts[0];
    if (a) {
      mail.forget(a.email);
      mail.unwatch(a.email); // the old connection is dead after a sleep: start again at once
      mail.watch(a, mailChanged);
      setTimeout(mailChanged, 3000);
    }
    notesync.wake();
  }),
);

// Keep the usual folders fresh in the background (every 5 minutes), so opening them is instant.
let syncing = false;

async function syncFolders() {
  const a = accounts[0];
  if (!a || syncing) {
    return;
  }
  syncing = true;
  const failed: string[] = [];
  let why: unknown;
  try {
    for (const v of ['inbox', 'done', 'sent', 'drafts', 'trash', 'spam']) {
      try {
        await mail.list(a, v);
        keepTokens();
      } catch (e) {
        failed.push(v);
        why ??= e;
      }
    }
    if (failed.length) {
      logError(`sync ${failed.join(', ')}`, why); // one line a round: a folder that never syncs shows in the log
    }
  } finally {
    syncing = false;
  }
}

setTimeout(syncFolders, 20e3);
setInterval(syncFolders, 5 * 60e3);

ipcMain.handle('mail', async (e, name: string, ...args: unknown[]) => {
  if (e.sender !== win?.webContents) {
    throw new Error('refused');
  }
  if (!callOk(name, args)) {
    throw new Error(`bad call ${name}`); // not one main answers, or not with these (ipcargs.ts)
  }
  return run(name, args);
});

// The notes folder (notes.ts): its own calls, apart from the mail's. Notes belong to no account: no sign-in, no retry.
// Main keeps the folder's path: only its dialog or ~/Notes sets it, so the window never names a folder. Another app's
// changes go to the window as they come
// Sync (notesync.ts) runs on the folder in use, so main opens it itself when the window hasn't: from the tray too.
// Each edit, dude's or another app's, starts a pass soon; sync's own changes don't
const notesChanged = (d: NotesDiff) => win?.webContents.send('dude:notes', d);
const watched = <T>(f: T) => {
  notes.watch((d) => {
    notesChanged(d);
    notesync.soon();
  });
  return f;
};
const switched = <T>(f: T) => {
  notesync.folderSwitched();
  return watched(f);
};
const edited =
  <A extends unknown[], R>(f: (...a: A) => R) =>
  (...a: A) => {
    const d = f(...a);
    notesync.soon();
    return d;
  };
/** a note's versions follow dude's own rename, move or trash. A damaged history log doesn't fail the move made */
function keepHistory(from: string, to: string) {
  try {
    history.moved(from, to);
  } catch (e) {
    logError('notes history', (e as NodeJS.ErrnoException).code ?? (e as Error).name);
  }
}
notesync.setup({
  send: (e) => win?.webContents.send('dude:sync', e),
  changed: notesChanged,
  // false: not written (a locked passphrase vault, a keyring not answering): the vault may still hold the old one
  savePass: (pass) => {
    const was = davPass;
    davPass = pass;
    try {
      saveAccounts(accounts);
    } catch (e) {
      davPass = was; // not saved: the password kept stays the old one
      throw e;
    }
    return vault.keepsKey;
  },
  kept: () => (vault.keepsKey ? vault.status().store : null),
  log: logLine,
  // a pass with no folder in use: main opens it itself (the window may never have), only then, and once
  open: () => {
    try {
      watched(notes.open());
    } catch (e) {
      logError('notes open', (e as NodeJS.ErrnoException).code ?? e);
    }
  },
});
/** at start and after an unlock: the server kept, with the vault's password ('' none: Settings asks for it alone) */
const startSync = () => notesync.configure(davPass ?? '');
const noteHandlers = {
  open: () => watched(notes.open()),
  pick: async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] });
    return r.canceled || !r.filePaths[0] ? null : switched(notes.choose(r.filePaths[0]));
  },
  useHome: () => switched(notes.useHome()),
  write: edited(notes.write),
  create: edited(notes.create),
  mkdir: edited(notes.mkdir),
  move: edited((from: string, to: string) => {
    const d = notes.move(from, to);
    keepHistory(from, to);
    return d;
  }),
  trash: edited((rel: string) => {
    const d = notes.trash(rel);
    keepHistory(rel, d.files[0].path);
    return d;
  }),
  image: notes.image,
  addImage: edited(notes.addImage),
  syncStatus: () => notesync.status(),
  syncSet: notesync.connect,
  syncNow: notesync.now,
  syncOff: notesync.off,
  noteHistory: history.versions,
  // only a version the log has, saved beside the note under a free name
  restoreVersion: (p, hash) => {
    const v = history.versions(p).find((x) => x.hash === hash),
      b = v && history.blob(p, hash);
    if (!v || !b) {
      throw new Error('GONE');
    }
    return edited(notes.create)(history.versionName(p, v.t), b);
  },
} satisfies {
  [K in keyof NoteCalls]: (
    ...args: Parameters<NoteCalls[K]>
  ) => ReturnType<NoteCalls[K]> | Awaited<ReturnType<NoteCalls[K]>>;
};
ipcMain.handle('notes', async (e, name: string, ...args: unknown[]) => {
  if (e.sender !== win?.webContents) {
    throw new Error('refused');
  }
  if (!noteCallOk(name, args)) {
    throw new Error(`bad call ${name}`);
  }
  try {
    return await (noteHandlers[name] as Fn)(...args);
  } catch (err) {
    const word = notes.said(err),
      code = (err as NodeJS.ErrnoException).code;
    if (!Object.hasOwn(notes.WORDS, word)) {
      logError(`notes ${name}`, code ?? err); // the disk's code alone: its message names the note
    }
    throw code ? new Error(code) : err;
  }
});

// the save at quit: the page's pagehide can't wait for an answer, so it waits here, synchronously (as write's checks)
ipcMain.on('notes-now', (e, ...args: unknown[]) => {
  e.returnValue =
    e.sender === win?.webContents && noteCallOk('write', args)
      ? notes.saveNow(...(args as Parameters<typeof notes.saveNow>))
      : 'refused';
});

// A new release (updates.ts): its own calls, none with an argument. Main keeps what it found
const updates = updater({
  version: app.getVersion(),
  place: () =>
    placeOf({
      packaged: app.isPackaged,
      platform: process.platform,
      arch: process.arch,
      env: process.env,
      exe: process.execPath,
      temp: app.getPath('temp'),
    }),
  progress: (p) => win?.webContents.send('dude:update', p),
  args: process.argv.slice(1),
  quit: () => app.quit(), // the usual way: before-quit, then the page's pagehide keeps drafts and notes
  back: () => {
    logError('update restart', new Error('the installer did not start'));
    app.relaunch();
  },
});
app.on('quit', () => updates.quit());
const updateHandlers: {
  [K in keyof UpdateCalls]: () => ReturnType<UpdateCalls[K]> | Awaited<ReturnType<UpdateCalls[K]>>;
} = { state: updates.state, check: updates.check, get: updates.get, cancel: updates.cancel, restart: updates.restart };
ipcMain.handle('updates', async (e, name: string, ...args: unknown[]) => {
  if (e.sender !== win?.webContents) {
    throw new Error('refused');
  }
  if (!updateCallOk(name, args)) {
    throw new Error(`bad call ${name}`);
  }
  try {
    return await updateHandlers[name]();
  } catch (err) {
    if (name !== 'check' && (err as Error).message !== STOPPED) {
      logError(`update ${name}`, err); // a check fails offline, as expected
    }
    throw err;
  }
});

// Renew the access token before it runs out (every 5 minutes, when under 15 minutes are left),
// so mail keeps working while the app sits in the tray; the renewed refresh token is saved.
setInterval(async () => {
  const a = accounts[0];
  if (!a || a.expires - Date.now() > 15 * 60e3) {
    return;
  }
  const old = a.expires;
  try {
    a.expires = 0;
    await oauth.freshToken(a);
    keepTokens();
  } catch (e) {
    a.expires = old;
    if (isAuthError(e)) {
      askToSignIn(a, e);
    }
  }
}, 5 * 60e3);

function createWindow() {
  win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 360,
    title: 'dude',
    backgroundColor: '#161617',
    autoHideMenuBar: true,
    icon: path.join(import.meta.dirname, 'assets', 'icon.png'),
    webPreferences: { preload: path.join(import.meta.dirname, 'preload.js'), contextIsolation: true, sandbox: true },
  });
  const ui = path.join(import.meta.dirname, 'ui', 'index.html'),
    page = fs.existsSync(ui) ? ui : path.join(import.meta.dirname, '..', 'dist', 'index.html');
  win.loadFile(page);
  // each page load gets the looks process its boxes are coloured in (looks.ts), by a port of its own
  const assets = path.join(path.dirname(page), 'assets'),
    bundle = (fs.existsSync(assets) ? fs.readdirSync(assets) : []).find((f) => /^looks-worker-[\w-]+\.js$/.test(f));
  let endLooks = () => {};
  win.webContents.on('did-finish-load', () => {
    endLooks();
    if (bundle) {
      const { port1, port2 } = new MessageChannelMain();
      endLooks = looksProcess(path.join(assets, bundle), port1, logLine);
      win.webContents.postMessage('dude:looks', null, [port2]);
    }
  });
  win.on('closed', () => endLooks()); // its hidden window too, so that the app quits
  // Links open in the normal browser; the app window never navigates away.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https?|mailto):/.test(url)) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });
  win.webContents.on('context-menu', (_e, p) => {
    const t = menuFor(p, {
      open: (url) => shell.openExternal(url).catch(() => {}),
      copy: (text) => clipboard.writeText(text),
      replace: (word) => win.webContents.replaceMisspelling(word),
    });
    if (t.length) {
      Menu.buildFromTemplate(t).popup({ window: win });
    }
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  // Closing hides to the tray (if there is one); Quit in the tray menu really quits.
  win.on('close', (e) => {
    if (!quitting && tray) {
      e.preventDefault();
      win.hide();
    }
  });
}

app.on('before-quit', () => {
  quitting = true;
  stopRuns();
});

app.whenReady().then(() => {
  // the window gets no permission but to copy (Copy Link and the like), and only dude's own page: no mic, camera,
  // place, notification or clipboard read, whether dude or a mail asks
  const only = (p: string, top: boolean) => p === 'clipboard-sanitized-write' && top;
  session.defaultSession.setPermissionRequestHandler((_w, p, answer, d) => answer(only(p, d.isMainFrame)));
  session.defaultSession.setPermissionCheckHandler((_w, p, _o, d) => only(p, d.isMainFrame));
  accounts = loadAccounts();
  if (accounts[0]) {
    local.start(accounts[0], logLine);
  }
  // the network back: a pass now, not at the next minute (net works only once ready)
  let online = true;
  setInterval(() => {
    if (net.isOnline() && !online) {
      notesync.wake();
    }
    online = net.isOnline();
  }, 5e3).unref();
  createWindow();
  startSync();
  try {
    createTray();
  } catch {
    tray = null;
  } // desktops without a tray still work, closing then quits
});

app.on('window-all-closed', () => app.quit());
