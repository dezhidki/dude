// Pictures in a note: ![[name]] and ![words](address) drawn as the picture, their text shown where the user edits, the
// picture below it then; and pictures pasted, dropped or picked, saved in the folder and drawn. What a picture is and
// which file it names is notelinks.ts.
import { isolateHistory } from '@codemirror/commands';
import { type EditorState, type Range, StateEffect, StateField } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, WidgetType } from '@codemirror/view';
import { untrack } from 'solid-js';
import { raw } from '../live.ts';
import { type Pic, pictureKind, pictureLink, picturesIn, resolve, safeName, titleOf } from '../notelinks.ts';
import { change, S, toast } from './core.ts';
import { applyDiff, edited, N, nm, noteErr } from './notes.ts';

// ---------- a picture's bytes ----------

/** pictures read from the folder, by key (keyOf), the one used longest ago first */
const kept = new Map<string, { url: string; size: number }>();
/** the ones on their way */
const coming = new Map<string, Promise<string>>();
const KEEP = 100 * 1048576; // the bytes kept: past them, the one used longest ago is read again when it shows next
/** a picture's key: another one when its bytes change, or in another folder */
const keyOf = (path: string, stamp: string) => `${nm.epoch} ${stamp} ${path}`;

const TYPE: Record<string, string> = { jpg: 'jpeg', svg: 'svg+xml' };
function forget(key: string) {
  URL.revokeObjectURL(kept.get(key)?.url ?? '');
  kept.delete(key);
}

/** the picture's blob: address, at once when kept (so it never blinks as it is drawn again) */
function srcOf(key: string, path: string): string | Promise<string> {
  const k = kept.get(key);
  if (k) {
    kept.delete(key);
    kept.set(key, k);
    return k.url;
  }
  let p = coming.get(key);
  if (!p) {
    p = N.image(path)
      .then((b) => {
        const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase(),
          url = URL.createObjectURL(new Blob([b], { type: `image/${TYPE[ext] ?? ext}` }));
        kept.set(key, { url, size: b.length });
        let all = 0;
        for (const x of kept.values()) {
          all += x.size;
        }
        for (const [old, x] of kept) {
          if (all <= KEEP || old === key) {
            break;
          }
          all -= x.size;
          forget(old);
        }
        return url;
      })
      .finally(() => coming.delete(key));
    coming.set(key, p);
  }
  return p;
}

// ---------- drawn ----------

/** the last picture of each lot added, by path: scrolled into view once it has its height */
const fresh = new Set<string>();

/** a picture as drawn: key names its bytes ('': no such file) */
class Picture extends WidgetType {
  pic: Pic;
  path: string | null;
  key: string;
  constructor(pic: Pic, path: string | null, key: string) {
    super();
    this.pic = pic;
    this.path = path;
    this.key = key;
  }
  override eq(o: Picture) {
    const a = this.pic,
      b = o.pic;
    return this.key === o.key && a.target === b.target && a.url === b.url && a.width === b.width && a.alt === b.alt;
  }
  toDOM(v: EditorView) {
    const box = document.createElement('span'),
      img = document.createElement('img'),
      name = this.pic.url ?? this.pic.target ?? '',
      no = (why = '') => {
        box.className = 'nt-nopic';
        box.textContent = `no picture: ${name}.${why && ` ${why}`}`;
        v.requestMeasure();
      };
    box.className = 'nt-pic';
    img.alt = this.pic.alt || name;
    img.draggable = false; // dragged in the note, it would be dropped as a new one
    img.referrerPolicy = 'no-referrer';
    if (this.pic.width) {
      img.width = this.pic.width;
    }
    img.onload = () => {
      v.requestMeasure();
      if (this.path !== null && fresh.delete(this.path)) {
        box.scrollIntoView({ block: 'nearest' });
      }
    };
    img.onerror = () => no('broken, or not reached.');
    box.append(img);
    if (this.pic.url) {
      if (/^https:/i.test(this.pic.url)) {
        img.src = this.pic.url;
      } else {
        no('https only.');
      }
    } else if (this.path === null) {
      no();
    } else {
      const src = srcOf(this.key, this.path);
      if (typeof src === 'string') {
        img.src = src;
      } else {
        src.then(
          (u) => {
            img.src = u;
          },
          (e) => no(noteErr(e)),
        );
      }
    }
    return box;
  }
  override ignoreEvent() {
    return false; // a click on it edits there, as on text
  }
}

/** the folder's pictures and the open note, as they are now: picturesChanged draws again when they change */
const now = () => untrack(() => ({ images: { ...S.notes?.images }, at: S.notes?.open ?? '' }));

