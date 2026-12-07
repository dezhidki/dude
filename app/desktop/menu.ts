import type { MenuItemConstructorOptions as Item } from 'electron';

type Params = {
  linkURL: string;
  isEditable: boolean;
  selectionText: string;
  dictionarySuggestions: string[];
  editFlags: { canCut: boolean; canCopy: boolean; canPaste: boolean };
};
type Act = { open(url: string): void; copy(text: string): void; replace(word: string): void };

/** what Copy Link copies: a mailto: link gives just the address(es), the rest gives the URL */
function linkText(url: string): string {
  if (!url.startsWith('mailto:')) {
    return url;
  }
  const raw = url.slice(7).split(/[?#]/)[0];
  let addr = raw;
  try {
    addr = decodeURIComponent(raw);
  } catch {}
  return addr || url;
}

/** right-click menu template: link actions, then edit actions, or Copy for a plain selection */
export function menuFor(p: Params, act: Act): Item[] {
  const groups: Item[][] = [];
  if (/^(https?|mailto):/.test(p.linkURL)) {
    groups.push([
      { label: 'Open Link', click: () => act.open(p.linkURL) },
      { label: 'Copy Link', click: () => act.copy(linkText(p.linkURL)) },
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
