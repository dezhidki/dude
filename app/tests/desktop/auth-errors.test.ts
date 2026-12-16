// Run: node tests/desktop/auth-errors.test.ts
import assert from 'node:assert';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { calendarSaidNo, isAuthError, isConnError, tryAgain } from '../../desktop/auth-errors.ts';

const err = (message: string, extra = {}) => Object.assign(new Error(message), extra);
assert.ok(isAuthError(err('AADSTS700082: The refresh token has expired due to inactivity.')));
assert.ok(isAuthError(err('invalid_grant')));
assert.ok(isAuthError(err('Command failed', { authenticationFailed: true })));
assert.ok(isAuthError(err('Invalid login: 535 5.7.3 Authentication unsuccessful', { code: 'EAUTH' })));
assert.ok(isAuthError(err('AADSTS50076: interaction_required, multi-factor authentication needed')));
assert.ok(!isAuthError(err('fetch failed')));
assert.ok(!isAuthError(err('getaddrinfo ENOTFOUND login.microsoftonline.com')));
assert.ok(isConnError(err('Connection not available', { code: 'NoConnection' })));
assert.ok(isConnError(err('read ECONNRESET')));
assert.ok(!isConnError(err('invalid_grant')));
assert.ok(!isAuthError(err('Mailbox does not exist')) && !isConnError(err('Mailbox does not exist')));
// a failed call is tried once more only as the account it ran as: one signed in meanwhile never runs it
assert.strictEqual(tryAgain(err('read ECONNRESET'), true, true), 'conn');
assert.strictEqual(tryAgain(err('read ECONNRESET'), true, false), null);
assert.strictEqual(tryAgain(err('read ECONNRESET'), false, true), null); // it may send: never twice
assert.strictEqual(tryAgain(err('invalid_grant'), false, true), 'auth');
assert.strictEqual(tryAgain(err('invalid_grant'), true, false), null);
assert.strictEqual(tryAgain(err('Mailbox does not exist'), true, true), null);
// B16: an rsvp goes by mail only when the calendar said no. A calendar call whose answer was lost on a dropped line may
// have been done: then the organiser must not hear twice
{
  const srv = http.createServer((_q, s) => {
    s.writeHead(200, { 'content-length': '100' });
    s.write('{"ok"');
    setImmediate(() => s.destroy()); // the answer cut off after its head
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  const cut = await fetch(url)
    .then((r) => r.text())
    .catch((e) => e);
  await new Promise((r) => srv.close(r));
  const none = await fetch(url).catch((e) => e); // no line at all
  for (const e of [cut, none, err('read ECONNRESET')]) {
    assert.ok(e instanceof Error && !calendarSaidNo(e), String(e));
  }
  assert.ok(calendarSaidNo(err('calendar sign-in refused', { authenticationFailed: true })));
  assert.ok(calendarSaidNo(err('calendar: Shared properties can only be changed by the organizer of the event.')));
  assert.ok(calendarSaidNo(err('calendar: HTTP 400')));
  // AK8: a 5xx with no text of the calendar's (a gateway's timeout) may come after the calendar did it
  for (const m of ['calendar: HTTP 500', 'calendar: HTTP 504', 'calendar: 502']) {
    assert.ok(!calendarSaidNo(err(m)), m);
  }
  assert.ok(calendarSaidNo(err('CAL_NOT_CONNECTED')));
  assert.ok(calendarSaidNo(err('CAL_SIGNIN_NEEDED calendar sign-in refused (401)')));
  assert.ok(!calendarSaidNo(err('event cancelled. nothing to rsvp.'))); // B11: not answered by mail either
}
console.log('auth-errors ok');
