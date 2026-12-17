// Sign-in the way Thunderbird does it: Thunderbird's own public OAuth client registrations
// (from Thunderbird's OAuth2Providers), authorization code + PKCE, then XOAUTH2 for IMAP/SMTP.
import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { BrowserWindow, shell } from 'electron';

interface Conf {
  authUrl: string;
  tokenUrl: string;
  clientId: string;
  clientSecret?: string;
  redirect: string;
  scope: string;
  imap: { host: string; port: number; secure: boolean };
  smtp: { host: string; port: number; secure: boolean };
}

interface Token {
  access: string;
  refresh: string;
  expires: number;
}

/** a signed-in mailbox (or its calendar): who, which service, and the tokens */
export interface Login<P extends string = string> extends Token {
  email: string;
  provider: P;
}

/** an account as accounts.json keeps it; Microsoft's calendar has a sign-in of its own */
export interface Acct extends Login<'microsoft' | 'google'> {
  cal?: Login<'microsoft-calendar'> | null;
}

export const PROVIDERS: Record<string, Conf> = {
  microsoft: {
    authUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    tokenUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    clientId: '9e5f94bc-e8a4-4e73-b8be-63364c29d753',
    redirect: 'https://localhost',
    scope: 'https://outlook.office.com/IMAP.AccessAsUser.All https://outlook.office.com/SMTP.Send offline_access',
    imap: { host: 'outlook.office365.com', port: 993, secure: true },
    smtp: { host: 'smtp.office365.com', port: 587, secure: false },
  },
  google: {
    authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    clientId: '406964657835-aq8lmia8j95dhl1a2bvharmfk3t1hgqj.apps.googleusercontent.com',
    clientSecret: 'kSmqreRr0qwBWJgbf5Y-PjSU', // public: shipped inside Thunderbird (OAuth2Providers.sys.mjs)
    redirect: 'http://localhost', // loopback; a port is added at sign-in
    scope: 'https://mail.google.com/ https://www.googleapis.com/auth/calendar',
    imap: { host: 'imap.gmail.com', port: 993, secure: true },
    smtp: { host: 'smtp.gmail.com', port: 465, secure: true },
  },
};

// Calendar for Microsoft 365: the same Thunderbird client, asking only for Exchange Web Services.
PROVIDERS['microsoft-calendar'] = {
  ...PROVIDERS.microsoft,
  scope: 'https://outlook.office.com/EWS.AccessAsUser.All offline_access',
};

