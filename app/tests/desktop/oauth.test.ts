// Run: node tests/desktop/oauth.test.ts (no network: fetch answers as Google's token service does)
import assert from 'node:assert';
import http from 'node:http';
import { isAuthError } from '../../desktop/auth-errors.ts';
import { fakeModules } from './fake-modules.ts';

// no Electron here: the sign-in window and the browser are stand-ins the test drives (globalThis.__e)
fakeModules({
  electron: `const e = (globalThis.__e = {});
export const BrowserWindow = class {
  constructor() {
    this.webContents = { session: { webRequest: { onBeforeRequest: (_f, cb) => (e.redirect = cb) } } };
  }
  on() {}
  loadURL(u) { e.url = u; }
  isDestroyed() { return false; }
  close() { e.closed = true; }
};
export const shell = { openExternal: (u) => { e.url = u; } };`,
});
const { freshToken, signIn } = await import('../../desktop/oauth.ts');
const E = (globalThis as unknown as { __e: { url?: string; redirect?: (d: { url: string }, cb: () => void) => void } })
  .__e;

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

// SEC-12: a sign-in takes its code only from the answer to its own request (its state); anything else that reaches the
// redirect, another process or a page, is turned away and the sign-in goes on waiting
const codes: string[] = [];
globalThis.fetch = (async (_u: string, o: { body: URLSearchParams }) => {
  codes.push(String(o.body.get('code')));
  return new Response(JSON.stringify({ access_token: 'a', refresh_token: 'r', expires_in: 3600 }));
}) as unknown as typeof fetch;
const tick = () => new Promise((r) => setTimeout(r, 20));
const stateOf = () => new URL(String(E.url)).searchParams.get('state');
// Google: the loopback server answers 404 to a request without the state
const g = signIn('google', 'me@gmail.com', undefined);
while (!E.url) {
  await tick();
}
const back = new URL(String(new URL(E.url).searchParams.get('redirect_uri')));
const hit = (q: string) =>
  new Promise<number | undefined>((r) =>
    http.get(`${back.origin}/?${q}`, { agent: false }, (res) => {
      res.resume();
      r(res.statusCode);
    }),
  );
assert.strictEqual(await hit('code=evil'), 404);
assert.strictEqual(await hit('error=access_denied&state=x'), 404);
assert.strictEqual(await hit(`code=good&state=${stateOf()}`), 200);
assert.strictEqual((await g).access, 'a');
// Microsoft: the window's redirect catcher lets a wrong one go by
E.url = undefined;
const m = signIn('microsoft', 'me@outlook.com', undefined);
while (!E.url) {
  await tick();
}
E.redirect?.({ url: 'https://localhost/?code=evil' }, () => {});
E.redirect?.({ url: 'https://localhost/?error=access_denied&state=x' }, () => {});
E.redirect?.({ url: `https://localhost/?code=good2&state=${stateOf()}` }, () => {});
assert.strictEqual((await m).access, 'a');
assert.deepStrictEqual(codes, ['good', 'good2']);

console.log('oauth ok');
