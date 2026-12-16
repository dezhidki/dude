// ---------- app commands ----------
// What works on any screen: undo, settings, themes, notifications, the keys sheet, signing out.

import { undo } from '../actions.ts';
import { forget, keepForLater } from '../compose.ts';
import { B, change, MOD, S, setBackend, setTheme, toast } from '../core.ts';
import { renderLayer } from '../layer.tsx';
import { render } from '../render.tsx';
import { openSettings, SET, setSetting } from '../settings.tsx';
import { table } from './command.ts';

export const APP = table([
  { id: 'undo', t: 'Undo', k: ['Z'], run: () => undo() },
  {
    id: 'settings',
    t: 'Settings',
    k: [MOD, ','],
    a: ['preferences', 'signature', 'signatures', 'undo send', 'theme'],
    run: () => openSettings(),
  },
  {
    id: 'theme-carbon',
    t: 'Set Theme: Carbon',
    a: ['dark theme', 'dark mode', 'appearance'],
    run: () => setTheme(true),
  },
  {
    id: 'theme-light',
    t: 'Set Theme: Light',
    a: ['light theme', 'light mode', 'snow', 'appearance'],
    run: () => setTheme(false),
  },
  ...(
    [
      ['important', 'Important Only'],
      ['all', 'All Mail'],
      ['off', 'Off'],
    ] as const
  ).map(([v, l]) => ({
    id: `notifications-${v}`,
    t: `Notifications: ${l}`,
    a: ['notification settings', 'alerts'],
    when: () => (SET().notify || 'important') !== v,
    run: () => {
      setSetting('notify', v);
      toast(`notifications ${v}.`);
    },
  })),
  {
    id: 'keyboard-shortcuts',
    t: 'Keys',
    k: ['?'],
    a: ['help', 'keyboard shortcuts'],
    run: () => {
      S.overlay = { kind: 'keys' };
      renderLayer();
    },
  },
  {
    id: 'sign-out',
    t: 'Sign Out',
    a: ['logout', 'account'],
    when: () => !B.demo,
    run: async () => {
      const email = S.account?.email ?? '';
      keepForLater('out'); // all at once with what follows: no send goes and nothing is written meanwhile
      change(() => {
        forget();
        S.account = null;
        S.screen = 'signin';
        S.more = false;
        render();
      });
      await B.signOut(email);
    },
  },
  {
    id: 'leave-demo',
    t: 'Leave Demo',
    when: () => !!B.demo,
    run: () => {
      keepForLater('out');
      change(() => {
        if (window.mail) {
          setBackend(window.mail);
        }
        forget();
        S.account = null;
        S.screen = 'signin';
        S.more = false;
        render();
      });
    },
  },
]);
