// ---------- data ----------

import { createSignal } from 'solid-js';
import type { Msg, Thread } from '../api.ts';
import { errText } from '../errors.ts';
import { matchQuery } from '../search.ts';
import { meAddr, whenLabel } from './compose.ts';
import { B, type Conv, change, keyOf, LS, M, now, S, type Split, toast } from './core.ts';
import { scheduled } from './send.ts';

// one more each time the mail may have changed under the screen (a list loaded, a move done): the side pane asks again
const [mailEra, setMailEra] = createSignal(0);

export { mailEra };
export const mailChanged = () => setMailEra((n) => n + 1);

export const snoozes = () => LS.get<Record<string, number>>('snooze', {});
/** reminders at `until` for these conversations; null: their reminders go */
export function setSnoozes(keys: string[], until: number | null) {
  const sn = snoozes();
  for (const k of keys) {
    if (until === null) {
      delete sn[k];
    } else {
      sn[k] = until;
    }
  }
  LS.set('snooze', sn);
}
/** the reminders with these keys dropped, so they show in the inbox again */
export function unRemind(keys: string[]) {
  setSnoozes(keys, null);
  toast('reminder removed.');
  return load(S.view, true);
}

/** a test for many conversations: waiting on a reminder at that time */
export const snoozed = () => {
  const at = now(),
    sn = snoozes();
  return (t: Thread) => (sn[keyOf(t)] ?? 0) > at;
};
export const customSplits = () => LS.get<Split[]>('splits', []);

export const allSplits = (): Split[] => [
  { id: 'important', name: 'Important' },
  ...customSplits(),
  { id: 'other', name: 'Other' },
];

export function splitOf(t: Thread) {
  for (const sp of customSplits()) {
    if (matchQuery(t, sp.q, meAddr())) {
      return sp.id;
    }
  }
  return t.list ? 'other' : 'important';
}

export function visible() {
  const asleep = snoozed();
  let t = S.threads;
  if (S.view === 'inbox') {
    const split = allSplits().some((x) => x.id === S.split) ? S.split : 'important'; // a removed split: Important
    t = t.filter((x) => !asleep(x) && splitOf(x) === split);
  }
  if (S.unreadOnly) {
    t = t.filter((x) => x.unread);
  }
  return t;
}

export const current = () => visible()[S.sel];

export const counts = () => {
  const asleep = snoozed(),
    c: Record<string, number> = {};
  S.threads.forEach((x) => {
    if (!asleep(x)) {
      const k = splitOf(x);
      c[k] = (c[k] || 0) + 1;
    }
  });
  return c;
};

export function addSplit(name: string, q: string) {
  const id = `sp${Date.now()}`;
  LS.set('splits', [...customSplits(), { id, name, q }]);
  S.view = 'inbox';
  S.split = id;
  S.sel = 0;
  S.screen = 'list';
  toast(`split “${name}” made. Tab moves between splits.`);
}

export function removeSplit(id: string) {
  LS.set(
    'splits',
    customSplits().filter((x) => x.id !== id),
  );
  if (S.split === id) {
    S.split = 'important';
  }
  toast('split gone.');
}

export function learnMyName(list: Pick<Thread, 'from' | 'to'>[]) {
  if (!S.account || S.account.name) {
    return;
  }
  const acct = S.account;
  const known = LS.get(`myname:${meAddr()}`, '');
  if (known) {
    acct.name = known;
    return;
  }
  for (const t of list || []) {
    for (const p of [t.from, ...(t.to || [])]) {
      if (p?.name && (p.address || '').toLowerCase() === meAddr()) {
        acct.name = p.name;
        LS.cache(`myname:${meAddr()}`, p.name);
        return;
      }
    }
  }
}

// Lists show at once from memory (and the inbox from the last session), then refresh quietly;
// "Loading…" only appears the very first time a folder is opened.
export const snapKey = () => `snap:${meAddr()}`;

function cachedList(view: string): Conv[] | null {
  if (M.cache[view]) {
    return M.cache[view];
  }
  if (view === 'inbox' && !B.demo) {
    const snap = LS.get<Conv[] | null>(snapKey(), null);
    if (snap) {
      M.cache.inbox = snap;
      return snap;
    }
  }
  return null;
}

/** the inbox without muted conversations and blocked senders' mail, which go to Done and Trash as it loads */
export function autoClear<T extends Thread>(list: T[]): T[] {
  const bl = new Set(LS.get<string[]>('blocked', [])),
    mu = new Set(LS.get<string[]>('muted', []));
  if (!bl.size && !mu.size) {
    return list;
  }
  return list.filter((t) => {
    const b = bl.has((t.from.address || '').toLowerCase()),
      m = mu.has(keyOf(t));
    if (b || m) {
      B.act(t, b ? 'trash' : 'done').catch(() => {});
    }
    return !b && !m;
  });
}

