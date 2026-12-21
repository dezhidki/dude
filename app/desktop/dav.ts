// The notes server's WebDAV (copyparty, see docs/superpowers/specs/2026-12-20-notes-sync-design.md). PUT and DELETE
// exist only for dude's own temp names: a PUT over a note can leave half a file, and a DELETE on copyparty is for good.
import { NOTE_MAX } from './notes.ts';

export type DavCfg = { url: string; user: string; pass: string; signal?: AbortSignal }; // aborted: no more requests
export type DavFail =
  | 'AUTH'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'EXISTS'
  | 'SERVER'
  | 'OFFLINE'
  | 'CERT'
  | 'TOO_BIG'
  | 'BAD_ANSWER'
  | 'HTTPS_ONLY'
  | 'STOPPED';
export type Entry = { path: string; dir: boolean; mtime: number; size: number };

const TEMP = /^\.dude-[0-9a-f]{24}\.tmp$/;
/** how long a request may take: wait ms for the answer after the body sent at bytesPerMs (8: 64 kbit/s, so a 5 MB
 * note on a slow link has 11 minutes), then wait ms quiet at most between parts of the answer. A server gone quiet
 * ends it; a slow one that keeps sending never does */
export const timing = { wait: 30e3, bytesPerMs: 8 };
const LIST_CAP = 8 << 20;
const fail = (w: DavFail) => new Error(w);
/** a time cut to whole seconds, as a WebDAV listing gives it */
export const sec = (ms: number) => Math.floor(ms / 1000) * 1000;

// plain http only inside the house: localhost, 10., 192.168., 172.16-31., 100.64-127. (tailscale) and .local
export function plainOk(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol === 'https:') {
    return true;
  }
  if (u.protocol !== 'http:') {
    return false;
  }
  const h = u.hostname;
  if (h === 'localhost' || h === '[::1]' || h.endsWith('.local')) {
    return true;
  }
  const ip = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(h);
  const [a, b] = [Number(ip?.[1]), Number(ip?.[2])];
  return (
    a === 127 ||
    a === 10 ||
    (a === 192 && b === 168) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

export function failWord(e: unknown): DavFail {
  const cause = (e as { cause?: { code?: unknown; message?: unknown } } | null)?.cause;
  if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY|ERR_TLS/.test(String(cause?.code ?? ''))) {
    return 'CERT';
  }
  return /redirect/i.test(String(cause?.message ?? '')) ? 'SERVER' : 'OFFLINE';
}

function at(cfg: DavCfg, path: string): string {
  const parts = path === '' ? [] : path.split('/');
  // '%2e%2e' is a dot segment to URL too, so encoding alone would not keep the path inside the folder
  if (parts.some((s) => s === '' || s === '.' || s === '..')) {
    throw new Error('bad dav path');
  }
  return cfg.url + parts.map(encodeURIComponent).join('/');
}

