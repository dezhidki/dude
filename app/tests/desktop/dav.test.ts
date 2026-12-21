// Run: node tests/desktop/dav.test.ts
// The WebDAV client against the fake copyparty (no real server), and the fake's copyparty traps pinned so the sync
// tests can trust it.
import assert from 'node:assert';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { dropTemp, failWord, get, list, mkcol, move, plainOk, putTemp, timing, who } from '../../desktop/dav.ts';
import { fakeDav } from './fake-dav.ts';

const T = 1797748152123;
const file = (s: string | Buffer, mtime = T) => ({ data: Buffer.from(s), mtime });
const rejects = (p: Promise<unknown>, word: string) => assert.rejects(p, { message: word });
const TEMP = `.dude-${'0123456789abcdef01234567'}.tmp`;

// a listing: dot-names and the folder itself left out, folders marked, times whole seconds, in any XML prefix
for (const prefix of ['D:', 'd:', '']) {
  const fake = await fakeDav({ prefix });
  const cfg = { url: fake.url, user: 'me', pass: 'pw' };
  fake.files.set('a.md', file('aaa'));
  fake.files.set('work/b c.md', file('hello'));
  fake.files.set('.trash/x.md', file('x'));
  fake.files.set(TEMP, file('t'));
  assert.deepStrictEqual(
    (await list(cfg, '', 1)).sort((x, y) => x.path.localeCompare(y.path)).map((e) => [e.path, e.dir]),
    [
      ['a.md', false],
      ['work', true],
    ],
  );
  assert.deepStrictEqual(await list(cfg, 'work', 1), [
    { path: 'work/b c.md', dir: false, mtime: 1797748152000, size: 5 },
  ]);
  assert.deepStrictEqual(
    (await list(cfg, 'work/b c.md', 0)).map((e) => e.path),
    ['work/b c.md'],
  );
  await fake.close();
}

const fake = await fakeDav();
const cfg = { url: fake.url, user: 'me', pass: 'pw' };

// hrefs that leave the folder are dropped; an NFD name comes back as the server sent it (the pass keys by NFC)
{
  fake.files.set('a.md', file('a'));
  const port = new URL(fake.url).port;
  fake.extraHrefs = [
    '/notes/../x.md',
    '/notes/%2e%2e/x.md',
    '/notes/./x.md',
    '/notes//x.md',
    '../x.md',
    '/other/x.md',
    'http://elsewhere/notes/x.md',
    `http://127.0.0.1:${port}/notes/abs.md`,
    `/notes/${encodeURIComponent('e\u0301.md')}`,
    '/notes/deep/x.md',
    '/notes/.hidden.md',
  ];
  const got = (await list(cfg, '', 1)).map((e) => e.path).sort();
  assert.deepStrictEqual(got, ['a.md', 'abs.md', 'e\u0301.md']);
  fake.extraHrefs = [`<${'x'.repeat(9e6)}`];
  await rejects(list(cfg, '', 1), 'TOO_BIG');
  fake.extraHrefs = [];
}

// get: the bytes and X-Lastmod3's ms; past 5 MB refused
fake.files.set('a.md', file('hello', T));
assert.deepStrictEqual(await get(cfg, 'a.md'), { data: Buffer.from('hello'), mtime: T });
fake.files.set('big.md', file(Buffer.alloc(6 << 20, 'a')));
await rejects(get(cfg, 'big.md'), 'TOO_BIG');
await rejects(get(cfg, 'gone.md'), 'NOT_FOUND');

// putTemp keeps the time to the ms; a note's own name never goes out, nor a DELETE of one
fake.log.length = 0;
await assert.rejects(putTemp(cfg, 'work', 'Plan.md', Buffer.from('x'), T));
await assert.rejects(dropTemp(cfg, 'Plan.md'));
await assert.rejects(dropTemp(cfg, `${TEMP}/Plan.md`));
await assert.rejects(get(cfg, '../x.md'));
assert.deepStrictEqual(fake.log, []);
await putTemp(cfg, 'work', TEMP, Buffer.from('new'), T);
assert.deepStrictEqual(fake.files.get(`work/${TEMP}`), file('new', T));
assert.deepStrictEqual(
  (await list(cfg, `work/${TEMP}`, 0)).map((e) => e.path),
  [`work/${TEMP}`],
);
await dropTemp(cfg, `work/${TEMP}`);
assert.strictEqual(fake.files.has(`work/${TEMP}`), false);

