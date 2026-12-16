// Run: node tests/desktop/oauth.test.ts (no network: fetch answers as Google's token service does)
import assert from 'node:assert';
import { isAuthError } from '../../desktop/auth-errors.ts';
import { fakeModules } from './fake-modules.ts';

fakeModules({ electron: 'export const BrowserWindow = class {}; export const shell = {};' }); // no Electron here
const { freshToken } = await import('../../desktop/oauth.ts');

// Google's answer when the refresh token was revoked or ran out: dude must ask you to sign in again
globalThis.fetch = (async () =>
  new Response(JSON.stringify({ error: 'invalid_grant', error_description: 'Token has been expired or revoked.' }), {
    status: 400,
  })) as typeof fetch;
const e = await freshToken({ email: 'me@gmail.com', provider: 'google', access: 'a', refresh: 'r', expires: 0 }).then(
  () => assert.fail('a refused refresh token gave a token'),
  (x: Error) => x,
);
assert.ok(isAuthError(e), `not a sign-in error: ${e.message}`);
console.log('oauth ok');
