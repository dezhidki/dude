// ---------- palette ----------
// The command palette's rows: the commands in ORDER (commands.ts), the rows made from your splits, snippets,
// folders and labels, and the pickers, which ask for one more thing.

import { sameMail } from '../todos.ts';
import { dayStart, parseWhen } from '../when.ts';
import { act } from './actions.ts';
import type { Command, Row } from './commands/command.ts';
import { COMMANDS, command, DYN, ORDER } from './commands.ts';
import { remind, whenOptions } from './compose.ts';
import { clock, DAY, firstOf, fold, LS, listDate, M, now, type PickerMode, S, toast } from './core.ts';
import { addSplit, current, customSplits, removeSplit, visible } from './data.ts';
import { BOXES, ensureFolders, gotoFolder, makeFolder, moveTo } from './folders.ts';
import type { ic } from './icons.tsx';
import { openCmd } from './layer.tsx';
import { addNoteRowsFor, folderRowsFor, newFolderRows, noteRowsFor } from './noteacts.ts';
import { sendLater } from './send.ts';
import { rememberCaret, saveSnippet, snippets, useSnippet } from './snippets.ts';
import { historyRows } from './sync.ts';
import { attachMail, boardFilter, eventMails, labels, todos } from './todo.ts';
import { updateSaid } from './updates.tsx';

/** Move's and Label's rows: the folders, then a new one named as typed */
function folderRows(q: string, mode: 'move' | 'copy'): Row[] {
  const base: Row[] = mode === 'copy' ? [] : BOXES.map(([l, a]) => ({ t: l, run: () => act(a) }));
  const own = (S.folders || []).map((f) => ({
    t: f.name,
    lbl: f.path !== f.name ? f.path : '',
    run: () => moveTo(f, mode),
  }));
  const all = [...base, ...own],
    ql = fold(q);
  if (!S.folders) {
    all.push({ t: 'folders loading…', run: () => {} });
  }
  const hit = ql ? all.filter((x) => fold(`${x.t} ${x.lbl || ''}`).includes(ql)) : all;
  if (q && !all.some((x) => fold(x.t) === ql)) {
    hit.push({ t: `${mode === 'copy' ? 'New Label' : 'New Folder'}: ${q}`, run: () => makeFolder(q, mode) });
  }
  return hit;
}

/** Remind Me's and Send Later's rows: the times offered for what's typed */
function whenRows(q: string, then: (at: number) => unknown, shrug = true): Row[] {
  return whenOptions(q, shrug).map(([l, at, label]) => ({
    t: l,
    lbl: label,
    run: () => then(at),
  }));
}

