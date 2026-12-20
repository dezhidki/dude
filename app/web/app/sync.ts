// Notes sync as the window sees it: main's status (desktop/notesync.ts) in S.sync, its lines and toasts, and Sync
// Notes. The demo has none: N.syncStatus is missing there.

import type { Notes, SyncEvent, SyncSay, SyncStatus } from '../api.ts';
import { errText } from '../errors.ts';
import { titleOf } from '../notelinks.ts';
import { change, fmtTime, S, toast } from './core.ts';
import { N } from './notes.ts';

export const SYNC_SAYS: Record<Exclude<SyncSay, 'WOULD_TRASH'>, string> = {
  WRONG_PASSWORD: 'wrong password. sync stopped.',
  NEED_PASSWORD: 'need password.',
  NO_FOLDER: 'no such folder.',
  CERT: 'server cert not trusted.',
  NEED_WRITE: 'need write right (w) on server.',
  NEED_MOVE: 'need move right (m) on server.',
  NEED_DELETE: 'need delete right (d) on server.',
  HTTPS_ONLY: 'only https outside home network.',
  OFFLINE: 'offline. try again soon.',
  NO_NOTES: 'pick notes folder first.',
  NOTES_PARTIAL: 'notes folder not readable. sync waits.',
};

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
