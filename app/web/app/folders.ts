// ---------- folders ----------
// Going to a folder, and moving or labelling mail into one. Your own folders are asked for once at a time.

import type { Action, Folder } from '../api.ts';
import { errText } from '../errors.ts';
import { act, targets } from './actions.ts';
import { B, type Conv, change, fold, S, toast, told, VIEWS } from './core.ts';
import { load } from './data.ts';
import { openCmd, renderLayer } from './layer.tsx';
import { render } from './render.tsx';
import { closeThread } from './thread.ts';

/** the folders every account has, as Move offers them */
export const BOXES: [string, Action][] = [
  ['Inbox', 'undone'],
  ['Done', 'done'],
  ['Spam', 'spam'],
  ['Trash', 'trash'],
];

export const boxOf = (name: string) => BOXES.find(([l]) => fold(l) === fold(name))?.[1];

/** jump to one of your own folders: the side menu's entry and the palette's `Go to` */
export function gotoFolder(f: Folder) {
  VIEWS[f.path] ||= f.name;
  goto(f.path)();
}

export const goto = (view: string, split?: string) => () => {
  if (S.screen === 'thread') {
    closeThread(); // first: a mail opened from the board closes back to it
    if (S.screen === 'thread') {
      S.screen = 'list'; // the first mail it came back to is not the folder asked for
      S.open = null;
      S.msgs = [];
    }
  }
  if (S.screen === 'calendar' || S.screen === 'board') {
    S.screen = 'list';
    S.eventForm = null;
  }
  if (split) {
    S.split = split;
  }
  if (view !== S.view || split === undefined) {
    void load(view);
  } else {
    S.sel = 0;
    render();
  }
};

let foldersLoading: Promise<void> | null = null;

/** signed out: the next account asks for its own folders, even while the last one's ask never answers */
export function forgetFolders() {
  S.folders = null;
  foldersLoading = null;
}

/** your own folders, asked for once at a time; a failed ask leaves them unknown, so the next need asks again */
export function ensureFolders(): Promise<void> {
  if (S.folders) {
    return Promise.resolve();
  }
  foldersLoading ||= (async () => {
    try {
      const f = (await B.folders()) ?? [];
      change(() => {
        S.folders = f;
        if (S.overlay?.kind === 'cmd') {
          renderLayer();
        }
      });
    } catch {
      // offline: S.folders stays null
    } finally {
      foldersLoading = null;
    }
  })();
  return foldersLoading;
}

export async function openFolderPick(mode: 'move' | 'copy') {
  if (!targets().length) {
    return;
  }
  openCmd(mode);
  await ensureFolders();
}

/** a new folder, and the mail moved or labelled there; a move that fails says so itself (moveTo), the folder made */
export async function makeFolder(path: string, mode: 'move' | 'copy') {
  let f: Folder;
  try {
    f = await B.folderCreate(path);
  } catch (e) {
    return toast(`folder no make: ${errText(e)}`);
  }
  change(() => {
    S.folders = null;
  });
  await moveTo(f, mode);
}

export async function moveTo(f: Folder, mode: string | undefined, list = targets()) {
  if (!list.length) {
    return;
  }
  if (mode === 'copy') {
    try {
      await Promise.all(list.map((t) => B.act(t, 'copy', f.path)));
      toast(`label ${f.name}.`);
    } catch (e) {
      told(`no work: ${errText(e)}`); // a plan step stops on it
    }
    return;
  }
  if (list.every((t) => t.folder === f.path)) {
    return toast('already there.');
  }
  const moved = act('move', list, true, f.path);
  toast([`moved to ${f.name}. `, 'Z', ' undo']);
  return moved;
}

/** a plan step's move or label: the folder by its name or path, once the folder list is known */
export async function fileTo(list: Conv[], name: string, mode: 'move' | 'copy') {
  await ensureFolders();
  const f = S.folders?.find((x) => fold(name) === fold(x.name) || fold(name) === fold(x.path));
  if (!f) {
    throw new Error(mode === 'copy' ? `no label “${name}”.` : `no folder “${name}”.`);
  }
  return change(() => moveTo(f, mode, list));
}
