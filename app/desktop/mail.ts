// Mail in your mailbox, over IMAP: open a conversation (with your replies from Sent and Archive), triage, search,
// drafts, your folders and a mail's files. main.ts reaches the whole mail engine through here: the connection
// (imap.ts), a folder's mail list and its disk cache (lists.ts), sending (outgoing.ts), suggestions (contacts.ts)
// and push (push.ts).
import { domainToASCII } from 'node:url';
import type { AppendResponseObject, CopyResponseObject, FetchMessageObject, ImapFlow, MailboxObject } from 'imapflow';
import { type AddressObject, type Attachment, type ParsedMail, simpleParser } from 'mailparser';
import MailComposer from 'nodemailer/lib/mail-composer/index.js';
import type { Action, Folder, Invite, Msg, OutMsg, Person, Thread } from '../web/api.ts';
import { addrList, isAddr, mid, splitList } from './addresses.ts';
import { pickFolder, ROLES, toCriteria } from './criteria.ts';
import {
  addr,
  connect,
  type Folders,
  ownFolders,
  roleMap,
  SPAM_NAME,
  TRASH_NAME,
  withBox,
  withOwnBox,
} from './imap.ts';
import { parseInvite } from './invite.ts';
import { type Found, fetchList } from './lists.ts';
import { htmlText } from './mailtext.ts';
import type { Acct } from './oauth.ts';
import { fields } from './outgoing.ts';
import { unaccent } from './query.ts';
import { chainIds } from './threads.ts';

/** the message parts a reply needs to find its conversation, and its uid: none on a mail sent from here */
type ChainOf = Pick<Msg, 'messageId' | 'inReplyTo' | 'references' | 'uid'>;

/** mailparser also reads the List-* headers (not in its types) */
type Unsub = { url?: string | string[]; mail?: string | string[] };

const msgCache = new Map<string, Msg>(); // email|folder|uid -> parsed message (most recent 500)

function remember(k: string, v: Msg) {
  msgCache.delete(k);
  msgCache.set(k, v);
  if (msgCache.size > 500) {
    msgCache.delete(msgCache.keys().next().value as string);
  }
}

async function parseMsg(m: FetchMessageObject, draft = false): Promise<Msg> {
  const p = await simpleParser(m.source as Buffer);
  let inv = calInvite(p);
  const owa = !inv && OWA.exec(p.text || '');
  if (owa) {
    let ews = owa[1];
    try {
      ews = decodeURIComponent(ews);
    } catch {} // a broken %-escape: the id as written, so the conversation still opens
    inv = { ews, pending: true };
    const t = (p.text as string).replace(/Microsoft Outlook Web Access:\s*\S+\s*/, '');
    // the iCalendar note, cut by its ends: a lazy [\s\S]*? rescans to the end from every start
    const end = 'iCalendar format.',
      a = /To receive meeting invitations as \.?iCalendar/.exec(t),
      b = a ? t.indexOf(end, a.index + a[0].length) : -1;
    p.text = (a && b >= 0 ? t.slice(0, a.index) + t.slice(b + end.length).trimStart() : t).trim();
  }
  // a draft's plain part is the markdown dude saved, so it stays. quoted and forwarded as shown: Outlook's text/plain part is double-spaced, its HTML is not
  const text = owa || draft || !p.html ? p.text : htmlText(p.html).trim() || p.text; // image-only HTML: the plain part stays
  const lh = p.headers.get('list') as { unsubscribe?: Unsub; post?: { mail?: string } } | undefined; // List-* headers live only here
  const un = lh?.unsubscribe;
  const odd = oddFrom(p);
  const lost = lostIn(p, draft);
  return {
    invite: inv,
    unsub: un
      ? {
          url: ([] as string[]).concat(un.url || [])[0] || null,
          mail: ([] as string[]).concat(un.mail || [])[0] || null,
        }
      : null,
    list: lh?.post?.mail,
    id: String(m.uid),
    uid: m.uid,
    subject: p.subject || '',
    date: (p.date || new Date()).getTime(),
    from: addr(p.from?.value)[0] || { name: '', address: '' },
    oddFrom: odd,
    froms: odd ? fromsOf(p) : undefined,
    to: withLost(addr((p.to as AddressObject | undefined)?.value), lost.to),
    cc: withLost(addr((p.cc as AddressObject | undefined)?.value), lost.cc),
    replyTo: p.replyTo ? addr(p.replyTo.value) : undefined,
    bcc: p.bcc ? addr((p.bcc as AddressObject).value) : undefined,
    messageId: p.messageId,
    emailId: m.emailId,
    inReplyTo: p.inReplyTo,
    references: ([] as string[]).concat(p.references || []).join(' '),
    text: text || '',
    html: p.html || null,
    attachments: shownFiles(p, !!inv).map((a) => ({
      filename: a.filename || 'attachment',
      size: a.size,
      type: a.contentType || '',
    })),
  };
}

