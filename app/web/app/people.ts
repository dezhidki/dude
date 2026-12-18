// ---------- people (To/Cc/Bcc suggestions) ----------
// Everyone in your recent mail (Sent counts most), plus the organisation's address book when the
// Outlook calendar is linked. The list sits under the field; ↑ ↓ pick, Enter or Tab take it.

import type { Contact, Person, ShowAs } from '../api.ts';
import { diff, edOf } from '../editor.ts';
import { entries, isAddr } from '../reply.ts';
import { completions } from '../search.ts';
import { recentSearches, runSearch } from './actions.ts';
import { MODEL } from './ai.tsx';
import { showChoices } from './calendar.ts';
import { meAddr } from './compose.ts';
import { addrList, B, change, fold, isGmail, M, S } from './core.ts';
import { ensureFolders } from './folders.ts';
import { forgetRooms, ROOMS } from './rooms.ts';

let contactList: Contact[] | null = null,
  contactsAsked = false,
  suggTimer: ReturnType<typeof setTimeout> | undefined;

/** the list's one pending ask, by any field: a new one replaces it, none just stops it */
export function askSoon(fn?: () => void, ms = 0) {
  clearTimeout(suggTimer);
  if (fn) {
    suggTimer = setTimeout(fn, ms);
  }
}

/** signed out: the next account asks for its own contacts and rooms, even while the last one's ask never answers */
export function forgetPeople() {
  contactList = null;
  contactsAsked = false;
  forgetRooms();
}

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

