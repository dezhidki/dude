// An in-process copyparty v1.20.29 WebDAV volume at /notes/, as the notes sync spec's table describes it: no ETag,
// If-Match ignored, a PUT over a file without the right headers saved as a stray copy, a cut PUT leaving half a file,
// DELETE for good, a refused MOVE or MKCOL sent as 401. Checked against a real one (MKCOL over a file is its 500
// traceback page). A wrong password is the anonymous user *, with the rights in anon (none: every request a 401).
// Tests set the knobs (rights, anon, acct, cutAfter, cutPut, before, extraHrefs) between calls.
import { randomBytes } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

type File = { data: Buffer; mtime: number };
export interface FakeDav {
  url: string;
  files: Map<string, File>;
  log: { method: string; path: string; headers: Record<string, string | string[] | undefined> }[];
  rights: string;
  anon: string; // the rights * has, which a wrong password gets
  acct: string; // who the right password is: a share link's is s_ and 12 more
  pass: string;
  cutAfter: number | null;
  cutPut: number | null;
  before?: (method: string, path: string) => number | undefined; // a status: answered with it, nothing done
  authFails: number;
  dots: boolean; // the . right: dot-named entries listed too
  // raw hrefs added to every listing, as a hostile or odd server would send them
  extraHrefs: string[];
  close(): Promise<void>;
}

const ROOT = '/notes/';

