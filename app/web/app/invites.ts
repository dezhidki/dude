// ---------- invitations ----------
// An invitation in an open mail: which one the buttons answer, what you said, and an Outlook one read from the calendar.

import type { Answer, Invite } from '../api.ts';
import { errText, rsvpFail } from '../errors.ts';
import { act } from './actions.ts';
import { calStatus, reloadCal, SAID } from './calendar.ts';
import { meAddr } from './compose.ts';
import { B, type Conv, change, LS, M, type Mail1, now, S, ticks, toast, told, type Undo } from './core.ts';
import { current } from './data.ts';
import { SET } from './settings.tsx';

const ANS: Record<string, Answer> = { ACCEPTED: 'yes', TENTATIVE: 'maybe', DECLINED: 'no' };

const isMine = (v: Invite) => v.organizer?.email.toLowerCase() === meAddr();

/** the newest invitation to answer in these messages: not your own, nor one called off by a later mail */
const openInvite = (msgs: Mail1[] = []) =>
  msgs.findLast(
    ({ invite: v }, i) =>
      v && !v.cancelled && !isMine(v) && !msgs.slice(i).some((x) => x.invite?.cancelled && x.invite.uid === v.uid),
  );
/** the highlighted conversation's messages, once read ahead */
const aheadHere = () => {
  ticks(); // kept outside the store
  return S.screen === 'list' ? M.tcache.get(current()?.id ?? '') : undefined;
};
/** the invitation the RSVP commands answer: in the conversation open, or in the highlighted one once it's read ahead */
export const inviteHere = () => openInvite(S.screen === 'thread' ? S.msgs : aheadHere());

/** the one Y, M and N answer. An answer mails the organizer, so these keys take only what is surely
 * meant: read whole, still to come, not answered yet, no reply being written and no rows picked. The buttons in the
 * mail, and the palette, answer the rest */
export function inviteForKeys(): Mail1 | undefined {
  const m = S.composer || (S.screen === 'list' && S.picked.size) ? undefined : inviteHere(),
    v = m?.invite;
  return v && !v.pending && !rsvpOf(v) && (v.end ?? v.start ?? Infinity) > now() ? m : undefined;
}

export const invOf = () =>
  (S.screen === 'thread' && S.msgs.findLast(({ invite: v }) => v && !v.cancelled && !v.pending)?.invite) || null;

const idOf = (v: Invite) => v.uid || v.ews;
/** the answer to it that still waits out its undo */
const heldFor = (v: Invite) => M.undo.flatMap((u) => ('answer' in u && u.id === idOf(v) ? [u] : []))[0];

export function rsvpOf(v: Invite): Answer | '' {
  ticks(); // M.undo is outside the store
  const said = heldFor(v)?.ans || LS.get<Record<string, Answer>>('rsvp', {})[(v.uid || v.ews) as string]; // no id at all reads the key "undefined"
  if (said) {
    return said;
  }
  const mine = (v.attendees || []).find((a) => String(a.email).toLowerCase() === meAddr());
  return ANS[v.my ?? ''] || (mine ? ANS[mine.status] || '' : '');
}

const meetings = new Map<string, Invite | 'busy' | 'fail'>(); // Outlook item id -> invitation read from the calendar

/** signed out: no invitation read from the calendar stays; inside change() */
export const forgetMeetings = () => meetings.clear();

export const meetingOf = (id: string | undefined) => {
  ticks(); // filled in outside the store
  return meetings.get(id as string);
};

async function fillMeeting(m: Mail1) {
  const id = m.invite?.ews as string;
  if (meetings.has(id)) {
    const got = meetings.get(id);
    if (got && typeof got === 'object') {
      change(() => {
        m.invite = got; // read already: no longer pending
      });
    }
    return;
  }
  // the conversation may have been reloaded meanwhile: find its message by the invite's id
  const redraw = () =>
    change(() => {
      for (const x of [...S.msgs, ...(aheadHere() ?? [])]) {
        const got = meetings.get(id);
        if (x.invite?.ews === id && got && typeof got === 'object') {
          x.invite = got;
        }
      }
    });
  const st = await calStatus();
  if (!st?.connected || !B.meeting) {
    return redraw(); // shows "connect"
  }
  meetings.set(id, 'busy');
  try {
    const got = await B.meeting(id);
    meetings.set(id, got || 'fail');
  } catch {
    meetings.set(id, 'fail');
  }
  redraw();
}

