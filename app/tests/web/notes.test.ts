// The desktop's demo keeps its notes to itself (NZ1, NZ3): text held for the user's ~/Notes, the note open last and the
// folds are the real folder's, and the demo's "use ~/Notes" (shown with the same name) neither takes nor changes them.
import assert from 'node:assert';
import { fakeModules } from '../desktop/fake-modules.ts';

type Diff = { files: { path: string; text: string }[]; gone: string[] };
const folder = (files: Record<string, string>, made: string[]) => ({
  open: async () => ({
    dir: '~/Notes',
    files: Object.entries(files).map(([path, text]) => ({ path, text })),
    dirs: [],
  }),
  useHome: async () => folder(files, made).open(),
  create: async (path: string, text: string): Promise<Diff> => {
    made.push(`${path}: ${text}`);
    return { files: [{ path, text }], gone: [] };
  },
  saveNow: () => 'ok',
  onChange: () => {},
});
const real: string[] = [],
  demo: string[] = [],
  store = new Map<string, string>(),
  S: Record<string, unknown> = { screen: 'list' },
  LS = {
    get: (k: string, d: unknown) => (store.has(k) ? JSON.parse(store.get(k) as string) : d),
    set: (k: string, v: unknown) => store.set(k, JSON.stringify(v)),
    del: (k: string) => store.delete(k),
    cache: (k: string, v: unknown) => store.set(k, JSON.stringify(v)),
  };
Object.assign(globalThis, {
  window: { addEventListener() {}, notes: folder({ 'Real.md': 'mine.\n' }, real) },
  __demo: folder({ 'Welcome.md': 'hi.\n', 'work/Plan.md': 'plan.\n' }, demo),
  __S: S,
  __LS: LS,
});
fakeModules({
  '../demo.ts': 'export const DemoNotes = globalThis.__demo;',
  '../errors.ts': 'export const errText = (e) => String(e?.message ?? e);',
  './calendar.ts': 'export const leaveMail = () => {};',
  './people.ts': 'export const closeSugg = () => {};',
  './core.ts':
    'export const S = globalThis.__S, M = { undo: [] }, LS = globalThis.__LS, change = (f) => f(), toast = () => {};',
});
const { foldDir, goNotes, notesFor, openNote, useHomeNotes } = await import('../../web/app/notes.ts');
const notes = () => S.notes as { dir: string; open: string | null; files: Record<string, string>; folded: string[] };
const until = async (ok: () => boolean) => {
  for (let i = 0; i < 100 && !ok(); i++) {
    await new Promise((r) => setTimeout(r, 0));
  }
  assert.ok(ok());
};

// the real folder held text it refused (a full disk) and was left at Real.md, with mine folded
LS.set('notes:unsaved', [{ path: 'Mine.md', text: 'HELD1', dir: '~/Notes' }]);
LS.set('notes:last', 'Real.md');
LS.set('notes:folded', ['.trash', 'mine']);

// the demo: 4, then "use ~/Notes"; a note opened there, a folder folded
notesFor(true);
goNotes();
useHomeNotes();
await until(() => !!notes()?.files['Welcome.md']);
await new Promise((r) => setTimeout(r, 10));
assert.deepStrictEqual(demo, [], 'the demo kept the real held text');
assert.deepStrictEqual(notes().folded, ['.trash'], "the demo's folds are its own");
openNote('Welcome.md');
foldDir('work');

// Leave Demo, a real sign-in, 4: the held text is offered to the real folder, which opens at its note, its folds kept
S.screen = 'list';
notesFor(false);
goNotes();
await until(() => real.length > 0);
assert.deepStrictEqual(real, ['Mine (kept).md: HELD1']);
assert.strictEqual(notes().open, 'Real.md');
assert.deepStrictEqual(notes().folded, ['.trash', 'mine']);
console.log('notes demo own ok');

// a folder kept but not mounted at start: "pick a folder", then 4 again reads again and finds it once mounted
{
  const w = (globalThis as unknown as { window: { notes: { open: () => Promise<unknown> } } }).window.notes;
  let mounted = false;
  w.open = async () =>
    mounted
      ? { dir: '~/Notes', files: [{ path: 'Real.md', text: 'mine.\n' }], dirs: [] }
      : { dir: null, files: [], dirs: [] };
  notesFor(true);
  notesFor(false);
  S.screen = 'list';
  goNotes();
  await until(() => notes()?.dir === null);
  await new Promise((r) => setTimeout(r, 10));
  mounted = true;
  goNotes();
  await until(() => notes()?.dir === '~/Notes' && 'Real.md' in notes().files);
  console.log('notes late mount ok');
}
