import fs from 'node:fs';
import path from 'node:path';
import type { MessageStructureObject } from 'imapflow';
import type { FileInfo } from '../web/api.ts';

/** an account's own file in dir: its address in lower case, with what a file name can't hold as _ */
export const accountFile = (dir: string, email: string, ext: string) =>
  path.join(
    dir,
    `${String(email)
      .toLowerCase()
      .replace(/[^a-z0-9@._-]/g, '_')}${ext}`,
  );

/** bytes in file, readable by you alone, swapped in whole: a temp file on the disk (fsync: a power cut after the rename
 * leaves no empty file), read back by check if given (it throws to keep the file as it was), then renamed over it */
export function writeFile(file: string, data: string | Buffer, check?: (tmp: string) => void) {
  const tmp = `${file}.tmp`;
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(tmp, data, { mode: 0o600, flush: true });
  try {
    check?.(tmp);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
  fs.renameSync(tmp, file);
}

/** data as JSON in file, as writeFile */
export const writeJson = (file: string, data: unknown) => writeFile(file, JSON.stringify(data));

// Attached files from a message's structure: parts marked as attachments, or parts with a file name
// that aren't images shown inside the text.
export function filesIn(node: MessageStructureObject | undefined, uid: number, out: FileInfo[] = []): FileInfo[] {
  if (!node) {
    return out;
  }
  const type = (node.type || '').toLowerCase();
  const mailFile = type === 'message/rfc822' && node.disposition !== 'inline'; // as mailparser: one file unless shown inline
  if (node.childNodes && !mailFile) {
    node.childNodes.forEach((n) => {
      filesIn(n, uid, out);
    });
    return out;
  }
  const name = node.dispositionParameters?.filename || node.parameters?.name || '';
  const attached = node.disposition === 'attachment';
  const bodyText = /^text\/(plain|html)$/.test(type) && !attached;
  const pictureInText = /^image\//.test(type) && !attached && (node.disposition === 'inline' || node.id); // signature logos etc.
  if ((attached || name || mailFile) && !bodyText && !pictureInText) {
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

/** types that run code when opened (Chromium's dangerous list, Office files with macros or add-ins, old Excel and Word
 * macro and query files, Windows and macOS installers and links, Python scripts where Python is installed, and the
 * like): save only. Checked in NFKC upper case, so a ı, ſ or full-width letter can't hide the type. */
export const runsCode = (name: string) =>
  /\.(exe|com|scr|bat|cmd|ps1|vbs|vbe|js|jse|wsf|wsh|hta|msi|msp|lnk|url|reg|cpl|jar|scf|inf|pif|msc|appref-ms|library-ms|search-ms|settingcontent-ms|searchconnector-ms|iso|img|vhd|vhdx|one|chm|terminal|command|tool|fileloc|inetloc|desktop|appimage|sh|py|pyw|pyz|pyzw|rdp|application|appinstaller|msix|msixbundle|appx|appxbundle|theme|themepack|deskthemepack|docm|dotm|xlsm|xltm|xlsb|xlam|xll|pptm|potm|ppsm|ppam|sldm|pkg|mpkg|dmg|webloc|xla|xlt|xlm|dot|slk|iqy|ahk|jnlp|wsc|sct|msu|ppkg|diagcab|wsb|vsto|psc1|mobileconfig|ps1xml|cab|run|remmina)$/i.test(
    name.normalize('NFKC').toUpperCase(),
  );

/** main opens a file for any mode but 'save' (the window says which, and isn't trusted): what runs code is refused */
export const openRefused = (mode: string, name: string) => mode !== 'save' && runsCode(name);

/** a mail's file written into dir under its safe name, numbered past other files of that name; opening the same
 * file again (same size) uses the copy already there. Throws RUNS_CODE for a file to open that runs code. */
export function download(dir: string, name: string, content: Buffer, mode: string): string {
  const safe = fileName(name);
  if (openRefused(mode, safe)) {
    throw new Error('RUNS_CODE');
  }
  fs.mkdirSync(dir, { recursive: true });
  let target = path.join(dir, safe);
  const same = (p: string) => {
    try {
      return fs.statSync(p).size === content.length;
    } catch {
      return false;
    }
  };
  if (!(mode === 'open' && same(target))) {
    const ext = path.extname(safe),
      base = safe.slice(0, safe.length - ext.length);
    for (let i = 1; fs.existsSync(target) && !(mode === 'open' && same(target)); i++) {
      target = path.join(dir, `${base} (${i})${ext}`);
    }
  }
  if (!fs.existsSync(target)) {
    fs.writeFileSync(target, content, { mode: 0o600, flag: 'wx' });
    // macOS marks it itself, so Gatekeeper checks it: LSFileQuarantineEnabled in electron-builder.json
    if (process.platform === 'win32') {
      try {
        // from the internet, as a browser marks a download: SmartScreen and Office's macro block see it
        fs.writeFileSync(`${target}:Zone.Identifier`, '[ZoneTransfer]\r\nZoneId=3\r\n');
      } catch {} // a FAT drive keeps no marks
    }
  }
  return target;
}
