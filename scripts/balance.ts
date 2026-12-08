/**
 * Plays the game with a simple greedy bot and prints when each tier first appears.
 * Use it after changing numbers in src/content.ts:  npm run balance  [hours]
 * Prestige mode plays several runs back to back, sporulating at the end of each:  npm run balance -- [hours per run] --runs [n]
 * Add --at-peak to sporulate when genes/min turns down instead of after a fixed time ([hours] becomes the longest a run may go).
 * From a real save (pasted into a text file):  npm run balance -- [hours] --save save.txt
 * Two bots: "idle" never goes dormant; "active" goes dormant whenever a purge is close.
 * A real player plans better than this bot, so treat its times as a rough upper bound.
 */
import { MUTATIONS, PRESTIGE, RESISTANCE, UNITS, UPGRADES } from '../src/content.ts';
import {
  amount, buyUnit, buyUpgrade, canAfford, maxPurchases, netRates, newGame, setDormant, tick, unitById, unitCost, upgradeCost, upkeep,
  production, defenseHalf, effectiveDefense, genesForRun, geneRate, resistanceHours, sporulate, buyMutation, mutationCost, isMutationMaxed, type GameState,
} from '../src/engine.ts';
import { fmt, fmtTime } from '../src/format.ts';
import { deserialize } from '../src/save.ts';
import { readFileSync } from 'node:fs';

const hours = Number(process.argv[2] ?? 8);
/** Try other gene curves without editing content.ts: GENE_DIVISOR=20 npm run balance -- 8 --runs 10 */
if (process.env.GENE_DIVISOR) PRESTIGE.divisor = Number(process.env.GENE_DIVISOR);
if (process.env.GENE_MULT) PRESTIGE.mult = Number(process.env.GENE_MULT);
/** Try other forest walls: RESIST_HOURS=3 RESIST_STEEP=8 npm run balance ...   RESIST=0 turns the wall off. */
if (process.env.RESIST === '0') RESISTANCE.on = false;
if (process.env.RESIST_HOURS) RESISTANCE.hours = Number(process.env.RESIST_HOURS);
if (process.env.RESIST_STEEP) RESISTANCE.steepness = Number(process.env.RESIST_STEEP);
/** How much later resistance sets in per level of Deep Roots: ROOTS_LATER=0.15 */
if (process.env.ROOTS_LATER) {
  const roots = MUTATIONS.find((m) => m.id === 'deep-roots')!.effect;
  if (roots.kind === 'resistLater') roots.add = Number(process.env.ROOTS_LATER);
}
const chain = UNITS.filter((u) => u.group === 'mycelium').map((u) => u.id);
const rotIds = ['rot', 'canker', 'blight'];
// Knobs, overridable from the environment to try other play styles (e.g. CHAIN_EAT=0.5 npm run balance).
/** Most of the tier below a chain purchase may eat. Eating too much starves the chain. */
const CHAIN_EAT = Number(process.env.CHAIN_EAT ?? 0.1);
/** Share of spores and spare nutrients rot may spend each decision. */
const ROT_SHARE = Number(process.env.ROT_SHARE ?? 0.05);
/** Most of nutrient income rot's upkeep may take. */
const ROT_UPKEEP = Number(process.env.ROT_UPKEEP ?? 0.15);

