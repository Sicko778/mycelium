/**
 * The simulation. No DOM here, so the game, the tests and the balance bot all run the same rules.
 * Everything is a plain number keyed by id in `state.amounts`: resources and units alike.
 */
import {
  MUTATIONS, PRESTIGE, RESISTANCE, RESOURCES, START, THREAT, UNITS, UPGRADES, type MutationDef, type MutationEffect, type UnitDef, type UpgradeDef,
} from './content.ts';
import { fmtCount, fmtTime } from './format.ts';

/** Something worth telling the player about. The UI pops these up as they arrive. */
/** `expires`: game time after which the notice is out of date (a purge warning once the purge has hit), so it isn't shown late. */
export interface Notice { seq: number; time: number; title: string; text: string; kind: 'info' | 'bad' | 'good'; expires?: number }

export interface GameState {
  version: 1;
  amounts: Record<string, number>;
  upgrades: Record<string, number>;
  /** Units and upgrades that have been shown once stay shown. */
  revealed: string[];
  threat: number;
  purges: number;
  groundClaimed: number;
  dormant: boolean;
  starving: boolean;
  /** Seconds of simulated play. */
  time: number;
  lastSaved: number;
  /** Highest count ever reached per id, for stats and future unlocks. */
  peak: Record<string, number>;
  /** Recent notices, newest first. */
  notices: Notice[];
  noticeSeq: number;

  // ---- Kept when you sporulate ----
  /** Unspent genes. */
  genes: number;
  /** Mutation levels. */
  mutations: Record<string, number>;
  sporulations: number;
  /** Nutrients made this run (before upkeep). Genes are paid on this. */
  runNutrients: number;
  /** Growths whose upgrades you've told automation not to buy. Everything else is on. */
  autoUpgradeOff: string[];
  /** Growths with an auto-buyer that you've switched off. */
  autoBuyOff: string[];
  /** Value of `time` when this run began. */
  runStart: number;
  /** Highest genes per minute this run, averaged from the start of the run. */
  bestGeneRate: number;
  /** The coming purge has been warned about. Cleared by the purge, or by going dormant. */
  purgeWarned: boolean;
  /** Totals across every run, for the stats page. */
  lifetime: Lifetime;
  /** Player preferences from the Options page. */
  settings: Settings;
}

export interface Settings { purgeWarning: boolean; purgeSummary: boolean }

export interface Lifetime { nutrients: number; purges: number; genes: number; bestGenes: number }

export const unitById = new Map(UNITS.map((u) => [u.id, u]));
export const upgradeById = new Map(UPGRADES.map((u) => [u.id, u]));
export const mutationById = new Map(MUTATIONS.map((m) => [m.id, m]));
const resourceIds = new Set(RESOURCES.map((r) => r.id));

/** Display name; singular when `count` is exactly 1. */
export function nameOf(id: string, count?: number): string {
  const one = count === 1;
  const u = unitById.get(id);
  if (u) return one ? u.name : u.plural;
  const r = RESOURCES.find((x) => x.id === id);
  return r ? (one ? r.one ?? r.name : r.name) : id;
}

export function newGame(now = Date.now(), mutations: Record<string, number> = {}): GameState {
  const s: GameState = {
    version: 1, amounts: { ...START.amounts }, upgrades: {}, revealed: [], threat: 0, purges: 0,
    groundClaimed: 0, dormant: false, starving: false, time: 0, lastSaved: now, peak: {}, notices: [], noticeSeq: 0,
    genes: 0, mutations: { ...mutations }, sporulations: 0, runNutrients: 0, autoUpgradeOff: [], autoBuyOff: [],
    runStart: 0, bestGeneRate: 0, purgeWarned: false, lifetime: { nutrients: 0, purges: 0, genes: 0, bestGenes: 0 }, settings: { purgeWarning: true, purgeSummary: true },
  };
  for (const m of MUTATIONS) {
    const l = s.mutations[m.id] ?? 0;
    if (l && m.effect.kind === 'headStart') for (const [k, v] of Object.entries(m.effect.amounts)) s.amounts[k] = amount(s, k) + v * l;
  }
  revealNew(s);
  return s;
}

