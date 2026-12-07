// Fills the local search index from its own quiet IMAP connection, newest mail first. Tested by indexer.test.ts.
import type { FetchMessageObject, ImapFlow, MailboxObject } from 'imapflow';
import { isAuthError, isConnError, text } from './auth-errors.ts';
import { imapClient, itemOf, ownFolders, roleMap } from './mail.ts';
import { decodePart, ownText, type TextPart, textPart } from './mailtext.ts';
import type { Acct } from './oauth.ts';
import { gLabel, type SearchDb } from './searchdb.ts';

export interface Indexer {
  poke(folder?: string): void;
  stop(): Promise<void>;
  progress(): { mails: number; pct: number; done: boolean };
}

const THROTTLE = /THROTTL|BYE|Too many/i;
const HEADERS = [
  'list-id',
  'list-unsubscribe',
  'precedence',
  'auto-submitted',
  'references',
  'in-reply-to',
  'thread-index',
];

export function startIndexer(
  acct: Acct,
  db: SearchDb,
  log: (line: string) => void,
  o: { batch?: number; paceMs?: number; sleep?: (ms: number) => Promise<void> } = {},
): Indexer {
  const batch = o.batch ?? 200,
    paceMs = o.paceMs ?? 250,
    sleep =
      o.sleep ??
      ((ms) =>
        new Promise<void>((r) => {
          setTimeout(r, ms).unref();
        })),
    gmail = acct.provider === 'google',
    lists = new Map<string, number[]>(); // per folder, this session: every UID, ascending
  let stopped = false,
    names: string[] = [],
    client: ImapFlow | undefined,
    backoff = 60e3,
    wake = () => {},
    stopNow = () => {};
  const stopP = new Promise<void>((r) => {
    stopNow = r;
  });
  // the pacing and idle wait: poke() or stop() ends it
  const nap = (ms: number) =>
    stopped
      ? Promise.resolve()
      : Promise.race([
          sleep(ms),
          new Promise<void>((r) => {
            wake = r;
          }),
        ]);
  // backoff and retry waits: only stop() ends them
  const hold = (ms: number) => Promise.race([sleep(ms), stopP]);

  // a whole-folder drop in one transaction would block the main process
  const dropAll = async (folder: string) => {
    const u = db.uids(folder);
    for (let i = 0; i < u.length; i += 500) {
      db.drop(folder, u.slice(i, i + 500));
      await sleep(0);
    }
    db.drop(folder);
  };

  async function step(c: ImapFlow, folder: string, verify = false) {
    const lock = await c.getMailboxLock(folder);
    try {
      const mb = c.mailbox as MailboxObject,
        validity = String(mb.uidValidity);
      let st = db.state(folder);
      if (st && st.validity !== validity) {
        await dropAll(folder);
        lists.delete(folder);
        st = null;
      }
      if (verify) {
        if (st) {
          db.setState({ ...st, total: mb.exists });
        }
        return;
      }
      st ??= { folder, validity, low: null, high: 0, modseq: null, done: false, total: 0 };
      st.total = mb.exists;
      let all = lists.get(folder);
      if (!all) {
        all = ((await c.search({ all: true }, { uid: true })) || []).sort((a, b) => a - b);
        lists.set(folder, all);
      }
      const low = st.low,
        uids = all.filter((u) => low === null || u < low).slice(-batch);
      if (!uids.length) {
        db.setState({ ...st, done: true });
        return;
      }
      const t0 = Date.now(),
        msgs: FetchMessageObject[] = [];
      for await (const m of c.fetch(
        uids.join(','),
        {
          uid: true,
          flags: true,
          envelope: true,
          internalDate: true,
          bodyStructure: true,
          size: true,
          threadId: gmail,
          labels: gmail,
          headers: HEADERS,
        },
        { uid: true },
      )) {
        msgs.push(m);
      }
      const parts = new Map<number, TextPart>(),
        groups = new Map<string, number[]>();
      for (const m of msgs) {
        const tp = textPart(m.bodyStructure);
        if (tp) {
          parts.set(m.uid, tp);
          groups.set(tp.key, [...(groups.get(tp.key) || []), m.uid]);
        }
      }
      const texts = new Map<number, string>();
      let bytes = msgs.length * 1024;
      for (const [key, us] of groups) {
        for await (const m of c.fetch(
          us.join(','),
          { uid: true, bodyParts: [{ key, maxLength: 8192 }] },
          { uid: true },
        )) {
          const buf = m.bodyParts?.get(key);
          if (buf) {
            bytes += buf.length;
            texts.set(m.uid, ownText(decodePart(buf, parts.get(m.uid) as TextPart)));
          }
        }
      }
      if (stopped) {
        return;
      }
      const t1 = Date.now();
      db.put(
        msgs.map((m) => {
          const t = texts.get(m.uid) ?? '';
          return { ...itemOf(m, t.slice(0, 200)), folder, labels: [...(m.labels ?? [])].map(gLabel), text: t };
        }),
      );
      db.setState({
        ...st,
        low: uids[0],
        high: Math.max(st.high, uids[uids.length - 1]),
        done: all[0] === uids[0],
      });
      db.spent(today(), bytes);
      log(`index ${folder} +${msgs.length} ${Math.round(bytes / 1024)} KB ${t1 - t0} ms put ${Date.now() - t1} ms`);
    } finally {
      lock.release();
    }
  }

  async function fill(c: ImapFlow) {
    const list = await c.list(),
      has = (f?: string): f is string => !!f && list.some((l) => l.path === f),
      map = roleMap(list, gmail),
      want = gmail
        ? [map.all, map.spam, map.trash]
        : [...Object.values(map), ...ownFolders(list, new Set(Object.values(map))).map((f) => f.path)];
    names = [...new Set(want.filter(has))];
    for (const f of db.folders()) {
      if (!names.includes(f) && !stopped) {
        lists.delete(f);
        await dropAll(f); // renamed or deleted on the server
      }
    }
    const bad = new Set<string>();
    // a folder that fails is logged and left out until the next connection
    const safe = async (f: string, verify = false) => {
      try {
        await step(c, f, verify);
      } catch (e) {
        if (stopped || THROTTLE.test(text(e as Error)) || isConnError(e) || isAuthError(e)) {
          throw e;
        }
        log(`index ${f} error ${text(e as Error)}`);
        bad.add(f);
      }
    };
    for (const f of names) {
      if (stopped) {
        return;
      }
      await safe(f, true); // a UIDVALIDITY change on a finished folder
    }
    let turn = 0;
    while (!stopped) {
      const open = names.filter((f) => !bad.has(f) && !db.state(f)?.done);
      if (!open.length || (gmail && db.spent(today()) > 1e9)) {
        await nap(60e3);
        continue;
      }
      await safe(open[turn++ % open.length]);
      backoff = 60e3;
      await nap(paceMs);
    }
  }

  const run = async () => {
    while (!stopped) {
      let c: ImapFlow;
      try {
        c = await imapClient(acct);
        if (stopped) {
          break;
        }
        c.on('error', () => {});
        client = c;
        await c.connect();
      } catch (e) {
        if (!stopped) {
          log(`index error ${text(e as Error)}`);
        }
        await hold(60e3);
        continue;
      }
      if (stopped) {
        break;
      }
      try {
        await fill(c);
      } catch (e) {
        if (!stopped) {
          log(`index error ${text(e as Error)}`);
          if (THROTTLE.test(text(e as Error))) {
            const w = backoff;
            backoff = Math.min(backoff * 2, 15 * 60e3);
            await hold(w);
          } else {
            await hold(10e3);
          }
        }
      }
      try {
        c.close();
      } catch {}
    }
  };
  const loop = run();

  return {
    poke: () => wake(),
    async stop() {
      stopped = true;
      stopNow();
      wake();
      try {
        client?.close();
      } catch {}
      await loop;
    },
    progress() {
      const total = db.folders().reduce((n, f) => n + (db.state(f)?.total ?? 0), 0),
        mails = db.stats().mails;
      return {
        mails,
        pct: total ? Math.min(1, mails / total) : 0,
        done: names.length > 0 && names.every((f) => db.state(f)?.done),
      };
    },
  };
}

const today = () => new Date().toISOString().slice(0, 10);
