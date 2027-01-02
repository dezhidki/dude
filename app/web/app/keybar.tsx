// The key bar at the bottom of every screen: what the keys do to what is selected, each a button too. In mail, done,
// remind and compose keep their places; what depends on the mail comes after the line. Phones have the tab bar.

import { createMemo, For } from 'solid-js';
import { backFromDone } from './actions.ts';
import { type CommandId, keyRow, tip } from './commands.ts';
import { M, S, ticks, todoShown } from './core.ts';
import { current } from './data.ts';
import { press } from './events.ts';
import { inviteForKeys } from './invites.ts';
import { Keys } from './layer.tsx';
import { openUpdates, updateSaid } from './updates.tsx';

/** a button of the bar: what it runs, its word, and the row its key is read from when it runs no command */
interface Act {
  id: Parameters<typeof press>[0];
  word?: string;
  key?: Parameters<typeof tip>[0];
  /** a line before it */
  cut?: boolean;
}

const mail = (): Act[] => [
  { id: 'mark-done', word: backFromDone() ? 'not done' : 'done' },
  { id: 'remind-me', word: 'remind' },
  { id: 'compose', word: 'compose' },
];
const MOVE: Act[] = [{ id: 'today', word: 'today' }, { id: 'previous-week' }, { id: 'next-week', word: 'week' }];

/** the answers of the invitation Y, M and N take; none without one */
function answers(): Act[] {
  return inviteForKeys()
    ? (['yes', 'maybe', 'no'] as const).map((x) => ({ id: `rsvp-${x}`, word: x, cut: x === 'yes' }))
    : [];
}

function acts(): Act[] {
  ticks(); // M.undo is outside the store
  const undo: Act[] = M.undo.some((x) => !('note' in x)) ? [{ id: 'undo', word: 'undo' }] : [];
  const forms = S.screen !== 'notes' && S.screen !== 'settings'; // those two show no form beside them
  if (forms && S.eventForm) {
    const close: Act = { id: 'cancel-event', word: 'close', key: 'back' };
    return S.eventForm.kind === 'theirs'
      ? [
          { id: 'rsvp-event-yes', word: 'yes' },
          { id: 'rsvp-event-maybe', word: 'maybe' },
          { id: 'rsvp-event-no', word: 'no' },
          close,
        ]
      : [{ id: 'save-event', word: 'save' }, close];
  }
  if (forms && todoShown()) {
    return [
      { id: 'save-todo', word: 'save' },
      { id: 'close-todo', word: 'close', key: 'back' },
    ];
  }
  if (S.composer && (S.screen === 'thread' || S.screen === 'compose')) {
    return [
      { id: 'send', word: 'send' },
      { id: 'send-later', word: 'later' },
      { id: 'discard-draft', word: 'discard' },
    ];
  }
  switch (S.screen) {
    case 'thread': {
      const inv = answers(),
        plain = !S.msgs[S.focus]?.draft && S.expanded.has(S.focus); // else Enter opens it, or goes on with the draft
      if (inv.length) {
        return [...mail(), ...inv, ...(plain ? [{ id: 'reply-all', word: 'reply all', cut: true } as Act] : [])];
      }
      return [
        ...mail(),
        ...(plain ? [{ id: 'reply-all', word: 'reply all', cut: true } as Act] : []),
        { id: 'reply', word: 'reply', cut: !plain },
        { id: 'forward', word: 'forward' },
        { id: 'todo-from-mail', word: 'todo' },
        { id: 'create-event', word: 'event' },
      ];
    }
    case 'list':
      return current() ? [...mail(), ...answers()] : [{ id: 'compose', word: 'compose' }, ...undo];
    case 'calendar':
      return [{ id: 'create-event', word: 'event' }, ...MOVE];
    case 'board':
      return [{ id: 'create-todo', word: 'todo' }, ...MOVE];
    case 'notes':
      if (!S.notes?.dir) {
        return [];
      }
      if (S.notes.edit) {
        return [
          { id: 'stop-note', word: 'stop', key: 'back' },
          { id: 'open-note', word: 'open' },
        ];
      }
      return [
        { id: 'create-note', word: 'note' },
        { id: 'search-notes', word: 'search' },
        { id: 'open-note', word: 'open' },
      ];
    case 'settings':
      return [{ id: 'close-settings', word: 'back', key: 'back' }];
    case 'search':
      return [{ id: 'close-search', word: 'back', key: 'back' }];
    default:
      return [];
  }
}

function Button(props: { a: Act; narrow?: boolean }) {
  const key = () => props.a.key ?? (props.a.id as CommandId);
  return (
    <button
      class={{ cut: !!props.a.cut }}
      data-k={props.a.id}
      title={tip(key())}
      aria-label={tip(key())}
      onMouseDown={(e) => e.preventDefault()} // the field you write in keeps the focus
      onClick={(e) => press(props.a.id)(e)}
    >
      <span class="ks">
        <Keys k={keyRow(key()).k} />
      </span>
      {props.a.word ? <span class={{ w: !!props.narrow }}>{props.a.word}</span> : null}
    </button>
  );
}

export function KeyBar() {
  const all = createMemo(acts);
  return (
    <footer class="keybar">
      <div class="here">
        {S.screen === 'list' && S.picked.size ? <span class="n">{`${S.picked.size} picked`}</span> : null}
        {/* by place, not by act: a cap that is down stays down when the act under it changes */}
        <For each={all()} keyed={false}>
          {(a) => <Button a={a()} />}
        </For>
      </div>
      {updateSaid() ? (
        <button
          class="upd-out"
          data-k="update"
          title="Show Update"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => void openUpdates(true)}
        >
          {updateSaid()}
        </button>
      ) : null}
      <span class="me">{S.account?.email || ''}</span>
      <Button a={{ id: 'cmd', word: 'command', key: 'command' }} narrow />
      <Button a={{ id: 'keyboard-shortcuts', word: 'keys' }} narrow />
    </footer>
  );
}

// a keycap on screen goes down with its key and comes up with it. By hand, not by state: no redraw for a key held
const CAPS: Record<string, string> = { Control: 'Ctrl', Meta: '⌘', Escape: 'Esc', ArrowUp: '↑', ArrowDown: '↓' };
const up = () => {
  for (const c of document.querySelectorAll('.key.down')) {
    c.classList.remove('down');
  }
};
document.addEventListener(
  'keydown',
  (e) => {
    const k = (CAPS[e.key] ?? e.key).toLowerCase(),
      t = e.target as HTMLElement;
    if (!e.ctrlKey && !e.metaKey && e.key.length === 1 && (t.isContentEditable || /INPUT|TEXTAREA/.test(t.tagName))) {
      return; // a letter typed is no key pressed
    }
    for (const c of document.querySelectorAll('.keybar .key, .logo .key, .btn-main .key')) {
      if (c.textContent?.toLowerCase() === k) {
        c.classList.add('down');
      }
    }
  },
  true,
);
document.addEventListener('keyup', up, true);
window.addEventListener('blur', up);
