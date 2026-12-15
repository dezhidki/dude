// People you write to (Sent counts most) and hear from, for the To/Cc suggestions.
import type { MailboxObject, MessageAddressObject, MessageEnvelopeObject } from 'imapflow';
import type { Contact } from '../web/api.ts';
import { connect, withBox } from './imap.ts';
import type { Acct } from './oauth.ts';

const contactCache = new Map<string, { at: number; list: Contact[] }>();

export async function contacts(acct: Acct): Promise<Contact[]> {
  const hit = contactCache.get(acct.email);
  if (hit && Date.now() - hit.at < 30 * 60e3) {
    return hit.list;
  }
  const e = await connect(acct),
    seen = new Map<string, Contact>(),
    me = acct.email.toLowerCase();
  const add = (p: MessageAddressObject | undefined, w: number, d: number) => {
    if (!p?.address) {
      return;
    }
    const k = p.address.toLowerCase();
    if (k === me || /(^|[.-])(no-?reply|do-?not-?reply|notifications?|mailer-daemon|bounce)/.test(k)) {
      return;
    }
    const c = seen.get(k) || { name: '', address: p.address, score: 0, last: 0 };
    if (p.name && !c.name) {
      c.name = p.name;
    }
    c.score += w;
    c.last = Math.max(c.last, d);
    seen.set(k, c);
  };
  for (const [f, w, who] of [
    [e.folders.sent, 3, ['to', 'cc', 'bcc']],
    ['INBOX', 1, ['from', 'cc']],
    [e.folders.done, 1, ['from']],
  ] as const) {
    if (!f) {
      continue;
    }
    try {
      await withBox(acct, f, async (c) => {
        const n = (c.mailbox as MailboxObject).exists;
        if (!n) {
          return;
        }
        for await (const m of c.fetch(`${Math.max(1, n - 1500)}:*`, { envelope: true })) {
          const env: Partial<MessageEnvelopeObject> = m.envelope || {},
            d = new Date(env.date || 0).getTime();
          who.forEach((k) => {
            (env[k] || []).forEach((p) => {
              add(p, w, d);
            });
          });
        }
      });
    } catch {
      /* fewer suggestions */
    }
  }
  const list = [...seen.values()].sort((a, b) => b.score - a.score || b.last - a.last).slice(0, 4000);
  contactCache.set(acct.email, { at: Date.now(), list });
  return list;
}