// One request: status words thrown, each with the request's method, the body read up to `cap` (past it the stream is
// cancelled). `keep` are the non-2xx statuses the caller reads itself.
async function req(
  cfg: DavCfg,
  method: string,
  url: string,
  o: { headers?: Record<string, string>; body?: Buffer; cap?: number; keep?: number[] } = {},
) {
  const no = (w: DavFail) => Object.assign(fail(w), { method });
  if (!plainOk(cfg.url)) {
    throw no('HTTPS_ONLY');
  }
  if (cfg.signal?.aborted) {
    throw no('STOPPED'); // sync off or a new server: one in flight finishes, no other starts
  }
  const cap = o.cap ?? 1 << 20;
  const parts: Uint8Array[] = [];
  let n = 0;
  let r: Response;
  // a time limit, each replacing the last (AbortSignal.timeout: never held by the process, nor by a test's fake timers)
  const stop = new AbortController();
  let limit = 0;
  const allow = (ms: number) => {
    const mine = ++limit;
    AbortSignal.timeout(Math.ceil(ms)).addEventListener('abort', () => mine === limit && stop.abort(), { once: true });
  };
  try {
    allow(timing.wait + (o.body?.length ?? 0) / timing.bytesPerMs);
    r = await fetch(url, {
      method,
      headers: { ...o.headers, authorization: `Basic ${Buffer.from(`${cfg.user}:${cfg.pass}`).toString('base64')}` },
      body: o.body,
      redirect: 'error',
      signal: stop.signal,
    });
    allow(timing.wait);
    for await (const c of r.body ?? []) {
      allow(timing.wait);
      n += c.length;
      if (n > cap) {
        break;
      }
      parts.push(c);
    }
  } catch (e) {
    throw no(failWord(e));
  } finally {
    limit++; // done: no limit left to fire
  }
  if (n > cap) {
    throw no('TOO_BIG');
  }
  const data = Buffer.concat(parts);
  if (o.keep?.includes(r.status)) {
    return { status: r.status, headers: r.headers, data };
  }
  // copyparty sends a MOVE refused a right as 401 naming it (m; w at the target; d to overwrite). A wrong password's
  // MOVE says read-access. The method thrown is the one that right is for, so the status names it
  const right = r.status === 401 ? /you don't have (write|move|delete)-access/.exec(data.toString('utf8'))?.[1] : null;
  if (right) {
    throw Object.assign(fail('FORBIDDEN'), {
      method: ({ write: 'PUT', move: 'MOVE', delete: 'DELETE' } as Record<string, string>)[right],
    });
  }
  const word = ({ 401: 'AUTH', 403: 'FORBIDDEN', 404: 'NOT_FOUND' } as Record<number, DavFail>)[r.status];
  if (word) {
    throw no(word);
  }
  if (r.status >= 500) {
    throw no('SERVER');
  }
  if (r.status >= 300) {
    throw no('BAD_ANSWER');
  }
  return { status: r.status, headers: r.headers, data };
}

const unxml = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) =>
    e[0] === '#'
      ? String.fromCodePoint(Number(e[1] === 'x' || e[1] === 'X' ? `0${e.slice(1)}` : e.slice(1)))
      : ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[e.toLowerCase()],
  );
const tag = (s: string, name: string) => new RegExp(`<(?:[\\w-]+:)?${name}\\b[^>]*>([^<]*)<`).exec(s)?.[1];

// A listing href back to a path under the folder, or null when it points anywhere else.
function rel(cfg: DavCfg, href: string): string | null {
  const base = new URL(cfg.url);
  let p = href;
  try {
    if (/^[a-z]+:/i.test(p)) {
      const u = new URL(p);
      if (u.origin !== base.origin) {
        return null;
      }
      p = u.pathname;
    }
    p = decodeURIComponent(p);
  } catch {
    return null;
  }
  const root = decodeURIComponent(base.pathname);
  if (!p.startsWith(root)) {
    return null;
  }
  const rest = p.slice(root.length).replace(/\/$/, ''); // as the server has it: a GET needs its own bytes
  return rest === '' || !rest.split('/').some((s) => s === '' || s === '.' || s === '..') ? rest : null;
}

export async function list(cfg: DavCfg, dir: string, depth: 0 | 1): Promise<Entry[]> {
  const url = dir === '' ? cfg.url : `${at(cfg, dir)}/`;
  const { data } = await req(cfg, 'PROPFIND', url, {
    headers: { depth: String(depth), 'content-type': 'application/xml' },
    body: Buffer.from(
      '<?xml version="1.0" encoding="utf-8"?><D:propfind xmlns:D="DAV:"><D:prop><D:resourcetype/><D:getcontentlength/><D:getlastmodified/></D:prop></D:propfind>',
    ),
    cap: LIST_CAP,
  });
  const out: Entry[] = [];
  for (const [, body = ''] of data
    .toString('utf8')
    .matchAll(/<(?:[\w-]+:)?response\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?response>/g)) {
    const path = rel(cfg, unxml(tag(body, 'href') ?? ''));
    if (path === null) {
      continue;
    }
    const parent = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : path === '' ? null : '';
    const name = path.slice(path.lastIndexOf('/') + 1);
    if (depth === 0 ? path !== dir : parent !== dir || name.startsWith('.')) {
      continue;
    }
    const isDir = /<(?:[\w-]+:)?collection\b/.test(body);
    const mtime = Date.parse(tag(body, 'getlastmodified') ?? '');
    const sizeText = tag(body, 'getcontentlength')?.trim();
    const size = sizeText ? Number(sizeText) : Number.NaN; // Number('') is 0: an empty or blank length is no length
    // a note with no readable time or size would look changed or gone: refuse the whole listing instead
    if (!isDir && (Number.isNaN(mtime) || !Number.isInteger(size) || size < 0)) {
      throw fail('BAD_ANSWER');
    }
    out.push({
      path,
      dir: isDir,
      mtime: Number.isNaN(mtime) ? 0 : sec(mtime),
      size: isDir ? 0 : size,
    });
  }
  return out;
}

