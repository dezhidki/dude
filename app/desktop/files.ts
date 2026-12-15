import type { MessageStructureObject } from 'imapflow';
import type { FileInfo } from '../web/api.ts';

// Attached files from a message's structure: parts marked as attachments, or parts with a file name
// that aren't images shown inside the text.
export function filesIn(node: MessageStructureObject | undefined, uid: number, out: FileInfo[] = []): FileInfo[] {
  if (!node) {
    return out;
  }
  if (node.childNodes) {
    node.childNodes.forEach((n) => {
      filesIn(n, uid, out);
    });
    return out;
  }
  const type = (node.type || '').toLowerCase();
  const name = node.dispositionParameters?.filename || node.parameters?.name || '';
  const attached = node.disposition === 'attachment';
  const bodyText = /^text\/(plain|html)$/.test(type) && !attached;
  const pictureInText = /^image\//.test(type) && !attached && (node.disposition === 'inline' || node.id); // signature logos etc.
  if ((attached || name) && !bodyText && !pictureInText) {
    out.push({ name: name || 'attachment', type, size: node.size || 0, uid });
  }
  return out;
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters aren't allowed in file names
const NOT_IN_FILE_NAMES = /[\\/:*?"<>|\x00-\x1f]/g;

/** an attachment's name as saved: Windows drops trailing dots and spaces ("a.exe." runs as a.exe), and
 * a device name (CON, NUL.txt) is no file */
export function fileName(name: string): string {
  const s = name
    .replace(NOT_IN_FILE_NAMES, '_')
    .slice(0, 180)
    .replace(/[. ]+$/, '');
  return (/^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\.|$)/i.test(s) ? `_${s}` : s) || 'attachment';
}

/** types that run code when opened (Chromium's dangerous list, Office files with macros or add-ins, Windows and
 * macOS installers, Python scripts where Python is installed): save only. Checked in NFKC upper case, so a ı, ſ or full-width letter can't hide the type. */
export const runsCode = (name: string) =>
  /\.(exe|com|scr|bat|cmd|ps1|vbs|vbe|js|jse|wsf|wsh|hta|msi|msp|lnk|url|reg|cpl|jar|scf|inf|pif|msc|appref-ms|library-ms|search-ms|settingcontent-ms|searchconnector-ms|iso|img|vhd|vhdx|one|chm|terminal|command|tool|fileloc|inetloc|desktop|appimage|sh|py|pyw|pyz|pyzw|rdp|application|appinstaller|msix|msixbundle|appx|appxbundle|theme|themepack|deskthemepack|docm|dotm|xlsm|xltm|xlsb|xlam|xll|pptm|potm|ppsm|ppam|sldm|pkg|mpkg|dmg)$/i.test(
    name.normalize('NFKC').toUpperCase(),
  );

/** main opens a file for any mode but 'save' (the window says which, and isn't trusted): what runs code is refused */
export const openRefused = (mode: string, name: string) => mode !== 'save' && runsCode(name);