// move without overwrite onto a note: EXISTS, both untouched; with overwrite it lands, time kept
fake.files.set('x.md', file('xx', T));
fake.files.set('y.md', file('yy', T - 5000));
await rejects(move(cfg, 'x.md', 'y.md', false), 'EXISTS');
assert.deepStrictEqual([fake.files.get('x.md'), fake.files.get('y.md')], [file('xx', T), file('yy', T - 5000)]);
await move(cfg, 'x.md', '.trash/sub/y.md', false);
assert.deepStrictEqual(fake.files.get('.trash/sub/y.md'), file('xx', T));
// copyparty refuses a MOVE without m with a 401: FORBIDDEN, not AUTH; a wrong password is still AUTH
fake.rights = 'rwd';
await assert.rejects(move(cfg, 'y.md', 'z.md', true), { message: 'FORBIDDEN', method: 'MOVE' });
await rejects(move({ ...cfg, pass: 'nope' }, 'y.md', 'z.md', true), 'AUTH');
// nor w at the target, nor d to overwrite: FORBIDDEN, with the method that right is for, so the status names it
fake.rights = 'rmd';
await assert.rejects(move(cfg, 'y.md', 'z.md', true), { message: 'FORBIDDEN', method: 'PUT' });
fake.rights = 'rwm';
fake.files.set('z.md', file('zz'));
await assert.rejects(move(cfg, 'y.md', 'z.md', true), { message: 'FORBIDDEN', method: 'DELETE' });
await move(cfg, 'y.md', 'z2.md', true); // nothing there to overwrite: no d needed
fake.rights = 'rwmd';
fake.authFails = 0;

// who: the account copyparty took the login for; a wrong password is anonymous (*) where * may read, else AUTH
assert.strictEqual(await who(cfg), 'tester');
await rejects(who({ ...cfg, pass: 'nope' }), 'AUTH');
fake.anon = 'r';
assert.strictEqual(await who({ ...cfg, pass: 'nope' }), '*');
// and its MOVE then names move-access, as a missing right would: only who tells them apart
await assert.rejects(move({ ...cfg, pass: 'nope' }, 'z.md', 'z3.md', true), { message: 'FORBIDDEN', method: 'MOVE' });
fake.anon = '';
fake.authFails = 0;

// a wrong password: AUTH after exactly one request (copyparty bans after 9)
{
  const before = fake.log.length;
  await rejects(list({ ...cfg, pass: 'nope' }, '', 1), 'AUTH');
  assert.strictEqual(fake.authFails, 1);
  assert.strictEqual(fake.log.length, before + 1);
}

