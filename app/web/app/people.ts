// ---------- people (To/Cc/Bcc suggestions) ----------
// Everyone in your recent mail (Sent counts most), plus the organisation's address book when the
// Outlook calendar is linked. The list sits under the field; ↑ ↓ pick, Enter or Tab take it.

import type { Contact, Person, ShowAs } from '../api.ts';
import { occurrences } from '../repeat.ts';
import { completions, type Hint, matchRooms, roomLead } from '../search.ts';
import { eventTimes, lastDay, noEnd, recentRooms, showChoices } from './calendar.ts';
import { ensureFolders, isGmail } from './commands.ts';
import { meAddr } from './compose.ts';
import { B, change, errText, fold, M, now, S, toast } from './core.ts';

let contactList: Contact[] | null = null,
  contactsAsked = false,
  rooms: { for: string; list: Person[] } | null = null, // for an account and calendar link: sign-out keeps the window
  roomsAsked: string | null = null,
  lastAsk = '', // the rooms and time free/busy was last asked for
  lastForm: typeof S.eventForm = null, // the event form the free/busy answers are for
  suggTimer: ReturnType<typeof setTimeout> | undefined;
/** the rooms' free/busy answers, by `address|start|end` */
const roomFree = new Map<string, 'free' | 'busy'>();

export function loadContacts() {
  if (contactsAsked || !B.contacts) {
    return;
  }
  contactsAsked = true;
  B.contacts()
    .then((l) => {
      contactList = l;
    })
    .catch(() => {
      contactsAsked = false;
    });
}

type Known = Person & { score: number };

function knownPeople(): Known[] {
  const map = new Map<string, Known>();
  const add = (p: Person | undefined, w: number) => {
    if (!p?.address || !/@/.test(p.address)) {
      return;
    }
    const k = p.address.toLowerCase();
    if (k === meAddr()) {
      return;
    }
    const c = map.get(k) || { name: '', address: p.address, score: 0 };
    if (!c.name && p.name) {
      c.name = p.name;
    }
    c.score += w;
    map.set(k, c);
  };
  (contactList || []).forEach((p) => {
    add(p, p.score || 1);
  });
  Object.values(M.cache).forEach((list) => {
    (list || []).forEach((t) => {
      add(t.from, t.list ? 0.1 : 1);
      (t.to || []).forEach((p) => {
        add(p, 0.5);
      });
    });
  });
  S.msgs.forEach((m) => {
    [m.from, ...(m.to || []), ...(m.cc || [])].forEach((p) => {
      add(p, 1);
    });
  });
  return [...map.values()];
}

