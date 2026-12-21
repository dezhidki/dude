// Notes sync as the window sees it: main's status (desktop/notesync.ts) in S.sync, its lines and toasts, Sync Notes,
// and Note History. The demo has none: N.syncStatus and N.noteHistory are missing there.

import type { Notes, NoteVersion, SyncEvent, SyncSay, SyncStatus } from '../api.ts';
import { errText } from '../errors.ts';
import { inTrash, titleOf } from '../notelinks.ts';
import type { Row } from './commands/command.ts';
import { change, fmtTime, fold, MONTHS, S, toast } from './core.ts';
import { openCmd } from './layer.tsx';
import { applyDiff, N, noteErr } from './notes.ts';

export const SYNC_SAYS: Record<Exclude<SyncSay, 'WOULD_TRASH'>, string> = {
  WRONG_PASSWORD: 'wrong password. sync stopped.',
  NEED_PASSWORD: 'need password.',
  NO_FOLDER: 'no such folder.',
  BAD_URL: 'server folder: no login, ? or # in it.',
  CERT: 'server cert not trusted.',
  NEED_WRITE: 'need write right (w) on server.',
  NEED_MOVE: 'need move right (m) on server.',
  NEED_DELETE: 'need delete right (d) on server.',
  HTTPS_ONLY: 'only https outside home network.',
  OFFLINE: 'offline. try again soon.',
  NO_NOTES: 'pick notes folder first.',
  NOTES_PARTIAL: 'notes folder not readable. sync waits.',
  NEW_FOLDER: 'new notes folder. sync off. turn on again to sync it.',
};

/** what Settings says of a kept URL: http off this computer (a home network's address) sends the password in clear on
 * every network the computer joins. '': nothing to say */
export function plainWarn(url: string): string {
  const u = URL.canParse(url) ? new URL(url) : null;
  const here = u && (u.hostname === 'localhost' || u.hostname === '[::1]' || /^127\.\d+\.\d+\.\d+$/.test(u.hostname)); // as dav.plainOk
  return u?.protocol === 'http:' && !here ? 'http: password goes in clear. use https.' : '';
}

/** stopped or paused: the line shows red, and is toasted when it comes */
export const syncBad = (s: SyncStatus) => s.state === 'stopped' || s.state === 'paused';

/** the status in one line; '' with nothing to say */
export function syncLine(s: SyncStatus): string {
  if (s.state === 'paused') {
    return `sync paused: would trash ${s.trash} notes. run Sync Notes to go on.`;
  }
  if (s.said === 'NOTES_PARTIAL' && s.unread) {
    return `folder not readable: ${s.unread}. sync waits.`;
  }
  if (s.said && s.said !== 'WOULD_TRASH') {
    return SYNC_SAYS[s.said];
  }
  if (s.state === 'syncing') {
    return 'syncing.';
  }
  if (s.state === 'stopped') {
    return 'sync stopped.'; // a failure the window was told of itself (the password not saved)
  }
  if (s.state === 'waiting') {
    return 'sync fail. try again soon.'; // a failure with no word: main logs it
  }
  return s.last ? `synced ${fmtTime(s.last).toLowerCase()}.` : '';
}

/** a stop or pause toasted: its line, saying it is sync's when the line does not */
const tell = (line: string) => toast(line.includes('sync') ? line : `notes sync: ${line}`, 8000);

/** a status from main: kept, and a stop or pause that is new toasted once */
function take(s: SyncStatus) {
  const was = S.sync;
  if (was && syncBad(s) && (!syncBad(was) || syncLine(was) !== syncLine(s))) {
    tell(syncLine(s));
  }
  change(() => {
    if (S.sync) {
      Object.assign(S.sync, s); // field by field: a push changes no field being typed in unless its value changed
    } else {
      S.sync = s;
    }
  });
}

function heard(e: SyncEvent) {
  take(e.status);
  const f = e.first;
  if (f) {
    const n = (k: number, w: string) => (k ? ` ${k} ${w}.` : '');
    toast(`synced.${n(f.up, 'up')}${n(f.down, 'down')}${n(f.copies, f.copies === 1 ? 'other copy' : 'other copies')}`);
  }
  const c = e.copies;
  if (c?.length && !f) {
    toast(
      c.length === 1
        ? `${titleOf(c[0])} changed elsewhere too. other copy kept.`
        : `${c.length} notes changed both places. other copies kept.`,
      6000,
    );
  }
}

const listening = new WeakSet<Notes>();