/** which file a picture in the open note is, and its key */
type Find = (p: Pic) => [path: string | null, key: string];
function finder(): Find {
  const { images, at } = now(),
    name = (p: string) => p.slice(p.lastIndexOf('/') + 1).toLowerCase(),
    named = Map.groupBy(Object.keys(images), name); // resolve only ever finds one of the same name
  return (p) => {
    const path = resolve(p, at, named.get(name(p.target ?? '')) ?? [], '');
    return [path, path === null ? '' : keyOf(path, images[path])];
  };
}

function draw(s: EditorState, pics: readonly Pic[], find: Find): DecorationSet {
  const out: Range<Decoration>[] = [];
  for (const p of pics) {
    const widget = new Picture(p, ...find(p));
    out.push(
      raw(s, p.from, p.to)
        ? Decoration.widget({ widget, block: true, side: 1 }).range(s.doc.lineAt(p.to).to)
        : Decoration.replace({ widget }).range(p.from, p.to),
    );
  }
  return Decoration.set(out, true);
}

/** draw again: the folder's pictures changed, or the mouse was let go */
const again = StateEffect.define<null>();
// A field, not a view plugin: only a field may put a picture on lines of its own. It makes DOM, and so reads bytes, only
// for the pictures near the screen
const drawn = StateField.define<{ pics: readonly Pic[]; find: Find; deco: DecorationSet }>({
  create(s) {
    const pics = picturesIn(s.doc.toString()),
      find = finder();
    return { pics, find, deco: draw(s, pics, find) };
  },
  // ponytail: the whole note read at each change, as its links are (notes.tsx wikiLinks)
  update(was, tr) {
    const asked = tr.effects.some((e) => e.is(again)),
      // a mouse still down: text that came or went under it would select more than it was moved over
      moved = tr.selection && !tr.isUserEvent('select.pointer');
    if (!asked && !moved && !tr.docChanged && !tr.reconfigured) {
      return was;
    }
    const pics = tr.docChanged ? picturesIn(tr.newDoc.toString()) : was.pics,
      find = asked ? finder() : was.find;
    return { pics, find, deco: draw(tr.state, pics, find) };
  },
  provide: (f) => EditorView.decorations.from(f, (x) => x.deco),
});

/** the folder's pictures or the open note's place changed: each picture found again, those gone or changed let go */
export function picturesChanged(v: EditorView) {
  const keys = new Set(Object.entries(now().images).map(([p, stamp]) => keyOf(p, stamp)));
  for (const key of [...kept.keys()]) {
    if (!keys.has(key)) {
      forget(key);
    }
  }
  v.dispatch({ effects: again.of(null) });
}

// ---------- added ----------

/** where pictures on their way go: moved as the text changes, gone with the note's state when another note opens */
interface Hole {
  id: number;
  from: number;
  to: number;
  /** the text selected there then, which they replace */
  was: string;
}
let lastHole = 0;
const dig = StateEffect.define<Hole>(),
  fill = StateEffect.define<number>();
const holes = StateField.define<readonly Hole[]>({
  create: () => [],
  update(was, tr) {
    let out = was;
    if (tr.docChanged && out.length) {
      out = out.map((h) => ({ ...h, from: tr.changes.mapPos(h.from), to: tr.changes.mapPos(h.to) }));
    }
    for (const e of tr.effects) {
      if (e.is(dig)) {
        out = [...out, e.value];
      } else if (e.is(fill)) {
        out = out.filter((h) => h.id !== e.value);
      }
    }
    return out;
  },
});

const PIC_MAX = 20 * 1048576; // main's cap too: one over it is not read here at all
const PASTED = 'image.png'; // the name the browser gives a picture with no file (a screenshot)

/** pictures saved in the folder's images/, then drawn in the note at from..to, all in one step for undo. A note left
 * meanwhile gets none of them (said); one that fails is said, the others go in */
async function addPictures(v: EditorView, files: readonly File[], from: number, to = from) {
  const note = S.notes?.open;
  if (!note) {
    return;
  }
  const id = ++lastHole,
    epoch = nm.epoch,
    saved: string[] = [],
    failed: string[] = [];
  v.dispatch({ effects: dig.of({ id, from, to, was: v.state.sliceDoc(from, to) }) });
  for (const f of files) {
    const fail = (why: string) => failed.push(files.length > 1 ? `${f.name}: ${why}` : why);
    if (f.size > PIC_MAX) {
      fail('too big. 20 mb max.');
      continue;
    }
    try {
      const bytes = new Uint8Array(await f.arrayBuffer()),
        kind = pictureKind(bytes);
      if (!kind) {
        fail('only png, jpg, gif, webp, avif, bmp.');
        continue;
      }
      if (epoch !== nm.epoch) {
        break; // another folder now
      }
      const name = f.name === PASTED ? titleOf(note) : f.name.replace(/\.[^.]*$/, ''),
        r = await N.addImage(`images/${safeName(name)}.${kind}`, bytes);
      saved.push(r.path);
      if (epoch !== nm.epoch) {
        break;
      }
      change(() => applyDiff(r.diff, false));
    } catch (e) {
      fail(noteErr(e));
    }
  }
  const lost = saved.length > 0 && !(epoch === nm.epoch && change(() => place(v, note, id, saved)));
  if (!saved.length) {
    v.dispatch({ effects: fill.of(id) });
  }
  if (failed.length || lost) {
    const said = failed.length ? [`picture fail: ${failed.join(' ')}`] : [];
    toast([...said, ...(lost ? [`saved, not in note: ${saved.join(', ')}.`] : [])].join(' '), 7000);
  }
}