export const amount = (s: GameState, id: string) => s.amounts[id] ?? 0;
export const level = (s: GameState, id: string) => s.upgrades[id] ?? 0;
export const mutationLevel = (s: GameState, id: string) => s.mutations[id] ?? 0;

/** Every owned mutation of one kind, with its level. */
function mutationsOf<K extends MutationEffect['kind']>(s: GameState, kind: K): [Extract<MutationEffect, { kind: K }>, number][] {
  const out: [Extract<MutationEffect, { kind: K }>, number][] = [];
  for (const m of MUTATIONS) {
    const l = mutationLevel(s, m.id);
    if (l && m.effect.kind === kind) out.push([m.effect as Extract<MutationEffect, { kind: K }>, l]);
  }
  return out;
}

// ---------- multipliers ----------

export function outputPerUnit(s: GameState, u: UnitDef): number {
  if (!u.produces) return 0;
  let rate = u.produces.rate;
  for (const up of UPGRADES) {
    const l = level(s, up.id);
    if (!l) continue;
    const e = up.effect;
    if (e.kind === 'produce' && e.unit === u.id) rate *= e.mult ** l;
    if (e.kind === 'groupProduce' && e.group === u.group) rate *= e.mult ** l;
    if (e.kind === 'sporeBonus' && u.produces.id === 'spores') rate *= 1 + e.add * l;
  }
  for (const [e, l] of mutationsOf(s, 'groupOutput')) if (e.group === u.group) rate *= 1 + e.add * l;
  if (u.produces.id === 'spores') rate *= 1 + geneSporeBonus(s);
  for (const [e, l] of mutationsOf(s, 'unitOutput')) if (e.unit === u.id) rate *= 1 + e.add * l;
  if (u.group === 'mycelium' && unitById.has(u.produces.id)) rate *= resistance(s);
  return rate;
}

/** Share of normal growth the chain keeps under the forest's resistance: 1 until sporulating unlocks. */
export function resistance(s: GameState): number {
  if (!RESISTANCE.on || !s.revealed.includes('sporulate')) return 1;
  const hours = Math.max(0, s.time - s.runStart) / 3600;
  return 1 / (1 + (hours / resistanceHours(s)) ** RESISTANCE.steepness);
}

/** Run hours at which resistance halves growth: the base, pushed later by Deep Roots. */
export function resistanceHours(s: GameState): number {
  let later = 0;
  for (const [e, l] of mutationsOf(s, 'resistLater')) later += e.add * l;
  return RESISTANCE.hours * (1 + later);
}

/** Multiplier on every part of a unit's cost, from upgrades. */
export function costMultiplier(s: GameState, unitId: string): number {
  let m = 1;
  for (const up of UPGRADES) if (up.effect.kind === 'cost' && up.effect.unit === unitId) m *= up.effect.mult ** level(s, up.id);
  return m;
}

/** Gross production per second of every id, ignoring upkeep. */
export function production(s: GameState): Record<string, number> {
  const out: Record<string, number> = {};
  for (const u of UNITS) {
    const n = amount(s, u.id);
    if (!u.produces || n <= 0) continue;
    out[u.produces.id] = (out[u.produces.id] ?? 0) + n * outputPerUnit(s, u);
  }
  return out;
}

export function upkeep(s: GameState): number {
  let total = 0;
  for (const u of UNITS) if (u.upkeep) total += amount(s, u.id) * u.upkeep;
  for (const [e, l] of mutationsOf(s, 'upkeep')) total *= 1 - e.sub * l;
  return total;
}