/** a header line as it was sent: mailparser keeps the raw line as latin1, so a From in raw UTF-8 (SMTPUTF8) reads as
 * such; a line that isn't UTF-8 stays as it is */
function asSent(line: string): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(line, 'latin1'));
  } catch {
    return line;
  }
}

/** a From's words, split at what no address holds (a no-break space too), each with its quotes off ('bob@x.com' via
 * Group): split, not matched, so a long From is read once */
function words(s: string): string[] {
  return s.split(/[\s"<>(),;:\\[\]]+/).map((w) => {
    let a = 0,
      b = w.length;
    while (w[a] === "'") {
      a++;
    }
    while (b > a && w[b - 1] === "'") {
      b--;
    }
    return w.slice(a, b);
  });
}

// From must be one line holding one plain address, the address the window gets. mailparser tidies a second line, a
// list, a comment or a route down to one address, and decodes an encoded word or punycode in it, and the server's
// sender check may have read another one. A host in punycode is the host it decodes to while that is in Latin letters
// (ä, é) or has none (пример.рф). One with a Latin letter and another script's letter, or a Latin letter that draws as
// another (ı ĸ þ ſ), can draw as a known host (pаypal.com, its а Cyrillic; gıthub.com, its ı dotless): odd. So is
// 中文.com: no table here says which scripts look Latin. A name that
// holds any other address ("Bob <bob@x.com>" <evil@…>, even beside the sender's own) shows that one: each word of it,
// split at spaces with quotes, brackets and , ; : off its ends. A full-width ＠ counts, and so does any host but one
// plain ASCII word or one of Han, kana or Hangul (田中＠営業部): a dot at its end, a letter that draws as a dot (ꓸ, a
// combining dot below). A handle (@bob) or a one-word host (ops@prod) doesn't. A right-to-left override in a name turns
// it round (moc.lapyap@ecivres reads service@paypal.com): odd too. The window shows the real address beside the name
// anyway. Such a mail never counts for "always from". Each pattern stops at a character the one before it can't take,
// so a long line is read once.
function oddFrom(p: ParsedMail): boolean {
  const [one, more] = p.headerLines.filter((h) => h.key === 'from');
  const v =
    one && !more
      ? asSent(one.line)
          .replace(/\r?\n[ \t]+/g, ' ')
          .replace(/^from:/i, '')
          .trim()
      : '';
  const a = /^(?:"[^"\\]*"\s*|[^"<>@(),;:\\]*)<([^<>]*)>$/.exec(v)?.[1] ?? v, // Name <address>
    address = (p.from?.value[0]?.address || '').toLowerCase(),
    // a host as sent (punycode, xn--) and as mailparser gives it (\u00e4, \u00f6) is the same one
    ascii = (s: string) => s.replace(/[^@]*$/, (h) => domainToASCII(h) || h).toLowerCase(),
    host = address.slice(address.lastIndexOf('@') + 1);
  return (
    !/^[^\s"<>@(),;:\\[\]]+@[^\s"<>@(),;:\\[\]]+$/.test(a) ||
    ascii(a) !== ascii(address) ||
    (/\p{sc=Latin}/u.test(host) &&
      /[^!-~\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u017f]|[\u0131\u0138\u00fe\u017f]/.test(host)) ||
    (p.from?.value || []).some(
      (x) =>
        /[\u202d\u202e]/.test(x.name) ||
        x.name
          .replace(/[\u2000-\u200a\u202f\u205f]/g, '') // spaces as thin as a hair: else NFKC splits an address at them
          .normalize('NFKC')
          .split(/\s+/)
          .some((s) => {
            const w = s.replace(/^["'<>()[\],;:]+|["'<>()[\],;:.]+$/g, '');
            return (
              /^[^@]+@(?![a-z0-9-]+$|[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}ー]+$).+$/iu.test(w) &&
              w.toLowerCase() !== address
            );
          }),
    )
  );
}

const BIDI = /[\u202a-\u202e\u2066-\u2069]/g; // the controls that reorder text

/** an odd From's addresses, for the window to show (10) and count: mailparser's, then each a@b in the header as written
 * and in its names as decoded (an address only in an encoded word), once each, each 254 characters at most (an
 * address's longest) */
