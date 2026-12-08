import './styles.css';
import { AwayTracker, type AwayReport } from './away.ts';
import { catchUp, nameOf, newGame, notify, offlineCapHours, tick, type GameState } from './engine.ts';
import { fmt, fmtTime } from './format.ts';
import { clearLocal, deserialize, loadLocal, saveLocal, serialize } from './save.ts';
import { GameUI } from './ui.ts';
import { startUpdateChecks } from './updates.ts';

const saved = loadLocal();
let state: GameState = saved ?? newGame();

const ui = new GameUI(document.getElementById('app')!, () => state, {
  save: () => saveLocal(state),
  exportSave: () => serialize(state),
  importSave: (text) => {
    let loaded: GameState;
    try {
      loaded = deserialize(text);
    } catch {
      return false; // the current game is untouched
    }
    state = loaded;
    saveLocal(state);
    away.resetBaseline(Date.now());
    ui.refresh();
    return true;
  },
  reset: () => {
    clearLocal();
    state = newGame();
    saveLocal(state);
    away.resetBaseline(Date.now());
    ui.refresh();
  },
});

// If the game was closed, the player was last seen when it last saved.
const away = new AwayTracker(() => state, saved ? state.lastSaved : Date.now());

function showAwayReport(r: AwayReport, note = '') {
  ui.markNoticesSeen();
  const gains = Object.entries(r.gained)
    .map(([id, v]) => `<li>${v >= 0 ? '+' : ''}${fmt(v)} ${nameOf(id, Math.abs(Number(fmt(v)))).toLowerCase()}</li>`)
    .join('');
  const notes = [
    r.purges ? `<p>The forest purged you ${r.purges} time${r.purges > 1 ? 's' : ''}.</p>` : '',
    r.starved ? '<p>Your network starved for a while.</p>' : '',
    note,
  ].join('');
  ui.showMessage(`While you were away (${fmtTime(r.ms / 1000)})`, `${notes}<ul>${gains || '<li>Nothing changed.</li>'}</ul>`);
}

function runCatchUp(seconds: number) {
  const r = catchUp(state, seconds);
  if (r.starved) away.noteStarved();
  return r;
}

if (saved) {
  const offline = (Date.now() - state.lastSaved) / 1000;
  const r = runCatchUp(offline);
  const report = away.activity(Date.now());
  if (report) showAwayReport(report, r.seconds < offline ? `<p>Only the first ${offlineCapHours(state)} hours counted.</p>` : '');
} else {
  ui.showMessage('Mycelium', `<p>You are a fungus under a forest floor, a few spores and a handful of nutrients.
    Grow hyphae to start making nutrients, and build up from there.</p>
    <p>Everything is explained under <strong>Help</strong>, top right.</p>`);
}

// Any sign of the player. Coming back after a long absence shows one report for the whole stretch.
function onActivity() {
  if (document.hidden) return;
  const report = away.activity(Date.now());
  if (report) showAwayReport(report);
}
for (const ev of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'focus']) addEventListener(ev, onActivity, { passive: true });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) saveLocal(state);
  else onActivity();
});

let last = performance.now();
setInterval(() => {
  const now = performance.now();
  const dt = (now - last) / 1000;
  last = now;
  // Browsers slow timers in background tabs; big gaps are caught up in one-second steps, quietly.
  if (dt > 2) runCatchUp(dt);
  else if (tick(state, dt).starved) away.noteStarved();
  ui.update();
}, 100);

setInterval(() => saveLocal(state), 15_000);

// Windows app: offer new versions from GitHub while you play.
startUpdateChecks({
  save: () => saveLocal(state),
  updated: (version) => notify(state, 'good', `Updated to version ${version}`, 'Your save came with you.'),
  offer: async (version, install) => {
    const yes = await ui.choose('Update available', `<p>Version ${version} of Mycelium is out. Your save carries over.</p>
      <p>The game restarts to update.</p>`, 'Update now', 'Later');
    if (!yes) return;
    try {
      await install();
    } catch {
      notify(state, 'bad', "Couldn't update", 'Check your connection. It will ask again next time.');
    }
  },
});
addEventListener('beforeunload', () => saveLocal(state));

ui.update();
