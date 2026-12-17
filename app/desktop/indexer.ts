// Fills the local search index from its own quiet IMAP connection, newest mail first. Tested by indexer.test.ts.
import type { FetchMessageObject, ImapFlow, MailboxObject } from 'imapflow';
import { isAuthError, isConnError, text } from './auth-errors.ts';
import { imapClient, ownFolders, roleMap } from './imap.ts';
import { HEADERS, itemOf } from './lists.ts';
import { decodePart, ownText, type TextPart, textPart } from './mailtext.ts';
import type { Acct } from './oauth.ts';
import { gLabel, type SearchDb } from './searchdb.ts';

export interface Indexer {
  poke(folder: string): void;
  stop(): Promise<void>;
  progress(): { mails: number; pct: number; done: boolean };
}

const THROTTLE = /THROTTL|BYE|Too many/i,
  MERGE = 300; // FTS5 pages per merge step: at 100k mails ~10 ms (p99 ~35), and enough to keep up with the fill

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
    lists = new Map<string, number[]>(), // per folder, from this session's last gone-mail compare: every UID, ascending
    fills = new Map<string, number[]>(), // per folder, this session: the UIDs the first fill works down
    pend = new Set<string>(), // pokes that came while the loop was busy
    born = Date.now(),
    last = new Map<string, number>(), // schedule clocks live across reconnects
    full = new Map<string, number>();
  let stopped = false,
    names: string[] = [],
    done = '', // Done's folder, once listed
    client: ImapFlow | undefined,
    lastWait = 0,
    lastEnd = 0, // when the last throttle wait ended
    wake = () => {},
    stopNow = () => {};
  const stopP = new Promise<void>((r) => {
    stopNow = r;
  });
  // the pacing and idle wait: poke() or stop() ends it
  const nap = (ms: number) =>
    stopped || pend.size
      ? Promise.resolve()
      : Promise.race([
          sleep(ms),
          new Promise<void>((r) => {
            wake = r;
          }),
        ]);
  // backoff and retry waits: only stop() ends them
  const hold = (ms: number) => Promise.race([sleep(ms), stopP]);

  // a big drop in one transaction would block the main process
  const dropSome = async (folder: string, u: number[]) => {
    for (let i = 0; i < u.length; i += 500) {
      db.drop(folder, u.slice(i, i + 500));
      await sleep(0);
    }
  };
  const dropAll = async (folder: string) => {
    await dropSome(folder, db.uids(folder));
    db.drop(folder);
  };

  // fetch these UIDs in full and store them
  async function ingest(c: ImapFlow, folder: string, uids: number[]) {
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
      return false;
    }
    const tw = Date.now(),
      rows = msgs.map((m) => {
        const t = texts.get(m.uid) ?? '';
        return { ...itemOf(m, t.slice(0, 200)), folder, labels: [...(m.labels ?? [])].map(gLabel), text: t };
      });
    // a big put in one transaction would block the main process: slices of 50, each after a merge step of its own
    let slowest = 0;
    for (let i = 0; i < rows.length; i += 50) {
      let t = Date.now();
      db.merge(MERGE);
      slowest = Math.max(slowest, Date.now() - t);
      await sleep(0);
      if (stopped) {
        return false;
      }
      t = Date.now();
      db.put(rows.slice(i, i + 50));
      slowest = Math.max(slowest, Date.now() - t);
      if (i + 50 < rows.length) {
        await sleep(0);
      }
    }
    db.spent(today(), bytes);
    log(`index ${folder} +${msgs.length} ${Math.round(bytes / 1024)} KB ${tw - t0} ms put ${slowest} ms`);
    return true;
  }

  async function step(c: ImapFlow, folder: string, verify = false) {
    const lock = await c.getMailboxLock(folder);
    try {
      const mb = c.mailbox as MailboxObject,
        validity = String(mb.uidValidity);
      let st = db.state(folder);
      if (st && st.validity !== validity) {
        await dropAll(folder);
        lists.delete(folder);
        fills.delete(folder);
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
      st.modseq ??= mb.highestModseq ? String(mb.highestModseq) : null; // changes after this are the flags pass's
      let all = fills.get(folder);
      if (!all) {
        all = ((await c.search({ all: true }, { uid: true })) || []).sort((a, b) => a - b);
        fills.set(folder, all);
      }
      const low = st.low,
        uids = all.filter((u) => low === null || u < low).slice(-batch);
      if (!uids.length) {
        db.setState({ ...st, done: true });
        return;
      }
      if (!(await ingest(c, folder, uids))) {
        return;
      }
      db.setState({
        ...st,
        low: uids[0],
        high: Math.max(st.high, uids[uids.length - 1]),
        done: all[0] === uids[0],
      });
    } finally {
      lock.release();
    }
  }

  // keep one finished folder in step: new mail, gone mail, flags and labels
  async function pass(c: ImapFlow, folder: string) {
    const lock = await c.getMailboxLock(folder);
    try {
      const mb = c.mailbox as MailboxObject,
        st = db.state(folder);
      if (!st) {
        return; // not started: the fill does it
      }
      if (st.validity !== String(mb.uidValidity)) {
        await dropAll(folder);
        lists.delete(folder);
        fills.delete(folder);
        return;
      }
      const hourly = Date.now() - (full.get(folder) ?? born) >= 3600e3,
        modseq = mb.highestModseq ? String(mb.highestModseq) : null;
      if (hourly) {
        full.set(folder, Date.now());
      }
      const known = hourly ? undefined : lists.get(folder);
      let fresh = known
        ? ((await c.search({ uid: `${st.high + 1}:*` }, { uid: true })) || [])
            .filter((u) => u > st.high)
            .sort((a, b) => a - b)
        : [];
      const added = fresh.filter((u) => u > (known?.at(-1) ?? 0));
      // the whole UID list (big on Gmail's All Mail) only when mail can be gone: the first pass of the session,
      // hourly, and when the server counts other than known + new
      if (!known || mb.exists !== known.length + added.length) {
        const all = ((await c.search({ all: true }, { uid: true })) || []).sort((a, b) => a - b),
          have = new Set(all);
        // the rows are a subset of the last compare's list, so no slow db.uids once we have it
        const prev = lists.get(folder) ?? db.uids(folder),
          gone = prev.filter((u) => !have.has(u));
        lists.set(folder, all);
        await dropSome(folder, gone);
        // mail gone from the inbox (done on the phone) is in Done now: its pass comes next, so search finds it there
        // within the minute, not at Done's own pass up to 15 minutes on
        if (folder === 'INBOX' && gone.length && done) {
          pend.add(done);
        }
        fresh = all.filter((u) => u > st.high);
      } else {
        lists.set(folder, [...known, ...added]);
      }
      st.total = mb.exists;
      for (let i = 0; i < fresh.length && !stopped; i += batch) {
        if (i) {
          await nap(paceMs);
          // a mass move: pokes first, and at most 10 batches a pass; the rest comes on the next
          if (pend.size || i >= 10 * batch) {
            pend.add(folder);
            break;
          }
        }
        const us = fresh.slice(i, i + batch);
        if (!(await ingest(c, folder, us))) {
          return;
        }
        st.high = us[us.length - 1];
        db.setState(st);
      }
      // flags and labels
      const q = { uid: true, flags: true, labels: gmail },
        msgs: FetchMessageObject[] = [];
      if ((c.enabled?.has('CONDSTORE') || modseq) && st.modseq) {
        for await (const m of c.fetch('1:*', q, { uid: true, changedSince: BigInt(st.modseq) })) {
          msgs.push(m);
        }
      } else {
        const u = lists.get(folder) ?? db.uids(folder);
        for (let i = 0; i < u.length; i += 500) {
          if (!hourly && i + 500 < u.length - 2000) {
            continue; // only the newest 2,000, all of them hourly
          }
          for await (const m of c.fetch(u.slice(i, i + 500).join(','), q, { uid: true })) {
            msgs.push(m);
          }
        }
      }
      const same = new Map<string, number[]>();
      for (const m of msgs) {
        const f = m.flags as Set<string>,
          k = JSON.stringify([!f.has('\\Seen'), f.has('\\Flagged'), gmail ? [...(m.labels ?? [])].map(gLabel) : null]);
        same.get(k)?.push(m.uid) ?? same.set(k, [m.uid]);
      }
      for (const [k, us] of same) {
        const [unread, starred, labels] = JSON.parse(k);
        for (let i = 0; i < us.length; i += 500) {
          db.flags(folder, us.slice(i, i + 500), { unread, starred, ...(labels && { labels }) });
          await sleep(0);
        }
      }
      if (!stopped) {
        db.setState({ ...st, modseq });
      }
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
    done = has(map.done) ? map.done : '';
    for (const f of db.folders()) {
      if (!names.includes(f) && !stopped) {
        lists.delete(f);
        fills.delete(f);
        await dropAll(f); // renamed or deleted on the server
      }
    }
    const bad = new Set<string>();
    // a folder that fails is logged and left out until its next scheduled pass
    const safe = async (f: string, job: () => Promise<void>) => {
      try {
        await job();
        return true;
      } catch (e) {
        if (stopped || THROTTLE.test(text(e as Error)) || isConnError(e) || isAuthError(e)) {
          throw e;
        }
        log(`index ${f} error ${text(e as Error)}`);
        bad.add(f);
        return false;
      }
    };
    for (const f of names) {
      if (stopped) {
        return;
      }
      await safe(f, () => step(c, f, true)); // a UIDVALIDITY change on a finished folder
    }
    const main = (f: string) => f === (gmail ? map.all : 'INBOX');
    let turn = 0;
    while (!stopped) {
      const poked = new Set(pend),
        now = Date.now();
      pend.clear();
      for (const f of names) {
        const asked = poked.has(f) || (gmail && main(f) && [...poked].some((n) => n !== map.spam && n !== map.trash)),
          due = now - (last.get(f) ?? born) >= (main(f) ? 60e3 : 15 * 60e3);
        if (stopped || !(asked || due)) {
          continue;
        }
        if (due) {
          bad.delete(f); // a scheduled pass retries a folder that failed
        }
        if (!bad.has(f)) {
          last.set(f, now);
          await safe(f, () => pass(c, f));
        }
      }
      const open = names.filter((f) => !bad.has(f) && !db.state(f)?.done);
      if (!open.length || (gmail && db.spent(today()) > 1e9)) {
        await nap(15e3); // wakes for the schedule too
        continue;
      }
      const next = open[turn++ % open.length];
      await safe(next, () => step(c, next));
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
            // 60 s, doubling to 15 min per streak; calm for 15 min starts it over
            const w = Date.now() - lastEnd > 15 * 60e3 ? 60e3 : Math.min(lastWait * 2, 15 * 60e3);
            lastWait = w;
            lastEnd = Date.now() + w;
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
    poke(folder) {
      pend.add(folder);
      wake();
    },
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

export const today = () => new Date().toISOString().slice(0, 10);
