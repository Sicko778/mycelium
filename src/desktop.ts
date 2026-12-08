/**
 * Desktop app only (Neutralino). At launch it asks GitHub Pages whether a newer build exists and, if so,
 * downloads it, installs it over the old game files and restarts. In a browser it does nothing.
 * The game itself always runs from files on the player's computer, so it still works offline.
 */

/** Where the update manifest lives. Overridable at build time for testing: VITE_UPDATE_URL=http://... npm run exe */
const UPDATE_URL = import.meta.env.VITE_UPDATE_URL ?? 'https://sicko778.github.io/mycelium/desktop/update.json';
const SEEN_KEY = 'mycelium-desktop-version';

interface NeutralinoApi {
  init(): void;
  events: { on(event: string, fn: () => void): void };
  updater: { checkForUpdates(url: string): Promise<{ version: string }>; install(): Promise<unknown> };
  app: { restartProcess(): Promise<void> };
}
const w = globalThis as unknown as { Neutralino?: NeutralinoApi; NL_PORT?: number; NL_APPVERSION?: string };

/** The desktop app serves the game on this fixed port (desktop/neutralino.config.json "port"); nothing else does. */
const DESKTOP_PORT = '51743';
export const isDesktop = () => typeof location !== 'undefined' && location.port === DESKTOP_PORT;

/**
 * The desktop build ships Neutralino's client library as ./neutralino.js. Neutralino serves it with its NL_ globals
 * (port, token, app version) prepended, so loading it is also how the page learns them. The browser version never loads it.
 */
async function loadClient(): Promise<NeutralinoApi> {
  if (!w.Neutralino) {
    await new Promise((resolve, reject) => {
      const tag = document.createElement('script');
      tag.src = './neutralino.js';
      tag.onload = resolve;
      tag.onerror = reject;
      document.head.append(tag);
    });
  }
  return w.Neutralino!;
}

/** Last thing the updater did, kept in local storage to help when an update doesn't arrive. */
function note(status: string) {
  try { localStorage.setItem('mycelium-update-status', `${new Date().toISOString()} ${status}`); } catch { /* ignore */ }
}

/** True if version a is newer than b ("0.1.12" > "0.1.9"). */
export function isNewer(a: string, b: string): boolean {
  const pa = a.split('.').map(Number), pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d > 0;
  }
  return false;
}

/**
 * Starts the update check. `beforeRestart` runs right before the app restarts into the new version (save the game there).
 * `onUpdated` runs at launch when this version is newer than the one that last ran, to say so.
 */
export function startDesktopUpdates(beforeRestart: () => void, onUpdated: (version: string) => void) {
  if (!isDesktop()) return;
  loadClient().then((api) => {
    const current = w.NL_APPVERSION ?? '0';
    try {
      const last = localStorage.getItem(SEEN_KEY);
      if (last && isNewer(current, last)) onUpdated(current);
      localStorage.setItem(SEEN_KEY, current);
    } catch { /* storage blocked: skip the message */ }
    api.init();
    api.events.on('ready', async () => {
      try {
        note(`running ${current}, checking ${UPDATE_URL}`);
        const manifest = await api.updater.checkForUpdates(UPDATE_URL);
        if (!isNewer(manifest.version, current)) { note(`running ${current}, up to date (latest ${manifest.version})`); return; }
        note(`running ${current}, installing ${manifest.version}`);
        await api.updater.install();
        beforeRestart();
        note(`installed ${manifest.version}, restarting`);
        await api.app.restartProcess();
      } catch (e) {
        // Offline, or GitHub is down: keep playing the version we have.
        note(`running ${current}, update failed: ${JSON.stringify(e)}`);
      }
    });
  }, () => note('could not load neutralino.js'));
}