// a redirect is not followed: the password never reaches the second server
{
  const second = await fakeDav();
  const hop = http.createServer((_q, r) => r.writeHead(302, { location: second.url }).end());
  await new Promise<void>((ok) => hop.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${(hop.address() as AddressInfo).port}/notes/`;
  await rejects(list({ ...cfg, url }, '', 1), 'SERVER');
  assert.deepStrictEqual(second.log, []);
  hop.close();
  await second.close();
}

// plain http to a public host: HTTPS_ONLY before any request
{
  const before = fake.log.length;
  await rejects(list({ ...cfg, url: 'http://a.example/notes/' }, '', 1), 'HTTPS_ONLY');
  assert.strictEqual(fake.log.length, before);
}

// a malformed absolute href is dropped, not a TypeError
fake.extraHrefs = ['http://[', 'http://[/notes/x.md'];
assert.ok((await list(cfg, '', 1)).every((e) => !e.path.includes('[')));
fake.extraHrefs = [];

// an empty or blank getcontentlength is BAD_ANSWER, not size 0
for (const len of ['', ' \n ']) {
  const raw = http.createServer((_q, r) =>
    r
      .writeHead(207)
      .end(
        `<D:multistatus xmlns:D="DAV:"><D:response><D:href>/notes/e.md</D:href><D:propstat><D:prop><D:resourcetype/><D:getcontentlength>${len}</D:getcontentlength><D:getlastmodified>Sun, 20 Dec 2026 10:00:00 GMT</D:getlastmodified></D:prop></D:propstat></D:response></D:multistatus>`,
      ),
  );
  await new Promise<void>((ok) => raw.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${(raw.address() as AddressInfo).port}/notes/`;
  await rejects(list({ ...cfg, url }, '', 1), 'BAD_ANSWER');
  raw.close();
}

// mkcol: 405 on a folder is fine; 500 on a file with that name is EXISTS; a 500 with nothing there is SERVER
fake.files.set('f.md', file('f'));
await mkcol(cfg, 'newdir');
await mkcol(cfg, 'newdir');
await rejects(mkcol(cfg, 'f.md'), 'EXISTS');
fake.before = (m) => (m === 'MKCOL' ? 500 : undefined);
await rejects(mkcol(cfg, 'nothere'), 'SERVER');
fake.before = undefined;
// without w copyparty sends the wrong-password page: FORBIDDEN when the password reads the folder, else AUTH
fake.rights = 'r';
await assert.rejects(mkcol(cfg, 'nodir'), { message: 'FORBIDDEN', method: 'MKCOL' });
fake.authFails = 0;
await rejects(mkcol({ ...cfg, pass: 'nope' }, 'nodir'), 'AUTH');
assert.strictEqual(fake.authFails, 2); // the MKCOL and the listing; a pass lists first, so it never gets here
fake.rights = 'rwmd';

// a dropped connection is OFFLINE
fake.cutAfter = 1;
await rejects(list(cfg, '', 1), 'OFFLINE');
assert.strictEqual(fake.cutAfter, null);

for (const u of [
  'https://a.example/',
  'http://localhost/',
  'http://127.0.0.1/',
  'http://10.1.2.3/',
  'http://192.168.1.5/',
  'http://172.20.0.1/',
  'http://100.100.1.1/',
  'http://nas.local/',
]) {
  assert.strictEqual(plainOk(u), true, u);
}
for (const u of ['http://172.32.0.1/', 'http://100.128.0.1/', 'http://a.example/', 'ftp://x/', 'nonsense']) {
  assert.strictEqual(plainOk(u), false, u);
}
assert.strictEqual(failWord({ cause: { code: 'DEPTH_ZERO_SELF_SIGNED_CERT' } }), 'CERT');
assert.strictEqual(failWord({ cause: { code: 'ECONNREFUSED' } }), 'OFFLINE');
assert.strictEqual(failWord(new Error('x')), 'OFFLINE');

// copyparty's traps, as the fake plays them
{
  const raw = (method: string, path: string, body?: string, headers: Record<string, string> = {}) =>
    fetch(fake.url + path, {
      method,
      body,
      headers: { ...headers, authorization: `Basic ${Buffer.from('me:pw').toString('base64')}` },
    });
  fake.files.clear();
  fake.files.set('a.md', file('old text'));
  // a PUT over a note without X-OC-Mtime: the note is untouched, the text lands in a stray copy
  assert.strictEqual((await raw('PUT', 'a.md', 'new text')).status, 201);
  assert.deepStrictEqual(fake.files.get('a.md'), file('old text'));
  const copies = [...fake.files.keys()].filter((k) => /^a\.md-\d+\.\d{6}-[\w-]{8}\.md$/.test(k));
  assert.strictEqual(copies.length, 1);
  assert.strictEqual(fake.files.get(copies[0] as string)?.data.toString(), 'new text');
  // If-Match is ignored
  assert.strictEqual((await raw('PUT', 'a.md', 'over', { 'if-match': '"nope"', 'x-oc-mtime': '5' })).status, 201);
  assert.deepStrictEqual(fake.files.get('a.md'), file('over', 5000));
  // a cut PUT leaves half a note
  fake.cutPut = 3;
  await assert.rejects(raw('PUT', 'a.md', 'whole text', { 'x-oc-mtime': '5' }));
  assert.strictEqual(fake.files.get('a.md')?.data.toString(), 'who');
  // a cut PUT without the headers that make an overwrite is a stray copy, like copyparty: the note stays whole
  fake.files.set('a.md', file('whole', 5000));
  fake.cutPut = 3;
  assert.strictEqual((await raw('PUT', 'a.md', 'new')).status, 201);
  assert.strictEqual(fake.files.get('a.md')?.data.toString(), 'whole');
  fake.cutPut = null;
  // the PUT reply names where the bytes landed, the stray name included
  assert.strictEqual((await raw('PUT', 'loc.md', 'l')).headers.get('location'), `${fake.url}loc.md`);
  assert.match(
    (await raw('PUT', 'loc.md', 'l2')).headers.get('location') ?? '',
    /\/notes\/loc\.md-\d+\.\d{6}-[\w-]{8}\.md$/,
  );
  // X-OC-Mtime's fraction is truncated, not rounded
  await raw('PUT', 'frac.md', 'f', { 'x-oc-mtime': '1797748152.9996' });
  assert.strictEqual(fake.files.get('frac.md')?.mtime, 1797748152999);
  // a MOVE without m is a 401 naming move-access; a folder MOVE onto a folder merges, even with Overwrite: F
  fake.rights = 'rwd';
  const nom = await raw('MOVE', 'loc.md', undefined, { destination: `${fake.url}m.md` });
  assert.deepStrictEqual([nom.status, (await nom.text()).includes('move-access')], [401, true]);
  fake.rights = 'rwmd';
  fake.files.set('d1/x.md', file('x'));
  fake.files.set('d2/y.md', file('y'));
  assert.strictEqual(
    (await raw('MOVE', 'd1', undefined, { destination: `${fake.url}d2`, overwrite: 'F' })).status,
    201,
  );
  assert.deepStrictEqual([fake.files.has('d2/x.md'), fake.files.has('d2/y.md')], [true, true]);
  fake.files.set('a.md', file('over', 5000));
  // DELETE is for good
  assert.strictEqual((await raw('DELETE', 'a.md')).status, 200);
  assert.strictEqual(fake.files.has('a.md'), false);
  assert.strictEqual((await raw('DELETE', 'a.md')).status, 404);
  // Depth: infinity refused; no ETag anywhere
  assert.strictEqual((await raw('PROPFIND', '', undefined, { depth: 'infinity' })).status, 403);
  fake.files.set('b.md', file('b'));
  const g = await raw('GET', 'b.md');
  assert.strictEqual(g.headers.get('etag'), null);
  assert.strictEqual(g.headers.get('x-lastmod3'), String(T));
  // MKCOL: 201, then 405; over a file 500; without w the 401 a wrong password gets
  assert.strictEqual((await raw('MKCOL', 'new')).status, 201);
  assert.strictEqual((await raw('MKCOL', 'new')).status, 405);
  assert.strictEqual((await raw('MKCOL', 'b.md')).status, 500);
  fake.rights = 'r';
  const now = await raw('MKCOL', 'new2');
  assert.deepStrictEqual([now.status, await now.text()], [401, '<pre>authenticate']);
  fake.rights = 'rwmd';
}

// a slow link: a body takes as long as it needs while it moves, an upload's answer may come as late as its size at the
// slowest rate, and a server gone quiet ends the request soon. Scaled down: 300 ms quiet, 1 byte per ms
{
  const was = { ...timing };
  Object.assign(timing, { wait: 300, bytesPerMs: 1 });
  const srv = http.createServer((q, r) => {
    if (q.url?.endsWith('quiet.md')) {
      return; // never answers
    }
    if (q.method === 'GET') {
      r.writeHead(200, { 'content-length': 2000, 'last-modified': new Date(T).toUTCString() });
      let sent = 0;
      const drip = setInterval(() => {
        r.write(Buffer.alloc(100, 'x')); // 2000 bytes over 2 s: never 300 ms quiet
        sent += 100;
        if (sent >= 2000) {
          clearInterval(drip);
          r.end();
        }
      }, 100);
      return;
    }
    q.resume();
    q.on('end', () => setTimeout(() => r.writeHead(201).end(), 1000)); // 3000 bytes: 3.3 s allowed
  });
  await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok));
  const slow = { url: `http://127.0.0.1:${(srv.address() as AddressInfo).port}/notes/`, user: 'me', pass: 'pw' };
  const t0 = Date.now();
  await rejects(get(slow, 'quiet.md'), 'OFFLINE');
  assert.ok(Date.now() - t0 < 3000, `quiet ended after ${Date.now() - t0} ms`);
  assert.strictEqual((await get(slow, 'slow.md')).data.length, 2000);
  await putTemp(slow, '', TEMP, Buffer.alloc(3000, 'y'), T);
  srv.closeAllConnections();
  srv.close();
  Object.assign(timing, was);
}

await fake.close();
console.log('dav: ok');
