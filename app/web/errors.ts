// An error as a toast says it. Pure, no DOM: the tests load it under node.

/** its message, without what Electron puts before an error from the mail engine; the calendar's sign-in gone in words */
export const errText = (e: unknown) => {
  const s = String((e as Error)?.message || e).replace(
    /^Error invoking remote method '(?:mail|updates)': (Error: )?/,
    '',
  );
  if (!s.startsWith('CAL_SIGNIN_NEEDED')) {
    return s;
  }
  const after = s.slice('CAL_SIGNIN_NEEDED '.length); // the series written before it went: said too
  return `calendar sign-in gone. connect again.${after.startsWith('series ') ? ` ${after}` : ''}`;
};

/** a calendar write that failed, said after what failed (series fail, change fail); but one that wrote the series and
 * failed only on its skips or moves after (the desktop's series made. or series changed. …) is said as is: a fail
 * before it would read as a fail and then a success */
export const calFail = (what: string, e: unknown) => {
  const t = errText(e);
  return /(^|connect again\. )series (made|changed)\. /.test(t) ? t : `${what}: ${t}`;
};

/** a failed rsvp, said: one whose answer was lost on the way (RSVP_LOST) may have gone, so it isn't sent twice */
export const rsvpFail = (e: unknown) =>
  errText(e).startsWith('RSVP_LOST') ? 'line drop. rsvp maybe went. check calendar first.' : `rsvp fail: ${errText(e)}`;

/** the text as a sentence: a full stop at its end, added only when it ends in none (nor in ? or !) */
export const fullStop = (s: string) => {
  const t = s.trimEnd();
  return /[.!?]$/.test(t) ? t : `${t}.`;
};