export async function load(view = S.view, keepSel = false) {
  const cacheable = view !== 'search' && view !== 'reminders' && view !== 'scheduled'; // those three are worked out on each load, never cached
  let selId: string | undefined,
    cached: Conv[] | null = null;
  change(() => {
    const prevView = S.view;
    selId = current()?.id;
    S.view = view;
    if (view !== 'search') {
      S.search = null;
    }
    if (!keepSel) {
      S.sel = 0;
      S.picked = new Set();
    }
    cached = cacheable ? cachedList(view) : null;
    if (prevView !== view || !keepSel) {
      S.threads = cached || [];
    }
    S.loading = !cached;
  });
  // nothing in memory: show last time's copy from disk at once, then refresh from the server
  if (!cached && B.listCached && cacheable) {
    try {
      const quick = await B.listCached(view);
      change(() => {
        if (quick?.length && S.view === view && S.loading) {
          S.threads = quick;
          S.loading = false;
        }
      });
    } catch {}
  }
  let list: Conv[] = [],
    failed: unknown;
  try {
    if (view === 'reminders') {
      list = (await B.list('all')).filter(snoozed());
    } else if (view === 'scheduled') {
      list = scheduled()
        .sort((a, b) => a.at - b.at)
        .map(
          (x, i) =>
            ({
              id: `sch${i}-${x.at}`,
              sched: x,
              subject: x.msg.subject || '(no subject)',
              from: { name: `To: ${x.msg.to}`, address: '' },
              to: [],
              snippet:
                'Sends ' +
                whenLabel(x.at) +
                ' · ' +
                String(x.msg.text || '')
                  .replace(/\s+/g, ' ')
                  .slice(0, 140),
              date: x.at,
              unread: false,
            }) as Partial<Conv> as Conv, // a row to show, not a conversation on the server
        );
    } else if (view === 'search') {
      const q = S.search?.q ?? '';
      const r = await B.search(q);
      list = r.threads;
      // the index still fills: the server finds the old mail meanwhile, merged in under the local hits
      if (r.partial) {
        void B.searchServer?.(q)
          .then((more) => {
            if (S.view !== 'search' || S.search?.q !== q) {
              return;
            }
            const have = new Set(S.threads.map(keyOf));
            change(() => {
              S.threads = [...S.threads, ...more.filter((t) => !have.has(keyOf(t)))];
            });
          })
          .catch(() => {});
      }
    } else {
      list = await B.list(view);
    }
  } catch (e) {
    failed = e;
  }
  change(() => {
    if (failed) {
      toast(`cannot load mail: ${errText(failed)}`);
      if (!cached) {
        S.threads = [];
      }
      S.loadError = true;
    } else {
      S.threads = view === 'inbox' ? autoClear(list) : list;
      S.loadError = false;
      mailChanged();
    }
    if (S.view !== view) {
      return; // you moved on while it loaded
    }
    S.loading = false;
    if (cacheable) {
      M.cache[view] = S.threads;
      if (view === 'inbox' && !B.demo) {
        LS.cache(snapKey(), S.threads.slice(0, 150));
      }
    }
    learnMyName(S.threads);
    reselect(keepSel ? selId : undefined);
    prefetch(current());
  });
}

/** after the list changes underneath you: the conversation selId again, by its id or by one of its messages (new
 * mail gives it a new id, in the same folder: a search lists many, and a uid is only unique in its own); else the
 * same row */
export function reselect(selId: string | undefined) {
  const v = visible(),
    cut = selId?.lastIndexOf(':') ?? -1,
    folder = selId?.slice(0, cut),
    uids = cut < 0 ? [] : (selId as string).slice(cut + 1).split(','),
    at = selId
      ? v.findIndex(
          (t) => t.id === selId || (t.folder === folder && (t.uids || []).some((u) => uids.includes(String(u)))),
        )
      : -1;
  S.sel = at >= 0 ? at : Math.min(S.sel, Math.max(0, v.length - 1));
}

// Fetch the conversation you're on before you open it (without marking it read).
let prefetchTimer: ReturnType<typeof setTimeout> | undefined;

export function prefetch(t: Thread | undefined) {
  clearTimeout(prefetchTimer);
  if (!t || M.tcache.has(t.id)) {
    return;
  }
  prefetchTimer = setTimeout(async () => {
    try {
      const got = await B.thread(t, { peek: true });
      const msgs = mergeMsgs(got, await related(t, got));
      change(() => M.tcache.set(t.id, msgs)); // the key bar says what an invitation in it takes
    } catch {}
  }, 120);
}

/** a conversation's messages in other folders (your replies in Sent, …); none when that fails */
export async function related(t: Thread, have: Msg[]): Promise<Msg[]> {
  try {
    return (await B.related?.(t, have)) || [];
  } catch {
    return [];
  }
}

/** base, plus the messages of more it lacks, by date. One Message-ID shows once, a repeat within more too (a reply's
 * Sent copy and the copy that came back); a message without one always shows */
export function mergeMsgs<T extends Msg>(base: T[], more: T[]): T[] {
  const have = new Set(base.map((m) => m.messageId).filter(Boolean));
  return [...base, ...more.filter((m) => !m.messageId || (!have.has(m.messageId) && !!have.add(m.messageId)))].sort(
    (a, b) => a.date - b.date,
  );
}

/** read the index status into S.index (hint in settings, line in search tips) */
export async function readIndex() {
  const st = await B.indexStatus?.().catch(() => null);
  if (st) {
    change(() => {
      S.index = st;
    });
  }
}
