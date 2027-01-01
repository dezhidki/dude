// ---------- the ai: commands ----------
// Each sends what the window shows to the provider picked in settings and shows the plan it gets (aiview.tsx). None
// shows while ai is off. They have no inputs, so a plan never runs one.

import { aiOn } from '../ai.tsx';
import { clearAiHistory, startAi } from '../aiview.tsx';
import { S } from '../core.ts';
import { noteShut } from '../notesteps.ts';
import { table } from './command.ts';

/** the open note, one a plan can change */
const inNote = () => S.screen === 'notes' && !noteShut();
// when: late, as () => aiOn(): ai.tsx may not have loaded yet when this table is made (an import cycle)
const inThread = () => aiOn() && S.screen === 'thread' && !!S.open;

export const AI = table([
  {
    id: 'ai-ask',
    t: 'ai: Ask',
    a: ['question', 'llm'],
    when: () => aiOn(),
    run: () => startAi({ title: 'ai: Ask', prompt: 'The user asks: ', ask: 'ask what?' }),
  },
  {
    id: 'ai-fix-typos',
    t: 'ai: Fix Typos',
    a: ['spelling', 'llm'],
    when: () => aiOn() && (!!S.composer || inNote()),
    run: () =>
      startAi({
        title: 'ai: Fix Typos',
        prompt: inNote()
          ? 'Fix the spelling and typos in the open note, nothing else. Keep its wording, markdown marks, links, code, indents and line breaks. One change-note step with the whole fixed text.'
          : 'Fix the spelling and typos in the text of the mail being written, nothing else. Keep its wording, markdown marks and line breaks. One change-text step with the whole fixed text.',
      }),
  },
  {
    id: 'ai-event-from-mail',
    t: 'ai: Event From Mail',
    a: ['calendar', 'llm'],
    when: inThread,
    run: () =>
      startAi({
        title: 'ai: Event From Mail',
        prompt:
          'Make the event, or the series, that the open mail describes. If the details are in its files, read them first.',
      }),
  },
  {
    id: 'ai-todo-from-mail',
    t: 'ai: Todo From Mail',
    a: ['task', 'llm'],
    when: inThread,
    run: () =>
      startAi({
        title: 'ai: Todo From Mail',
        prompt:
          'Make one todo from the open mail, its mail set to the open conversation. Its day: the one the mail names, else today.',
      }),
  },
  {
    id: 'ai-summarize',
    t: 'ai: Summarize',
    a: ['tldr', 'llm'],
    when: inThread,
    run: () =>
      startAi({
        title: 'ai: Summarize',
        prompt: 'Summarize the open conversation in a few lines. Answer only, no steps.',
      }),
  },
  {
    id: 'ai-draft-reply',
    t: 'ai: Draft Reply',
    a: ['answer', 'llm'],
    when: inThread,
    run: () =>
      startAi({
        title: 'ai: Draft Reply',
        prompt:
          'Draft a reply to the open mail as a reply step. No send step unless the line below says to send. The reply says: ',
        ask: 'reply says what?',
        also: ['send'], // the reply step makes the draft send needs
        words: true,
      }),
  },
  {
    id: 'ai-clear-history',
    t: 'ai: Clear History',
    a: ['forget', 'llm'],
    when: () => aiOn(),
    run: clearAiHistory,
  },
]);
