/**
 * New versions. Every deploy publishes desktop/update.json on GitHub Pages with the latest version number.
 * While the game is open it checks that file at launch and every 15 minutes, and offers any newer version:
 * - desktop app (Neutralino): download the new game files, install them, restart;
 * - browser: reload the page;
 * - a source download run with Start Mycelium.bat: the dev server downloads the new code, then the page reloads.
 * The game always runs from what's already loaded, so being offline just means no offer.
 */

/** The desktop app's manifest. Overridable at build time for testing: VITE_UPDATE_URL=http://... npm run exe */
const DESKTOP_MANIFEST = import.meta.env.VITE_UPDATE_URL ?? 'https://sicko778.github.io/mycelium/desktop/update.json';
/** The browser version is served next to the manifest. */
const WEB_MANIFEST = './desktop/update.json';
/** Set by the deploy for the browser version. Local and dev builds have none, so they never check. */
const WEB_VERSION: string | undefined = import.meta.env.VITE_APP_VERSION;
const CHECK_EVERY_MS = 15 * 60_000;
const SEEN_KEY = 'mycelium-version';

interface NeutralinoApi {
  init(): void;
  events: { on(event: string, fn: () => void): void };
  updater: { checkForUpdates(url: string): Promise<{ version: string }>; install(): Promise<unknown> };
  app: { restartProcess(): Promise<void> };
}
const w = globalThis as unknown as { Neutralino?: NeutralinoApi; NL_APPVERSION?: string };

/** The desktop app serves the game on this fixed port (desktop/neutralino.config.json "port"); nothing else does. */
const DESKTOP_PORT = '51743';
export const isDesktop = () => typeof location !== 'undefined' && location.port === DESKTOP_PORT;

/** True if version a is newer than b ("0.1.12" > "0.1.9"). */
export function isNewer(a: string, b: string): boolean {
  const pa = a.split('.').map(Number), pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d > 0;
  }
  return false;
}

export interface UpdateHooks {
  /** A newer version is out. Call `install` if the player says yes; it resolves only if installing failed. */
  offer(version: string, install: () => Promise<void>): void;
  /** This launch is a newer version than the one that last ran here. */
  updated(version: string): void;
  /** Save the game; runs right before the switch to the new version. */
  save(): void;
}

/** Last thing the updater did, kept in local storage to help when an update doesn't arrive. */
function note(status: string) {
  try { localStorage.setItem('mycelium-update-status', `${new Date().toISOString()} ${status}`); } catch { /* ignore */ }
}

function announceIfUpdated(current: string, hooks: UpdateHooks) {
  try {
    const last = localStorage.getItem(SEEN_KEY) ?? localStorage.getItem('mycelium-desktop-version');
    if (last && isNewer(current, last)) hooks.updated(current);
    localStorage.setItem(SEEN_KEY, current);
  } catch { /* storage blocked: skip the message */ }
}

/** Checks now and every 15 minutes; each newer version is offered once per session. */
function poll(current: string, latest: () => Promise<string>, hooks: UpdateHooks, install: () => Promise<void>) {
  let offered = current;
  const check = async () => {
    try {
      const version = await latest();
      note(`running ${current}, latest ${version}`);
      if (!isNewer(version, offered)) return;
      offered = version;
      hooks.offer(version, install);
    } catch (e) {
      note(`running ${current}, check failed: ${JSON.stringify(e)}`); // offline, or GitHub is down
    }
  };
  void check();
  setInterval(check, CHECK_EVERY_MS);
}

export function startUpdateChecks(hooks: UpdateHooks) {
  if (isDesktop()) startDesktop(hooks);
  else if (WEB_VERSION) startWeb(WEB_VERSION, hooks);
  else if (import.meta.env.DEV) startSource(hooks);
}

/** A copy downloaded from GitHub and run with Start Mycelium.bat: the dev server does the work (see vite.config.ts). */
function startSource(hooks: UpdateHooks) {
  const status = async () => (await (await fetch('/__update', { cache: 'no-store' })).json()) as { enabled: boolean; current: string; latest: string };
  status().then((s) => {
    if (!s.enabled) return; // a git checkout: someone's working copy
    announceIfUpdated(s.current, hooks);
    poll(s.current, async () => (await status()).latest, hooks, async () => {
      hooks.save();
      const res = await fetch('/__update', { method: 'POST' });
      if (!res.ok) throw new Error(`update failed: ${res.status}`);
      location.reload();
    });
  }, () => { /* offline */ });
}

function startWeb(current: string, hooks: UpdateHooks) {
  announceIfUpdated(current, hooks);
  const latest = async () => {
    const res = await fetch(WEB_MANIFEST, { cache: 'no-store' });
    return ((await res.json()) as { version: string }).version;
  };
  poll(current, latest, hooks, async () => {
    hooks.save();
    location.reload();
  });
}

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

function startDesktop(hooks: UpdateHooks) {
  loadClient().then((api) => {
    const current = w.NL_APPVERSION ?? '0';
    announceIfUpdated(current, hooks);
    api.init();
    api.events.on('ready', () => {
      const latest = async () => (await api.updater.checkForUpdates(DESKTOP_MANIFEST)).version;
      poll(current, latest, hooks, async () => {
        try {
          // Fetch the manifest again right before installing, in case an even newer one came out since the offer.
          await api.updater.checkForUpdates(DESKTOP_MANIFEST);
          await api.updater.install();
          hooks.save();
          note('installed, restarting');
          await api.app.restartProcess();
        } catch (e) {
          note(`install failed: ${JSON.stringify(e)}`);
          throw e;
        }
      });
    });
  }, () => note('could not load neutralino.js'));
}
