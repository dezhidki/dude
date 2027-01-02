// A new release: read from GitHub's list of them, got and checked when the user says so, put in place of this one, and
// started once this one is gone. Linux swaps the AppImage it runs from, Windows runs the NSIS installer, and elsewhere
// (macOS: the builds are unsigned; an unpacked copy; a folder dude can't write) dude only tells. Not electron-updater:
// on Linux it takes the old AppImage away before the new one is in, and starts the new one before the old has quit.
// The window names no address, file or hash: what it asks for is what check found.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { UpdateInfo } from '../web/api.ts';

const PAGE = 'https://github.com/dezhidki/dude/releases';
const GITHUB = { api: 'https://api.github.com/repos/dezhidki/dude/releases?per_page=20', files: `${PAGE}/download` };
const WAIT = 30e3; // no answer, or nothing more of a file, for this long: the line dropped
const MAX_LIST = 8 << 20; // 20 releases, each text 125,000 characters at most
const MAX_FILE = 1 << 30;
const ROOM = 1e9; // what the Windows installer takes at its most: itself, and dude unpacked twice

const NO_ANSWER = 'github: no answer. offline?';
const BAD_FILE = 'bad file, not what github lists. thrown away.';
/** a download the user stopped: the window says nothing of it */
export const STOPPED = 'STOPPED';

interface Asset {
  name: string;
  size: number;
  sha256: string;
  url: string;
}
interface Release {
  version: string;
  notes: string;
  assets: Asset[];
}