function matchPeople(q: string, max = 6) {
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
  const r = completions(el.value, pos, {
    people: matchPeople,
    folders: S.folders || [],
    gmail: isGmail(),
    recent: recentSearches(),
  });
  if (!r || document.activeElement !== el) {
    return closeSugg();
  }
  S.sugg = { el, start: r.start, end: r.end, items: r.items, i: -1 };
  // people the index knows, after the local list (as suggest() does with B.people)
  const m = /(?:^|\s)-?(from|to|cc|bcc):"?([^\s"]*)$/i.exec(el.value.slice(0, pos));
  askSoon();
  const indexPeople = B.indexPeople;
  if (indexPeople && m?.[2]) {
    const [, op, who] = m;
    askSoon(async () => {
      const more = await indexPeople(who).catch((): Person[] => []);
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

/** a field's text and caret, and how to put new text in as typed: an input's, or an address row's box (pills.ts) */
function fieldOf(el: HTMLElement) {
  const ed = edOf(el);
  if (ed) {
    return {
      v: ed.text(),
      pos: ed.caret(),
      put: (t: string, at: number) =>
        ed.view.dispatch({ changes: diff(ed.text(), t), selection: { anchor: at }, userEvent: 'input.complete' }),
    };
  }
  const i = el as HTMLInputElement;
  return {
    v: i.value,
    pos: i.selectionStart ?? i.value.length,
    put: (t: string, at: number) => {
      i.value = t;
      i.setSelectionRange(at, at);
      i.dispatchEvent(new Event('input', { bubbles: true }));
    },
  };
}

/** people for the entry being typed: from its start (a quoted name's comma isn't one) to the caret */
export function suggest(el: HTMLElement) {
  const { v, pos } = fieldOf(el),
    start = entries(v).find((e) => pos >= e.from && pos <= e.end)?.from ?? pos;
  const tok = v.slice(start, pos).trim();
  if (!tok || /[<>]/.test(tok)) {
    return closeSugg();
  }
  loadContacts();
  // a whole address typed (its domain has a dot) that the first suggestion's address doesn't go on from (a people
  // search's near match): none is picked, so Enter and Tab keep it; else the first, or the one ↑ ↓ picked. One that
  // goes on from it is picked: a domain half typed (…@aalto.f, …@corp.co for .com) is likelier than another address
  // that differs only by its end, and would go out as typed, to no one or to a stranger's domain
  const whole = isAddr(tok) && /\.[^.@]+$/.test(tok),
    was = () => (S.sugg?.el === el ? S.sugg.i : -1),
    keep = (items: Person[]) => whole && !items[0]?.address.toLowerCase().startsWith(tok.toLowerCase());
  const offer = (items: Person[], i: number) => {
    if (!items.length || document.activeElement !== el) {
      return closeSugg();
    }
    S.sugg = { el, start, end: pos, items, i: Math.min(i, items.length - 1) }; // the field's Sugg (composer.tsx) shows it
  };
  const local = matchPeople(tok);
  offer(local, keep(local) ? -1 : Math.max(was(), 0));
  askSoon();
  const people = B.people;
  if (people && tok.length >= 3) {
    askSoon(async () => {
      const more = await people(tok).catch((): Person[] => []),
        now = fieldOf(el);
      if (document.activeElement !== el || now.v.slice(start, now.pos).trim() !== tok) {
        return;
      }
      const have = new Set(local.map((p) => p.address.toLowerCase()));
      const items = [...local, ...more.filter((p) => !have.has(p.address.toLowerCase()))].slice(0, 8);
      change(() => offer(items, keep(items) ? was() : Math.max(was(), 0)));
    }, 250);
  }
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
  askSoon();
}

/** go: false for Tab, which takes a recent search into the box but runs only on Enter or a click */
export function takeSugg(i?: number, go = true) {
  const sg = S.sugg;
  if (!sg) {
    return;
  }
  const p = sg.items[i ?? sg.i];
  if (!p) {
    return;
  }
  const ed = edOf(sg.el);
  if ('insert' in p && ed) {
    closeSugg(); // a note's [[ (noteacts.ts noteSuggest)
    const at = sg.start + p.insert.length;
    ed.view.dispatch({
      changes: { from: sg.start, to: sg.end, insert: p.insert },
      selection: { anchor: at },
      userEvent: 'input.complete',
    });
    return;
  }
  if ('insert' in p) {
    const el = sg.el as HTMLInputElement,
      v = el.value;
    closeSugg();
    if (p.room && S.eventForm) {
      S.eventForm.room = { name: p.room.name, address: p.room.address }; // before the input event: it keeps the room
    }
    el.value = v.slice(0, sg.start) + p.insert + v.slice(sg.end);
    if (p.run && go) {
      return runSearch(el.value); // a recent search: taking it runs it, as its row on the page does
    }
    const at = sg.start + p.insert.length;
    el.setSelectionRange(at, at);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return;
  }
  const f = fieldOf(sg.el),
    ins = `${addrList([{ name: niceName(p.name), address: p.address }])}, `; // a name's comma quoted, not dropped
  let before = f.v.slice(0, sg.start);
  if (before && !/\s$/.test(before)) {
    before += ' ';
  }
  const after = f.v.slice(sg.end).replace(/^[^,;]*[,;]?\s*/, '');
  closeSugg();
  f.put(before + ins + after, (before + ins).length);
}

/** a field's list: refresh after typing; focus and leave as the field gets and loses the cursor; what Tab takes:
 * the first row, only a picked one, or the picked one before the cursor moves on */
export interface Src {
  refresh(el: HTMLInputElement): void;
  focus?(el: HTMLInputElement): void;
  leave?(el: HTMLInputElement): void;
  tab: 'first' | 'picked' | 'move-on';
}
export const PEOPLE: Src = { refresh: suggest, tab: 'picked' };
const SEARCH: Src = { refresh: searchSuggest, tab: 'first' };
const SHOW: Src = {
  refresh: (el) => {
    if (S.eventForm?.showAs !== el.value.trim().toLowerCase() || S.sugg) {
      showSuggest(el); // not just taken: a taken choice keeps the list shut
    }
  },
  focus: showSuggest, // its choices as soon as it has the cursor
  leave: (el) => {
    el.value = S.eventForm?.showAs ?? ''; // left half-typed: it shows the choice again
  },
  tab: 'move-on',
};

/** the list a field has, by its data-c, data-e or data-a: the one place that says which */
export function srcOf(el: HTMLElement): Src | undefined {
  if (/^(to|cc|bcc)$/.test(el.dataset.c || '') || el.dataset.e === 'guests') {
    return PEOPLE;
  }
  if (el.dataset.a === 'sq') {
    return SEARCH;
  }
  if (el.dataset.a === 'aimodel') {
    return MODEL;
  }
  return !S.eventForm ? undefined : el.dataset.e === 'where' ? ROOMS : el.dataset.e === 'show' ? SHOW : undefined;
}

document.addEventListener('focusin', (e) => {
  const el = e.target as HTMLInputElement,
    focus = el.dataset && srcOf(el)?.focus;
  if (focus) {
    change(() => focus(el));
  }
});

document.addEventListener('focusout', (e) => {
  const el = e.target as HTMLInputElement;
  if (el.dataset) {
    srcOf(el)?.leave?.(el);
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
