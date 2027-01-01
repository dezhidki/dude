// The notes' live view (livemarks.ts, app/noteimages.ts): markdown drawn as what it means, its raw marks shown only
// where the user edits. The mail's writing box never uses it.
import type { EditorState } from '@codemirror/state';
import type { ViewUpdate } from '@codemirror/view';

/** whether from..to shows as written: the box is edited, and a selection touches it. Reading, nothing does */
export const raw = (s: EditorState, from: number, to: number): boolean =>
  !s.readOnly && s.selection.ranges.some((r) => r.from <= to && r.to >= from);

/** whether raw's answers may have changed: what hangs on it is drawn again */
export const rawMoved = (u: ViewUpdate): boolean =>
  u.docChanged || u.selectionSet || u.startState.readOnly !== u.state.readOnly;
