// ---------- the ai: commands ----------
// Each sends what the window shows to the provider picked in settings and shows the plan it gets (aiview.tsx). None
// shows while ai is off. They have no inputs, so a plan never runs one.

import { aiOn } from '../ai.tsx';
import { startAi } from '../aiview.tsx';
import { table } from './command.ts';

export const AI = table([
  {
    id: 'ai-ask',
    t: 'ai: Ask',
    a: ['question', 'llm'],
    when: () => aiOn(), // late: ai.tsx may not have loaded yet when this table is made (an import cycle)
    run: () => startAi({ title: 'ai: Ask', prompt: 'The user asks: ', ask: 'ask what?' }),
  },
]);
