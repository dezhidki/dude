import type { FileInfo, Person, Thread } from '../web/api.ts';

/** one message as a folder list keeps it (lists.ts toItem) */
export interface Item {
  uid: number;
  key: string;
  threadId?: string;
  messageId?: string;
  chain: string[];
  subject: string;
  from: Person;
  to: Person[];
  date: number;
  unread: boolean;
  starred: boolean;
  list: boolean;
  snippet: string;
  atts: FileInfo[];
  size: number;
  /** Gmail: it has the Inbox label (All Mail, Gmail's Done, holds inbox mail too) */
  inbox?: boolean;
}

// Groups messages into conversations (no mail server needed; tested by threads.test.ts).
// Reply-chain ids from raw headers: Message-ID links to In-Reply-To/References; Outlook's
// Thread-Index starts with the same 22 bytes for a whole conversation.
/** a Message-ID as mailparser spells it (trimmed, <> added where the sender left them off), so the envelope's, which is
 * as written, and the window's compare; undefined for none */
export function mid(s?: string | null): string | undefined {
  const v = (s || '').trim();
  return v ? `${v.startsWith('<') ? '' : '<'}${v}${v.endsWith('>') ? '' : '>'}` : undefined;
}

export function chainIds(raw: Buffer | string | undefined): string[] {
  const h = String(raw || '').replace(/\r?\n[ \t]+/g, ' ');
  const ids: string[] = [];
  for (const line of h.split(/\r?\n/)) {
    const m = /^(references|in-reply-to|thread-index):\s*(.*)$/i.exec(line);
    if (!m) {
      continue;
    }
    if (m[1].toLowerCase() === 'thread-index') {
      const v = m[2].trim();
      if (v.length >= 30) {
        ids.push(`ti:${v.slice(0, 28)}`);
      }
    } else {
      ids.push(...(m[2].match(/<[^>]+>/g) || []));
    }
  }
  return ids;
}

// Union-find over messages: returns each message's conversation root. `idOf` names a message
// (uid within one folder, folder|uid across folders). Gmail's thread id when there is one, else
// Message-ID plus reply chain.
function roots<T extends Item>(msgs: T[], idOf: (m: T) => string): (m: T) => string {
  const parent = new Map<string, string>();
  const find = (x: string) => {
    while (parent.get(x) !== x) {
      parent.set(x, parent.get(parent.get(x) as string) as string);
      x = parent.get(x) as string;
    }
    return x;
  };
  const add = (x: string) => {
    if (!parent.has(x)) {
      parent.set(x, x);
    }
    return x;
  };
  const union = (a: string, b: string) => {
    const ra = find(add(a)),
      rb = find(add(b));
    if (ra !== rb) {
      parent.set(ra, rb);
    }
  };
  for (const m of msgs) {
    const self = add(idOf(m));
    if (m.threadId) {
      union(self, `gm:${m.threadId}`);
    } else {
      if (m.messageId) {
        union(self, m.messageId);
      }
      for (const id of m.chain) {
        union(self, id);
      }
    }
  }
  return (m) => find(idOf(m));
}

// Conversations: Gmail's thread id when there is one, else messages joined through their reply
// chains. Unrelated mails that only share a subject stay separate. draft: the folder is Drafts.
export function group(msgs: Item[], folder: string, draft = false): Thread[] {
  const root = roots(msgs, (m) => `uid:${m.uid}`);
  const map = new Map<string, Item & { folder: string; uids: number[]; mids: string[]; count: number }>();
  for (const m of msgs) {
    const k = root(m);
    const t = map.get(k);
    if (!t) {
      map.set(k, { ...m, folder, uids: [m.uid], mids: [m.messageId || ''], count: 1 });
    } else {
      t.uids.push(m.uid);
      t.mids.push(m.messageId || '');
      t.count++;
      if (m.atts?.length) {
        t.atts = [...(t.atts || []), ...m.atts.filter((x) => !(t.atts || []).some((y) => y.name === x.name))].slice(
          0,
          8,
        );
      }
      t.unread = t.unread || m.unread;
      t.starred = t.starred || m.starred;
      t.inbox = t.inbox || m.inbox;
      if (m.date > t.date) {
        Object.assign(t, { date: m.date, from: m.from, snippet: m.snippet, key: m.key, subject: m.subject });
      }
    }
  }
  return [...map.values()]
    .map(({ chain, ...t }) => ({ ...t, id: `${folder}:${t.uids.join(',')}`, ...(draft ? { draft } : {}) }))
    .sort((a, b) => b.date - a.date);
}

// Search results from many folders: one row per conversation, kept in its lowest-rank folder.
// `count` is distinct Message-IDs, so a mail filed in two folders counts once.
export function groupAcross(rows: (Item & { folder: string })[], rank: (folder: string) => number): Thread[] {
  const root = roots(rows, (m) => `${m.folder}|${m.uid}`);
  const map = new Map<string, (Item & { folder: string })[]>();
  for (const m of rows) {
    const k = root(m);
    map.set(k, map.get(k) || []);
    map.get(k)?.push(m);
  }
  return [...map.values()]
    .map((ms) => {
      const folder = ms.reduce((a, m) => (rank(m.folder) < rank(a) ? m.folder : a), ms[0].folder);
      const newest = ms.reduce((a, m) => (m.date > a.date ? m : a));
      const uids = ms.filter((m) => m.folder === folder).map((m) => m.uid);
      const atts: FileInfo[] = [];
      for (const x of ms.flatMap((m) =>
        (m.atts || []).map((a) => ({ ...a, folder: m.folder, messageId: m.messageId })),
      )) {
        if (!atts.some((y) => y.name === x.name)) {
          atts.push(x);
        }
      }
      const { chain, ...t } = newest;
      return {
        ...t,
        folder,
        uids,
        mids: ms.filter((m) => m.folder === folder).map((m) => m.messageId || ''),
        id: `${folder}:${uids.join(',')}`,
        count: new Set(ms.map((m) => m.messageId || `${m.folder}|${m.uid}`)).size,
        unread: ms.some((m) => m.unread),
        starred: ms.some((m) => m.starred),
        atts: atts.slice(0, 8),
      };
    })
    .sort((a, b) => b.date - a.date);
}
