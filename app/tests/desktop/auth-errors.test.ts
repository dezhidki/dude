// Run: node tests/desktop/auth-errors.test.ts
import assert from 'node:assert';
import { isAuthError, isConnError, tryAgain } from '../../desktop/auth-errors.ts';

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
console.log('auth-errors ok');
