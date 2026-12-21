// The IMAP connection: one shared connection per account (a call that opens a folder waits its turn for it), a
// short-lived one for background reading, the special folders by role, and your own folders in a LIST answer.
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
const opening = new Map<string, Promise<Conn>>(); // email -> a connect under way, which a call meanwhile joins

export const imapClient = async (acct: Acct, extra?: Partial<ImapFlowOptions>) =>
  new ImapFlow({
    ...PROVIDERS[acct.provider].imap,
    auth: { user: acct.email, accessToken: await freshToken(acct) },
    logger: false,
    ...extra,
  });

/** Trash and Spam by name, where the server marks neither (German, Finnish, Exchange's Deleted Items, a bare Bin) */
export const TRASH_NAME = /trash|deleted|papierkorb|roskakori|poistetut|(^|[/.])bin$/i;
export const SPAM_NAME = /junk|spam|roskaposti/i;

/** the folder roles, from a LIST answer */
export function roleMap(list: ListResponse[], gmail: boolean) {
  const use = (u: string) => list.find((f) => f.specialUse === u)?.path;
  const byName = (re: RegExp) => list.find((f) => re.test(f.path))?.path;
  return {
    inbox: 'INBOX',
    done: use('\\Archive') || (gmail ? use('\\All') : null) || byName(/^archive$/i) || 'Archive',
    sent: use('\\Sent') || byName(/sent/i),
    drafts: use('\\Drafts') || byName(/drafts/i),
    trash: use('\\Trash') || byName(TRASH_NAME),
    spam: use('\\Junk') || byName(SPAM_NAME),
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

export function connect(acct: Acct): Promise<Conn> {
  const c = clients.get(acct.email);
  if (c?.client.usable) {
    return Promise.resolve(c);
  }
  let p = opening.get(acct.email);
  if (!p) {
    const mine: Promise<Conn> = open(acct)
      .then((e) => {
        if (opening.get(acct.email) === mine) {
          clients.set(acct.email, e);
        } else {
          e.client.logout().catch(() => {}); // forgotten meanwhile (a sign-out, a wake from sleep): not pooled
        }
        return e;
      })
      .finally(() => opening.get(acct.email) === mine && opening.delete(acct.email));
    p = mine;
    opening.set(acct.email, p);
  }
  return p;
}

async function open(acct: Acct): Promise<Conn> {
  // A connection dropped mid-way (network gone) still reads usable, and every open waits behind it
  // until the socket times out: 30 s of no reply to a command, not imapflow's 5 min. Quiet while idle is fine.
  // ponytail: a server-side search quiet for 30 s fails too; raise this if one ever needs longer
  const client = await imapClient(acct, { socketTimeout: 30e3 });
  const gone = () => clients.get(acct.email)?.client === client && clients.delete(acct.email); // not a newer one
  client.on('error', gone);
  client.on('close', gone);
  await client.connect();
  const list = await client.list();
  const gmail = acct.provider === 'google';
  const paths = roleMap(list, gmail);
  if (!list.some((f) => f.path === paths.done)) {
    await client.mailboxCreate(paths.done).catch(() => {});
  }
  return { client, folders: paths, gmail };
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

/** the people of a header, each name without the controls that reorder text (a right-to-left override turns a name
 * round: moc.lapyap@ecivres reads service@paypal.com); a group (team: a@x.fi, b@y.fi;) is its members, an empty one
 * (undisclosed-recipients:;) its name */
export const addr = (a: (MessageAddressObject & { group?: MessageAddressObject[] })[] | undefined) =>
  (a || [])
    .flatMap((x) => (x.group?.length ? x.group : [x]))
    .map((x) => ({
      name: (x.name || '').replace(/[\u202a-\u202e\u2066-\u2069]/g, ''),
      address: x.address || '',
    }));

/** The special folders by role, for local search's ranking (local.ts). */
export const roles = async (acct: Acct): Promise<Folders> => (await connect(acct)).folders;

/** the account's connection goes, and a connect under way is not pooled when it lands */
export function forget(email: string): void {
  const c = clients.get(email);
  if (c) {
    c.client.logout().catch(() => {});
  }
  clients.delete(email);
  opening.delete(email);
}