function fromsOf(p: ParsedMail): string[] {
  const raw = words(
    [
      ...p.headerLines.filter((h) => h.key === 'from').map((h) => asSent(h.line)),
      ...(p.from?.value || []).map((a) => a.name.normalize('NFKC')),
    ]
      .join(' ')
      .replace(BIDI, ''), // no pill draws reversed
  );
  const seen = new Set<string>();
  return [...addr(p.from?.value).map((a) => a.address), ...raw]
    .filter((a) => /.@./.test(a))
    .map((a) => a.slice(0, 254))
    .filter((a) => !seen.has(a.toLowerCase()) && !!seen.add(a.toLowerCase()))
    .slice(0, 1000); // ponytail: a count past 1000 reads as 990 more
}

// a mail's invitation, when its calendar part asks (REQUEST, CANCEL): replies and published calendars aren't questions
function calInvite(p: ParsedMail): Invite | null {
  const cal = (p.attachments || []).find(
    (a) => /^text\/calendar|^application\/ics/i.test(a.contentType || '') || /\.ics$/i.test(a.filename || ''),
  );
  try {
    const inv = cal ? parseInvite(cal.content.toString('utf8')) : null;
    return inv && /^(REQUEST|CANCEL)$/.test(inv.method as string) ? inv : null;
  } catch {
    return null;
  }
}

// an Outlook Web Access mail that only links to its invitation
const OWA = /Microsoft Outlook Web Access:\s*https:\/\/outlook\.office365\.com\/owa\/\S*?[?&]itemid=([^&\s]+)/;

