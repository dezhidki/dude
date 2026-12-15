// ---------- app commands ----------
// What works on any screen: undo, settings, themes, notifications, the keys sheet, signing out.

import { undo } from '../actions.ts';
import { B, change, MOD, S, setBackend, setTheme, toast } from '../core.ts';
import { renderLayer } from '../layer.tsx';
import { render } from '../render.tsx';
import { openSettings, SET, setSetting } from '../settings.tsx';
import { table } from './command.ts';

export const APP = table([
  { id: 'undo', t: 'Undo', k: ['Z'], run: () => undo() },
  {
    id: 'switch-theme',
    t: 'Switch Theme',
    a: ['dark', 'light', 'carbon', 'appearance'],
    run: () => setTheme(!document.documentElement.classList.contains('carbon')),
  },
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
    a: ['dark theme', 'dark mode'],
    run: () => setTheme(true),
  },
  {
    id: 'theme-light',
    t: 'Set Theme: Light',
    a: ['light theme', 'light mode', 'snow'],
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
    t: 'Keyboard Shortcuts',
    k: ['?'],
    a: ['help', 'keys'],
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
      await B.signOut(S.account?.email ?? '');
      change(() => {
        S.account = null;
        S.screen = 'signin';
        S.more = false;
        render();
      });
    },
  },
  {
    id: 'leave-demo',
    t: 'Leave Demo',
    when: () => !!B.demo,
    run: () => {
      if (window.mail) {
        setBackend(window.mail);
      }
      S.account = null;
      S.screen = 'signin';
      S.more = false;
      render();
    },
  },
]);
