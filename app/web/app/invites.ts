// ---------- invitations ----------
// An invitation in an open mail: which one the buttons answer, what you said, and an Outlook one read from the calendar.

import type { Answer, Backend, Invite } from '../api.ts';
import { errText, rsvpFail } from '../errors.ts';
import { act } from './actions.ts';
import { calStatus, reloadCal, SAID } from './calendar.ts';
import { meAddr } from './compose.ts';
import { B, change, LS, type Mail1, S, ticks, toast, told } from './core.ts';
import { SET } from './settings.tsx';

const ANS: Record<string, Answer> = { ACCEPTED: 'yes', TENTATIVE: 'maybe', DECLINED: 'no' };

export function invIdx() {
  if (S.screen !== 'thread') {
    return -1;
  }
  for (let i = S.msgs.length - 1; i >= 0; i--) {
    const v = S.msgs[i]?.invite;
    if (v && !v.cancelled && !v.pending) {
      return i;
    }
  }
  return -1;
}

export const invOf = () => {
  const i = invIdx();
  return i < 0 ? null : (S.msgs[i]?.invite ?? null);
};

export function rsvpOf(v: Invite): Answer | '' {
  const said = LS.get<Record<string, Answer>>('rsvp', {})[(v.uid || v.ews) as string]; // as before: no id at all reads key "undefined"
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
      for (const x of S.msgs) {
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

// An Outlook invite on screen (in an open message) is read from the calendar: asked after each change (settle).
export function readInvites() {
  if (S.screen !== 'thread') {
    return;
  }
  const st = S.cal.status;
  S.msgs.forEach((m, i) => {
    if (m.draft || !S.expanded.has(i) || !m.invite?.pending) {
      return;
    }
    if (!(st && !st.connected) && meetings.get(m.invite.ews as string) !== 'fail') {
      void fillMeeting(m);
    }
  });
}

/** why an invitation can't be answered, or '' */
export const inviteRefusal = (v: Invite) => (v.cancelled ? 'event cancelled. nothing to rsvp.' : '');

export async function answerInvite(i: number, ans: Answer) {
  // the button's message, or (if the conversation was reloaded meanwhile) the newest invitation in it
  let m = S.msgs[i];
  if (!m?.invite) {
    i = invIdx();
    m = S.msgs[i];
  }
  let v = m?.invite;
  if (!v) {
    told('no invite here.');
  }
  const no = inviteRefusal(v);
  if (no) {
    told(no);
  }
  if (v.pending) {
    // an Outlook invite still being read: read it now
    try {
      const id = v.ews as string;
      const got = await (B.meeting as NonNullable<Backend['meeting']>)(id);
      if (got) {
        meetings.set(id, got);
        change(() => {
          m.invite = got;
        });
        v = m.invite;
      }
    } catch (e) {
      told(`invite no read: ${errText(e)}`, 8000);
    }
    if (!v || v.pending) {
      told('invite no read. connect calendar first.', 8000);
    }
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
    if (SET().rsvpAndDone && S.open) {
      void act('done', [S.open], true);
    }
    reloadCal();
  } catch (e) {
    keep(before);
    told(rsvpFail(e), 8000);
  }
}
