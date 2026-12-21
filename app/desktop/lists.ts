// A folder's list of mail. The server is asked only for flags and the mail that's new since last time, and each
// account's lists are kept on disk too, so any folder shows at once, even right after start or offline.
import fs from 'node:fs';
import type {
  FetchMessageObject,
  FetchQueryObject,
  MailboxObject,
  MessageEnvelopeObject,
  SearchObject,
} from 'imapflow';
import { simpleParser } from 'mailparser';
import type { Thread } from '../web/api.ts';
import { mid } from './addresses.ts';
import { accountFile, filesIn, writeJson } from './files.ts';
import { addr, connect, type Folders, withBox } from './imap.ts';
import { htmlText } from './mailtext.ts';
import type { Acct } from './oauth.ts';
import { chainIds, group, type Item } from './threads.ts';

/** a folder's list as remembered: its UIDVALIDITY, newest listing, and what each message looked like */
interface MetaList {
  validity: string;
  order?: number[];
  byUid: Map<number, Item>;
  savedAt?: number;
}

/** what's kept on disk per account (one file) */
interface Saved {
  v: number;
  folders: Folders | null;
  lists?: Record<string, { validity: string; order: number[]; items: Item[] }>;
}

/** a search's uids; imapflow answers false when the search failed, which reads as nothing found here */
export type Found = number[] | undefined;

// What's been read before is remembered (per account, folder and message number), so a refresh
// asks the server only for read/starred flags plus the messages that are new since last time.
const metaCache = new Map<string, MetaList>(); // email|folder -> { validity, order: [uid] (newest listing), byUid: Map(uid -> item) }

// ---------- folder lists kept on disk ----------
// Each account's folder lists live in one file in the app's data folder, so any folder shows at once,
// even right after start; the server is then asked only for flags and mail that's new since.
let cacheDir: string | null = null;

const restored = new Set<string>(),
  savedFolders = new Map<string, Folders>(),
  saveTimers = new Map<string, NodeJS.Timeout>();

export function setCacheDir(d: string): void {
  cacheDir = d;
}

const cacheFile = (email: string) => cacheDir && accountFile(cacheDir, email, '.json');

function restore(email: string) {
  if (restored.has(email) || !cacheDir) {
    return;
  }
  restored.add(email);
  try {
    const j = JSON.parse(fs.readFileSync(cacheFile(email) as string, 'utf8')) as Saved;
    if (j.v !== 1) {
      return;
    }
    if (j.folders) {
      savedFolders.set(email, j.folders);
    }
    for (const [folder, l] of Object.entries(j.lists || {})) {
      const key = `${email}|${folder}`;
      if (!metaCache.has(key)) {
        metaCache.set(key, { validity: l.validity, order: l.order, byUid: new Map(l.items.map((it) => [it.uid, it])) });
      }
    }
  } catch {
    /* no copy yet */
  }
}

function persist(email: string) {
  if (!cacheDir) {
    return;
  }
  clearTimeout(saveTimers.get(email));
  saveTimers.set(
    email,
    setTimeout(() => {
      const lists: NonNullable<Saved['lists']> = {};
      for (const [k, mc] of metaCache) {
        if (!k.startsWith(`${email}|`) || !mc.order) {
          continue;
        }
        lists[k.slice(email.length + 1)] = {
          validity: mc.validity,
          order: mc.order,
          items: mc.order.map((u) => mc.byUid.get(u)).filter(Boolean) as Item[],
        };
      }
      try {
        writeJson(cacheFile(email) as string, { v: 1, folders: savedFolders.get(email) || null, lists });
      } catch {
        /* tried again on the next change */
      }
    }, 2000),
  );
}

/** the folder roles as remembered, so local search works offline */
export function cachedRoles(acct: Acct): Folders | undefined {
  restore(acct.email);
  return savedFolders.get(acct.email);
}

// What a folder looked like last time, without asking the server.
export function listCached(acct: Acct, view: string): Thread[] {
  restore(acct.email);
  const f: Folders = savedFolders.get(acct.email) || {},
    folder = f[view] || (view === 'inbox' ? 'INBOX' : view);
  const mc = metaCache.get(`${acct.email}|${folder}`);
  if (!mc?.order) {
    return [];
  }
  return group(mc.order.map((u) => mc.byUid.get(u)).filter(Boolean) as Item[], folder, folder === f.drafts);
}

export function dropCache(email: string): void {
  for (const k of [...metaCache.keys()]) {
    if (k.startsWith(`${email}|`)) {
      metaCache.delete(k);
    }
  }
  savedFolders.delete(email);
  restored.delete(email);
  try {
    if (cacheDir) {
      fs.rmSync(cacheFile(email) as string, { force: true });
    }
  } catch {}
}

