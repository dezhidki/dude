// Search words (from:, subject:, has:attachment, …) as an IMAP search, and the folder a typed name means. query.ts
// reads the words; Gmail understands them natively.
import type { SearchObject } from 'imapflow';
import { ago, bytes, terms, unaccent } from './query.ts';

export const ROLES = new Set(['inbox', 'done', 'sent', 'drafts', 'spam', 'trash', 'all']);

export function toCriteria(q: string): {
  folder: string;
  criteria: SearchObject;
  post: { list?: boolean; hasAtt?: boolean; filename?: string };
} {
  const c: SearchObject = {},
    words: string[] = [],
    not: SearchObject[] = [],
    post: { list?: boolean; hasAtt?: boolean; filename?: string } = {};
  let folder = 'all';
  // A typed day (2025/06/01, 2025-6-1, 06/01/2025) as that calendar day wherever you are: IMAP
  // compares dates without a time zone, and imapflow writes the UTC day.
  const day = (v: string) => {
    const d = new Date(v.replace(/-/g, '/'));
    return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  };
  for (const t of terms(q)) {
    const { neg } = t;
    let { k, v } = t;
    if (k === 'domain') {
      k = 'from';
      v = `@${v.replace(/^@/, '')}`;
    }
    if (k === 'in' || k === 'label') {
      const lc = v.toLowerCase();
      if (lc === 'starred') {
        c.flagged = !neg; // Inbox, starred: the same as is:starred
      } else {
        folder = ROLES.has(lc) ? lc : v;
      }
    } else if (k === 'is') {
      v = v.toLowerCase();
      if (v === 'unread') {
        c.seen = neg;
      } else if (v === 'read') {
        c.seen = !neg;
      } else if (v === 'starred') {
        c.flagged = !neg;
      } else if (v === 'list') {
        post.list = !neg; // checked on the results
      }
    } else if (k === 'from' || k === 'to' || k === 'subject' || k === 'cc' || k === 'bcc') {
      if (neg) {
        not.push({ [k]: v });
      } else {
        c[k] = v;
      }
    } else if (k === 'before') {
      c.before = day(v);
    } else if (k === 'after') {
      c.since = day(v);
    } else if (k === 'older_than' || k === 'newer_than') {
      const d = ago(v);
      if (d !== null) {
        c[k === 'older_than' ? 'before' : 'since'] = new Date(d);
      }
    } else if (k === 'has') {
      if (/^attachments?$/i.test(v)) {
        post.hasAtt = !neg; // checked on the results
      }
    } else if (k === 'filename') {
      post.filename = v.toLowerCase();
    } else if (k === 'larger' || k === 'smaller') {
      const n = bytes(v);
      if (n !== null) {
        c[k] = Math.round(n);
      }
    } else {
      ((neg ? not : words) as unknown[]).push(neg ? { text: v } : v);
    }
  }
  if (words.length) {
    c.text = words.join(' ');
  }
  if (not.length) {
    c.not = not.length === 1 ? not[0] : { or: not };
  }
  if (!Object.keys(c).length) {
    c.all = true;
  }
  return { folder, criteria: c, post };
}

/** The folder a typed name means: by path or name, ignoring case and accents. Unknown: as typed. */
export function pickFolder(list: { path: string; name: string }[], name: string): string {
  const key = (s: string) => unaccent(s).toLowerCase(),
    k = key(name);
  return list.find((x) => key(x.path) === k || key(x.name) === k)?.path ?? name;
}
