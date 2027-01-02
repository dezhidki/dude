// ---------- app commands ----------
// What works on any screen: undo, settings, themes, notifications, the keys sheet, signing out.

import { errText } from '../../errors.ts';
import { undo } from '../actions.ts';
import { testAi } from '../ai.tsx';
import { B, change, MOD, S, setBackend, setTheme, toast } from '../core.ts';
import { forget, keepForLater } from '../send.ts';
import { openSettings, SET, setSetting } from '../settings.tsx';
import { openUpdates } from '../updates.tsx';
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
    },
  },
  {
    id: 'check-updates',
    t: 'Check for Updates',
    a: ['version', 'upgrade', 'changelog', 'release notes', 'what is new', 'about'],
    when: () => !!window.updates,
    run: () => openUpdates(),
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
      });
      try {
        await B.signOut(email);
      } catch (e) {
        toast(`sign-out not saved: ${errText(e)}. ${email} back at next start.`, 8000);
      }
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
      });
    },
  },
  // settings' try button: one small ai run, never a palette row (the ai: commands come in phase 3)
  { id: 'ai-test', t: 'ai: Test', when: () => false, run: () => testAi() },
]);
