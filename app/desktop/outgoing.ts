// Mail that goes out by SMTP: what you write, an invitation, and an answer to one. fields() is also what a saved
// draft carries (mail.ts saveDraft).
import nodemailer from 'nodemailer';
import type { Answer, EventInput, Invite, OutMsg } from '../web/api.ts';
import { buildInvite } from './ics.ts';
import { buildReply, firstAddr } from './invite.ts';
import { type Acct, freshToken, PROVIDERS } from './oauth.ts';
import { wrap } from './wrap.ts';

// a list's entries, split as the window's splitList (web/reply.ts) splits them: never at a , or ; in a quoted name
// (\" and \\ inside it) or <…>, nor in a quote at an entry's start that isn't closed
function splitAddrs(s: string | undefined) {
  return (String(s || '').match(/\s*"(?:[^"\\]|\\.)*$|(?:"(?:[^"\\]|\\.)*"|<[^>]*>|[^,;])+/g) || [])
    .map((x) => x.trim())
    .filter(Boolean);
}

// Files you attach come from the window as base64.
const files = (msg: OutMsg) =>
  (msg.files || []).slice(0, 20).map((f) => ({
    filename: String(f.name || 'file'),
    content: String(f.data || ''),
    encoding: 'base64',
    contentType: f.type || undefined,
  }));

/** what a sent mail and a saved draft both carry (each adds its subject and text) */
export const fields = (acct: Acct, msg: OutMsg) => ({
  from: msg.fromName ? { name: msg.fromName, address: acct.email } : acct.email,
  to: splitAddrs(msg.to),
  cc: splitAddrs(msg.cc),
  bcc: splitAddrs(msg.bcc),
  replyTo: splitAddrs(msg.replyTo),
  html: msg.html || undefined,
  inReplyTo: msg.inReplyTo,
  references: msg.references,
  messageId: msg.messageId,
  attachments: files(msg),
});

export async function send(acct: Acct, msg: OutMsg): Promise<{ ok: boolean; id: string }> {
  const p = PROVIDERS[acct.provider];
  const t = nodemailer.createTransport({
    ...p.smtp,
    requireTLS: !p.smtp.secure,
    auth: { type: 'OAuth2', user: acct.email, accessToken: await freshToken(acct) },
  });
  const info = await t.sendMail({
    ...fields(acct, msg),
    subject: msg.subject,
    text: wrap(msg.text),
    icalEvent: msg.ics ? { method: msg.method || 'REQUEST', content: msg.ics } : undefined,
  });
  return { ok: true, id: info.messageId };
}

// Answer an invitation by mail (iMIP REPLY to the organiser), for when the calendar can't do it.
export async function rsvp(
  acct: Acct,
  inv: Invite,
  answer: Answer,
  fromName?: string,
): Promise<{ ok: boolean; id: string }> {
  const to = inv?.organizer?.email;
  if (!to || firstAddr(to) !== to) {
    throw new Error('no organiser to answer'); // the window's invite: one address, never a list
  }
  const word = { yes: 'Accepted', maybe: 'Tentative', no: 'Declined' }[answer];
  if (!word) {
    throw new Error('bad answer');
  }
  return send(acct, {
    to,
    fromName,
    subject: `${word}: ${inv.title}`,
    text: `${fromName || acct.email} ${{ yes: 'accepted', maybe: 'tentatively accepted', no: 'declined' }[answer]} "${inv.title}".`,
    ics: buildReply(inv, acct.email, fromName, answer),
    method: 'REPLY',
  });
}

export async function invite(acct: Acct, ev: EventInput): Promise<{ ok: boolean; id: string }> {
  const ics = buildInvite(ev, acct.email);
  const to = ev.guests.length ? ev.guests.join(', ') : acct.email;
  // all day: its days ("9.12.2026 – 11.12.2026"), as its midnights would read as a time
  const [a, b] = [ev.start, ev.end - 1].map((t) => new Date(t).toLocaleDateString());
  const when = !ev.allDay ? new Date(ev.start).toLocaleString() : a === b ? a : `${a} – ${b}`;
  return send(acct, {
    to,
    subject: `Invitation: ${ev.title} @ ${when}`,
    text: `${ev.title}\n${when}${ev.where ? `\n${ev.where}` : ''}${ev.notes ? `\n\n${ev.notes}` : ''}`,
    ics,
  });
}
