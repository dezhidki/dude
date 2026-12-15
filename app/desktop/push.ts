// Push: the server says when the inbox changes.
// A second, quiet connection keeps the inbox open in IMAP IDLE (Outlook and Gmail both support it),
// so new mail shows within seconds instead of at the next check. It reconnects by itself after
// drops, sleep or an expired sign-in, with a fresh token.
import type { ImapFlow } from 'imapflow';
import { imapClient } from './imap.ts';
import type { Acct } from './oauth.ts';

const watchers = new Map<string, { stopped: boolean; live: boolean; client?: ImapFlow }>(); // email -> { client, stopped, live }

export function watch(acct: Acct, onChange: () => void): void {
  if (watchers.has(acct.email)) {
    return;
  }
  const w: { stopped: boolean; live: boolean; client?: ImapFlow } = { stopped: false, live: false };
  watchers.set(acct.email, w);
  let timer: NodeJS.Timeout | undefined;
  const ping = () => {
    clearTimeout(timer);
    timer = setTimeout(onChange, 500);
  };
  const start = async () => {
    if (w.stopped) {
      return;
    }
    let client: ImapFlow | null = null;
    try {
      client = await imapClient(acct, { maxIdleTime: 4 * 60e3 });
      w.client = client;
      client.on('exists', ping);
      client.on('expunge', ping);
      client.on('flags', ping);
      client.on('error', () => {});
      client.on('close', () => {
        w.live = false;
        if (!w.stopped && w.client === client) {
          setTimeout(start, 10e3);
        }
      });
      await client.connect();
      await client.mailboxOpen('INBOX'); // imapflow sits in IDLE on its own while nothing else is asked
      w.live = true;
      ping(); // catch up on whatever arrived while it was away
    } catch {
      w.live = false;
      try {
        client?.close();
      } catch {}
      if (!w.stopped) {
        setTimeout(start, 60e3);
      }
    }
  };
  void start();
}

export function unwatch(email: string): void {
  const w = watchers.get(email);
  if (!w) {
    return;
  }
  w.stopped = true;
  watchers.delete(email);
  try {
    w.client?.logout().catch(() => {});
  } catch {}
}

export const pushLive = (email: string): boolean => !!watchers.get(email)?.live;