/** Net change per second as the player sees it (nutrients include upkeep). Zero while dormant. */
export function netRates(s: GameState): Record<string, number> {
  if (s.dormant) return {};
  const r = production(s);
  r.nutrients = (r.nutrients ?? 0) - upkeep(s);
  return r;
}

export function threatPerSecond(s: GameState): number {
  if (s.dormant) return -1 / THREAT.dormantDrainSeconds;
  if (s.groundClaimed <= 0) return 0;
  const groundRate = production(s).ground ?? 0;
  let mult = 1;
  for (const up of UPGRADES) if (up.effect.kind === 'threat') mult *= up.effect.mult ** level(s, up.id);
  for (const [e, l] of mutationsOf(s, 'threat')) mult *= 1 - e.sub * l;
  return ((1 + THREAT.perLog10GroundRate * Math.log10(1 + groundRate)) / THREAT.baseFillSeconds) * mult;
}

export function effectiveDefense(s: GameState): number {
  let d = amount(s, 'sclerotium');
  for (const up of UPGRADES) if (up.effect.kind === 'defense') d *= up.effect.mult ** level(s, up.id);
  for (const [e, l] of mutationsOf(s, 'shield')) d *= 1 + e.add * l;
  return d;
}

/** Sclerotia (after upgrades) needed to halve the next purge. */
export const defenseHalf = (s: GameState) =>
  THREAT.defenseHalf * (1 + s.groundClaimed / THREAT.defenseGroundScale) ** THREAT.defenseGroundPower;

/** Fraction of exposed units the next purge will destroy. */
export function purgeLoss(s: GameState): number {
  const d = effectiveDefense(s);
  return THREAT.purgeLoss * (defenseHalf(s) / (defenseHalf(s) + d));
}

// ---------- costs ----------

/** How much each one owned multiplies the next one's price (1 = flat). */
export function costGrowth(s: GameState, u: UnitDef): number {
  let g = u.costGrowth ?? 1;
  if (g === 1) return 1;
  for (const [e, l] of mutationsOf(s, 'costGrowth')) if (e.unit === u.id) g -= e.sub * l;
  return Math.max(1.01, g);
}

/** Total cost of `count` purchases of a unit, given what you already own. */
export function unitCost(s: GameState, u: UnitDef, count = 1): Record<string, number> {
  const g = costGrowth(s, u);
  const factor = (g === 1 ? count : (g ** amount(s, u.id) * (g ** count - 1)) / (g - 1)) * costMultiplier(s, u.id);
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(u.cost)) out[k] = v * factor;
  return out;
}

export function maxPurchases(s: GameState, u: UnitDef): number {
  const g = costGrowth(s, u);
  const m = costMultiplier(s, u.id);
  let best = Infinity;
  for (const [k, raw] of Object.entries(u.cost)) {
    const have = amount(s, k);
    const base = raw * m;
    const n = g === 1
      ? Math.floor(have / base)
      : Math.floor(Math.log(1 + (have * (g - 1)) / (base * g ** amount(s, u.id))) / Math.log(g));
    best = Math.min(best, n);
  }
  return Number.isFinite(best) ? Math.max(0, best) : 0;
}

export function upgradeCost(s: GameState, up: UpgradeDef): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(up.cost)) out[k] = v * up.costGrowth ** level(s, up.id);
  return out;
}

export const isMaxed = (s: GameState, up: UpgradeDef) => up.maxLevel !== undefined && level(s, up.id) >= up.maxLevel;

export function canAfford(s: GameState, cost: Record<string, number>): boolean {
  // Tiny tolerance so floating point never leaves a button greyed out at "exactly enough".
  return Object.entries(cost).every(([k, v]) => amount(s, k) + 1e-9 >= v);
}

function pay(s: GameState, cost: Record<string, number>) {
  for (const [k, v] of Object.entries(cost)) s.amounts[k] = Math.max(0, amount(s, k) - v);
}

// ---------- actions ----------