/** how far version a is past b: over 0 newer, by its numbers (1.10.0 is past 1.9.0) */
export function past(a: string, b: string): number {
  const [x, y] = [a, b].map((v) => v.split('.').map((n) => Number.parseInt(n, 10)));
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

/** GitHub's list as the releases dude offers, newest first: no draft, no prerelease (nightly is one), and a tag that is
 * vX.Y.Z and nothing more. An asset counts only with a sha256, a size, and the address its name and tag give */
export function releasesIn(json: unknown, files = GITHUB.files): Release[] {
  if (!Array.isArray(json)) {
    throw new Error('github: odd answer.');
  }
  return json
    .flatMap((r) => {
      const version = /^v(\d+\.\d+\.\d+)$/.exec(String(r?.tag_name))?.[1];
      if (!version || r.draft !== false || r.prerelease !== false) {
        return [];
      }
      const assets = (Array.isArray(r.assets) ? r.assets : []).flatMap((a: Record<string, unknown> | null) => {
        const name = String(a?.name),
          size = Number(a?.size),
          sha256 = /^sha256:([0-9a-f]{64})$/.exec(String(a?.digest))?.[1],
          url = `${files}/v${version}/${name}`;
        return sha256 && a?.browser_download_url === url && size > 0 && size <= MAX_FILE
          ? [{ name, size, sha256, url }]
          : [];
      });
      return [{ version, notes: typeof r.body === 'string' ? r.body.trim() : '', assets }];
    })
    .sort((a, b) => past(b.version, a.version));
}

/** where this dude can put a new one */
interface Place {
  /** the AppImage a new one replaces; none: an installer does it */
  image?: string;
  /** the folder the download waits in: the AppImage's own, so that the swap is one rename */
  dir: string;
  /** the release file for this system (electron-builder.json artifactName) */
  asset: (version: string) => string;
  /** the folder dude is installed in, where an installer does it */
  home?: string;
}
interface Self {
  packaged: boolean;
  platform: string;
  arch: string;
  env: NodeJS.ProcessEnv;
  exe: string;
  temp: string;
}

/** null: dude can't install here, and only tells */
export function placeOf(s: Self): Place | null {
  if (!s.packaged || s.arch !== 'x64') {
    return null;
  }
  if (s.platform === 'win32') {
    return fs.existsSync(path.join(path.dirname(s.exe), 'Uninstall dude.exe')) // NSIS put it there: an install
      ? { dir: path.join(s.temp, 'dude-update'), home: path.dirname(s.exe), asset: (v) => `dude-${v}-win-x64.exe` }
      : null;
  }
  const { APPIMAGE: image = '', APPDIR: mount } = s.env;
  // another AppImage's terminal hands its own APPIMAGE on to what it starts: only the one this dude runs in is dude's
  if (s.platform !== 'linux' || !path.isAbsolute(image) || !mount || !s.exe.startsWith(`${mount}/`)) {
    return null;
  }
  try {
    const real = fs.realpathSync(image), // a link to it stays a link
      dir = path.dirname(real);
    fs.accessSync(dir, fs.constants.W_OK);
    return fs.statSync(real).isFile() ? { image: real, dir, asset: (v) => `dude-${v}-linux-x86_64.AppImage` } : null;
  } catch {
    return null;
  }
}

/** the environment the AppImage was started in: without what its runtime and AppRun put in, which names a mount that
 * goes with this dude */
export function envBefore(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const { APPDIR: mount, APPIMAGE: _i, ARGV0: _a, OWD: _o, ...out } = env;
  for (const k of ['PATH', 'LD_LIBRARY_PATH', 'XDG_DATA_DIRS', 'GSETTINGS_SCHEMA_DIR']) {
    const kept = new Set(out[k]?.split(':').filter((p) => p && p !== mount && !p.startsWith(`${mount}/`)));
    if (kept.size) {
      out[k] = [...kept].join(':');
    } else {
      delete out[k];
    }
  }
  if (mount?.includes('/appimage_extracted_')) {
    out.APPIMAGE_EXTRACT_AND_RUN = '1'; // started with --appimage-extract-and-run, which its runtime keeps to itself
  }
  return out;
}

/** for each file this process has open from 3 up: would a child get it too? Chromium leaves some so, and the AppImage
 * mount's own pipe is one: a new dude holding that keeps the old mount up for as long as it runs */
function handedOn(): boolean[] {
  const on: boolean[] = [];
  for (const fd of fs.readdirSync('/proc/self/fdinfo').map(Number)) {
    try {
      const flags = /^flags:\s*(\d+)/m.exec(fs.readFileSync(`/proc/self/fdinfo/${fd}`, 'utf8'))?.[1] ?? '';
      if (fd > 2 && !((Number.parseInt(flags, 8) & 0o2000000) /* O_CLOEXEC */)) {
        on[fd - 3] = true;
      }
    } catch {} // the folder read's own, closed by now
  }
  return Array.from(on, Boolean); // no holes
}

/** starts file once this process is gone (it holds the one-dude lock till then): a shell waits for the end of its
 * input, which this process holds open. Not app.relaunch: it runs from the mount that goes away */
export function startAfter(file: string, args: string[], env: NodeJS.ProcessEnv) {
  const nul = fs.openSync('/dev/null', 'r');
  spawn('/bin/sh', ['-c', 'read _; exec "$0" "$@" </dev/null', file, ...args], {
    detached: true,
    stdio: ['pipe', 'ignore', 'ignore', ...handedOn().map((on) => (on ? nul : 'ignore'))],
    env: envBefore(env),
    cwd: '/',
  })
    .on('error', () => {})
    .unref();
  fs.closeSync(nul);
}

/** starts the NSIS installer, which waits for this process to end, puts the new dude in and starts it. false: it could
 * not start (an antivirus, a file gone), told at once, as nothing is heard later from a process that ends */
export function startInstaller(file: string): boolean {
  try {
    const p = spawn(file, ['--updated', '/S', '--force-run'], { detached: true, stdio: 'ignore' }).on(
      'error',
      () => {},
    );
    p.unref();
    return p.pid !== undefined;
  } catch {
    return false;
  }
}

async function ask(url: string, signal: AbortSignal): Promise<Response> {
  let r: Response;
  try {
    r = await fetch(url, { headers: { 'user-agent': 'dude' }, signal });
  } catch {
    throw new Error(NO_ANSWER);
  }
  if (!r.ok) {
    void r.body?.cancel().catch(() => {});
    throw new Error(
      r.status === 403 || r.status === 429
        ? 'github: too many asks from your network. try later.'
        : `github: http ${r.status}.`,
    );
  }
  return r;
}

async function readList(url: string, files: string): Promise<Release[]> {
  const r = await ask(url, AbortSignal.timeout(WAIT)),
    parts: Uint8Array[] = [];
  let n = 0;
  try {
    for await (const c of r.body ?? []) {
      n += c.length;
      if (n > MAX_LIST) {
        break;
      }
      parts.push(c);
    }
  } catch {
    throw new Error(NO_ANSWER);
  }
  let json: unknown;
  try {
    json = JSON.parse(Buffer.concat(parts).toString()); // cut at the cap, it is no JSON
  } catch {}
  return releasesIn(json, files);
}

/** a's bytes into file, no more than it says; told of each part */
async function download(a: Asset, file: string, stop: AbortController, got: (n: number) => void) {
  const line = new AbortController(),
    dropped = () => line.abort();
  let timer = setTimeout(dropped, WAIT),
    n = 0,
    out: fs.WriteStream | undefined;
  try {
    const signal = AbortSignal.any([stop.signal, line.signal]),
      r = await ask(a.url, signal);
    out = fs.createWriteStream(file, { flags: 'wx', mode: 0o600, flush: true }); // on the disk before it is renamed
    await pipeline(
      async function* () {
        for await (const c of r.body ?? []) {
          clearTimeout(timer);
          timer = setTimeout(dropped, WAIT);
          n += c.length;
          if (n > a.size) {
            throw new Error(BAD_FILE);
          }
          got(n);
          yield c;
        }
      },
      out,
      { signal },
    );
  } finally {
    clearTimeout(timer);
    if (out && !out.closed) {
      await once(out, 'close'); // a cancel can come before the file is made: it would be after its removal
    }
  }
}

/** throws unless file, as it is on the disk, is the asset */
async function checkFile(file: string, a: Asset) {
  const hash = createHash('sha256');
  await pipeline(fs.createReadStream(file), hash);
  if (fs.statSync(file).size !== a.size || hash.digest('hex') !== a.sha256) {
    throw new Error(BAD_FILE);
  }
}

const free = (dir: string) => {
  const d = fs.statfsSync(dir);
  return d.bavail * d.bsize;
};

/** why it failed, in dude's words: the disk's own message names the user's folders */
function why(e: unknown): Error {
  const { code, syscall, message } = e as NodeJS.ErrnoException;
  if (/^(github|bad file)\b/.test(message)) {
    return e as Error;
  }
  return new Error(code === 'ENOSPC' ? 'disk full.' : syscall && code ? `disk says ${code}.` : 'github: line drop.');
}

const TEMP = /^\.dude-update-(\d+)(\.exe)?$/;
const running = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
};