/** the headers a list row needs: the mailing list, auto-replies, and the reply chain (indexer.ts reads the same) */
export const HEADERS = [
  'list-id',
  'list-unsubscribe',
  'precedence',
  'auto-submitted',
  'references',
  'in-reply-to',
  'thread-index',
];

const LIST_Q = (gmail: boolean): FetchQueryObject => ({
  uid: true,
  envelope: true,
  flags: true,
  internalDate: true,
  bodyStructure: true,
  threadId: gmail,
  headers: HEADERS,
  source: { start: 0, maxLength: 12000 },
});

async function toItem(m: FetchMessageObject): Promise<Item> {
  let snippet = '';
  try {
    const p = await simpleParser(m.source as Buffer, { skipHtmlToText: false, skipImageLinks: true });
    snippet = (p.text || (p.html ? htmlText(p.html) : '')).replace(/\s+/g, ' ').trim().slice(0, 200);
  } catch {}
  return itemOf(m, snippet);
}

export function itemOf(m: FetchMessageObject, snippet: string): Item {
  const h = (m.headers || '').toString().toLowerCase();
  const env: Partial<MessageEnvelopeObject> = m.envelope || {};
  return {
    uid: m.uid,
    key: mid(env.messageId) || String(m.uid),
    threadId: m.threadId,
    messageId: mid(env.messageId),
    chain: chainIds(m.headers),
    subject: env.subject || '',
    from: addr(env.from)[0] || { name: '', address: '' },
    to: addr([...(env.to || []), ...(env.cc || [])]).slice(0, 8),
    date: new Date(env.date || m.internalDate || Date.now()).getTime(),
    unread: !(m.flags as Set<string>).has('\\Seen'),
    starred: (m.flags as Set<string>).has('\\Flagged'),
    list: /list-id:|list-unsubscribe:|precedence: *(bulk|list)|auto-submitted: *auto/.test(h),
    snippet,
    atts: filesIn(m.bodyStructure, m.uid).slice(0, 8),
    size: m.size || 0,
  };
}

/** a view's (a role key, else a folder's path) list; path: view is a folder's path, even one named like a role key
 * (a Dovecot `sent` of your own) */
export async function fetchList(acct: Acct, view: string, criteria?: SearchObject, path = false): Promise<Thread[]> {
  restore(acct.email);
  const e = await connect(acct);
  savedFolders.set(acct.email, e.folders);
  const folder = path ? view : e.folders[view] || view;
  if (!folder) {
    return [];
  }
  return withBox(acct, folder, async (c) => {
    const key = `${acct.email}|${folder}`,
      validity = String((c.mailbox as MailboxObject).uidValidity);
    let mc = metaCache.get(key);
    if (!mc || mc.validity !== validity) {
      mc = { validity, byUid: new Map() };
      metaCache.set(key, mc);
    }
    let range: string,
      byUid = true;
    const q = criteria || (view === 'starred' && folder === 'INBOX' ? { flagged: true } : null);
    if (q) {
      const uids = (await c.search(q, { uid: true })) as Found;
      if (!uids?.length) {
        return [];
      }
      range = uids.slice(-150).join(',');
    } else {
      const n = (c.mailbox as MailboxObject).exists;
      if (!n) {
        return [];
      }
      range = `${Math.max(1, n - 199)}:*`;
      byUid = false;
    }
    const flags = new Map<number, Set<string>>(),
      labels = new Map<number, Set<string> | undefined>();
    for await (const m of c.fetch(range, { uid: true, flags: true, labels: e.gmail }, { uid: byUid })) {
      flags.set(m.uid, m.flags as Set<string>);
      labels.set(m.uid, m.labels);
    }
    const missing = [...flags.keys()].filter((u) => !mc.byUid.has(u));
    if (missing.length) {
      for await (const m of c.fetch(missing.join(','), LIST_Q(e.gmail), { uid: true })) {
        mc.byUid.set(m.uid, await toItem(m));
      }
    }
    if (!criteria && byUid === false) {
      // the folder's own listing: remember it (and forget mail that left)
      const now = [...flags.keys()],
        changed =
          !mc.order ||
          missing.length ||
          now.length !== mc.order.length ||
          now.some((u, i) => u !== (mc.order as number[])[i]);
      mc.order = now;
      for (const u of [...mc.byUid.keys()]) {
        if (!flags.has(u)) {
          mc.byUid.delete(u);
        }
      }
      if (changed || Date.now() - (mc.savedAt || 0) > 60e3) {
        mc.savedAt = Date.now();
        persist(acct.email);
      }
    }
    const out = [];
    for (const [uid, f] of flags) {
      const it = mc.byUid.get(uid);
      if (!it) {
        continue;
      }
      it.unread = !f.has('\\Seen');
      it.starred = f.has('\\Flagged');
      if (e.gmail) {
        it.inbox = !!labels.get(uid)?.has('\\Inbox');
      }
      out.push(it);
    }
    return group(out, folder, folder === e.folders.drafts);
  });
}
