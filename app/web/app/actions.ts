// ---------- actions ----------

import { onSettled } from 'solid-js';
import type { Action } from '../api.ts';
import { errText } from '../errors.ts';
import { leaveCompose, meAddr, stashReply } from './compose.ts';
import { B, type Conv, change, LS, M, type Mail1, minus, plus, root, S, toast, told, type Undo } from './core.ts';
import { allSplits, current, load, mailChanged, readIndex, unRemind, visible } from './data.ts';
import { goto } from './folders.ts';
import { searchSuggest } from './people.ts';
import { closeThread, step, tidyDrafts, withLocalDraft } from './thread.ts';
import { setTodos } from './todo.ts';

const INVERSE: Partial<Record<Action, Action>> = {
  move: 'undone',
  done: 'undone',
  undone: 'done',
  trash: 'undone',
  spam: 'undone',
  star: 'unstar',
  unstar: 'star',
  read: 'unread',
  unread: 'read',
};

const LABEL: Partial<Record<Action, string>> = {
  move: 'moved.',
  done: 'done.',
  undone: 'back in inbox.',
  trash: 'trashed.',
  spam: 'spam. bye.',
  star: 'starred.',
  unstar: 'unstarred.',
  read: 'read.',
  unread: 'unread.',
};

const REMOVES = new Set<Action>(['done', 'trash', 'spam', 'undone', 'move']);

export function targets(): Conv[] {
  if (S.screen === 'thread' && S.open) {
    return [S.open];
  }
  const v = visible(),
    picked = v.filter((t) => S.picked.has(t.id)); // a pick gone from the list since (a refresh, another split) is none
  if (picked.length) {
    return picked;
  }
  return v[S.sel] ? [v[S.sel]] : [];
}

// Done already: listed in Done and not in the inbox. Inbox mail opened in Done (from a notification or the board) isn't,
// nor is a row of Gmail's Done (All Mail) that still has the Inbox label.
const doneAlready = (t: Conv) => S.view === 'done' && !t.inbox && !/^inbox$/i.test(t.folder);

export async function act(action: Action, list = targets(), quiet = false, folder?: string) {
  if (action === 'done' && list.some(doneAlready)) {
    list = list.filter((t) => !doneAlready(t));
    if (!list.length && !quiet) {
      toast('done already.');
    }
  }
  if (!list.length) {
    return;
  }
  // Gmail's Done (All Mail) lists inbox mail too (its rows say whether they're in the inbox): mail made done there, or
  // put back in the inbox, stays there
  const stays =
      (action === 'done' || action === 'undone') && S.view === 'done' && list.every((t) => t.inbox !== undefined),
    removes = REMOVES.has(action) && !(action === 'undone' && S.view === 'inbox') && !stays;
  if (removes) {
    list = list.filter((t) => !t._leaving);
  }
  if (!list.length) {
    return;
  }
  // Z undoes steps in the order you took them: this one is on the stack from the key press, and the server's answer
  // (where the mail went) fills it in. A throw-away pressed meanwhile goes on top, so Z undoes that first
  let answered: (threads: Conv[] | null) => void = () => {};
  const u: Undo = {
    action: INVERSE[action],
    threads: new Promise((r) => {
      answered = r;
    }),
    reload: removes,
  };
  M.undo.push(u);
  if (removes && S.screen === 'list' && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const ids = new Set(list.map((t) => t.id)),
      v = visible();
    const rows = [...root.querySelectorAll<HTMLElement>('.row')].filter((r) => {
      const t = v[Number(r.dataset.i)];
      return t && ids.has(t.id);
    });
    if (rows.length) {
      change(() =>
        list.forEach((t) => {
          t._leaving = true;
        }),
      );
      rows.forEach((r) => {
        r.classList.add('leaving');
      });
      await new Promise((r) => setTimeout(r, 170));
    }
  }
  change(() => {
    if (removes) {
      const ids = new Set(list.map((t) => t.id));
      S.threads = S.threads.filter((t) => !ids.has(t.id));
      if (M.cache[S.view]) {
        M.cache[S.view] = S.threads;
      }
      ids.forEach((id) => {
        M.tcache.delete(id);
      });
      // only what it took leaves the view: the open conversation, the picks (a plan step's mail may be neither)
      S.picked = new Set([...S.picked].filter((id) => !ids.has(id)));
      if (S.screen === 'thread' && S.open && ids.has(S.open.id)) {
        closeThread(true);
      }
    } else {
      list.forEach((t) => {
        if (action === 'star' || action === 'unstar') {
          t.starred = action === 'star';
        }
        if (action === 'read' || action === 'unread') {
          t.unread = action === 'unread';
        }
        if (stays) {
          t.inbox = action === 'undone';
        }
      });
    }
    S.sel = Math.min(S.sel, Math.max(0, visible().length - 1));
  });
  if (!quiet) {
    toast([`${LABEL[action]}${list.length > 1 ? ` · ${list.length}` : ''} `, 'Z', ' undo']);
  }
  try {
    const res = await Promise.all(list.map((t) => B.act(t, action, folder)));
    answered(res.map((r, i) => (r?.id ? r : list[i])));
    change(mailChanged);
  } catch (e) {
    answered(null);
    M.undo = M.undo.filter((x) => x !== u);
    void load(S.view, true);
    told(`did not work: ${errText(e)}`); // a plan step stops on it
  }
}