async function tokenRequest(p: Conf, params: Record<string, string>): Promise<Token> {
  const body = new URLSearchParams({
    client_id: p.clientId,
    ...(p.clientSecret ? { client_secret: p.clientSecret } : {}),
    ...params,
  });
  const r = await fetch(p.tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const j = (await r.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };
  if (!r.ok || !j.access_token) {
    // the OAuth error code goes with it: invalid_grant is what says "sign in again", whatever the sentence
    throw Object.assign(new Error(j.error_description || j.error || `token request failed (${r.status})`), {
      code: j.error,
    });
  }
  return {
    access: j.access_token,
    refresh: j.refresh_token || params.refresh_token,
    expires: Date.now() + (j.expires_in || 3600) * 1000,
  };
}

// The answer to this sign-in carries its state back: anything else at the redirect (another process, a page) is not
// taken, and the sign-in goes on waiting. PKCE already stops a code that isn't ours being used.
const ours = (u: URL, state: string) => u.searchParams.get('state') === state;

// Microsoft: its client only allows https://localhost, so sign in inside an app window and catch that redirect. One
// window at a time: the session has one redirect catcher, and a second window's would turn the first's answer away
let signing: BrowserWindow | null = null;
function codeViaWindow(
  url: string,
  state: string,
  parent: BrowserWindow | undefined,
): Promise<string | null | undefined> {
  if (signing) {
    signing.focus();
    return Promise.reject(new Error('sign-in window open already. finish or close it.'));
  }
  return new Promise((resolve, reject) => {
    const w = new BrowserWindow({
      width: 520,
      height: 720,
      parent,
      modal: false,
      title: 'Sign in',
      autoHideMenuBar: true,
      webPreferences: { partition: 'persist:signin' },
    });
    let done = false;
    const finish = (err: Error | null, code?: string | null) => {
      if (done) {
        return;
      }
      done = true;
      signing = null;
      if (!w.isDestroyed()) {
        w.close();
      }
      err ? reject(err) : resolve(code);
    };
    // Microsoft's pages get nothing they ask for (mic, camera, place, clipboard…) and open no window of dude's: a link
    // meant for a new window opens in the browser, if it's a web page
    w.webContents.session.setPermissionRequestHandler((_w, _p, answer) => answer(false));
    w.webContents.session.setPermissionCheckHandler(() => false);
    w.webContents.setWindowOpenHandler((d) => {
      if (/^https:/.test(d.url)) {
        shell.openExternal(d.url).catch(() => {});
      }
      return { action: 'deny' };
    });
    w.webContents.session.webRequest.onBeforeRequest(
      { urls: ['https://localhost/*', 'http://localhost/*'] },
      (d, cb) => {
        cb({ cancel: true });
        const u = new URL(d.url);
        if (!ours(u, state)) {
          return;
        }
        const err = u.searchParams.get('error_description') || u.searchParams.get('error');
        finish(err ? new Error(err) : null, u.searchParams.get('code'));
      },
    );
    w.on('closed', () => finish(new Error('the sign-in window was closed')));
    signing = w;
    w.loadURL(url);
  });
}

// Google blocks sign-in inside embedded browsers, so use the system browser and a loopback listener.
function codeViaBrowser(
  buildUrl: (redirect: string) => string,
  state: string,
): Promise<{ code: string | null; redirect: string }> {
  return new Promise((resolve, reject) => {
    let redirect: string;
    const srv = http.createServer((req, res) => {
      const u = new URL(req.url as string, 'http://localhost');
      if (!ours(u, state) || (!u.searchParams.has('code') && !u.searchParams.has('error'))) {
        res.writeHead(404);
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<body style="font:16px sans-serif;padding:40px">signed in. close tab. back to dude.</body>');
      srv.close();
      clearTimeout(timer);
      const err = u.searchParams.get('error');
      err ? reject(new Error(err)) : resolve({ code: u.searchParams.get('code'), redirect });
    });
    const timer = setTimeout(() => {
      srv.close();
      reject(new Error('sign-in timed out'));
    }, 5 * 60e3);
    srv.listen(0, '127.0.0.1', () => {
      redirect = `http://localhost:${(srv.address() as AddressInfo).port}`;
      shell.openExternal(buildUrl(redirect));
    });
  });
}

export async function signIn<P extends string>(
  provider: P,
  email: string,
  parent: BrowserWindow | undefined,
): Promise<Login<P>> {
  const p = PROVIDERS[provider];
  if (!p) {
    throw new Error(`unknown provider ${provider}`);
  }
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const state = crypto.randomBytes(12).toString('base64url');
  const build = (redirectUri: string) => {
    const u = new URL(p.authUrl);
    const q = {
      client_id: p.clientId,
      response_type: 'code',
      redirect_uri: redirectUri,
      scope: p.scope,
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      login_hint: email,
    };
    if (provider === 'google') {
      Object.assign(q, { access_type: 'offline', prompt: 'consent' });
    }
    u.search = new URLSearchParams(q).toString();
    return u.toString();
  };
  let code: string | null | undefined,
    redirect = p.redirect;
  if (provider === 'google') {
    ({ code, redirect } = await codeViaBrowser(build, state));
  } else {
    code = await codeViaWindow(build(redirect), state, parent);
  }
  if (!code) {
    throw new Error('no authorization code came back');
  }
  const tok = await tokenRequest(p, {
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirect,
    code_verifier: verifier,
  });
  return { email, provider, ...tok };
}

export async function freshToken(acct: Login): Promise<string> {
  if (acct.expires - Date.now() > 60e3) {
    return acct.access;
  }
  const t = await tokenRequest(PROVIDERS[acct.provider], {
    grant_type: 'refresh_token',
    refresh_token: acct.refresh,
    scope: PROVIDERS[acct.provider].scope,
  });
  Object.assign(acct, t);
  return acct.access;
}