export async function get(cfg: DavCfg, path: string): Promise<{ data: Buffer; mtime: number }> {
  const r = await req(cfg, 'GET', at(cfg, path), { cap: NOTE_MAX });
  const mtime = Number(r.headers.get('x-lastmod3') || Date.parse(r.headers.get('last-modified') ?? ''));
  if (!Number.isFinite(mtime)) {
    throw fail('BAD_ANSWER');
  }
  return { data: r.data, mtime };
}

export async function putTemp(cfg: DavCfg, dir: string, name: string, data: Buffer, mtime: number): Promise<void> {
  if (!TEMP.test(name)) {
    throw new Error('not a temp name');
  }
  await req(cfg, 'PUT', at(cfg, dir === '' ? name : `${dir}/${name}`), {
    // whole ms: a stat's sub-ms fraction a server rounds up (…999.6 ms) would list as the next second
    headers: { 'x-oc-mtime': String(Math.floor(mtime) / 1000) },
    body: data,
  });
}

export async function move(cfg: DavCfg, from: string, to: string, overwrite: boolean): Promise<void> {
  const r = await req(cfg, 'MOVE', at(cfg, from), {
    headers: { destination: at(cfg, to), overwrite: overwrite ? 'T' : 'F' },
    keep: [400],
  });
  if (r.status === 400) {
    throw fail(r.data.toString('utf8').includes('target file exists') ? 'EXISTS' : 'BAD_ANSWER');
  }
}

export async function mkcol(cfg: DavCfg, dir: string): Promise<void> {
  const no = (w: DavFail) => Object.assign(fail(w), { method: 'MKCOL' });
  const r = await req(cfg, 'MKCOL', at(cfg, dir), { keep: [401, 405, 500] });
  if (r.status === 401) {
    // copyparty sends the same 401 page for a missing w as for a wrong password: a wrong one fails this listing too.
    // That is two requests, but copyparty counts at most one bad password per connection every 30 s
    await list(cfg, '', 0);
    throw no('FORBIDDEN');
  }
  // copyparty answers 405 for a folder already there and 500 for a file with that name: only a folder is success
  if (r.status === 405 || r.status === 500) {
    const there = await list(cfg, dir, 0).catch((e: Error) => (e.message === 'NOT_FOUND' ? [] : Promise.reject(e)));
    if (!there.some((e) => e.dir)) {
      throw no(there.length > 0 ? 'EXISTS' : 'SERVER');
    }
  }
}

/** who copyparty took the login for. '*' is anonymous, which a wrong password is: on a volume * may read, it lists */
export async function who(cfg: DavCfg): Promise<string> {
  const { data } = await req(cfg, 'GET', `${cfg.url}?ls`, { cap: LIST_CAP });
  let acct: unknown;
  try {
    acct = (JSON.parse(data.toString('utf8')) as { acct?: unknown }).acct;
  } catch {}
  if (typeof acct !== 'string') {
    throw fail('BAD_ANSWER');
  }
  return acct;
}

export async function dropTemp(cfg: DavCfg, path: string): Promise<void> {
  if (!TEMP.test(path.slice(path.lastIndexOf('/') + 1))) {
    throw new Error('not a temp name');
  }
  await req(cfg, 'DELETE', at(cfg, path));
}
