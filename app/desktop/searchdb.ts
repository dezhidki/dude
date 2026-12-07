// The local search index: one SQLite file per account (node:sqlite, FTS5). Tested by searchdb.test.ts.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { Item } from './threads.ts';

export interface Row extends Item {
  folder: string;
  labels: string[];
}
export interface FolderState {
  folder: string;
  validity: string;
  low: number | null;
  high: number;
  modseq: string | null;
  done: boolean;
  total: number;
}

export const SCHEMA = 1;

// Same safe-name rule as `cacheFile` in mail.ts.
export const dbFile = (dir: string, email: string) =>
  path.join(
    dir,
    `${String(email)
      .toLowerCase()
      .replace(/[^a-z0-9@._-]/g, '_')}.db`,
  );

// '\\Inbox' -> 'inbox', '\\Draft' -> 'drafts', 'Work/Keep Me' -> 'work-keep-me'
export function gLabel(l: string): string {
  const s = l
    .replace(/^\\+/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return s === 'draft' ? 'drafts' : s;
}

const join = (ls: string[]) => (ls.length ? `|${ls.join('|')}|` : '');
const who = (p: { name: string; address: string }) => `${p.name} ${p.address}`.trim();

export class SearchDb {
  private db: DatabaseSync;

  constructor(file: string) {
    if (file !== ':memory:') {
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    }
    this.db = new DatabaseSync(file);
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
    for (const t of ['meta', 'msgs', 'short', 'body', 'folders', 'spent']) {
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

  private run(sql: string, ...a: SQLInputValue[]) {
    return this.db.prepare(sql).run(...a);
  }

  private all<T>(sql: string, ...a: SQLInputValue[]) {
    return this.db.prepare(sql).all(...a) as T[];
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

  close() {
    this.db.close();
  }
}
