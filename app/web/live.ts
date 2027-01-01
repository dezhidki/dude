// The notes' live view (livemarks.ts, app/noteimages.ts): markdown drawn as what it means, its raw marks shown only
// where the user edits. The mail's writing box never uses it.
import { type EditorSelection, type EditorState, type Extension, StateEffect, StateField } from '@codemirror/state';
import { type EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view';

// The mouse's button down: the selection as it was then, which raw goes by till the button is up. Marks that showed or hid
// under a pressed mouse would move the text from under it.
const press = StateEffect.define<boolean>();
const held = StateField.define<EditorSelection | null>({
  create: () => null,
  update(was, tr) {
    for (const e of tr.effects) {
      if (e.is(press)) {
        return e.value ? tr.startState.selection : null;
      }
    }
    return was && tr.docChanged ? was.map(tr.changes) : was;
  },
});
const UP = ['mouseup', 'dragend', 'blur'] as const; // a drag of the selection, or the window left, ends with no mouseup
/** raw's answers hold still while the mouse's button is down */
export const holdStill: Extension = [
  held,
  ViewPlugin.fromClass(
    class {
      view: EditorView;
      up = () => {
        if (this.view.state.field(held)) {
          this.view.dispatch({ effects: press.of(false) });
        }
      };
      constructor(v: EditorView) {
        this.view = v;
        for (const t of UP) {
          window.addEventListener(t, this.up);
        }
      }
      destroy() {
        for (const t of UP) {
          window.removeEventListener(t, this.up);
        }
      }
    },
    {
      eventObservers: {
        mousedown: (e, v) => {
          if (e.button === 0) {
            v.dispatch({ effects: press.of(true) }); // another button's menu can take its mouseup
          }
        },
      },
    },
  ),
];

/** whether from..to shows as written: the box is edited, and a selection touches it. Reading, nothing does */
export const raw = (s: EditorState, from: number, to: number): boolean =>
  !s.readOnly && (s.field(held, false) ?? s.selection).ranges.some((r) => r.from <= to && r.to >= from);

/** whether raw's answers may have changed (at a view's update, or a transaction): what hangs on it is drawn again */
export const rawMoved = (u: Pick<ViewUpdate, 'docChanged' | 'startState' | 'state'>): boolean =>
  u.docChanged ||
  !u.startState.selection.eq(u.state.selection) ||
  u.startState.field(held, false) !== u.state.field(held, false) ||
  u.startState.readOnly !== u.state.readOnly;
