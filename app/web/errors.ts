// An error as a toast says it. Pure, no DOM: the tests load it under node.

/** its message, without what Electron puts before an error from the mail engine; the calendar's sign-in gone in words */
export const errText = (e: unknown) => {
  const s = String((e as Error)?.message || e).replace(/^Error invoking remote method 'mail': (Error: )?/, '');
  return s.startsWith('CAL_SIGNIN_NEEDED') ? 'calendar sign-in gone. connect again.' : s;
};

/** a failed rsvp, said: one whose answer was lost on the way (RSVP_LOST) may have gone, so it isn't sent twice */
export const rsvpFail = (e: unknown) =>
  errText(e).startsWith('RSVP_LOST') ? 'line drop. rsvp maybe went. check calendar first.' : `rsvp fail: ${errText(e)}`;

/** the text as a sentence: a full stop at its end, added only when it ends in none (nor in ? or !) */
export const fullStop = (s: string) => {
  const t = s.trimEnd();
  return /[.!?]$/.test(t) ? t : `${t}.`;
};