/** Buys up to `count` purchases (fewer if you can't afford them all). Returns purchases made. */
export function buyUnit(s: GameState, id: string, count: number): number {
  const u = unitById.get(id);
  if (!u || !s.revealed.includes(id)) return 0;
  const n = Math.min(Math.floor(count), maxPurchases(s, u));
  if (n <= 0) return 0;
  pay(s, unitCost(s, u, n));
  s.amounts[id] = amount(s, id) + n;
  revealNew(s);
  return n;
}

export function buyUpgrade(s: GameState, id: string): boolean {
  const up = upgradeById.get(id);
  if (!up || !s.revealed.includes(id)) return false;
  const cost = upgradeCost(s, up);
  if (isMaxed(s, up) || !canAfford(s, cost)) return false;
  pay(s, cost);
  s.upgrades[id] = level(s, id) + 1;
  revealNew(s);
  return true;
}

export function setDormant(s: GameState, dormant: boolean) {
  if (s.dormant === dormant) return;
  s.dormant = dormant;
}

export function notify(s: GameState, kind: Notice['kind'], title: string, text = '', expires?: number) {
  s.noticeSeq++;
  s.notices.unshift({ seq: s.noticeSeq, time: s.time, title, text, kind, ...(expires === undefined ? {} : { expires }) });
  if (s.notices.length > 30) s.notices.length = 30;
}

/** Shows anything whose condition is now met. */
export function revealNew(s: GameState) {
  for (const u of UNITS) {
    if (s.revealed.includes(u.id)) continue;
    const w = u.revealWhen;
    if (w === 'start' || amount(s, w.id) >= w.amount || (s.peak[w.id] ?? 0) >= w.amount) {
      s.revealed.push(u.id);
      if (w !== 'start') notify(s, 'good', `Unlocked: ${u.plural}`, u.desc);
    }
  }
  if (!s.revealed.includes('sporulate') && genesForRun(s) >= 1) {
    s.revealed.push('sporulate');
    notify(s, 'good', 'Unlocked: Sporulating', `You can start over for ${PRESTIGE.currency.toLowerCase()}, which buy permanent mutations.`);
    if (RESISTANCE.on) notify(s, 'bad', 'The forest is fighting back', 'The longer a run lasts, the slower your growths multiply. Sporulating starts it over.');
  }
  for (const up of UPGRADES) {
    if (s.revealed.includes(up.id) || !s.revealed.includes(up.on)) continue;
    // Discounts only appear once you own one, so they can't make your first one cheap.
    if (up.effect.kind === 'cost' && (s.peak[up.effect.unit] ?? 0) < 1 && amount(s, up.effect.unit) < 1) continue;
    const frac = up.revealAt ?? 0.3;
    if (Object.entries(upgradeCost(s, up)).every(([k, v]) => amount(s, k) >= v * frac)) s.revealed.push(up.id);
  }
}

// ---------- automation ----------

export const hasAutomation = (s: GameState, feature: string) =>
  MUTATIONS.some((m) => m.effect.kind === 'automation' && m.effect.feature === feature && mutationLevel(s, m.id) > 0);

/** Growths that have upgrades, in page order: what the auto-upgrade toggles cover. */
export const UPGRADEABLE = UNITS.filter((u) => UPGRADES.some((up) => up.on === u.id)).map((u) => u.id);

export const autoUpgradeOn = (s: GameState, unitId: string) => !s.autoUpgradeOff.includes(unitId);

export function setAutoUpgrade(s: GameState, unitId: string, on: boolean) {
  s.autoUpgradeOff = s.autoUpgradeOff.filter((id) => id !== unitId);
  if (!on) s.autoUpgradeOff.push(unitId);
}

