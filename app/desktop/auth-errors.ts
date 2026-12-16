// Telling "you must sign in again" apart from "the connection dropped" (tested by auth-errors.test.ts).
const AUTH =
  /invalid_grant|interaction_required|login_required|consent_required|invalid_token|unauthorized_client|AADSTS\d+|AUTHENTICATE failed|Authentication unsuccessful|authentication failed|5\.7\.\d+|\b535\b|token (has )?expired|AccessTokenExpired|session (is )?(invalid|expired)/i;

const CONN =
  /ECONNRESET|ECONNREFUSED|ETIMEDOUT|EPIPE|ENOTFOUND|EAI_AGAIN|socket|Connection (not available|closed)|NoConnection|closed unexpectedly|fetch failed|network/i;

// whatever was thrown: an Error, or imapflow's / nodemailer's error objects
type ErrLike =
  | {
      message?: string;
      code?: string;
      responseText?: string;
      response?: string;
      serverResponseCode?: string;
      reason?: string;
      authenticationFailed?: boolean;
    }
  | null
  | undefined;

export const text = (e: ErrLike) =>
  [e?.message, e?.code, e?.responseText, e?.response, e?.serverResponseCode, e?.reason].filter(Boolean).join(' ');

export function isAuthError(err: unknown): boolean {
  const e = err as ErrLike;
  if (!e) {
    return false;
  }
  if (e.authenticationFailed || e.code === 'EAUTH') {
    return true;
  }
  const t = text(e);
  return AUTH.test(t) && !/fetch failed|ENOTFOUND|EAI_AGAIN/i.test(t); // offline isn't a sign-in problem
}

export function isConnError(e: unknown): boolean {
  return !!e && !isAuthError(e) && CONN.test(text(e as ErrLike));
}

/** a calendar call the calendar answered with no: a refused sign-in, an error it sent back (calendar: …), or none
 * connected (CAL_…). Not a call whose answer was lost (a dropped line, an answer cut off, a 5xx with no text of the
 * calendar's: a gateway's): the calendar may have done it */
export function calendarSaidNo(e: unknown): boolean {
  const m = (e as ErrLike)?.message ?? '';
  return isAuthError(e) || (/^(calendar: |CAL_)/.test(m) && !/^calendar: (HTTP )?5\d\d$/.test(m));
}

/** whether a failed mail call is tried once more: after a refused token ('auth', renewed first) or a dropped line
 * ('conn'; not for a call that may send, so nothing goes twice). Only as the account it ran as (same): one signed in
 * meanwhile never runs it */
export function tryAgain(e: unknown, mayResend: boolean, same: boolean): 'auth' | 'conn' | null {
  if (!same) {
    return null;
  }
  if (isAuthError(e)) {
    return 'auth';
  }
  return mayResend && isConnError(e) ? 'conn' : null;
}