function decide(s: GameState, active: boolean) {
  if (active) {
    if (!s.dormant && s.threat > 0.95) setDormant(s, true);
    if (s.dormant && s.threat < 0.05) setDormant(s, false);
  }
  const income = () => production(s).nutrients ?? 0;
  const affordableShare = (cost: Record<string, number>, share: number) =>
    Object.entries(cost).every(([k, v]) => v <= amount(s, k) * share);

  // Upgrades, cheapest first, when they cost under half of what we hold.
  for (const up of [...UPGRADES].sort((a, b) => (upgradeCost(s, a).nutrients ?? 0) - (upgradeCost(s, b).nutrients ?? 0))) {
    if (!s.revealed.includes(up.id)) continue;
    const c = upgradeCost(s, up);
    if (canAfford(s, c) && affordableShare(c, 0.5)) buyUpgrade(s, up.id);
  }
  // Spores.
  const spor = unitById.get('sporangium')!;
  while (affordableShare(unitCost(s, spor), 0.35) && buyUnit(s, 'sporangium', 1)) { /* keep buying */ }

  // Never let upkeep exceed 70% of income.
  const roomFor = (id: string) => (upkeep(s) + (unitById.get(id)!.upkeep ?? 0)) <= income() * 0.7;

  // Defense: keep sclerotia near the half-purge point once threat is a thing.
  if (s.groundClaimed > 0 && effectiveDefense(s) < defenseHalf(s) && roomFor('sclerotium')) {
    if (affordableShare(unitCost(s, unitById.get('sclerotium')!), 0.15)) buyUnit(s, 'sclerotium', 1);
  }
  // Save up for a newly revealed tier if it's within ~10 minutes of income.
  const next = chain.find((id) => s.revealed.includes(id) && amount(s, id) < 1);
  const nextCost = next ? unitCost(s, unitById.get(next)!, 1).nutrients : 0;
  const reserve = next && nextCost <= income() * 600 ? nextCost : 0;
  // Rot, in bulk like a player would: Blights from Cankers, Cankers from Soft Rot, then more Soft Rot,
  // each with a share of spores and nutrients. Ground pays for Colonize and the top growths.
  for (const id of [...rotIds].reverse()) {
    if (!s.revealed.includes(id)) continue;
    const u = unitById.get(id)!;
    let n = maxPurchases(s, u);
    for (const [k, v] of Object.entries(unitCost(s, u, 1))) if (k === 'spores' || k === 'nutrients') n = Math.min(n, Math.floor(Math.max(0, amount(s, k) - (k === 'nutrients' ? reserve : 0)) * ROT_SHARE / v));
    // Keep rot's own upkeep to a slice of income so it never crowds out the chain.
    const rotUpkeep = rotIds.reduce((t, r) => t + amount(s, r) * (unitById.get(r)!.upkeep ?? 0), 0);
    while (n > 0 && (rotUpkeep + n * (u.upkeep ?? 0) > income() * ROT_UPKEEP || upkeep(s) + n * (u.upkeep ?? 0) > income() * 0.7)) n = Math.floor(n / 2);
    if (n > 0) buyUnit(s, id, n);
  }
  // Spend remaining spores on the highest chain tier we can afford, as many as possible.
  for (const id of [...chain].reverse()) {
    if (!s.revealed.includes(id)) continue;
    const u = unitById.get(id)!;
    let n = maxPurchases(s, u);
    if (id !== next) n = Math.min(n, Math.floor(Math.max(0, amount(s, 'nutrients') - reserve) / unitCost(s, u, 1).nutrients));
    // Don't eat much of the tier below: it's what grows this one.
    for (const [k, v] of Object.entries(unitCost(s, u, 1))) if (unitById.has(k) && amount(s, id) >= 1) n = Math.min(n, Math.floor(amount(s, k) * CHAIN_EAT / v));
    while (n > 0 && (upkeep(s) + n * (u.upkeep ?? 0)) > income() * 0.7) n = Math.floor(n / 2);
    if (n > 0) buyUnit(s, id, n);
  }
}

function run(active: boolean) {
  const s = newGame(0);
  const firsts: [string, number][] = [];
  const seen = new Set<string>();
  const total = hours * 3600;
  let starvedSeconds = 0;
  const purgeTimes: number[] = [];
  const genesAt: string[] = [];
  for (let t = 0; t < total; t++) {
    if (t % 5 === 0) decide(s, active);
    if (t > 0 && [1, 2, 4, 8, 16].includes(t / 3600)) genesAt.push(`${t / 3600}h: ${genesForRun(s)}`);
    const before = s.purges;
    tick(s, 1);
    if (s.purges > before) purgeTimes.push(s.time);
    if (s.starving) starvedSeconds++;
    for (const id of [...chain, 'rot', 'canker', 'blight']) {
      if (!seen.has(id) && amount(s, id) >= 1) { seen.add(id); firsts.push([id, s.time]); }
    }
  }
  console.log(`\n=== ${active ? 'active (uses dormancy)' : 'idle (never dormant)'} bot, ${hours}h ===`);
  for (const [id, t] of firsts) console.log(`  first ${unitById.get(id)!.name.padEnd(16)} ${fmtTime(t)}`);
  if (purgeTimes.length) {
    console.log(`  first purge at ${fmtTime(purgeTimes[0])}`);
    const marks = [1, 2, 4, 8, 16].filter((h) => h <= hours);
    let from = 0;
    for (const h of marks) {
      const inside = purgeTimes.filter((t) => t > from * 3600 && t <= h * 3600);
      const gaps = inside.slice(1).map((t, i) => t - inside[i]);
      const avg = gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : NaN;
      console.log(`  ${String(from).padStart(2)}h–${h}h: ${inside.length} purges, one every ${gaps.length ? fmtTime(avg) : '—'}`);
      from = h;
    }
  }
  console.log(`  genes if sporulating at ${genesAt.join(', ')}`);
  const r = netRates(s);
  console.log(`  purges: ${s.purges}   starving: ${fmtTime(starvedSeconds)}   sporangia: ${fmt(amount(s, 'sporangium'))}   sclerotia: ${fmt(amount(s, 'sclerotium'))}`);
  console.log(`  nutrients ${fmt(amount(s, 'nutrients'))} (${fmt(r.nutrients ?? 0)}/s)   spores/s ${fmt(r.spores ?? 0, 2)}   ground ${fmt(amount(s, 'ground'))} (${fmt(r.ground ?? 0, 2)}/s)`);
  console.log(`  units: ${chain.map((id) => `${id} ${fmt(amount(s, id))}`).join(', ')}`);
}