/** Buys every affordable upgrade on growths with auto-upgrade on, cheapest (as a share of what you have) first. */
export function autoBuyUpgrades(s: GameState) {
  if (!hasAutomation(s, 'autoUpgrade')) return;
  const share = (up: UpgradeDef) => Math.max(...Object.entries(upgradeCost(s, up)).map(([k, v]) => v / Math.max(amount(s, k), 1e-9)));
  for (let i = 0; i < 100; i++) {
    const next = UPGRADES
      .filter((up) => autoUpgradeOn(s, up.on) && s.revealed.includes(up.id) && !isMaxed(s, up) && canAfford(s, upgradeCost(s, up)))
      .sort((a, b) => share(a) - share(b))[0];
    if (!next || !buyUpgrade(s, next.id)) return;
  }
}

/** Growths that automation can buy for you. */
export const AUTO_BUYABLE = ['sporangium'];

export const autoBuyOn = (s: GameState, unitId: string) => !s.autoBuyOff.includes(unitId);

export function setAutoBuy(s: GameState, unitId: string, on: boolean) {
  s.autoBuyOff = s.autoBuyOff.filter((id) => id !== unitId);
  if (!on) s.autoBuyOff.push(unitId);
}

/** Buys as many as you can afford of each auto-buyable growth that's switched on. */
export function autoBuyUnits(s: GameState) {
  if (!hasAutomation(s, 'autoUpgrade')) return;
  for (const id of AUTO_BUYABLE) if (autoBuyOn(s, id)) buyUnit(s, id, Infinity);
}

// ---------- time ----------

export interface TickEvents { purges: number; starved: boolean }

/** Advances the game by `dt` seconds. Keep dt small (â‰¤ 1s) for accuracy. */
export function tick(s: GameState, dt: number, events: TickEvents = { purges: 0, starved: false }): TickEvents {
  s.time += dt;
  autoBuyUpgrades(s);
  autoBuyUnits(s);

  if (s.dormant) {
    s.threat = Math.max(0, s.threat - dt / THREAT.dormantDrainSeconds);
    return events;
  }

  const gains = production(s);
  const eat = upkeep(s);
  s.runNutrients += (gains.nutrients ?? 0) * dt;
  s.lifetime.nutrients += (gains.nutrients ?? 0) * dt;
  // Before tracking starts the best stays empty (this also clears a best older saves picked up from the early bump).
  s.bestGeneRate = s.time - s.runStart >= rateTrackedFrom(s) ? Math.max(s.bestGeneRate, geneRate(s)) : 0;
  const nutrients = amount(s, 'nutrients') + ((gains.nutrients ?? 0) - eat) * dt;
  delete gains.nutrients;

  if (nutrients < 0) {
    s.amounts.nutrients = 0;
    if (!s.starving) notify(s, 'bad', 'Starving', `Your growths eat more nutrients than you make. ${pct(THREAT.starveRate)} of everything that eats dies each second until you make more or eat less.`);
    s.starving = true;
    events.starved = true;
    const survive = (1 - THREAT.starveRate) ** dt;
    for (const u of UNITS) if (u.upkeep) s.amounts[u.id] = amount(s, u.id) * survive;
  } else {
    s.amounts.nutrients = nutrients;
    if (s.starving) notify(s, 'info', 'Fed again', 'Nothing is starving any more.');
    s.starving = false;
  }

  for (const [id, v] of Object.entries(gains)) {
    s.amounts[id] = amount(s, id) + v * dt;
    if (id === 'ground') s.groundClaimed += v * dt;
  }

  s.threat += threatPerSecond(s) * dt;
  const eta = purgeEta(s);
  // Once per purge: the countdown jumps around as the threat rate changes, and used to re-warn every time it crossed the line.
  if (s.dormant) s.purgeWarned = false;
  if (s.settings.purgeWarning && !s.purgeWarned && eta <= THREAT.warnSeconds && s.threat < 1) {
    s.purgeWarned = true;
    notify(s, 'bad', `Purge in ${fmtTime(eta)}`, `It will destroy ${pct(purgeLoss(s))} of your growths. Going dormant drains the threat; sclerotia soften the blow.`, s.time + eta);
  }
  if (s.threat >= 1) {
    purge(s);
    events.purges++;
  }

  for (const [id, v] of Object.entries(s.amounts)) if (v > (s.peak[id] ?? 0)) s.peak[id] = v;
  revealNew(s);
  return events;
}

