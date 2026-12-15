// The IMAP connection: one shared connection per account (what you do waits its turn per folder), a short-lived
// one for background reading, the special folders by role, and your own folders in a LIST answer.
import { ImapFlow, type ImapFlowOptions, type ListResponse, type MessageAddressObject } from 'imapflow';
import { type Acct, freshToken, PROVIDERS } from './oauth.ts';

/** the account's special folders by role (inbox, done, sent, drafts, trash, spam, all, starred) */
export type Folders = Record<string, string | undefined>;

interface Conn {
  client: ImapFlow;
  folders: Folders;
  gmail: boolean;
}

const clients = new Map<string, Conn>(); // email -> { client, folders }

export const imapClient = async (acct: Acct, extra?: Partial<ImapFlowOptions>) =>
  new ImapFlow({
    ...PROVIDERS[acct.provider].imap,
    auth: { user: acct.email, accessToken: await freshToken(acct) },
    logger: false,
    ...extra,
  });

/** the folder roles, from a LIST answer */
export function roleMap(list: ListResponse[], gmail: boolean) {
  const use = (u: string) => list.find((f) => f.specialUse === u)?.path;
  const byName = (re: RegExp) => list.find((f) => re.test(f.path))?.path;
  return {
    inbox: 'INBOX',
    done: use('\\Archive') || (gmail ? use('\\All') : null) || byName(/^archive$/i) || 'Archive',
    sent: use('\\Sent') || byName(/sent/i),
    drafts: use('\\Drafts') || byName(/drafts/i),
    trash: use('\\Trash') || byName(/trash|deleted/i),
    spam: use('\\Junk') || byName(/junk|spam/i),
    all: use('\\All') || 'INBOX',
    starred: use('\\Flagged') || 'INBOX',
  };
}

/** your own folders in a LIST answer: not special, not unselectable, not Exchange's calendar and friends */
export function ownFolders(list: ListResponse[], special: Set<string | undefined>): ListResponse[] {
  // Exchange also lists its calendar, contacts, notes and tasks stores: they hold no mail.
  const notMail =
    /^(Calendar|Contacts|Journal|Notes|Tasks|Outbox|Conversation History|Sync Issues|RSS Feeds|RSS Subscriptions|Suggested Contacts|Social Activity Notifications|Files|Yammer Root|ExternalContacts|PersonMetadata|Snoozed)(\/|$)/i;
  return list.filter(
    (f) =>
      !f.specialUse &&
      !special.has(f.path) &&
      !f.flags?.has('\\Noselect') &&
      f.path !== 'INBOX' &&
      !notMail.test(f.path),
  );
}

export async function connect(acct: Acct): Promise<Conn> {
  const c = clients.get(acct.email);
  if (c?.client.usable) {
    return c;
  }
  // A connection dropped mid-way (network gone) still reads usable, and every open waits behind it
  // until the socket times out: 30 s of no reply to a command, not imapflow's 5 min. Quiet while idle is fine.
  // ponytail: a server-side search quiet for 30 s fails too; raise this if one ever needs longer
  const client = await imapClient(acct, { socketTimeout: 30e3 });
  client.on('error', () => clients.delete(acct.email));
  client.on('close', () => clients.delete(acct.email));
  await client.connect();
  const list = await client.list();
  const paths = roleMap(list, acct.provider === 'google');
  const gmail = acct.provider === 'google';
  if (!list.some((f) => f.path === paths.done)) {
    await client.mailboxCreate(paths.done).catch(() => {});
  }
  const entry = { client, folders: paths, gmail };
  clients.set(acct.email, entry);
  return entry;
}

// A separate short-lived connection, so background reading never queues behind what you're doing.
export async function withOwnBox<T>(acct: Acct, folder: string, fn: (c: ImapFlow) => Promise<T>): Promise<T> {
  const client = await imapClient(acct);
  client.on('error', () => {});
  await client.connect();
  try {
    const lock = await client.getMailboxLock(folder);
    try {
      return await fn(client);
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => {});
  }
}

export async function withBox<T>(acct: Acct, folder: string, fn: (c: ImapFlow, e: Conn) => Promise<T>): Promise<T> {
  let e: Conn;
  try {
    e = await connect(acct);
  } catch (err) {
    clients.delete(acct.email);
    throw err;
  }
  const lock = await e.client.getMailboxLock(folder);
  try {
    return await fn(e.client, e);
  } finally {
    lock.release();
  }
}

export const addr = (a: MessageAddressObject[] | undefined) =>
  (a || []).map((x) => ({ name: x.name || '', address: x.address || '' }));

/** The special folders by role, for the indexer. */
export const roles = async (acct: Acct): Promise<Folders> => (await connect(acct)).folders;

export function forget(email: string): void {
  const c = clients.get(email);
  if (c) {
    c.client.logout().catch(() => {});
  }
  clients.delete(email);
}