/** Plays `runs` runs of `hours` each, sporulating after each and spending genes on the cheapest mutations. */
function prestigeRuns(runs: number) {
  const s = newGame(0);
  const watch = ['fruit', 'ring', 'elder', 'undermind'];
  console.log(`\n=== prestige: ${runs} idle runs of ${hours}h ===`);
  for (let r = 1; r <= runs; r++) {
    const firsts: string[] = [];
    const seen = new Set<string>();
    let peak = 0, peakAt = 0, length = hours * 3600, lateBest = 0;
    for (let t = 0; t < hours * 3600; t++) {
      if (t % 5 === 0) decide(s, false);
      tick(s, 1);
      const rate = geneRate(s);
      if (rate > peak) { peak = rate; peakAt = t; }
      for (const id of watch) if (!seen.has(id) && amount(s, id) >= 1) { seen.add(id); firsts.push(`${id} ${fmtTime(t)}`); }
      // --at-peak: sporulate once genes/min has clearly turned down. Genes/min has a small early bump (Head Start pays
      // off fast) before the real peak, so only track the peak once resistance is halfway to its halving point.
      if (atPeak && t > resistanceHours(s) * 1800) {
        lateBest = Math.max(lateBest, rate);
        if (rate < lateBest * 0.97) { length = t; break; }
      }
    }
    if (atPeak) firsts.unshift(`ran ${fmtTime(length)}, deep roots ${s.mutations['deep-roots'] ?? 0}`);
    const gained = sporulate(s);
    const bought: string[] = [];
    for (;;) {
      const options = MUTATIONS.filter((m) => !isMutationMaxed(s, m) && mutationCost(s, m) <= s.genes)
        .sort((a, b) => mutationCost(s, a) - mutationCost(s, b));
      if (!options.length || !buyMutation(s, options[0].id)) break;
      bought.push(options[0].id);
    }
    console.log(`  run ${r}: ${firsts.join(', ') || 'no milestones'}  →  +${gained} genes (rate peaked at ${fmtTime(peakAt)}: ${fmt(peak, 2)}/min), bought ${bought.length} levels, ${s.genes} left`);
  }
  console.log(`  mutations: ${Object.entries(s.mutations).map(([k, v]) => `${k} ${v}`).join(', ')}`);
}

/** Plays on from a real save for `hours`, printing genes and genes/min over time: once continuing the current run, once from a fresh run. */
function fromSave(file: string) {
  const text = readFileSync(file, 'utf8').trim();
  const marks = [0.25, 0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 16].filter((h) => h <= hours);
  const play = (label: string, s: GameState) => {
    const offset = s.time - s.runStart;
    let peak = 0, peakAt = 0;
    const rows: string[] = [];
    for (let t = 0; t < hours * 3600; t++) {
      if (t % 5 === 0) decide(s, false);
      tick(s, 1);
      const rate = geneRate(s);
      if (rate > peak) { peak = rate; peakAt = s.time - s.runStart; }
      const runH = (s.time - s.runStart) / 3600;
      if (marks.length && rows.length < marks.length) {
        const m = marks.find((h) => Math.abs(runH - h) < 0.5 / 3600);
        if (m !== undefined) rows.push(`    ${fmtTime(m * 3600).padEnd(8)} ${fmt(genesForRun(s)).padStart(8)} genes   ${fmt(rate, 2).padStart(7)}/min`);
      }
    }
    console.log(`\n=== ${label} (run already ${fmtTime(offset)} in) ===`);
    console.log(rows.join('\n'));
    console.log(`  rate peaked at ${fmtTime(peakAt)} into the run: ${fmt(peak, 2)}/min`);
  };
  play('continuing your current run', deserialize(text));
  const fresh = deserialize(text);
  sporulate(fresh);
  play('fresh run with your mutations', fresh);
}

const atPeak = process.argv.includes('--at-peak');
const runsFlag = process.argv.indexOf('--runs');
const saveFlag = process.argv.indexOf('--save');
if (saveFlag > 0) fromSave(process.argv[saveFlag + 1]);
else if (runsFlag > 0) prestigeRuns(Number(process.argv[runsFlag + 1] ?? 3));
else {
  run(false);
  run(true);
}