/** Seconds until the next purge at the current rate (Infinity while threat isn't rising). */
export function purgeEta(s: GameState) {
  const rate = threatPerSecond(s);
  return rate > 0 ? (1 - s.threat) / rate : Infinity;
}

export function pct(x: number) { return `${Math.round(x * 100)}%`; }

export function purge(s: GameState) {
  const loss = purgeLoss(s);
  const lost: string[] = [];
  for (const u of UNITS) {
    if (!u.purgeExposure) continue;
    const before = amount(s, u.id);
    s.amounts[u.id] = before * (1 - loss * u.purgeExposure);
    const gone = Math.floor(before) - Math.floor(s.amounts[u.id]);
    if (gone >= 1) lost.push(`${fmtCount(gone)} ${(gone === 1 ? u.name : u.plural).toLowerCase()}`);
  }
  const name = THREAT.purgeNames[s.purges % THREAT.purgeNames.length];
  s.purges++;
  s.lifetime.purges++;
  s.threat = 0;
  s.purgeWarned = false;
  if (s.settings.purgeSummary) notify(s, 'bad', `${name}: ${pct(loss)} destroyed`, lost.length ? `Lost ${lost.join(', ')}.` : 'You had nothing for it to destroy.');
}

export interface OfflineReport { seconds: number; gained: Record<string, number>; purges: number; starved: boolean }

/** Catches up on time away, in one-second steps, capped. */
export function catchUp(s: GameState, seconds: number): OfflineReport {
  const capped = Math.min(Math.max(0, seconds), offlineCapHours(s) * 3600);
  const before = { ...s.amounts };
  const events: TickEvents = { purges: 0, starved: false };
  let left = capped;
  while (left > 0) {
    const dt = Math.min(1, left);
    tick(s, dt, events);
    left -= dt;
  }
  const gained: Record<string, number> = {};
  for (const id of new Set([...Object.keys(before), ...Object.keys(s.amounts)])) {
    const d = amount(s, id) - (before[id] ?? 0);
    if (Math.abs(d) > 1e-9) gained[id] = d;
  }
  return { seconds: capped, gained, purges: events.purges, starved: events.starved };
}

export const isResource = (id: string) => resourceIds.has(id);

/** Hours of progress the game makes while closed. */
export function offlineCapHours(s: GameState): number {
  let h = START.offlineCapHours;
  for (const [e, l] of mutationsOf(s, 'offline')) h += e.hours * l;
  return h;
}

// ---------- prestige ----------

/** Genes before rounding, for x = log10(nutrients) âˆ’ base. */
const geneCurve = (x: number) => (x <= 0 ? 0 : x ** PRESTIGE.power + 10 ** (x / PRESTIGE.divisor) - 1);

/** Genes for a run that made `nutrients`, times `mult` from mutations. */
export function genesFor(nutrients: number, mult = 1): number {
  return Math.floor(geneCurve(Math.log10(Math.max(1, nutrients)) - PRESTIGE.base) * mult + 1e-9);
}

/** How much mutations multiply genes from sporulating. */
export function geneMultiplier(s: GameState): number {
  let m = 1;
  for (const [e, l] of mutationsOf(s, 'genes')) m += e.add * l;
  return m * PRESTIGE.mult;
}

export const genesForRun = (s: GameState) => genesFor(s.runNutrients, geneMultiplier(s));

/**
 * Genes per minute, averaged over the whole run so far. It peaks at the best moment to sporulate:
 * after that, staying longer adds genes more slowly than starting over would. The first minute counts as a full minute.
 */
