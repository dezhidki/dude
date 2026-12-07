import type { MenuItemConstructorOptions as Item } from 'electron';

type Params = {
  linkURL: string;
  isEditable: boolean;
  selectionText: string;
  dictionarySuggestions: string[];
  editFlags: { canCut: boolean; canCopy: boolean; canPaste: boolean };
};
type Act = { open(url: string): void; copy(text: string): void; replace(word: string): void };

/** right-click menu template: link actions, then edit actions, or Copy for a plain selection */
export function menuFor(p: Params, act: Act): Item[] {
  const groups: Item[][] = [];
  if (/^(https?|mailto):/.test(p.linkURL)) {
    const text = p.linkURL.replace(/^mailto:/, '').replace(/\?.*/, '');
    const mail = p.linkURL.startsWith('mailto:');
    groups.push([
      { label: 'Open Link', click: () => act.open(p.linkURL) },
      { label: 'Copy Link', click: () => act.copy(mail ? text : p.linkURL) },
    ]);
  }
  if (p.isEditable) {
    const f = p.editFlags;
    groups.push([
      ...p.dictionarySuggestions.map((w): Item => ({ label: w, click: () => act.replace(w) })),
      ...(p.dictionarySuggestions.length ? [{ type: 'separator' } as Item] : []),
      { label: 'Cut', role: 'cut', enabled: f.canCut },
      { label: 'Copy', role: 'copy', enabled: f.canCopy },
      { label: 'Paste', role: 'paste', enabled: f.canPaste },
    ]);
  } else if (p.selectionText.trim()) {
    groups.push([{ label: 'Copy', click: () => act.copy(p.selectionText) }]);
  }
  return groups.flatMap((g, i) => (i ? [{ type: 'separator' } as Item, ...g] : g));
}