export function updater(o: {
  version: string;
  place: () => Place | null;
  /** how much of the file is here, each percent */
  progress: (p: { got: number; size: number }) => void;
  args: string[];
  quit: () => void;
  from?: typeof GITHUB;
  start?: typeof startAfter;
  install?: typeof startInstaller;
  /** the installer did not start: this dude comes back */
  back?: () => void;
}) {
  const from = o.from ?? GITHUB;
  let list: Release[] | null = null,
    ready: { file: string; version: string; asset: Asset } | null = null,
    getting: Promise<void> | null = null,
    stop = new AbortController(),
    atQuit: (() => void) | null = null;

  const tempIn = (p: Place) => path.join(p.dir, `.dude-update-${process.pid}${p.image ? '' : '.exe'}`);
  const rm = (file: string) => {
    try {
      fs.rmSync(file, { force: true });
    } catch {} // an installer still running: the next start takes it away
  };
  const newest = () => (list?.[0] && past(list[0].version, o.version) > 0 ? list[0] : null);
  const assetOf = (r: Release, p: Place | null) => r.assets.find((a) => a.name === p?.asset(r.version));

  // what a crash, or the installer that put this dude here, left behind
  const p0 = o.place();
  try {
    for (const f of p0 ? fs.readdirSync(p0.dir) : []) {
      const pid = Number(TEMP.exec(f)?.[1]);
      if (p0 && pid && !running(pid)) {
        rm(path.join(p0.dir, f));
      }
    }
  } catch {} // no such folder yet

  function info(): UpdateInfo {
    const n = newest(),
      own = list?.find((r) => r.version === o.version),
      shown = n ? (list ?? []).filter((r) => past(r.version, o.version) > 0) : own ? [own] : [],
      tag = n ?? own;
    return {
      version: o.version,
      checked: !!list,
      newest: n?.version ?? null,
      notes: shown.map((r) => ({ version: r.version, notes: r.notes })),
      url: tag ? `${PAGE}/tag/v${tag.version}` : PAGE,
      install: !!n && !!assetOf(n, o.place()),
      ready: !!n && ready?.version === n.version,
    };
  }

  async function get() {
    const n = newest(),
      p = o.place(),
      asset = n && assetOf(n, p);
    if (!n || !p || !asset) {
      throw new Error('nothing to get here.');
    }
    const file = tempIn(p);
    ready = null;
    stop = new AbortController();
    let pct = -1;
    try {
      fs.mkdirSync(p.dir, { recursive: true });
      rm(file);
      await download(asset, file, stop, (got) => {
        const now = Math.floor((100 * got) / asset.size);
        if (now !== pct) {
          pct = now;
          o.progress({ got, size: asset.size });
        }
      });
      await checkFile(file, asset);
      if (stop.signal.aborted) {
        throw new Error(STOPPED);
      }
      ready = { file, version: n.version, asset };
    } catch (e) {
      rm(file);
      throw stop.signal.aborted ? new Error(STOPPED) : why(e);
    }
  }

  return {
    state: info,
    check: async () => {
      list = await readList(from.api, from.files);
      return info();
    },
    /** a second ask while it comes waits for the same one */
    get: async () => {
      getting ??= get().finally(() => {
        getting = null;
      });
      await getting;
      return info();
    },
    cancel: () => stop.abort(),
    /** the new one in place, and this one quits; what it starts waits for the quit's end */
    restart: async () => {
      const r = ready,
        p = o.place();
      if (!r || !p) {
        throw new Error('nothing to put in. get it again.');
      }
      // it may have waited here for days. Its size alone, and nothing awaited from here to the quit: in the time a hash
      // takes, a send could start
      if (fs.statSync(r.file, { throwIfNoEntry: false })?.size !== r.asset.size) {
        ready = null;
        rm(r.file);
        throw new Error(BAD_FILE);
      }
      const { image, home } = p;
      // the installer takes the old dude out first: a disk that fills then leaves none
      if (home && [p.dir, home].some((d) => free(d) < ROOM)) {
        throw new Error('need 1 GB free on disk.');
      }
      if (image) {
        try {
          fs.chmodSync(r.file, fs.statSync(image).mode & 0o7777);
          fs.renameSync(r.file, image); // over the old one at once: there is never none
        } catch (e) {
          throw why(e);
        }
        atQuit = () => (o.start ?? startAfter)(image, o.args, process.env);
      } else {
        atQuit = () => {
          if (!(o.install ?? startInstaller)(r.file)) {
            o.back?.();
          }
        };
      }
      ready = null;
      o.quit();
    },
    /** as the app ends: the new one started, or a file got and not put in, or half here, taken away */
    quit: () => {
      stop.abort();
      const p = o.place();
      if (atQuit) {
        atQuit();
      } else if (p) {
        rm(tempIn(p));
      }
    },
  };
}