/** Z: the last thing done on this screen undone. On the notes only a note's rename, move or trash; elsewhere never one */
export async function undo() {
  const notes = S.screen === 'notes',
    i = M.undo.findLastIndex((x) => 'note' in x === notes),
    u = i < 0 ? undefined : M.undo.splice(i, 1)[0];
  if (!u) {
    return toast('nothing to undo.');
  }
  try {
    if ('snooze' in u) {
      return unRemind(u.snooze);
    }
    if ('todos' in u) {
      setTodos(u.todos, false);
      toast('undone.');
      return;
    }
    if ('note' in u) {
      return await u.note();
    }
  } catch (e) {
    M.undo.push(u); // not undone (a full store): the next Z tries it again
    throw e;
  }
  if ('send' in u) {
    clearTimeout(u.send);
    toast(u.stop('send stopped.'));
    return;
  }
  if ('away' in u) {
    clearTimeout(u.away);
    toast(u.back());
    return;
  }
  if ('answer' in u) {
    clearTimeout(u.answer);
    toast('undone.');
    return;
  }
  const threads = await u.threads;
  if (!threads) {
    return; // it failed: nothing to undo, and its toast said so
  }
  await Promise.all(threads.map((t) => B.act(t, u.action as Action))); // ponytail: a copy has no INVERSE: it acts with none, and the copy stays (undoing it needs the copy's own uid)
  toast('undone.');
  void load(S.view, true);
}

/** E, the done buttons and the palette's Mark Done: mail that is done already goes back to the inbox */
/** whether E brings back what it acts on, all of it done already */
export const backFromDone = () => {
  const l = targets();
  return !!l.length && l.every(doneAlready);
};
export const toggleDone = () => act(backFromDone() ? 'undone' : 'done', targets());

export function toggle(kind: 'star' | 'read', list = targets()) {
  const t = list[0];
  if (!t) {
    return;
  }
  if (kind === 'star') {
    void act(t.starred ? 'unstar' : 'star', list);
  } else {
    void act(t.unread ? 'read' : 'unread', list);
  }
}

// Search is its own page, with tips on the right; Enter searches the whole mailbox.
export function openSearch() {
  if (S.screen === 'compose') {
    leaveCompose();
  }
  if (S.screen === 'thread' && S.open && S.composer) {
    stashReply(); // the search leaves the conversation: a reply open there stays with it, as J/K leave it
    S.composer = null;
    S.msgs = tidyDrafts(S.open, withLocalDraft(S.open, S.msgs)); // and is its draft row when Esc comes back
  }
  if (S.screen !== 'search') {
    M.back = { screen: S.screen === 'thread' ? 'thread' : 'list', open: S.open, msgs: S.msgs, view: S.view };
  }
  S.screen = 'search';
  S.search = { q: S.search?.q || '' };
  void readIndex();
  onSettled(() => {
    const i = root.querySelector<HTMLInputElement>('.sq');
    if (i) {
      i.focus();
      i.select();
      if (!i.value) {
        change(() => searchSuggest(i)); // an empty box lists the recent searches and the common words
      }
    }
  });
}

/** the account's last searches, newest first */
export const recentSearches = () => LS.get<string[]>(`recent:${meAddr()}`, []);

/** 0.5.15 kept one recent list for every account: the first account that starts takes it, once */
// ponytail: delete after 0.5.17 has started once
export function oldRecent() {
  const old = LS.get<string[] | null>('recent', null);
  if (old) {
    if (LS.get(`recent:${meAddr()}`, null) === null) {
      LS.cache(`recent:${meAddr()}`, old);
    }
    LS.del('recent');
  }
}

/** typed: it goes in the recent searches */
export function runSearch(text: string, typed = true) {
  const q = text.trim();
  if (!q) {
    return;
  }
  if (typed) {
    LS.cache(`recent:${meAddr()}`, [q, ...recentSearches().filter((x) => x !== q)].slice(0, 8));
  }
  S.search = { q };
  S.screen = 'list';
  void load('search');
}

/** a search from the side pane or its palette rows: the results, as typing it in search and Enter give, but not one
 * of your recent searches */
export function searchFor(q: string) {
  openSearch();
  runSearch(q, false);
}

export function closeSearch() {
  const b = M.back;
  M.back = null;
  S.search = null;
  if (b?.screen === 'thread' && b.open) {
    S.screen = 'thread';
    S.open = b.open;
    S.msgs = b.msgs as Mail1[];
  } else {
    S.screen = 'list';
  }
  // the list is the view it came from either way: with the reader back over search results, the next Esc left them bare
  void load(b?.view && b.view !== 'search' ? b.view : 'inbox');
}

export function switchSplit(d = 1) {
  if (S.view !== 'inbox') {
    return goto('inbox', 'important')();
  }
  const sp = allSplits(),
    i = sp.findIndex((x) => x.id === S.split);
  S.split = sp[(i + d + sp.length) % sp.length].id;
  S.sel = 0;
}

export function pick() {
  const t = current();
  if (!t) {
    return;
  }
  S.picked = S.picked.has(t.id) ? minus(S.picked, t.id) : plus(S.picked, t.id);
  step(1);
}

export function selectAll(fromHere: boolean) {
  const v = visible();
  (fromHere ? v.slice(S.sel) : v).forEach((t) => {
    S.picked = plus(S.picked, t.id);
  });
  toast(`${v.filter((t) => S.picked.has(t.id)).length} picked.`); // not those gone from the list
}