/** the palette's pickers: what heads each (icon, title, placeholder) and its rows for the typed words */
export const PICKERS: Record<PickerMode, { head: [keyof typeof ic, string, string]; items: (q: string) => Row[] }> = {
  note: { head: ['note', 'open note', 'name?'], items: noteRowsFor },
  addnote: { head: ['note', 'add to note', 'name?'], items: addNoteRowsFor },
  notefolder: { head: ['note', 'move note to', 'folder?'], items: folderRowsFor },
  newfolder: { head: ['note', 'new folder', 'name? a/b makes b inside a.'], items: newFolderRows },
  split: {
    head: ['plus', 'new split', 'words. like from:github.com. Backspace goes back.'],
    items: (q) => {
      const t = current() || S.open,
        out: Row[] = [];
      if (q) {
        out.push({ t: `New Split Inbox with: ${q}`, run: () => addSplit(q, q) });
      }
      if (t) {
        const a = (t.from.address || '').toLowerCase(),
          dom = a.split('@')[1];
        out.push({ t: `New Split Inbox with sender: ${a}`, run: () => addSplit(t.from.name || a, `from:${a}`) });
        if (dom) {
          out.push({ t: `New Split Inbox with domain: ${dom}`, run: () => addSplit(dom, `domain:${dom}`) });
        }
        (t.to || []).slice(0, 1).forEach((p) => {
          out.push({
            t: `New Split Inbox with recipient: ${p.address}`,
            run: () => addSplit(p.address, `to:${p.address}`),
          });
        });
        if (t.subject) {
          out.push({
            t: `New Split Inbox with subject: ${t.subject}`,
            run: () => addSplit(t.subject.slice(0, 30), `subject:"${t.subject.replace(/"/g, '')}"`),
          });
        }
      }
      return out;
    },
  },
  move: {
    head: ['forward', 'move to', 'folder?'],
    items: (q) => folderRows(q, 'move'),
  },
  copy: {
    head: ['lines', 'label', 'label?'],
    items: (q) => folderRows(q, 'copy'),
  },
  zero: {
    head: ['check', 'get me to zero', 'how old?'],
    items: (q) =>
      (
        [
          ['older than 1 day', 1],
          ['older than 1 week', 7],
          ['older than 2 weeks', 14],
          ['older than 1 month', 30],
          ['all of this split', 0],
        ] as [string, number][]
      )
        .map(([l, d]) => {
          const list = visible().filter((t) => !d || t.date < Date.now() - d * DAY);
          return {
            t: `Mark Done: ${l}`,
            lbl: `${list.length} conversation${list.length === 1 ? '' : 's'}`,
            run: () => {
              if (list.length) {
                void act('done', list);
              }
            },
          };
        })
        .filter((x) => !q || x.t.toLowerCase().includes(q.toLowerCase())),
  },
  date: {
    head: ['cal', 'jump to date', 'when? friday, dec 3, next week'],
    items: (q) => {
      const today = new Date(now()),
        opts: [string, number][] = [
          ['today', today.getTime()],
          ['tomorrow', today.getTime() + DAY],
          ['next week', (parseWhen('next week', today) as { start: number }).start],
        ];
      const typed = q ? parseWhen(q, today, 9) : null;
      if (typed) {
        opts.unshift([q, typed.start]);
      }
      return opts
        .filter(([l], i) => !q || (typed && i === 0) || l.startsWith(q.toLowerCase()))
        .map(([l, at]) => ({
          t: l,
          lbl: new Date(at).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }),
          run: () => {
            S.calDay = dayStart(at);
            M.calScroll = undefined;
            S.pane = 'calendar';
            LS.cache('pane', S.pane);
          },
        }));
    },
  },
  snippet: {
    head: ['pen', 'use snippet', 'which?'],
    items: (q) => {
      const all = snippets().map((sn) => ({
        t: sn.name,
        lbl: sn.text.replace(/\s+/g, ' ').slice(0, 40),
        run: () => useSnippet(sn),
      }));
      const ql = fold(q),
        hit = ql ? all.filter((x) => fold(`${x.t} ${x.lbl}`).includes(ql)) : all;
      return hit.length
        ? hit
        : [
            {
              t: snippets().length
                ? 'no snippet like that.'
                : 'no snippets yet. write a draft, then “Create Snippet from Draft”.',
              run: () => {},
            },
          ];
    },
  },
  snipname: {
    head: ['pen', 'new snippet', 'name?'],
    items: (q) => [
      {
        t: q ? `Save snippet: ${q}` : 'type a name, then Enter.',
        run: () => {
          if (q) {
            saveSnippet(q);
          }
        },
      },
    ],
  },
  attach: {
    head: ['mail', 'attach mail', 'which? maya, poster, grant'],
    items: (q) => {
      // ponytail: only the loaded folder's conversations; search the mailbox when that's too few.
      const ql = fold(q),
        have = S.todoForm?.mails ?? (S.eventForm?.id ? eventMails(S.eventForm) : (S.eventForm?.mails ?? []));
      return S.threads
        .filter(
          (t) =>
            !have.some((m) => sameMail(m, t)) && fold(`${t.subject} ${t.from?.name} ${t.from?.address}`).includes(ql),
        )
        .map((t) => ({
          t: t.subject || '(no subject)',
          lbl: `${firstOf(t.from)} · ${listDate(t.date)}`,
          run: () => attachMail(t),
        }));
    },
  },
  remind: {
    head: ['clock', 'remind when', `when? ${clock(8)}, 3 days, aug 7`],
    items: (q) => whenRows(q, remind),
  },
  later: {
    head: ['clock', 'send when', `when? ${clock(8)}, 3 days, aug 7`],
    items: (q) => whenRows(q, sendLater, false),
  },
  notehistory: {
    head: ['note', 'note history', 'pick one. it comes back beside the note, never over it.'],
    items: historyRows,
  },
};

export function paletteItems(q0: string | undefined): Row[] {
  const ov = S.overlay,
    mode = ov?.kind === 'cmd' ? ov.mode : '';
  let q = (q0 || '').trim();
  if (mode) {
    return PICKERS[mode].items(q);
  }
  q = q.toLowerCase();
  const dyn: Row[] = [
    ...customSplits().map((sp) => ({
      t: `Remove Split Inbox: ${sp.name}`,
      a: ['delete split', sp.q],
      run: () => removeSplit(sp.id),
    })),
    ...snippets().map((sn) => ({
      t: `Delete Snippet: ${sn.name}`,
      a: ['remove snippet', 'template'],
      run: () => {
        LS.set(
          'snippets',
          snippets().filter((x) => x.id !== sn.id),
        );
        toast('snippet gone.');
      },
    })),
  ];
  dyn.push(...(S.folders || []).map((f) => ({ t: `Go to ${f.path}`, run: () => gotoFolder(f) }))); // nested: Work/Archive
  if (S.screen === 'board') {
    const used = labels().filter((l) => todos().some((t) => t.labels.includes(l.id)));
    dyn.push(
      ...used.map((l) => ({
        t: `Filter Board: ${l.id}`,
        a: ['label', 'only'],
        run: () => {
          S.boardFilter = l.id;
        },
      })),
    );
    if (boardFilter()) {
      dyn.push({
        t: 'Show All Todos',
        a: ['clear filter', 'label'],
        run: () => {
          S.boardFilter = null;
        },
      });
    }
  }
  const ok = ORDER.flatMap((id) => (id === DYN ? dyn : [COMMANDS.find((c) => c.id === id) as Command])).filter(
    (c) => !c.when || c.when(),
  );
  if (!q) {
    // a narrow window has no key bar to say that a new dude is out: first here. Wide, Enter keeps its usual row
    const up = command('check-updates');
    return innerWidth <= 768 && updateSaid() ? [up, ...ok.filter((c) => c !== up)] : ok;
  }
  return ok.filter((c) => `${c.t} ${(c.a || []).join(' ')}`.toLowerCase().includes(q));
}

export function openPalette() {
  rememberCaret();
  openCmd();
  void ensureFolders();
}