// An Outlook invite on screen (in an open message, or read ahead in the list) is read from the calendar: asked after
// each change (settle).
export function readInvites() {
  const st = S.cal.status,
    msgs = S.screen === 'thread' ? S.msgs.filter((_, i) => S.expanded.has(i)) : (aheadHere() ?? []);
  for (const m of msgs) {
    if (!m.draft && m.invite?.pending && !(st && !st.connected) && meetings.get(m.invite.ews as string) !== 'fail') {
      void fillMeeting(m);
    }
  }
}

/** why an invitation can't be answered, or '' */
export const inviteRefusal = (v: Invite) => (v.cancelled ? 'event cancelled. nothing to rsvp.' : '');

/** read by a restart too, which waits for them (updates.tsx) */
export const telling = new Set<string | undefined>(); // the invitations whose answer is on its way

/** the conversation an answer is given in */
const convHere = () => (S.screen === 'thread' ? S.open : current());

/** your own answer (a key, a button, the palette) waits out the undo send time first, so Z takes it back, or another
 * answer in its place: the organizer can't be untold */
export async function rsvp(m: Mail1 | undefined, ans: Answer) {
  const v = m?.invite,
    wait = SET().undoSeconds * 1000,
    held = v && heldFor(v);
  if (held) {
    if (ans === held.ans) {
      return;
    }
    clearTimeout(held.answer);
    M.undo = M.undo.filter((x) => x !== held);
  }
  if (!v || !wait || v.pending || v.cancelled || telling.has(idOf(v))) {
    return answerInvite(m, ans);
  }
  const conv = convHere(), // not the one highlighted once the wait is out
    u: Undo = {
      answer: setTimeout(() => {
        M.undo = M.undo.filter((x) => x !== u);
        void answerInvite(m, ans, conv);
      }, wait),
      id: idOf(v),
      ans,
    };
  M.undo.push(u);
  toast([`${SAID[ans]} `, 'Z', ' undo'], wait);
}

export async function answerInvite(of: Mail1 | undefined, ans: Answer, conv = convHere()) {
  // the button's message, or (if the conversation was reloaded meanwhile) the newest invitation in it
  const m = of?.invite ? of : inviteHere();
  if (!m?.invite) {
    told('no invite here.');
  }
  const id = idOf(m.invite);
  if (telling.has(id)) {
    return; // a second press: one answer
  }
  telling.add(id);
  try {
    await tell(m, m.invite, ans, conv);
  } finally {
    telling.delete(id);
  }
}

async function tell(m: Mail1, v: Invite, ans: Answer, conv: Conv | null | undefined) {
  const refused = () => {
    const no = inviteRefusal(v);
    if (no) {
      told(no);
    }
  };
  refused();
  if (v.pending) {
    // an Outlook invite still being read: read it now
    try {
      const id = v.ews as string;
      const got = await B.meeting?.(id);
      if (got) {
        meetings.set(id, got);
        change(() => {
          m.invite = got;
        });
        v = got;
      }
    } catch (e) {
      told(`cannot read invite: ${errText(e)}`, 8000);
    }
    if (v.pending) {
      told('cannot read invite. connect calendar first.', 8000);
    }
    refused(); // only now known to be called off
  }
  const key = (v.uid || v.ews) as string;
  const before = LS.get<Record<string, Answer>>('rsvp', {})[key];
  const keep = (x: Answer | undefined) => {
    const map = LS.get<Record<string, Answer>>('rsvp', {});
    if (x) {
      map[key] = x;
    } else {
      delete map[key];
    }
    LS.set('rsvp', map);
  };
  keep(ans); // the buttons follow what's kept

  toast('telling…');
  try {
    const r = await B.rsvp(v, ans, S.account?.name || '');
    toast(SAID[ans] + (r && r.via === 'calendar' ? ' calendar updated.' : ' organizer told.'));
    // done meanwhile (E in the wait): not again
    if (SET().rsvpAndDone && conv && [S.open, ...S.threads, ...(M.cache.inbox ?? [])].some((t) => t?.id === conv.id)) {
      void act('done', [conv], true);
    }
    reloadCal();
  } catch (e) {
    keep(before);
    told(rsvpFail(e), 8000);
  }
}