export const geneRate = (s: GameState) => genesForRun(s) / Math.max(1, (s.time - s.runStart) / 60);

/**
 * Run time (seconds) from which the best rate is tracked. Early in a run genes/min has a small bump (Head Start
 * pays off fast, then growth slows until the top tiers take over) that's lower than the real peak near the wall,
 * so the best rate ignores everything before halfway to the wall. 0 when there's no wall yet.
 */
export function rateTrackedFrom(s: GameState): number {
  return RESISTANCE.on && s.revealed.includes('sporulate') ? resistanceHours(s) * 1800 : 0;
}

/** True once the run is past its peak genes/min: sporulating now beats staying. */
export function pastPeak(s: GameState): boolean {
  return s.bestGeneRate > 0 && s.time - s.runStart >= rateTrackedFrom(s) && geneRate(s) < s.bestGeneRate * 0.99;
}

/** Extra spore output from every gene ever earned (0.5 = +50%). */
export const geneSporeBonus = (s: GameState) => s.lifetime.genes * PRESTIGE.sporesPerGene;

/** Nutrients this run needs to make for one more gene. */
export function nextGeneAt(s: GameState): number {
  // The curve has no neat inverse, so search for where it reaches the next whole gene.
  const target = (genesForRun(s) + 1) / geneMultiplier(s);
  let lo = 0, hi = 1;
  while (geneCurve(hi) < target) hi *= 2;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (geneCurve(mid) < target) lo = mid; else hi = mid;
  }
  return 10 ** (PRESTIGE.base + hi);
}

/** Genes for a mutation's level `owned + 1`. */
export function mutationPrice(m: MutationDef, owned: number): number {
  return Math.ceil(m.costPower !== undefined ? m.cost * (owned + 1) ** m.costPower : m.cost * (m.costGrowth ?? 1) ** owned);
}

export function mutationCost(s: GameState, m: MutationDef): number {
  return mutationPrice(m, mutationLevel(s, m.id));
}

export const isMutationMaxed = (s: GameState, m: MutationDef) => m.maxLevel !== undefined && mutationLevel(s, m.id) >= m.maxLevel;

export function buyMutation(s: GameState, id: string): boolean {
  const m = mutationById.get(id);
  if (!m || isMutationMaxed(s, m)) return false;
  const cost = mutationCost(s, m);
  if (s.genes < cost) return false;
  s.genes -= cost;
  s.mutations[id] = mutationLevel(s, id) + 1;
  // Head Start normally pays out when a run starts; hand over this level's share now so it isn't wasted on the current run.
  if (m.effect.kind === 'headStart') for (const [k, v] of Object.entries(m.effect.amounts)) s.amounts[k] = amount(s, k) + v;
  return true;
}

/** Starts a new run. Keeps genes, mutations and history; resets everything else. Returns genes gained. */
export function sporulate(s: GameState): number {
  const gain = genesForRun(s);
  if (gain < 1) return 0;
  const fresh = newGame(s.lastSaved, s.mutations);
  const kept = {
    genes: s.genes + gain, sporulations: s.sporulations + 1, time: s.time, lastSaved: s.lastSaved,
    notices: s.notices, noticeSeq: s.noticeSeq, autoUpgradeOff: s.autoUpgradeOff, autoBuyOff: s.autoBuyOff, runStart: s.time, settings: s.settings,
    lifetime: { ...s.lifetime, genes: s.lifetime.genes + gain, bestGenes: Math.max(s.lifetime.bestGenes, gain) },
  };
  Object.assign(s, fresh, kept);
  s.revealed.push('sporulate');
  notify(s, 'good', `Sporulated: +${gain} ${gain === 1 ? PRESTIGE.one.toLowerCase() : PRESTIGE.currency.toLowerCase()}`, 'A new run begins. Your mutations came with you.');
  return gain;
}
