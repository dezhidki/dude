// A note's live view: its marks drawn as what they mean (bold is bold, a task has a checkbox), each raw only while it is
// edited (live.ts raw). What is drawn where comes from the looks worker (looks-worker.ts liveRuns); till its answer to
// an edit, the last one, moved with it. Nothing here changes the text but a tick.
import { Facet, type Range } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate, WidgetType } from '@codemirror/view';
import { looks, PER_LINE, wantsLive } from './editor.ts';
import { holdStill, raw, rawMoved } from './live.ts';
import type { Drawn } from './looks-worker.ts';

/** whether this note's checkboxes take a tick (one read only, in the trash or gone elsewhere: no) */
export const boxLive = Facet.define<boolean, boolean>({ combine: (v) => v.includes(true) });

/** the box whose mark (its space or x) is at `at` ticked, or unticked; the caret stays */
export function tick(v: EditorView, at: number) {
  const on = v.state.sliceDoc(at, at + 1) !== ' ';
  v.dispatch({ changes: { from: at, to: at + 1, insert: on ? ' ' : 'x' }, userEvent: 'input' });
}

class Glyph extends WidgetType {
  cls: string;
  text: string;
  constructor(cls: string, text: string) {
    super();
    this.cls = cls;
    this.text = text;
  }
  override eq(o: Glyph) {
    return o.cls === this.cls;
  }
  override toDOM() {
    const el = document.createElement('span');
    el.className = this.cls;
    el.textContent = this.text;
    return el;
  }
  override ignoreEvent() {
    return false; // a click on it is the text's
  }
}
class Box extends WidgetType {
  on: boolean;
  live: boolean;
  name: string;
  constructor(on: boolean, live: boolean, name: string) {
    super();
    this.on = on;
    this.live = live;
    this.name = name;
  }
  override eq(o: Box) {
    return o.on === this.on && o.live === this.live && o.name === this.name;
  }
  override updateDOM(el: HTMLElement) {
    const b = el.firstChild as HTMLInputElement;
    b.checked = this.on;
    b.disabled = !this.live;
    b.setAttribute('aria-label', this.name);
    return true;
  }
  override toDOM(v: EditorView) {
    const el = document.createElement('label'), // the whole of it takes the click
      b = document.createElement('input');
    el.className = 'cm-box';
    b.type = 'checkbox';
    b.tabIndex = -1; // Tab picks it (noteacts.ts picks), and the keys stay the note's
    el.append(b);
    el.addEventListener('mousedown', (e) => e.preventDefault()); // the focus and the caret stay where they are
    b.addEventListener('change', () => {
      const from = v.posAtDOM(el);
      tick(v, from + v.state.sliceDoc(from, v.state.doc.lineAt(from).to).indexOf('[') + 1);
    });
    this.updateDOM(el);
    return el;
  }
}
const DRAW: Record<Exclude<Drawn, 'box'>, Decoration> = {
  hide: Decoration.replace({}),
  bullet: Decoration.replace({ widget: new Glyph('cm-bullet', '•') }),
  bar: Decoration.replace({ widget: new Glyph('cm-bar', '') }),
  rule: Decoration.replace({ widget: new Glyph('cm-rule', '') }),
};
/** a list item's line, by how deep it is (looks-worker.ts LI_MAX): its words in a column, a wrapped line under them */
const ITEM = [1, 2, 3, 4, 5, 6].map((d) => Decoration.line({ class: 'cm-li', attributes: { style: `--d: ${d}` } }));
const LOOK = new Map<string, Decoration>();
const lookOf = (cls: string) => {
  const d = LOOK.get(cls) ?? Decoration.mark({ class: cls });
  LOOK.set(cls, d);
  return d;
};
/** a task's words, for its checkbox's name */
const words = (s: string) =>
  s
    .replace(/\]\([^()\s]*\)|[*_~`[\]]/g, '')
    .trim()
    .slice(0, 200) || 'task';

const drawn = ViewPlugin.fromClass(
  class {
    at: Int32Array = new Int32Array(); // looks-worker.ts Marks.live
    cls: string[] = [];
    decorations: DecorationSet = Decoration.none;
    waits = true; // no answer yet: the note is not shown, so its raw marks don't flash (style.css .cm-wait)
    update(u: ViewUpdate) {
      let got = false;
      if (u.docChanged) {
        this.move(u);
      }
      for (const e of u.transactions.flatMap((tr) => tr.effects)) {
        if (e.is(looks)) {
          this.at = e.value?.live ?? new Int32Array();
          this.cls = e.value?.cls ?? [];
          this.waits = false;
          got = true;
        }
      }
      if (got || rawMoved(u) || u.viewportChanged || u.startState.facet(boxLive) !== u.state.facet(boxLive)) {
        this.decorations = this.draw(u.view);
      }
    }
    // the last answer moved with an edit: a piece never grows at its ends, what shows it raw does
    move(u: ViewUpdate) {
      let first = Infinity;
      u.changes.iterChangedRanges((from) => {
        first = Math.min(first, from);
      });
      const a = this.at;
      for (let i = 0; i < a.length; i++) {
        const k = i % 5,
          p = a[i] as number;
        if (k < 4 && p >= first) {
          a[i] = u.changes.mapPos(p, k === 0 || k === 3 ? 1 : -1);
        }
      }
    }
    /** the pieces starting in from..to, in order, till fn says false */
    each(from: number, to: number, fn: (from: number, to: number, cls: string, i: number) => boolean | undefined) {
      const a = this.at;
      let lo = 0,
        hi = a.length / 5;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if ((a[mid * 5] as number) < from) {
          lo = mid + 1;
        } else {
          hi = mid;
        }
      }
      for (let i = lo * 5; i < a.length && (a[i] as number) <= to; i += 5) {
        if (fn(a[i] as number, a[i + 1] as number, this.cls[a[i + 4] as number] as string, i) === false) {
          return;
        }
      }
    }
    draw(v: EditorView): DecorationSet {
      const out: Range<Decoration>[] = [],
        s = v.state;
      for (const { from, to } of v.visibleRanges) {
        for (let p = from; p <= to; ) {
          const l = s.doc.lineAt(p),
            hi = Math.min(l.to, to);
          let n = 0;
          this.each(l.from, hi, (f, t, cls, i) => {
            if (t <= Math.max(f, from) || t > l.to) {
              return; // off screen, or broken by an edit: the next answer draws it
            }
            const x = this.at[i + 2] as number,
              y = this.at[i + 3] as number;
            if (cls === 'md-done') {
              if (/x/i.test(s.sliceDoc(y - 2, y - 1))) {
                out.push(lookOf(cls).range(f, t));
              }
            } else if (cls.startsWith('md-li')) {
              out.push(ITEM[Number(cls.slice(5)) - 1].range(l.from));
              if (raw(s, x, y) || /\d/.test(s.sliceDoc(f, f + 1))) {
                out.push(lookOf('md-mk').range(f, t)); // as written; a bullet or a box is as wide itself
              }
            } else if (cls.startsWith('md-')) {
              out.push(lookOf(cls).range(f, t));
            } else if (!raw(s, x, y)) {
              if (cls !== 'box') {
                out.push(DRAW[cls as keyof typeof DRAW].range(f, t));
              } else if (isBox(v, t)) {
                const box = new Box(
                  s.sliceDoc(t - 2, t - 1) !== ' ',
                  s.facet(boxLive),
                  words(s.sliceDoc(t, Math.min(l.to, t + 400))),
                );
                out.push(Decoration.replace({ widget: box }).range(f, t));
              }
            }
            return ++n < PER_LINE ? undefined : false;
          });
          p = l.to + 1;
        }
      }
      return Decoration.set(out, true);
    }
  },
  {
    decorations: (p) => p.decorations,
    provide: (p) => EditorView.editorAttributes.of((v) => ((v.plugin(p)?.waits ?? true) ? { class: 'cm-wait' } : null)),
  },
);
/** whether a box still ends at `to` (an edit not answered yet may have broken it) */
const isBox = (v: EditorView, to: number) => /^\[[ x]\]$/i.test(v.state.sliceDoc(to - 3, to));

/** the checkboxes a note shows that take a tick, in order: each one's mark is two before its end */
export function boxes(v: EditorView): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  if (v.state.facet(boxLive)) {
    v.plugin(drawn)?.each(0, v.state.doc.length, (from, to, cls) => {
      if (cls === 'box' && isBox(v, to)) {
        out.push({ from, to });
      }
      return undefined;
    });
  }
  return out;
}

/** a note's box: after setup, so its looks wrap the marks' */
export const liveMarks = [wantsLive.of(true), holdStill, drawn];
