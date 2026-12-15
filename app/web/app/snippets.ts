// ---------- snippets ----------

import { onSettled } from 'solid-js';
import { edOf } from '../editor.ts';
import { toPeople } from '../reply.ts';
import { scheduleDraftSave, startCompose } from './compose.ts';
import { change, firstOf, LS, layer, root, S, toast } from './core.ts';
import { openCmd } from './layer.tsx';
import { render } from './render.tsx';
import { sigBlock } from './settings.tsx';

// Snippets: saved bits of text; {first_name} becomes the first person's first name.
/** a saved bit of text */
interface Snippet {
  id: string;
  name: string;
  text: string;
  subject?: string;
}

export const snippets = () => LS.get<Snippet[]>('snippets', []);

const textBox = () => edOf(root.querySelector('[data-c="text"]') || layer.querySelector('[data-c="text"]'));

export function rememberCaret() {
  const at = textBox()?.caret();
  if (S.composer && at !== undefined) {
    S.composer.caret = at;
  }
}

export function snippetPick() {
  rememberCaret();
  openCmd('snippet');
}

export function saveSnippet(name: string) {
  const c = S.composer;
  if (!c) {
    return;
  }
  const sig = sigBlock().trim();
  let text = c.text;
  if (sig && text.includes(sig)) {
    text = text.slice(0, text.lastIndexOf(sig));
  }
  LS.set('snippets', [
    ...snippets().filter((x) => x.name !== name),
    { id: `sn${Date.now()}`, name, text: text.trim(), subject: c.mode === 'new' ? c.subject : '' },
  ]);
  toast([`snippet “${name}” saved. `, ';', ' use.']);
}

export function useSnippet(sn: Snippet) {
  if (!S.composer) {
    if (S.screen === 'thread' && S.msgs.length) {
      startCompose('reply');
    } else {
      startCompose('new');
    }
  }
  const c = S.composer;
  if (!c) {
    return;
  }
  const body = sn.text.replace(/\{first_?name\}/gi, firstOf(toPeople(c.to)[0]));
  const at = Math.min(c.caret ?? 0, c.text.length);
  c.text = c.text.slice(0, at) + body + c.text.slice(at);
  if (!c.subject && sn.subject) {
    c.subject = sn.subject;
  }
  render();
  scheduleDraftSave();
  onSettled(() => {
    const ed = textBox();
    if (ed) {
      ed.focus(at + body.length); // the box has the text: editor() pushes it in while drawing
      change(() => {
        c.caret = at + body.length;
      });
    }
  });
}