export async function fakeDav(
  o: { rights?: string; pass?: string; prefix?: string; port?: number } = {},
): Promise<FakeDav> {
  const p = o.prefix ?? 'D:';
  const dirs = new Set<string>(); // folders made by MKCOL; the rest are implied by the files in them
  const isDir = (d: string) => d === '' || dirs.has(d) || [...f.files.keys()].some((k) => k.startsWith(`${d}/`));
  const href = (d: string, dir: boolean) =>
    ROOT + d.split('/').filter(Boolean).map(encodeURIComponent).join('/') + (dir && d ? '/' : '');
  const entry = (h: string, dir: boolean, mtime: number, size: number) =>
    `<${p}response><${p}href>${h}</${p}href><${p}propstat><${p}prop>` +
    (dir
      ? `<${p}resourcetype><${p}collection/></${p}resourcetype>`
      : `<${p}resourcetype/><${p}getcontentlength>${size}</${p}getcontentlength>`) +
    `<${p}getlastmodified>${new Date(mtime).toUTCString()}</${p}getlastmodified></${p}prop>` +
    `<${p}status>HTTP/1.1 200 OK</${p}status></${p}propstat>` +
    `<${p}propstat><${p}prop><${p}getetag/></${p}prop><${p}status>HTTP/1.1 404 Not Found</${p}status></${p}propstat>` +
    `</${p}response>`;
  const pathOf = (url: string) => {
    const raw = new URL(url, 'http://x').pathname;
    if (!`${raw}/`.startsWith(ROOT)) {
      return null;
    }
    const rel = decodeURIComponent(raw.slice(ROOT.length)).replace(/\/$/, '');
    return rel.split('/').some((s) => s === '.' || s === '..') ? null : rel;
  };
  const under = (d: string) => (k: string) => k === d || k.startsWith(`${d}/`);

  const srv = http.createServer(async (q, r) => {
    const method = q.method ?? '';
    const path = pathOf(q.url ?? '');
    f.log.push({ method, path: path ?? q.url ?? '', headers: q.headers });
    const parts: Buffer[] = [];
    for await (const c of q) {
      parts.push(c as Buffer);
    }
    const body = Buffer.concat(parts);
    const status = f.before?.(method, path ?? '');
    if (f.cutAfter !== null && --f.cutAfter <= 0) {
      f.cutAfter = null;
      q.socket.destroy();
      return;
    }
    const end = (code: number, text = '', headers: Record<string, string> = {}) => {
      r.writeHead(code, headers).end(text);
    };
    if (status) {
      return end(status);
    }
    // copyparty's 401 page: a wrong password, and a MKCOL without w, get this same page
    const deny = (text = '<pre>authenticate') => end(401, text, { 'www-authenticate': 'Basic realm="a"' });
    const auth = Buffer.from((q.headers.authorization ?? '').replace(/^Basic /, ''), 'base64').toString();
    const anon = auth.slice(auth.indexOf(':') + 1) !== f.pass || !auth.includes(':');
    if (anon) {
      f.authFails++;
    }
    const rights = anon ? f.anon : f.rights;
    const can = (right: string) => rights.includes(right);
    if (anon && !can('r')) {
      return deny();
    }
    if (path === null) {
      return end(404);
    }
    const file = f.files.get(path);
    // copyparty's MOVE refusals, its 403 sent as 401
    const lacks = (right: string, at: string) =>
      deny(`<pre>you don't have ${right}-access in '${ROOT}${at}' or below '${ROOT.slice(0, -1)}'`);

    if (method === 'PROPFIND') {
      const depth = q.headers.depth ?? 'infinity';
      if (depth === 'infinity') {
        return end(403, 'depth:infinity not allowed');
      }
      if (!file && !isDir(path)) {
        return end(404);
      }
      let out = file
        ? entry(href(path, false), false, file.mtime, file.data.length)
        : entry(href(path, true), true, 0, 0);
      if (!file && depth === '1') {
        const kids = new Map<string, boolean>(); // name -> is a folder
        for (const k of [...f.files.keys(), ...dirs]) {
          const rest = path ? (k.startsWith(`${path}/`) ? k.slice(path.length + 1) : null) : k;
          if (rest) {
            const name = rest.split('/')[0] as string;
            kids.set(name, kids.get(name) || rest.includes('/') || dirs.has(path ? `${path}/${name}` : name));
          }
        }
        for (const [name, dir] of kids) {
          const k = path ? `${path}/${name}` : name;
          const kf = f.files.get(k);
          if (f.dots || !name.startsWith('.')) {
            out += entry(href(k, dir), dir, kf?.mtime ?? 0, kf?.data.length ?? 0);
          }
        }
        out += f.extraHrefs.map((h) => entry(h, false, Date.now(), 1)).join('');
      }
      const ns = p ? ` xmlns:${p.slice(0, -1)}="DAV:"` : ' xmlns="DAV:"';
      return end(207, `<?xml version="1.0" encoding="UTF-8"?><${p}multistatus${ns}>${out}</${p}multistatus>`, {
        'content-type': 'text/xml; charset=UTF-8',
      });
    }
    if (method === 'GET' && new URL(q.url ?? '', 'http://x').searchParams.has('ls')) {
      const perms = { r: 'read', w: 'write', m: 'move', d: 'delete' } as Record<string, string>;
      const json = { dirs: [], files: [], acct: anon ? '*' : f.acct, perms: [...rights].map((x) => perms[x]) };
      return end(200, JSON.stringify(json), { 'content-type': 'application/json' });
    }
    if (method === 'GET') {
      if (!file) {
        return end(404);
      }
      r.writeHead(200, {
        'last-modified': new Date(file.mtime).toUTCString(),
        'x-lastmod3': String(file.mtime),
        'content-length': String(file.data.length),
      });
      return r.end(file.data);
    }
    if (method === 'PUT') {
      if (!can('w')) {
        return end(403);
      }
      const set = q.headers['x-oc-mtime'];
      const mtime = set ? Math.floor(Number(set) * 1000) : Date.now(); // copyparty truncates the fraction
      const over = can('d') && (set || q.headers.replace); // the only PUT over a file that unlinks it first
      if (file && over && f.cutPut !== null) {
        // copyparty unlinks before it writes: a dropped upload leaves only what arrived
        const n = f.cutPut;
        f.cutPut = null;
        f.files.delete(path);
        f.files.set(path, { data: body.subarray(0, n), mtime: Date.now() });
        q.socket.destroy();
        return;
      }
      let to = path;
      if (file && !over) {
        const t = Date.now();
        const dot = path.lastIndexOf('.');
        const ext = dot > path.lastIndexOf('/') ? path.slice(dot) : '';
        to = `${path}-${Math.floor(t / 1000)}.${String((t % 1000) * 1000).padStart(6, '0')}-${randomBytes(6).toString('base64url')}${ext}`;
      }
      f.files.set(to, { data: body, mtime });
      // where the bytes landed, the stray name included
      const location = `http://${q.headers.host}${href(to, false)}`;
      return end(201, '', set ? { location, 'x-oc-mtime': 'accepted' } : { location });
    }
    if (method === 'MOVE') {
      if (!can('m')) {
        return lacks('move', path);
      }
      const to = pathOf(String(q.headers.destination ?? ''));
      if (to === null || to === '') {
        return end(400, 'bad destination');
      }
      if (!can('w')) {
        return lacks('write', to);
      }
      if (!file && !isDir(path)) {
        return end(404);
      }
      if (f.files.has(to) && q.headers.overwrite !== 'F' && !can('d')) {
        return lacks('delete', to);
      }
      // only a file refuses: a folder onto a folder merges
      if (file && (f.files.has(to) || isDir(to)) && q.headers.overwrite === 'F') {
        return end(400, 'target file exists');
      }
      for (const [k, v] of [...f.files]) {
        if (under(path)(k)) {
          f.files.delete(k);
          f.files.set(to + k.slice(path.length), v);
        }
      }
      for (const k of [...dirs]) {
        if (under(path)(k)) {
          dirs.delete(k);
          dirs.add(to + k.slice(path.length));
        }
      }
      return end(201);
    }
    if (method === 'DELETE') {
      if (!can('d')) {
        return anon ? deny() : end(403);
      }
      if (!file && !isDir(path)) {
        return end(404);
      }
      for (const k of [...f.files.keys()].filter(under(path))) {
        f.files.delete(k);
      }
      for (const k of [...dirs].filter(under(path))) {
        dirs.delete(k);
      }
      return end(200, 'deleted 1 files (and 0/0 folders)');
    }
    if (method === 'MKCOL') {
      if (!can('w')) {
        return deny();
      }
      if (file) {
        return end(500, '<pre>FileExistsError'); // a file of that name: a traceback page
      }
      if (isDir(path)) {
        return end(405);
      }
      dirs.add(path);
      return end(201);
    }
    end(405);
  });
  await new Promise<void>((ok) => srv.listen(o.port ?? 0, '127.0.0.1', ok));
  const f: FakeDav = {
    url: `http://127.0.0.1:${(srv.address() as AddressInfo).port}${ROOT}`,
    files: new Map(),
    log: [],
    rights: o.rights ?? 'rwmd',
    anon: '',
    acct: 'tester',
    pass: o.pass ?? 'pw',
    cutAfter: null,
    cutPut: null,
    authFails: 0,
    dots: false,
    extraHrefs: [],
    close: () =>
      new Promise<void>((ok) => {
        srv.closeAllConnections();
        srv.close(() => ok());
      }),
  };
  return f;
}