// a mail's files as the window lists them, in order: not its inline pictures, nor an invitation's calendar part
const shownFiles = (p: ParsedMail, inv: boolean) =>
  (p.attachments || []).filter(
    (a) =>
      !(inv && /calendar|ics/i.test(a.contentType || '')) &&
      (a.contentDisposition !== 'inline' || (!!a.filename && !/^image\//.test(a.contentType))),
  );

// Your replies to a conversation live in Sent (and Archive): find them by reply chain
// (In-Reply-To/References), never by subject, since servers often find nothing for subjects
// with letters like ä/ö. The reply-chain ids of each folder's recent mail are remembered, so
// only messages that arrived since the last look are read again.
const chainCache = new Map<string, { uidValidity: string; uidNext: number; byUid: Map<number, string[]> }>(); // email|folder -> { uidNext, byUid: Map(uid -> ids) }

async function folderChains(acct: Acct, folder: string, depth: number, own?: boolean): Promise<Map<number, string[]>> {
  const key = `${acct.email}|${folder}`;
  return (own ? withOwnBox : (withBox as typeof withOwnBox))(acct, folder, async (c) => {
    let entry = chainCache.get(key);
    const uidNext = (c.mailbox as MailboxObject).uidNext,
      n = (c.mailbox as MailboxObject).exists;
    if (!entry || entry.uidValidity !== String((c.mailbox as MailboxObject).uidValidity)) {
      entry = { uidValidity: String((c.mailbox as MailboxObject).uidValidity), uidNext: 0, byUid: new Map() };
    }
    const q = { uid: true, envelope: true, headers: ['references', 'in-reply-to'] };
    const add = (m: FetchMessageObject) =>
      entry.byUid.set(m.uid, [mid(m.envelope?.messageId), ...chainIds(m.headers)].filter(Boolean) as string[]);
    if (n && !entry.uidNext) {
      for await (const m of c.fetch(`${Math.max(1, n - depth + 1)}:*`, q)) {
        add(m);
      }
    } else if (n && uidNext > entry.uidNext) {
      for await (const m of c.fetch(`${entry.uidNext}:*`, q, { uid: true })) {
        add(m);
      }
    }
    entry.uidNext = uidNext;
    const present = await c.search({ all: true }, { uid: true }).catch(() => null);
    if (present) {
      const keep = new Set(present);
      for (const u of entry.byUid.keys()) {
        if (!keep.has(u)) {
          entry.byUid.delete(u);
        }
      }
    }
    chainCache.set(key, entry);
    return entry.byUid;
  });
}

// Read Sent/Archive reply chains in the background once, so the first conversation opens complete.
const warmed = new Set<string>();

export async function warm(acct: Acct): Promise<void> {
  if (warmed.has(acct.email)) {
    return;
  }
  warmed.add(acct.email);
  try {
    const e = await connect(acct);
    if (e.gmail) {
      return;
    }
    for (const [f, depth] of [
      [e.folders.sent, 500],
      [e.folders.done, 300],
    ] as const) {
      if (f && f !== 'INBOX') {
        await folderChains(acct, f, depth, true).catch(() => {});
      }
    }
  } catch {
    warmed.delete(acct.email);
  }
}

export async function related(acct: Acct, t: Thread, have: ChainOf[]): Promise<Msg[]> {
  const e = await connect(acct);
  if (e.gmail) {
    return gmailSent(acct, e.folders.all, have); // Gmail threads already come whole from All Mail
  }
  const known = new Set(
    have.flatMap((m) => [m.messageId, m.inReplyTo, ...String(m.references || '').split(/\s+/)]).filter(Boolean),
  );
  if (!known.size) {
    return [];
  }
  const out: Msg[] = [];
  for (const [f, depth] of [
    [e.folders.sent, 500],
    [e.folders.drafts, 100],
    [t.folder === 'INBOX' ? e.folders.done : null, 300],
  ] as const) {
    if (!f || f === t.folder) {
      continue;
    }
    try {
      const chains = await folderChains(acct, f, depth);
      const uids = [...chains].filter(([, ids]) => ids.some((id) => known.has(id))).map(([uid]) => uid);
      const got = await copies(acct, f, uids, f === e.folders.drafts);
      out.push(...(f === e.folders.drafts ? got.map((m) => ({ ...m, draft: true })) : got));
    } catch {
      /* a missing folder just means fewer messages */
    }
  }
  return out;
}

/** these mails of folder f, read from c (f open) and remembered */
async function readInto(c: ImapFlow, acct: Acct, f: string, uids: number[], draft: boolean): Promise<void> {
  for await (const m of c.fetch(uids.join(','), { uid: true, source: true }, { uid: true })) {
    remember(`${acct.email}|${f}|${m.uid}`, { ...(await parseMsg(m, draft)), folder: f });
  }
}

/** these mails of a folder, read once and then remembered */
async function copies(acct: Acct, f: string, uids: number[], draft = false): Promise<Msg[]> {
  const k = `${acct.email}|${f}|`,
    need = uids.filter((u) => !msgCache.has(k + u));
  if (need.length) {
    await withBox(acct, f, (c) => readInto(c, acct, f, need, draft));
  }
  return uids.map((u) => msgCache.get(k + u)).filter(Boolean) as Msg[];
}

/** these Message-IDs' mails in folder f, read */
async function byMessageId(acct: Acct, f: string, ids: string[], scan = false): Promise<Msg[]> {
  return copies(acct, f, await uidsById(acct, f, ids, scan));
}

/** the uids of these Message-IDs' mails in folder f, as the server finds them however far back they are: one search
 * for all, keeping only those whose Message-ID is one of them (a server may match a header loosely). scan: a server that
 * finds none (some don't index Message-ID) or refuses, those among the folder's newest 300, for a mail that moved (a
 * scan lists every uid in the folder, megabytes in a big All Mail) */
async function uidsById(acct: Acct, f: string, ids: string[], scan = false): Promise<number[]> {
  const want = new Set(ids);
  const uids = await withBox(acct, f, async (c) => {
    const found =
      // a server's HEADER search finds text in the header: an id without its <> also finds one sent without them
      ((await c.search(
        { or: ids.map((id) => ({ header: { 'message-id': id.replace(/^<|>$/g, '') } })) },
        { uid: true },
      )) as Found) || [];
    const out: number[] = [];
    if (found.length) {
      for await (const m of c.fetch(found.join(','), { uid: true, envelope: true }, { uid: true })) {
        if (want.has(mid(m.envelope?.messageId) as string)) {
          out.push(m.uid);
        }
      }
    }
    return out;
  }).catch(() => []);
  if (uids.length || !scan) {
    return uids;
  }
  const chains = await folderChains(acct, f, 300).catch(() => new Map<number, string[]>());
  return [...chains].filter(([, c]) => want.has(c[0] as string)).map(([u]) => u);
}

/** the uids of mails in folder f with t's subject, sender and date, all exact: a mail with no Message-ID */
async function uidsByLooks(acct: Acct, f: string, t: Thread): Promise<number[]> {
  const from = t.from?.address?.toLowerCase();
  if (!t.subject || !from || !t.date) {
    return [];
  }
  return withBox(acct, f, async (c) => {
    const found = ((await c.search({ subject: t.subject, from }, { uid: true })) as Found) || [],
      out: number[] = [];
    if (found.length) {
      for await (const m of c.fetch(found.join(','), { uid: true, envelope: true }, { uid: true })) {
        const e = m.envelope;
        if (
          e?.subject === t.subject &&
          e.from?.[0]?.address?.toLowerCase() === from &&
          new Date(e.date || 0).getTime() === t.date
        ) {
          out.push(m.uid);
        }
      }
    }
    return out;
  }).catch(() => []);
}

/** A todo's or event's mail moved since it was put there (done, or back in the inbox, here or elsewhere): its uids are
 * gone from the folder it names. Its copies are where E moves mail, the inbox or Done, found by Message-ID: its mids, or
 * a ref from before mids (0.5.15) by its row's. One with none at all: by its subject, sender and date. Gmail's come
 * whole from All Mail by its thread id */
async function moved(acct: Acct, roles: Folders, t: Thread): Promise<Msg[]> {
  const ids = [...new Set((t.mids?.length ? t.mids : [t.messageId]).filter(Boolean) as string[])];
  for (const f of [roles.inbox, roles.done]) {
    if (!f || f === t.folder) {
      continue;
    }
    const got = await (ids.length
      ? byMessageId(acct, f, ids, true)
      : copies(acct, f, await uidsByLooks(acct, f, t))
    ).catch(() => []);
    if (got.length) {
      return got;
    }
  }
  return [];
}

/** Gmail threads a reply with a new subject, or a forward, apart from its conversation: the server's copy of a mail
 * sent from here (dude's copy has no uid) comes from All Mail by its Message-ID, so its files open */
async function gmailSent(acct: Acct, all: string | null | undefined, have: ChainOf[]): Promise<Msg[]> {
  const ids = have.filter((m) => !m.uid && m.messageId).map((m) => m.messageId as string);
  return all && ids.length ? byMessageId(acct, all, ids) : [];
}

export async function thread(acct: Acct, t: Thread, opts: { peek?: boolean; unread?: boolean } = {}): Promise<Msg[]> {
  const e = await connect(acct);
  const k = `${acct.email}|${t.folder}|`;
  const need = (t.uids as number[]).filter((u) => !msgCache.has(k + u)); // this engine's conversations carry their uids
  const markRead = !opts.peek && opts.unread !== false;
  if (need.length || markRead) {
    await withBox(acct, t.folder, async (c) => {
      if (need.length) {
        await readInto(c, acct, t.folder, need, t.folder === e.folders.drafts);
      }
      if (markRead) {
        await c.messageFlagsAdd((t.uids as number[]).join(','), ['\\Seen'], { uid: true }).catch(() => {});
      }
    });
  }
  const msgs = (t.uids as number[]).map((u) => msgCache.get(k + u)).filter(Boolean) as Msg[];
  if (!msgs.length && !e.gmail) {
    msgs.push(...(await moved(acct, e.folders, t)));
  }
  if (e.gmail && t.threadId && e.folders.all && e.folders.all !== t.folder) {
    try {
      const all = await withBox(acct, e.folders.all, async (c) => {
        const uids = (await c.search({ threadId: t.threadId }, { uid: true })) as Found;
        const out: Msg[] = [];
        if (uids?.length) {
          for await (const m of c.fetch(uids.join(','), { uid: true, source: true }, { uid: true })) {
            out.push({ ...(await parseMsg(m)), folder: e.folders.all });
          }
        }
        return out;
      });
      if (all.length) {
        msgs.push(...all);
      }
    } catch {
      /* fall back to the inbox copies */
    }
  }
  // one mail shows once: by its Message-ID, or with none, by the server's id (a Gmail mail's inbox and All Mail copies)
  const seen = new Set();
  return msgs
    .filter((m) => {
      const id = m.messageId || m.emailId;
      return !id || (!seen.has(id) && seen.add(id));
    })
    .sort((a, b) => a.date - b.date);
}

export async function act(acct: Acct, t: Thread, action: Action, folder?: string): Promise<Thread> {
  const e = await connect(acct);
  const range = (t.uids as number[]).join(',');
  const flag = (
    {
      star: ['add', '\\Flagged'],
      unstar: ['remove', '\\Flagged'],
      read: ['add', '\\Seen'],
      unread: ['remove', '\\Seen'],
    } as Partial<Record<Action, [string, string]>>
  )[action];
  if (flag) {
    return withBox(acct, t.folder, async (c) => {
      await (flag[0] === 'add'
        ? c.messageFlagsAdd(range, [flag[1]], { uid: true })
        : c.messageFlagsRemove(range, [flag[1]], { uid: true }));
      return t;
    });
  }
  if (action === 'copy') {
    if (!folder) {
      throw new Error('which folder?');
    }
    return withBox(acct, t.folder, async (c) => {
      await c.messageCopy(range, folder, { uid: true });
      return t;
    });
  }
  const dest =
    action === 'move'
      ? folder
      : (
          { done: e.folders.done, undone: 'INBOX', trash: e.folders.trash, spam: e.folders.spam } as Partial<
            Record<Action, string>
          >
        )[action];
  if (!dest) {
    throw new Error(`unsupported action ${action}`);
  }
  if (dest === t.folder) {
    if (e.gmail && action === 'done') {
      // All Mail, Gmail's Done, holds inbox mail too: done takes its Inbox label off
      await withBox(acct, t.folder, (c) => c.messageFlagsRemove(range, ['\\Inbox'], { uid: true, useLabels: true }));
      return { ...t, inbox: false };
    }
    return t;
  }
  return withBox(acct, t.folder, async (c) => {
    // Gmail: "done" means removing the Inbox label, which a move to All Mail does.
    const r = (await c.messageMove(range, dest, { uid: true })) as CopyResponseObject | undefined; // false: as nothing
    for (const u of t.uids as number[]) {
      msgCache.delete(`${acct.email}|${t.folder}|${u}`); // gone from there: a todo's mail that names it is found anew
    }
    const uids = (t.uids as number[]).map((u) => (r?.uidMap ? r.uidMap.get(u) : null)).filter(Boolean) as number[];
    return { ...t, folder: dest, uids, id: `${dest}:${uids.join(',')}` };
  });
}

/** the conversation row holding the mail with this Message-ID (<> optional), null: none. Gmail asks All Mail; other
 * servers the inbox, Done, Sent, then your own folders (not Trash or Spam, by mark or by name), 30 folders at most, so
 * a mail past them is not found. The first folder's error is thrown (run() retries); a later folder failing is skipped,
 * and a miss then is 'unsure' */
export async function byMid(acct: Acct, id: string): Promise<Thread | null | 'unsure'> {
  const full = mid(id),
    bare = full?.slice(1, -1) || '';
  if (!full || !bare || bare.length > 998) {
    return null; // '' would match every mail; 998: RFC 5322's line limit
  }
  const e = await connect(acct),
    crit = { header: { 'message-id': bare } };
  const find = async (box: string, path = false) =>
    (await fetchList(acct, box, crit, path)).find((t) => (t.mids?.length ? t.mids : [t.messageId]).includes(full)) ||
    null;
  const first = await find(e.gmail ? 'all' : 'inbox');
  if (first || e.gmail) {
    return first;
  }
  const list = await e.client.list(),
    have = new Set(list.map((f) => f.path)),
    special = new Set([...Object.values(e.folders), ...Object.values(roleMap(list, e.gmail))]), // a Trash made since connect too
    own = ownFolders(list, special)
      .map((f) => f.path)
      .filter((p) => !TRASH_NAME.test(p) && !SPAM_NAME.test(p)), // a second Trash by name (roleMap takes one)
    boxes = [e.folders.done, e.folders.sent].filter((p): p is string => !!p && have.has(p));
  let unsure = false;
  // ponytail: 30 folders, one SELECT + SEARCH each, only on a miss; a wider account misses the rest
  for (const box of [...boxes, ...own].slice(0, 29)) {
    try {
      const hit = await find(box, true);
      if (hit) {
        return hit;
      }
    } catch (x) {
      unsure = true; // one folder that always fails (a shared one SELECT refuses) never makes every miss an error
      console.warn(`byMid: ${box}:`, x);
    }
  }
  return unsure ? 'unsure' : null;
}

export async function search(acct: Acct, q: string): Promise<Thread[]> {
  const e = await connect(acct);
  if (e.gmail) {
    return fetchList(acct, 'all', { gmraw: q });
  }
  // Exchange finds nothing when the search has letters like ö, yet ignores accents when matching:
  // so "Isomöttönen" is asked as "Isomottonen".
  const { folder, criteria, post } = toCriteria(unaccent(q));
  let view = folder === 'all' ? 'inbox' : folder;
  if (folder !== 'all' && !ROLES.has(folder)) {
    view = pickFolder(await folders(acct), folder);
  }
  let results = await fetchList(acct, view, criteria);
  // Without "in:", look in Done (Archive) and Sent too: a search covers all your mail.
  if (folder === 'all') {
    for (const f of ['done', 'sent']) {
      if (!e.folders[f] || e.folders[f] === 'INBOX') {
        continue;
      }
      try {
        results.push(...(await fetchList(acct, f, criteria)));
      } catch {}
    }
  }
  if (post.hasAtt !== undefined) {
    results = results.filter((t) => !!t.atts?.length === post.hasAtt);
  }
  if (post.list !== undefined) {
    results = results.filter((t) => !!t.list === post.list);
  }
  if (post.filename) {
    results = results.filter((t) =>
      (t.atts || []).some((a) =>
        unaccent(a.name)
          .toLowerCase()
          .includes(post.filename as string),
      ),
    );
  }
  return results.sort((a, b) => b.date - a.date);
}

// A draft's To and Cc entries that aren't addresses (isAddr, the rule Send refuses by: nope, "Doe, Ja, a@x.fi b@y.fi) go
// in this header, each with its place in its row, so a reopen from Drafts has the row as typed. nodemailer gets only the
// addresses: it drops the rest, or misreads one as someone's address. Never Bcc's: another app that sends the draft
// (mutt) keeps the header, and every recipient would read it; dude's own copy keeps them (web/draft.ts unsure).
// URI-encoded, a space every 76 characters: a header line can fold there
const LOST = 'x-dude-lost';
const lostOf = (msg: OutMsg) => {
  const lost = Object.fromEntries(
    (['to', 'cc'] as const)
      .map((f) => [f, splitList(msg[f]).flatMap((e, i) => (isAddr(e) ? [] : [[i, e]]))])
      .filter(([, l]) => l.length),
  );
  return Object.keys(lost).length
    ? { [LOST]: encodeURIComponent(JSON.stringify(lost)).replace(/.{76}/g, '$& ') }
    : undefined;
};
const only = (s?: string) => splitList(s).filter(isAddr);

/** a draft's kept-aside entries by row, read in Drafts only: a mail from anyone can carry the header */
function lostIn(p: ParsedMail, draft: boolean): Record<string, unknown> {
  try {
    return draft && p.headers.has(LOST)
      ? Object(JSON.parse(decodeURIComponent(String(p.headers.get(LOST)).replace(/\s+/g, ''))))
      : {};
  } catch {
    return {}; // not one dude wrote: the draft's headers alone
  }
}

/** a draft's people with its kept-aside entries put back in their places (an entry as an address: addrList writes it
 * back as it is, and the row splits it again). Only an entry as lostOf writes one is read: one entry of a row, trimmed,
 * not an address, so a stranger's mail in Drafts can't add someone (spy@evil.example, " spy@…", "nope, spy@…"). Nor
 * more than 10,000 characters or 100 entries of them: that isn't dude's either, the row would rescan it at each key,
 * and here each entry rescans it once. Nor an entry that pairs up once the row holds it ("x and y"@evil.example
 * around a@x.fi make one address): the row then has other entries than its people, so that entry goes and the rest
 * stay */
function withLost(people: Person[], lost: unknown): Person[] {
  const out = [...people];
  let room = 10000,
    gone = 0; // entries dropped before this one: its place moves up by as many
  for (const x of Array.isArray(lost) ? lost.slice(0, 100) : []) {
    const e = x?.[1],
      one = typeof e === 'string' && e.length <= room ? splitList(e) : [];
    if (Number.isInteger(x?.[0]) && one.length === 1 && one[0] === e && !isAddr(e)) {
      const at = Math.min(Math.max(0, x[0] - gone), out.length); // where splice puts it, so the drop takes it back
      out.splice(at, 0, { name: '', address: e });
      room -= e.length;
      const row = splitList(addrList(out)),
        each = out.filter((p) => p.address).map((p) => addrList([p]));
      if (row.length !== each.length || row.some((r, i) => r !== each[i])) {
        out.splice(at, 1);
        gone++;
      }
    }
  }
  return out;
}

// Drafts live in the mailbox's own Drafts folder. Saving again replaces the previous copy.
export async function saveDraft(acct: Acct, msg: OutMsg): Promise<{ uid: number | null }> {
  const e = await connect(acct);
  const folder = e.folders.drafts;
  if (!folder) {
    throw new Error('this mailbox has no Drafts folder');
  }
  const node = new MailComposer({
    ...fields(acct, msg),
    to: only(msg.to),
    cc: only(msg.cc),
    bcc: only(msg.bcc),
    replyTo: only(msg.replyTo),
    subject: msg.subject || '',
    text: msg.text || '',
    headers: lostOf(msg),
  }).compile();
  node.keepBcc = true; // a draft keeps its Bcc so a reopen restores it; send never does
  const raw = await node.build();
  const res = (await e.client.append(folder, raw, ['\\Draft', '\\Seen'])) as AppendResponseObject | undefined; // false: as nothing
  if (msg.replaceUid) {
    await deleteDraft(acct, msg.replaceUid).catch(() => {});
  }
  return { uid: res?.uid ? res.uid : null };
}

/** Deletes a saved draft: uid, and with its key every other copy of it (each save's Message-ID carries the key) */
export async function deleteDraft(acct: Acct, uid: number | null, key?: string): Promise<void> {
  const e = await connect(acct);
  const box = e.folders.drafts;
  if (!box || !(uid || key)) {
    return;
  }
  const uids = uid ? [uid] : [];
  await withBox(acct, box, async (c) => {
    if (key && (c.mailbox as MailboxObject).exists) {
      // ponytail: reads every envelope in Drafts; a HEADER search if Drafts grows big
      for await (const m of c.fetch('1:*', { uid: true, envelope: true })) {
        if (m.envelope?.messageId?.startsWith(`<dude.draft.${key}.`) && !uids.includes(m.uid)) {
          uids.push(m.uid);
        }
      }
    }
    if (uids.length) {
      await c.messageDelete(uids.join(','), { uid: true });
    }
  });
  for (const u of uids) {
    msgCache.delete(`${acct.email}|${box}|${u}`);
  }
}

// Your own folders/labels, for the side menu (special folders are shown by name already).
export async function folders(acct: Acct): Promise<Folder[]> {
  const e = await connect(acct);
  const list = await e.client.list();
  const special = new Set(Object.values(e.folders));
  return ownFolders(list, special)
    .map((f) => ({ path: f.path, name: f.name || f.path }))
    .sort((a, b) => a.path.localeCompare(b.path));
}

/** Makes a folder (a label on Gmail). `a/b` nests, with the server's own delimiter. */
export async function folderCreate(acct: Acct, name: string): Promise<Folder> {
  const e = await connect(acct);
  const parts = name.split('/').filter(Boolean);
  try {
    const r = await e.client.mailboxCreate(parts);
    return { path: r.path, name: parts.at(-1) as string };
  } catch (err) {
    // made, but its answer lost on a dropped line, so run() asked again: a server that says no without
    // ALREADYEXISTS (which imapflow takes as made) has it all the same
    const list = await e.client.list().catch(() => []);
    const f = list.find((x) => x.path.split(x.delimiter || '/').join('/') === parts.join('/'));
    if (!f) {
      throw err;
    }
    return { path: f.path, name: parts.at(-1) as string };
  }
}

/** the mail at folder/uid, if it is the one with this Message-ID (a mail with none: whatever is there), and where the
 * server numbers each mail (Gmail, OBJECTID), the one with that number: another mail can carry its Message-ID */
const sourceAt = (acct: Acct, folder: string, uid: number, id?: string, emailId?: string) =>
  withBox(acct, folder, async (c) => {
    for await (const m of c.fetch(String(uid), { uid: true, source: true, envelope: true }, { uid: true })) {
      return (!id || mid(m.envelope?.messageId) === id) && (!emailId || !m.emailId || m.emailId === emailId)
        ? m.source
        : null;
    }
    return null;
  });

/** A file of the mail shown. Where the window read that mail goes stale once it moves (done on the phone, a Gmail
 * mail's inbox copy gone once done, a search row from before): then it comes from where the mail with that Message-ID
 * is now, Done, its folder, the inbox or Gmail's All Mail, and never from another mail. Done comes first: anyone can
 * send a mail with its Message-ID to the inbox. id: its Message-ID (a mail with none is the one at uid) */
export async function attachment(
  acct: Acct,
  folder: string,
  uid: number,
  name: string,
  index: number,
  id?: string,
): Promise<{ name: string; content: Buffer; type: string }> {
  const k = `${acct.email}|${folder}|${uid}`,
    emailId = msgCache.get(k)?.emailId; // the mail as the window was shown it
  let raw = await sourceAt(acct, folder, uid, id, emailId);
  if (!raw && id) {
    msgCache.delete(k); // the conversation is read again from where it is now
    const e = await connect(acct);
    for (const f of new Set([e.folders.done, folder, e.folders.inbox, e.gmail ? e.folders.all : null])) {
      // Gmail finds a Message-ID itself: its All Mail is never read through
      for (const u of f ? await uidsById(acct, f, [id], !(e.gmail && f === e.folders.all)) : []) {
        raw ??= await sourceAt(acct, f as string, u, id, emailId);
      }
      if (raw) {
        break;
      }
    }
  }
  if (!raw) {
    throw new Error('mail moved or gone. find it with search.');
  }
  const p = await simpleParser(raw);
  const all = p.attachments || [],
    at = shownFiles(p, !!(calInvite(p) || OWA.test(p.text || '')))[index],
    named = (x?: Attachment) => !!x && (x.filename || 'attachment') === name;
  // the index tells apart two files of one name; never another name
  const a = named(at) ? at : all.find(named);
  if (!a) {
    throw new Error(`${name} not in that mail`);
  }
  return { name: a.filename || name || 'attachment', content: a.content, type: a.contentType };
}

// main.ts calls these through mail.ts.
export { contacts } from './contacts.ts';
export { forget } from './imap.ts';
export { dropCache, listCached, setCacheDir } from './lists.ts';
export { invite, rsvp, send } from './outgoing.ts';
export { pushLive, unwatch, watch } from './push.ts';
export { fetchList as list };