export function matchPeople(q: string, max = 6) {
  const words = fold(q).split(/\s+/).filter(Boolean);
  return knownPeople()
    .filter((p) => {
      const toks = fold(`${p.name} ${p.address}`).split(/[\s.@,<>_"'()-]+/);
      return words.every((w) => toks.some((x) => x.startsWith(w))) || fold(p.address).startsWith(words.join(' '));
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, max);
}

/** The search box: operators, people, folders for the word under the caret; nothing is highlighted. */
export function searchSuggest(el: HTMLInputElement) {
  loadContacts();
  if (!S.folders) {
    void ensureFolders().then(() => {
      if (S.folders && document.activeElement === el) {
        change(() => searchSuggest(el)); // the folders came late: offer them now
      }
    });
  }
  const pos = el.selectionStart ?? el.value.length;
  const r = completions(el.value, pos, { people: matchPeople, folders: S.folders || [], gmail: isGmail() });
  if (!r || document.activeElement !== el) {
    return closeSugg();
  }
  S.sugg = { el, start: r.start, end: r.end, items: r.items, i: -1 };
  // people the index knows, after the local list (as suggest() does with B.people)
  const m = /(?:^|\s)-?(from|to|cc|bcc):"?([^\s"]*)$/i.exec(el.value.slice(0, pos));
  clearTimeout(suggTimer);
  if (B.indexPeople && m?.[2]) {
    const [, op, who] = m as unknown as [string, string, string];
    suggTimer = setTimeout(async () => {
      const more = await (B.indexPeople as NonNullable<typeof B.indexPeople>)(who).catch((): Person[] => []);
      const sg = S.sugg;
      if (document.activeElement !== el || !sg || sg.el !== el || sg.start !== r.start) {
        return;
      }
      const have = new Set(sg.items.map((h) => ('insert' in h ? h.insert : '')));
      const add = more
        .map((p) => ({
          label: p.name || p.address,
          hint: p.address,
          insert: `${op.toLowerCase()}:${/\s/.test(p.address) ? `"${p.address}"` : p.address} `,
        }))
        .filter((h) => !have.has(h.insert));
      if (add.length) {
        change(() => {
          sg.items = [...sg.items, ...add].slice(0, 8);
        });
      }
    }, 250);
  }
}

export const niceName = (n0: unknown) => {
  const n = String(n0 || '')
    .replace(/"/g, '')
    .trim();
  const m = /^([^,]+),\s*(.+)$/.exec(n);
  return m ? `${m[2]} ${m[1]}` : n;
};

export function suggest(el: HTMLInputElement | HTMLTextAreaElement) {
  const v = el.value,
    pos = el.selectionStart ?? v.length;
  const start = Math.max(v.lastIndexOf(',', pos - 1), v.lastIndexOf(';', pos - 1)) + 1;
  const tok = v.slice(start, pos).trim();
  if (!tok || /[<>]/.test(tok)) {
    return closeSugg();
  }
  loadContacts();
  const offer = (items: Person[]) => {
    if (!items.length || document.activeElement !== el) {
      return closeSugg();
    }
    const i = S.sugg && S.sugg.el === el ? Math.min(S.sugg.i, items.length - 1) : 0;
    S.sugg = { el, start, end: pos, items, i }; // the field's Sugg (render.jsx) shows it
  };
  const local = matchPeople(tok);
  offer(local);
  clearTimeout(suggTimer);
  if (B.people && tok.length >= 3) {
    suggTimer = setTimeout(async () => {
      const more = await (B.people as NonNullable<typeof B.people>)(tok).catch((): Person[] => []);
      if (document.activeElement !== el || el.value.slice(start, el.selectionStart as number).trim() !== tok) {
        return;
      }
      const have = new Set(local.map((p) => p.address.toLowerCase()));
      change(() => offer([...local, ...more.filter((p) => !have.has(p.address.toLowerCase()))].slice(0, 8)));
    }, 250);
  }
}

/** An event's where: the organisation's rooms its text names (empty: the rooms booked before), free first, busy last. */
export function roomSuggest(el: HTMLInputElement) {
  const f = S.eventForm,
    q = el.value.trim();
  if (f !== lastForm) {
    lastForm = f; // a new form asks afresh: a room booked since then reads busy
    roomFree.clear();
    lastAsk = '';
  }
  if (!B.calRooms || !f || (f.id && !f.server) || (f.room && el.value === f.room.name)) {
    return closeSugg(); // an event kept here books nothing; a room just taken: its name is the text
  }
  // per account and calendar link: a list asked before Connect Calendar is empty
  const me = `${S.account?.email ?? ''}|${!!S.cal.status?.connected}`;
  if (rooms?.for !== me) {
    if (roomsAsked !== me) {
      roomsAsked = me;
      B.calRooms()
        .then((list) => {
          if (roomsAsked !== me) {
            return; // another account or calendar link since: its own ask is under way
          }
          rooms = { for: me, list };
          if (document.activeElement === el) {
            change(() => roomSuggest(el));
          }
        })
        .catch(() => {
          if (roomsAsked === me) {
            roomsAsked = null; // the next keystroke asks again
          }
        });
    }
    return closeSugg();
  }
  const byAddr = new Map(rooms.list.map((r) => [r.address.toLowerCase(), r]));
  const shown = q
    ? matchRooms(rooms.list, q)
    : recentRooms() // still in the organisation's list, by its name now
        .map((r) => byAddr.get(r.address.toLowerCase()))
        .filter((r): r is Person => !!r);
  if (!shown.length || document.activeElement !== el) {
    return closeSugg();
  }
  const tm = eventTimes(f),
    rule = JSON.stringify(tm.repeat ?? null),
    was = f.roomWas?.email.toLowerCase(), // booked by this event: it would read busy, so it's never asked
    key = (r: Person) => `${r.address.toLowerCase()}|${tm.start}|${tm.end}|${rule}`,
    rank = (h: Hint) => (h.hint === 'free.' ? 0 : h.hint === 'busy.' ? 2 : 1);
  // rooms with more typed words starting a word first; then what's known: free, unknown, busy; by name within each
  const lead = (h: { room: Person }) => roomLead(h.room.name, q);
  const rows = () =>
    shown
      .map((r) => {
        const v = tm.ok && r.address.toLowerCase() !== was ? roomFree.get(key(r)) : undefined;
        return { label: r.name, hint: v ? `${v}.` : '', insert: r.name, room: r };
      })
      .sort((a, b) => lead(b) - lead(a) || rank(a) - rank(b));
  // the highlighted room, by address: never another room by place
  const follow = (l: { room: Person }[]) => {
    const h = S.sugg?.el === el ? S.sugg.items[S.sugg.i] : undefined,
      at = h && 'insert' in h ? h.room?.address : undefined;
    return at ? l.findIndex((x) => x.room.address === at) : -1;
  };
  const items = rows();
  // nothing highlighted at first, nor once the room is gone: Enter or Tab take a room only once ↑ ↓ pick it
  S.sugg = { el, start: 0, end: el.value.length, items, i: follow(items) };
  clearTimeout(suggTimer);
  const addrs = (l: (Person | Hint)[]) =>
    l
      .map((h) => ('insert' in h ? h.room?.address : h.address))
      .sort()
      .join();
  const spans =
    tm.repeat && !noEnd(tm.repeat)
      ? occurrences({ start: tm.start, end: tm.end, allDay: tm.allDay, repeat: tm.repeat }, Infinity, lastDay()).filter(
          (o) => o.end > now(),
        )
      : undefined; // every date still to come; past ones don't count
  const asking = shown.filter((r) => r.address.toLowerCase() !== was),
    ask = asking.filter((r) => !roomFree.has(key(r))),
    sig = `${addrs(asking)}|${tm.start}|${tm.end}|${rule}`,
    free = B.calRoomsFree;
  if (!free || !tm.ok || !ask.length || sig === lastAsk || noEnd(tm.repeat) || (spans && !spans.length)) {
    return; // asked already for these rooms and time, even if still waiting, failed or answered in part; no end: save refuses
  }
  suggTimer = setTimeout(async () => {
    lastAsk = sig;
    const got = await free(
      ask.map((r) => r.address),
      tm.start,
      tm.end,
      spans, // every date to come
    ).catch((e): Record<string, 'free' | 'busy'> => {
      if (lastAsk === sig) {
        lastAsk = ''; // the next change asks again
      }
      toast(`room check fail: ${errText(e)}`);
      return {};
    });
    ask.forEach((r) => {
      const v = got[r.address.toLowerCase()];
      if (v) {
        roomFree.set(key(r), v);
      }
    });
    const sg = S.sugg;
    if (document.activeElement !== el || !sg || sg.el !== el || addrs(sg.items) !== addrs(shown)) {
      return; // late: the rows changed
    }
    const again = rows(),
      i = follow(again);
    change(() => {
      sg.items = again;
      sg.i = i;
    });
  }, 300);
}

/** An event's show as: every choice while the field shows the current one (or none), else those starting with the text. */
export function showSuggest(el: HTMLInputElement) {
  const f = S.eventForm,
    cur = f?.showAs ?? '',
    q = el.value.trim().toLowerCase(),
    typed = q !== cur,
    all = showChoices(),
    list = typed ? all.filter((x) => x.startsWith(q)) : all;
  if (!f || !list.length || document.activeElement !== el) {
    return closeSugg();
  }
  const items = list.map((x) => ({ label: x, hint: '', insert: x }));
  // the current one highlighted; none when it was never set, so Enter and Tab change nothing
  S.sugg = { el, start: 0, end: el.value.length, items, i: typed ? 0 : list.indexOf(cur as ShowAs) };
}

export function closeSugg() {
  S.sugg = null;
  clearTimeout(suggTimer);
}

export function takeSugg(i?: number) {
  const sg = S.sugg;
  if (!sg) {
    return;
  }
  const p = sg.items[i ?? sg.i];
  if (!p) {
    return;
  }
  const v = sg.el.value;
  if ('insert' in p) {
    closeSugg();
    if (p.room && S.eventForm) {
      S.eventForm.room = { name: p.room.name, address: p.room.address }; // before the input event: it keeps the room
    }
    sg.el.value = v.slice(0, sg.start) + p.insert + v.slice(sg.end);
    const at = sg.start + p.insert.length;
    sg.el.setSelectionRange(at, at);
    sg.el.dispatchEvent(new Event('input', { bubbles: true }));
    return;
  }
  const n = niceName(p.name).replace(/[",;<>]/g, '');
  const ins = `${n ? `${n} <${p.address}>` : p.address}, `;
  let before = v.slice(0, sg.start);
  if (before && !/\s$/.test(before)) {
    before += ' ';
  }
  const after = v.slice(sg.end).replace(/^[^,;]*[,;]?\s*/, '');
  closeSugg();
  sg.el.value = before + ins + after;
  const at = (before + ins).length;
  sg.el.setSelectionRange(at, at);
  sg.el.dispatchEvent(new Event('input', { bubbles: true }));
}

// an empty where offers the rooms booked before as soon as it has the cursor; show as, its choices
document.addEventListener('focusin', (e) => {
  const el = e.target as HTMLInputElement;
  if (el.dataset?.e === 'where' && S.eventForm) {
    change(() => roomSuggest(el));
  } else if (el.dataset?.e === 'show' && S.eventForm) {
    change(() => showSuggest(el));
  }
});

// show as left half-typed: it shows the choice again
document.addEventListener('focusout', (e) => {
  const el = e.target as HTMLInputElement;
  if (el.dataset?.e === 'show' && S.eventForm) {
    el.value = S.eventForm.showAs ?? '';
  }
});

document.addEventListener('focusout', (e) => {
  if (S.sugg && e.target === S.sugg.el) {
    setTimeout(() => {
      if (S.sugg && document.activeElement !== S.sugg.el) {
        change(closeSugg);
      }
    }, 100);
  }
});