/** the pictures at paths written in the hole dug for them in v; false: their note is not there to take them */
function place(v: EditorView, note: string, id: number, paths: string[]): boolean {
  const n = S.notes,
    h = v.state.field(holes).find((x) => x.id === id),
    box = nm.ed?.view,
    // its box gone (another screen shown), and maybe back: the note's text is still as it was there
    same = box === v || (n?.open === note && nm.text === v.state.doc.toString());
  if (!n?.open || !h || !same || n.gone || n.locked[n.open]) {
    return false;
  }
  fresh.add(paths[paths.length - 1]);
  const insert = paths.map((p) => pictureLink(p, Object.keys(n.images))).join('\n'),
    from = v.state.sliceDoc(h.from, h.to) === h.was ? h.from : h.to, // typed in since: nothing replaced
    end = from + insert.length,
    at = box?.state.selection.main;
  if (!n.edit) {
    nm.carets.set(n.open, end); // Enter goes on after them
  }
  if (!box) {
    edited(nm.text.slice(0, from) + insert + nm.text.slice(h.to));
    return true;
  }
  box.dispatch({
    changes: { from, to: h.to, insert },
    effects: fill.of(id),
    annotations: isolateHistory.of('full'),
    userEvent: 'input.paste',
    ...(at?.from === h.from && at.to === h.to && { selection: { anchor: end }, scrollIntoView: true }),
  });
  return true;
}

const picturesOf = (d: DataTransfer | null) => [...(d?.files ?? [])].filter((f) => f.type.startsWith('image/'));
const into = EditorView.domEventHandlers({
  mousedown(_, v) {
    // once the mouse is up and the box has its last selection from it
    const up = () => setTimeout(() => v.dispatch({ effects: again.of(null) }));
    document.addEventListener('mouseup', up, { once: true });
    return false;
  },
  paste(e, v) {
    const files = picturesOf(e.clipboardData);
    // a table or words copied in an office app come with a picture of themselves: the text is meant
    const text = e.clipboardData?.getData('text/plain') && files.every((f) => f.name === PASTED);
    if (v.state.readOnly || !files.length || text) {
      return false;
    }
    const { from, to } = v.state.selection.main;
    void addPictures(v, files, from, to);
    return true;
  },
  dragover(e, v) {
    if (v.state.readOnly || !e.dataTransfer?.types.includes('Files')) {
      return false;
    }
    e.dataTransfer.dropEffect = 'copy';
    return true;
  },
  drop(e, v) {
    const files = picturesOf(e.dataTransfer),
      all = [...(e.dataTransfer?.files ?? [])];
    if (!v.state.readOnly && all.length && !files.length && all.every((f) => f.type && !f.type.startsWith('text/'))) {
      toast('only pictures or text drop here.');
      return true;
    }
    if (v.state.readOnly || !files.length) {
      return false; // a text file's words go in, as the box does it
    }
    const at = v.posAtCoords({ x: e.clientX, y: e.clientY }, false);
    v.focus();
    v.dispatch({ selection: { anchor: at } });
    void addPictures(v, files, at);
    return true;
  },
});

/** the note's box: its pictures drawn, and new ones taken in */
export const pictures = [drawn, holes, into];

/** the open note can take a picture (it shows, and is not read only) */
export const canAddPicture = () => {
  const n = S.notes;
  return !!n?.open && !!nm.ed && n.files[n.open] !== null && !n.locked[n.open];
};

/** Add Picture: picked in the system's dialog, put at the caret; reading, where the caret last was, else at the end */
export function pickPictures() {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.multiple = true;
  inp.accept = 'image/png,image/jpeg,image/gif,image/webp,image/avif,image/bmp';
  inp.onchange = () => {
    const v = nm.ed?.view,
      n = S.notes;
    if (!v || !n?.open || !canAddPicture()) {
      return;
    }
    const len = v.state.doc.length,
      at = Math.min(nm.carets.get(n.open) ?? len, len),
      { from, to } = n.edit ? v.state.selection.main : { from: at, to: at };
    void addPictures(v, [...(inp.files ?? [])], from, to);
  };
  inp.click();
}