/** main's sync status into S.sync (none in the demo); its pushes heard from now on, only while its notes are in use */
export async function readSync() {
  const x = N;
  if (x.onSync && !listening.has(x)) {
    listening.add(x);
    x.onSync((e) => x === N && heard(e));
  }
  const s = await x.syncStatus?.().catch(() => undefined);
  if (x !== N) {
    return;
  }
  if (s) {
    take(s);
  } else {
    change(() => {
      S.sync = undefined;
    });
  }
}

/** an answer from main kept; a failure toasted. loud: a stop or pause said even when it is not new; done: toasted
 * once main has answered */
const then = (p: Promise<SyncStatus> | undefined, loud = false, done = '') =>
  void p?.then(
    (s) => {
      take(s);
      if (loud && syncBad(s)) {
        tell(syncLine(s));
      }
      if (done) {
        toast(done);
      }
    },
    (e: unknown) => toast(`sync fail: ${errText(e)}`),
  );

/** a pass now (Sync Notes); paused, it goes on past the trash guard once. Stopped, main runs no pass: the kept server
 * is checked again with the kept password (a right given since, or need password said again) */
export const syncNow = () =>
  then(S.sync?.state === 'stopped' ? N.syncSet?.(S.sync.url, S.sync.user, '') : N.syncNow?.(), true);
/** the server checked, kept and synced; pass '': the one kept (main sends it only to the kept server) */
export const syncSet = (url: string, user: string, pass: string) => then(N.syncSet?.(url, user, pass));
/** sync off; forget: the server and its password dropped too, and said so once main has */
export const syncOff = (forget: boolean) =>
  then(N.syncOff?.(forget), false, forget ? 'server and password removed. no note touched.' : '');

/** Note History's note and its kept versions, newest first, as main gave them when the picker opened */
let hist: { path: string; vs: NoteVersion[] } = { path: '', vs: [] };

const pad = (n: number) => String(n).padStart(2, '0');
/** a version's time as its restored note's name has it (desktop/history.ts versionName): 14 Dec 14.02 */
function stamp(t: number) {
  const d = new Date(t);
  return `${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)} ${pad(d.getHours())}.${pad(d.getMinutes())}`;
}
/** a version's time with seconds, so two in one minute differ: 14.02.37 */
const clock = (t: number) => {
  const d = new Date(t);
  return `${pad(d.getHours())}.${pad(d.getMinutes())}.${pad(d.getSeconds())}`;
};
const size = (b: number) =>
  b < 1024 ? `${b} B` : b < 1048064 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1048576).toFixed(1)} MB`; // 1048064: 1023.95 KB rounds up

/** Note History: the open note's versions asked of main, then picked from */
export async function openHistory() {
  const p = S.notes?.open;
  if (!p || !N.noteHistory) {
    return;
  }
  let vs: NoteVersion[];
  try {
    vs = await N.noteHistory(p);
  } catch (e) {
    return toast(`history fail: ${noteErr(e)}`);
  }
  if (S.notes?.open !== p || S.overlay) {
    return; // another note open, or something else up, by the time main answered
  }
  hist = { path: p, vs };
  change(() => openCmd('notehistory'));
}

/** Note History's rows: a version each, its time filtered by the typed words; Enter brings it back beside the note */
export function historyRows(q: string): Row[] {
  const { path, vs } = hist,
    ql = fold(q);
  const rows = vs
    .map((v) => ({
      t: stamp(v.t),
      lbl: `${clock(v.t)} · ${size(v.size)}`,
      run: () => void restore(path, v.hash),
    }))
    .filter((r) => fold(r.t).includes(ql));
  return rows.length
    ? rows
    : [
        {
          t: vs.length ? 'no version like that.' : 'no versions yet.',
          run: () => {},
        },
      ];
}

/** a kept version saved as a new note beside the note (main picks a free name), never over it; the note stays open.
 * The note closed, removed or renamed under the picker: said, and nothing restored */
const restore = (path: string, hash: string) => {
  const n = S.notes;
  if (n?.open !== path || n.gone) {
    const gone = !n?.open || n.gone || inTrash(n.open);
    toast(gone ? 'note gone. nothing restored.' : 'note renamed. open Note History again.');
    return;
  }
  N.restoreVersion?.(path, hash).then(
    (d) => {
      change(() => applyDiff(d, false));
      toast('version back beside note.');
    },
    (e: unknown) => toast(`restore fail: ${noteErr(e)}`),
  );
};
