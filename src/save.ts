import { MUTATIONS } from './content.ts';
import { mutationPrice, newGame, revealNew, type GameState } from './engine.ts';

const KEY = 'mycelium-save';

export function serialize(s: GameState): string {
  return btoa(unescape(encodeURIComponent(JSON.stringify(s))));
}

/** Accepts a save string; fills in anything a newer version added so old saves keep working. */
export function deserialize(text: string): GameState {
  // Chat apps and editors add line breaks, spaces or quotes around a pasted save; none of those are part of it.
  const raw = JSON.parse(decodeURIComponent(escape(atob(text.replace(/[\s"'`]/g, '')))));
  if (!raw || typeof raw !== 'object' || !raw.amounts) throw new Error('Not a save file.');
  delete raw.log; // replaced by notices in 0.2
  // Budding (more per purchase) became Efficiency (lower cost) in 0.3: same levels, same value.
  for (const k of Object.keys(raw.upgrades ?? {})) {
    if (k.endsWith('-budding')) { raw.upgrades[k.replace(/-budding$/, '-efficiency')] = raw.upgrades[k]; delete raw.upgrades[k]; }
  }
  if (Array.isArray(raw.revealed)) raw.revealed = raw.revealed.map((id: string) => id.replace(/-budding$/, '-efficiency'));
  // Saves from before sporulating existed: credit the run with its best nutrient stockpile.
  if (raw.runNutrients === undefined) raw.runNutrients = Math.max(raw.peak?.nutrients ?? 0, raw.amounts.nutrients ?? 0);
  // Saves from before the stats page: start the totals from what this save can still tell us.
  if (raw.lifetime === undefined) {
    let spent = 0;
    for (const m of MUTATIONS) for (let i = 0; i < (raw.mutations?.[m.id] ?? 0); i++) spent += mutationPrice(m, i);
    raw.lifetime = { nutrients: raw.runNutrients, purges: raw.purges ?? 0, genes: (raw.genes ?? 0) + spent, bestGenes: 0 };
  }
  // Levels above a mutation's max (Lean and Quiet went from 10 to 6 levels): refund the extra genes.
  for (const m of MUTATIONS) {
    const l = raw.mutations?.[m.id] ?? 0;
    if (m.maxLevel === undefined || l <= m.maxLevel) continue;
    for (let i = m.maxLevel; i < l; i++) raw.genes = (raw.genes ?? 0) + mutationPrice(m, i);
    raw.mutations[m.id] = m.maxLevel;
  }
  const fresh = newGame(raw.lastSaved ?? Date.now());
  // Fill in fields one level down too, so a save from before a new field existed still loads.
  const s = {
    ...fresh, ...raw,
    amounts: { ...fresh.amounts, ...raw.amounts },
    lifetime: { ...fresh.lifetime, ...raw.lifetime },
    settings: { ...fresh.settings, ...raw.settings },
  } as GameState;
  revealNew(s);
  return s;
}

export function saveLocal(s: GameState, now = Date.now()) {
  s.lastSaved = now;
  try { localStorage.setItem(KEY, serialize(s)); } catch { /* storage full or blocked: nothing we can do */ }
}

export function loadLocal(): GameState | null {
  try {
    const text = localStorage.getItem(KEY);
    return text ? deserialize(text) : null;
  } catch {
    return null;
  }
}

export function clearLocal() {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}
