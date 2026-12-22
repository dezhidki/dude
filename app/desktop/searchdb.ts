// The local search index: one SQLite file per account (node:sqlite, FTS5). Tested by searchdb.test.ts.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';
import type { Person } from '../web/api.ts';
import { accountFile } from './files.ts';
import { ago, bytes, terms, unaccent } from './query.ts';
import type { Item } from './threads.ts';

export interface Row extends Item {
  folder: string;
  labels: string[];
}
interface FolderState {
  folder: string;
  validity: string;
  low: number | null;
  high: number;
  modseq: string | null;
  done: boolean;
  total: number;
}

// a file of another schema is read again from the start. 3: an older index kept raw &rsquo; (decoded since da46af7),
// and listed an attached mail's inner.pdf, which won't open (one file since 261477e)
const SCHEMA = 3;

export const dbFile = (dir: string, email: string) => accountFile(dir, email, '.db');

// '\\Inbox' -> 'inbox', '\\Draft' -> 'drafts', 'Work/Keep Me' -> 'work-keep-me'
export function gLabel(l: string): string {
  const s = l
    .replace(/^\\+/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return s === 'draft' ? 'drafts' : s;
}

// ' maya isomottonen maya example edu': folded words, each led by a space, for word-start LIKE.
const wordKey = (s: string) =>
  ` ${unaccent(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()}`;
const fold = (s: unknown) => unaccent(s).toLowerCase().replace(/ς/g, 'σ'); // the phrase's fold: final sigma is σ too
const join = (ls: string[]) => (ls.length ? `|${ls.join('|')}|` : '');
const who = (p: { name: string; address: string }) => `${p.name} ${p.address}`.trim();

// Gmail's own words, which the index can't read: from:me, OR, AROUND, {a b}, subject:(a b). Gmail answers them.
const gmailOnly = (k: string, v: string) =>
  (!k && /^(OR|AND|AROUND)$/.test(v)) ||
  /^[({]/.test(v) ||
  (['from', 'to', 'cc', 'bcc'].includes(k) && v.toLowerCase() === 'me');

export class SearchDb {
  private db: DatabaseSync;
  private st = new Map<string, StatementSync>(); // prepared once: put() runs a few per mail

  constructor(file: string) {
    if (file !== ':memory:') {
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    }
    this.db = new DatabaseSync(file);
    this.db.function('fold', { deterministic: true }, fold);
    if (file !== ':memory:') {
      fs.chmodSync(file, 0o600);
      this.db.exec('PRAGMA journal_mode=WAL');
    }
    const v = this.version();
    if (v !== String(SCHEMA)) {
      if (v !== null) {
        this.reset();
      }
      this.create();
    }
    // FTS5 merges its segments only in merge(), in small steps, so no write waits for a big merge (an old file too)
    for (const t of ['short', 'body']) {
      this.db.exec(`INSERT INTO ${t}(${t}, rank) VALUES('automerge', 0)`);
    }
  }

  private version(): string | null {
    try {
      const r = this.db.prepare("SELECT v FROM meta WHERE k='schema'").get() as { v: string } | undefined;
      return r ? r.v : null;
    } catch {
      return null; // no meta table yet
    }
  }

  private reset() {
    for (const t of ['meta', 'msgs', 'short', 'body', 'folders', 'spent', 'people']) {
      this.db.exec(`DROP TABLE IF EXISTS ${t}`);
    }
  }

  private create() {
    this.db.exec(`
      CREATE TABLE meta(k TEXT PRIMARY KEY, v TEXT);
      CREATE TABLE msgs(
        id INTEGER PRIMARY KEY, folder TEXT NOT NULL, uid INTEGER NOT NULL,
        mid TEXT, tid TEXT, chain TEXT, subject TEXT, from_name TEXT, from_addr TEXT, people TEXT,
        date INTEGER, unread INTEGER, starred INTEGER, list INTEGER, size INTEGER,
        atts TEXT, labels TEXT, snippet TEXT, UNIQUE(folder, uid));
      CREATE INDEX msgs_date ON msgs(date DESC);
      CREATE VIRTUAL TABLE short USING fts5(subject, sender, recips, files, tokenize='trigram remove_diacritics 1');
      CREATE VIRTUAL TABLE body USING fts5(text, content='', contentless_delete=1, prefix='2 3 4',
        tokenize='unicode61 remove_diacritics 2');
      CREATE TABLE folders(
        folder TEXT PRIMARY KEY, validity TEXT, low INTEGER, high INTEGER, modseq TEXT, done INTEGER, total INTEGER);
      CREATE TABLE people(address TEXT PRIMARY KEY, name TEXT, key TEXT, n INTEGER);
      CREATE TABLE spent(day TEXT PRIMARY KEY, bytes INTEGER);
      INSERT INTO meta VALUES('schema', '${SCHEMA}');
    `);
  }

  private tx(fn: () => void) {
    this.db.exec('BEGIN');
    try {
      fn();
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  private prep(sql: string) {
    let s = this.st.get(sql);
    if (!s) {
      s = this.db.prepare(sql);
      this.st.set(sql, s);
    }
    return s;
  }

  private run(sql: string, ...a: SQLInputValue[]) {
    const s = this.prep(sql);
    s.setReadBigInts(true); // FTS5's own row ids can pass 2^53, and Node 26 throws on one read as a number
    return s.run(...a);
  }

  private all<T>(sql: string, ...a: SQLInputValue[]) {
    return this.prep(sql).all(...a) as T[];
  }

  private del(where: string, ...a: SQLInputValue[]) {
    const ids = `SELECT id FROM msgs WHERE ${where}`;
    this.run(`DELETE FROM short WHERE rowid IN (${ids})`, ...a);
    this.run(`DELETE FROM body WHERE rowid IN (${ids})`, ...a);
    this.run(`DELETE FROM msgs WHERE ${where}`, ...a);
  }

  put(rows: (Row & { text: string })[]) {
    this.tx(() => {
      for (const r of rows) {
        this.del('folder=? AND uid=?', r.folder, r.uid);
        const id = this.run(
          `INSERT INTO msgs(folder, uid, mid, tid, chain, subject, from_name, from_addr, people, date,
            unread, starred, list, size, atts, labels, snippet) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          r.folder,
          r.uid,
          r.messageId ?? null,
          r.threadId ?? null,
          JSON.stringify(r.chain),
          r.subject,
          r.from.name,
          r.from.address,
          JSON.stringify(r.to),
          r.date,
          r.unread ? 1 : 0,
          r.starred ? 1 : 0,
          r.list ? 1 : 0,
          r.size,
          JSON.stringify(r.atts),
          join(r.labels),
          r.snippet,
        ).lastInsertRowid;
        this.run(
          'INSERT INTO short(rowid, subject, sender, recips, files) VALUES(?,?,?,?,?)',
          id,
          r.subject,
          who(r.from),
          r.to.map(who).join(' '),
          r.atts.map((a) => a.name).join(' '),
        );
        this.run('INSERT INTO body(rowid, text) VALUES(?,?)', id, r.text);
        for (const p of [r.from, ...r.to]) {
          if (p.address) {
            this.run(
              `INSERT INTO people(address, name, key, n) VALUES(?,?,?,1) ON CONFLICT(address) DO UPDATE SET n=n+1,
                name=CASE WHEN excluded.name != '' THEN excluded.name ELSE name END,
                key=CASE WHEN excluded.name != '' THEN excluded.key ELSE key END`,
              p.address.toLowerCase(),
              p.name,
              wordKey(who(p)),
            );
          }
        }
      }
    });
  }

  drop(folder: string, uids?: number[]) {
    this.tx(() => {
      if (!uids) {
        this.del('folder=?', folder);
        this.run('DELETE FROM folders WHERE folder=?', folder);
        return;
      }
      for (const u of uids) {
        this.del('folder=? AND uid=?', folder, u);
      }
    });
  }

  // One bounded step of FTS5 segment merging: about `pages` pages written per table. The indexer runs it between writes.
  merge(pages: number) {
    for (const t of ['short', 'body']) {
      this.run(`INSERT INTO ${t}(${t}, rank) VALUES('merge', ?)`, pages);
    }
  }

  flags(folder: string, uids: number[], f: { unread?: boolean; starred?: boolean; labels?: string[] }) {
    const set: string[] = [],
      v: SQLInputValue[] = [];
    if (f.unread !== undefined) {
      set.push('unread=?');
      v.push(f.unread ? 1 : 0);
    }
    if (f.starred !== undefined) {
      set.push('starred=?');
      v.push(f.starred ? 1 : 0);
    }
    if (f.labels) {
      set.push('labels=?');
      v.push(join(f.labels));
    }
    if (!set.length) {
      return;
    }
    this.tx(() => {
      for (const u of uids) {
        this.run(`UPDATE msgs SET ${set.join(', ')} WHERE folder=? AND uid=?`, ...v, folder, u);
      }
    });
  }

  uids(folder: string): number[] {
    return this.all<{ uid: number }>('SELECT uid FROM msgs WHERE folder=? ORDER BY uid', folder).map((r) => r.uid);
  }

  state(folder: string): FolderState | null {
    const r = this.all<Omit<FolderState, 'done'> & { done: number }>('SELECT * FROM folders WHERE folder=?', folder)[0];
    return r ? { ...r, done: !!r.done } : null;
  }

  setState(s: FolderState) {
    this.run(
      'INSERT OR REPLACE INTO folders(folder, validity, low, high, modseq, done, total) VALUES(?,?,?,?,?,?,?)',
      s.folder,
      s.validity,
      s.low,
      s.high,
      s.modseq,
      s.done ? 1 : 0,
      s.total,
    );
  }

  folders(): string[] {
    return this.all<{ folder: string }>('SELECT folder FROM folders ORDER BY folder').map((r) => r.folder);
  }

  spent(day: string, add = 0): number {
    if (add) {
      this.run('INSERT INTO spent(day, bytes) VALUES(?,?) ON CONFLICT(day) DO UPDATE SET bytes=bytes+?', day, add, add);
    }
    return this.all<{ bytes: number }>('SELECT bytes FROM spent WHERE day=?', day)[0]?.bytes ?? 0;
  }

  stats(): { mails: number; bytes: number } {
    const n = this.all<{ n: number }>('SELECT count(*) AS n FROM msgs')[0].n,
      c = this.all<{ page_count: number }>('PRAGMA page_count')[0].page_count,
      s = this.all<{ page_size: number }>('PRAGMA page_size')[0].page_size;
    return { mails: n, bytes: c * s };
  }

  // Search words -> one SELECT. User text reaches FTS5 only as a "quoted string" and SQL only as bound parameters.
  query(
    q: string,
    o: { gmail: boolean; roles: Record<string, string | undefined>; limit?: number; exact?: boolean },
  ): { rows: Row[]; unknown: boolean } {
    const where: string[] = [],
      args: SQLInputValue[] = [];
    let unknown = false,
      scoped = false;
    const add = (neg: boolean, sql: string, ...a: SQLInputValue[]) => {
      where.push(neg ? `NOT (${sql})` : `(${sql})`);
      args.push(...a);
    };
    const fts = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const like = (s: string) => s.replace(/[\\%_]/g, '\\$&');
    const names = ['from_name', 'from_addr'];
    // col: an FTS column of `short`, or '' for all of them and the mail text too.
    const words = (neg: boolean, v: string, col: string, likeCols: string[]) => {
      if (v.length < 3) {
        const l = likeCols.map((c) =>
          c.startsWith('short:')
            ? `id IN (SELECT rowid FROM short WHERE ${c.slice(6)} LIKE ? ESCAPE '\\')`
            : `${c} LIKE ? ESCAPE '\\'`,
        );
        const hit = `(${l.join(' OR ')}`;
        if (col) {
          return add(neg, `${hit})`, ...l.map(() => `%${like(v)}%`));
        }
        return add(
          neg,
          `${hit} OR id IN (SELECT rowid FROM body WHERE body MATCH ?))`,
          ...l.map(() => `%${like(v)}%`),
          `${fts(v)}*`,
        );
      }
      const s = `id IN (SELECT rowid FROM short WHERE short MATCH ?)`;
      if (col) {
        return add(neg, s, `${col} : ${fts(v)}`);
      }
      add(neg, `${s} OR id IN (SELECT rowid FROM body WHERE body MATCH ?)`, fts(v), `${fts(v)}*`);
    };
    const day = (v: string) => new Date(v.replace(/-/g, '/')).setHours(0, 0, 0, 0); // local midnight
    for (const { neg, k, v } of terms(q)) {
      if (!v.trim()) {
        continue;
      }
      if (o.gmail && gmailOnly(k, v)) {
        unknown = true;
        continue;
      }
      if (!k) {
        words(neg, v, '', ['subject', ...names, 'short:recips', 'short:files']);
      } else if (k === 'from' && /^[^@\s"<>,;(){}]+@[^@\s"<>,;(){}]+\.\p{L}{2,}$/u.test(v)) {
        // a whole address: that sender, not john.smith@ for smith@. The phrase finds the few (an index); fold() keeps the
        // address, folded as the phrase is. Typed, it may be cut short (ann@gmail.co) or sit in a display name
        // ('ann@x' via G); the side pane's `exact` is the one address.
        add(
          neg,
          `id IN (SELECT rowid FROM short WHERE short MATCH ?) AND ${
            o.exact ? 'fold(from_addr) = ?' : '(instr(fold(from_addr), ?) = 1 OR instr(fold(from_name), ?) > 0)'
          }`,
          `sender : ${fts(v)}`,
          ...(o.exact ? [fold(v)] : [fold(v), fold(v)]),
        );
      } else if (k === 'from') {
        words(neg, v, 'sender', names);
      } else if (k === 'to' || k === 'cc' || k === 'bcc') {
        words(neg, v, 'recips', ['short:recips']);
      } else if (k === 'subject') {
        words(neg, v, 'subject', ['subject']);
      } else if (k === 'filename') {
        words(neg, v, 'files', ['short:files']);
      } else if (k === 'domain') {
        const d = like(v.replace(/^@/, ''));
        add(neg, `(from_addr LIKE ? ESCAPE '\\' OR from_addr LIKE ? ESCAPE '\\')`, `%@${d}`, `%.${d}`);
      } else if (k === 'is') {
        const f = new Map([
          ['unread', 'unread=1'],
          ['read', 'unread=0'],
          ['starred', 'starred=1'],
          ['list', 'list=1'],
        ]).get(v.toLowerCase());
        if (f) {
          add(neg, f);
        } else {
          unknown = true; // is:important and the like: the server knows
        }
      } else if (k === 'has') {
        if (/^attachments?$/i.test(v)) {
          add(neg, `atts != '[]'`);
        } else {
          unknown = true;
        }
      } else if (k === 'larger' || k === 'smaller') {
        const n = bytes(v);
        if (n !== null) {
          add(false, `size ${k === 'larger' ? '>' : '<'} ?`, Math.round(n));
        }
      } else if (k === 'before' || k === 'after') {
        add(false, `date ${k === 'before' ? '<' : '>='} ?`, day(v));
      } else if (k === 'older_than' || k === 'newer_than') {
        const t = ago(v);
        if (t !== null) {
          add(false, `date ${k === 'older_than' ? '<' : '>='} ?`, t);
        }
      } else if (k === 'in' || k === 'label') {
        const lc = v.toLowerCase(),
          f = o.roles[lc];
        if (lc === 'starred') {
          add(neg, 'starred=1');
          continue;
        }
        scoped ||= !neg;
        if (lc === 'anywhere' || lc === 'all') {
          continue;
        }
        if (lc === 'spam' || lc === 'trash') {
          add(neg, 'folder = ?', f ?? '');
        } else if (o.gmail) {
          add(neg, 'labels LIKE ? ESCAPE ?', `%|${like(gLabel(v))}|%`, '\\');
        } else if (['inbox', 'done', 'sent', 'drafts'].includes(lc)) {
          add(neg, 'folder = ?', f ?? '');
        } else {
          add(neg, `(folder = ? COLLATE NOCASE OR folder LIKE ? ESCAPE '\\')`, v, `%/${like(v)}`);
        }
      } else {
        unknown = true;
      }
    }
    if (!scoped) {
      for (const r of ['spam', 'trash']) {
        if (o.roles[r]) {
          add(false, 'folder != ?', o.roles[r]);
        }
      }
    }
    // not kept prepared: the SQL changes with the words
    const found = this.db
      .prepare(`SELECT * FROM msgs ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY date DESC LIMIT ?`)
      .all(...args, o.limit ?? 2000) as Record<string, string | number | null>[];
    const rows = found.map((r): Row => {
      const x: Row = {
        uid: r.uid as number,
        key: (r.mid as string) || String(r.uid),
        chain: JSON.parse(r.chain as string),
        subject: r.subject as string,
        from: { name: r.from_name as string, address: r.from_addr as string },
        to: JSON.parse(r.people as string),
        date: r.date as number,
        unread: !!r.unread,
        starred: !!r.starred,
        list: !!r.list,
        snippet: r.snippet as string,
        atts: JSON.parse(r.atts as string),
        size: r.size as number,
        folder: r.folder as string,
        labels: (r.labels as string).split('|').filter(Boolean),
      };
      if (r.mid) {
        x.messageId = r.mid as string;
      }
      if (r.tid) {
        x.threadId = r.tid as string;
      }
      return x;
    });
    return { rows, unknown };
  }

  // Senders and recipients whose name or address has a word starting with q, most mails first.
  // Counts only grow (a drop does not lower them): good enough for ranking.
  people(q: string, limit = 8): Person[] {
    const k = wordKey(q).trim();
    return this.all<Person>(
      `SELECT name, address FROM people ${k ? "WHERE key LIKE ? ESCAPE '\\'" : ''} ORDER BY n DESC LIMIT ?`,
      ...(k ? [`% ${k.replace(/[\\%_]/g, '\\$&')}%`] : []),
      limit,
    );
  }

  close() {
    this.db.close();
  }
}
