import { describe, expect, it } from 'vitest';
import { MUTATIONS, PRESTIGE, RESISTANCE, START, THREAT } from '../src/content.ts';
import {
  amount, buyMutation, buyUnit, catchUp, costGrowth, genesFor, genesForRun, geneRate, mutationCost, mutationPrice, newGame, nextGeneAt, offlineCapHours,
  pastPeak, rateTrackedFrom, resistance, resistanceHours, sporulate, threatPerSecond, unitById, upkeep, outputPerUnit, level, revealNew, tick, setAutoUpgrade, autoUpgradeOn, hasAutomation, setAutoBuy,
} from '../src/engine.ts';
import { deserialize, serialize } from '../src/save.ts';

describe('genes', () => {
  it('pays on a curve of nutrients made this run that keeps growing late', () => {
    expect(genesFor(1e7)).toBe(0);
    expect(genesFor(1e8)).toBe(1);
    expect(genesFor(1e12)).toBe(14);
    expect(genesFor(1e20)).toBe(66);
    expect(genesFor(1e30)).toBe(184);
    expect(genesFor(1e40)).toBe(426);
  });

  it('says how far off the next gene is', () => {
    const s = newGame(0);
    s.runNutrients = 1e12;
    const now = genesForRun(s), next = nextGeneAt(s);
    s.runNutrients = next * 1.0001;
    expect(genesForRun(s)).toBe(now + 1);
    s.runNutrients = next * 0.999;
    expect(genesForRun(s)).toBe(now);
  });

  it('counts nutrients made, not nutrients held', () => {
    const s = newGame(0);
    s.amounts.hypha = 100;
    catchUp(s, 100);
    expect(s.runNutrients).toBeCloseTo(100 * 100, -1);
  });
});

describe('sporulating', () => {
  it('refuses when it would earn nothing', () => {
    const s = newGame(0);
    expect(sporulate(s)).toBe(0);
    expect(s.sporulations).toBe(0);
  });

  it('resets the run and keeps genes, mutations and history', () => {
    const s = newGame(0);
    s.amounts = { nutrients: 1e9, hypha: 500, knot: 20, sporangium: 9 };
    s.upgrades = { 'hypha-vigor': 3 };
    s.threat = 0.7;
    s.groundClaimed = 1000;
    s.runNutrients = 1e12;
    s.genes = 5;
    s.mutations = { vigorous: 2 };
    s.time = 1234;
    expect(sporulate(s)).toBe(28); // 14.3 × 2
    expect(s.genes).toBe(33);
    expect(s.mutations).toEqual({ vigorous: 2 });
    expect(s.sporulations).toBe(1);
    expect(s.time).toBe(1234);
    expect(s.amounts).toEqual(START.amounts);
    expect(s.upgrades).toEqual({});
    expect(s.threat).toBe(0);
    expect(s.groundClaimed).toBe(0);
    expect(s.runNutrients).toBe(0);
    expect(s.revealed).toContain('sporulate');
    expect(s.notices[0].title).toContain('+28 genes');
  });

  it('applies Head Start to the next run', () => {
    const s = newGame(0);
    s.mutations = { 'head-start': 2 };
    s.runNutrients = 1e9;
    sporulate(s);
    expect(amount(s, 'sporangium')).toBe(START.amounts.sporangium + 4);
    expect(amount(s, 'spores')).toBe(START.amounts.spores + 50);
  });
});

describe('mutations', () => {
  it('cost genes and stop at their cap', () => {
    const s = newGame(0);
    const m = MUTATIONS.find((x) => x.id === 'spore-economy')!;
    s.genes = 1e6;
    for (let i = 0; i < m.maxLevel!; i++) expect(buyMutation(s, m.id)).toBe(true);
    expect(buyMutation(s, m.id)).toBe(false);
    s.genes = 0;
    expect(buyMutation(s, 'vigorous')).toBe(false);
    expect(mutationCost(s, MUTATIONS.find((x) => x.id === 'vigorous')!)).toBe(1);
  });

  it('change the rules they name', () => {
    const s = newGame(0);
    s.amounts = { knot: 100, hypha: 10, nutrients: 1e9 };
    s.groundClaimed = 1;
    const before = { upkeep: upkeep(s), threat: threatPerSecond(s), growth: costGrowth(s, unitById.get('sporangium')!) };
    s.mutations = { lean: 2, quiet: 1, 'spore-economy': 5, patience: 2 };
    expect(upkeep(s)).toBeCloseTo(before.upkeep * 0.8);
    expect(threatPerSecond(s)).toBeCloseTo(before.threat * 0.9);
    expect(costGrowth(s, unitById.get('sporangium')!)).toBeCloseTo(before.growth - 0.25);
    expect(offlineCapHours(s)).toBe(START.offlineCapHours + 8);
    expect(THREAT.purgeLoss).toBeGreaterThan(0);
  });

  it('Polyploidy adds 10% genes per level, and the next-gene target follows', () => {
    const s = newGame(0);
    s.runNutrients = 1e12; // 14.3 genes before bonuses, 28.6 with the base 2x
    expect(genesForRun(s)).toBe(28);
    s.mutations = { polyploidy: 3 };
    expect(genesForRun(s)).toBe(37);
    const next = nextGeneAt(s);
    s.runNutrients = next * 1.0001;
    expect(genesForRun(s)).toBe(38);
    s.runNutrients = next * 0.999;
    expect(genesForRun(s)).toBe(37);
  });

  it('prices uncapped mutations by level^power and capped ones by doubling', () => {
    const fertile = MUTATIONS.find((m) => m.id === 'fertile')!;
    expect([0, 1, 2, 9].map((l) => mutationPrice(fertile, l))).toEqual([2, 6, 11, 64]);
    const quiet = MUTATIONS.find((m) => m.id === 'quiet')!;
    expect([0, 1, 2].map((l) => mutationPrice(quiet, l))).toEqual([3, 7, 13]);
  });

  it('Head Start pays its new level right away, and in full on later runs', () => {
    const s = newGame(0);
    s.genes = 100;
    s.mutations = { 'head-start': 1 };
    const before = amount(s, 'sporangium');
    expect(buyMutation(s, 'head-start')).toBe(true);
    expect(amount(s, 'sporangium')).toBe(before + 2);
    s.runNutrients = 1e12;
    sporulate(s);
    expect(amount(s, 'sporangium')).toBe((START.amounts.sporangium ?? 0) + 4);
  });

  it('tracks genes per minute over the run and its best, reset by sporulating', () => {
    const s = newGame(0);
    s.revealed.push('sporulate');
    s.runNutrients = 1e12; // 28 genes
    s.time = 300;
    expect(geneRate(s)).toBeCloseTo(5.6);
    tick(s, 1);
    expect(s.bestGeneRate).toBe(0); // the early bump doesn't count: tracking starts halfway to the wall
    expect(pastPeak(s)).toBe(false);
    s.time = rateTrackedFrom(s);
    s.runNutrients = 1e30;
    tick(s, 1);
    const best = s.bestGeneRate;
    expect(best).toBeGreaterThan(0);
    expect(pastPeak(s)).toBe(false);
    s.time += 3600;
    tick(s, 1);
    expect(s.bestGeneRate).toBe(best); // best holds while the rate falls
    expect(pastPeak(s)).toBe(true);
    sporulate(s);
    expect(s.bestGeneRate).toBe(0);
  });

  it('trims levels above the max on load and refunds them', () => {
    const s = newGame(0);
    s.genes = 0;
    s.mutations = { quiet: 8 };
    const back = deserialize(serialize(s));
    expect(back.mutations.quiet).toBe(6);
    const quiet = MUTATIONS.find((m) => m.id === 'quiet')!;
    expect(back.genes).toBe(mutationPrice(quiet, 6) + mutationPrice(quiet, 7));
  });

  it('Vigorous Strain only touches hyphae', () => {
    const s = newGame(0);
    s.amounts = { hypha: 10, knot: 10, nutrients: 0 };
    s.mutations = { vigorous: 2 };
    catchUp(s, 1);
    expect(amount(s, 'hypha')).toBeCloseTo(10 + 10 * unitById.get('knot')!.produces!.rate);
    expect(buyUnit(s, 'hypha', 1)).toBe(0);
  });
});

describe('saves', () => {
  it('keep prestige progress', () => {
    const s = newGame(0);
    s.genes = 42;
    s.mutations = { fertile: 3 };
    s.sporulations = 2;
    const back = deserialize(serialize(s));
    expect(back.genes).toBe(42);
    expect(back.mutations).toEqual({ fertile: 3 });
    expect(back.sporulations).toBe(2);
  });

  it('give older saves credit for their run so far', () => {
    const old = newGame(0) as unknown as Record<string, unknown>;
    delete old.runNutrients;
    delete old.genes;
    delete old.mutations;
    old.peak = { nutrients: 1e12 };
    const back = deserialize(btoa(JSON.stringify(old)));
    expect(back.runNutrients).toBe(1e12);
    expect(back.genes).toBe(0);
    expect(back.mutations).toEqual({});
  });
});

describe('automation', () => {
  it('auto-buys upgrades once Instinct is owned, only on growths left on', () => {
    const s = newGame(0);
    s.amounts.nutrients = 1e6;
    revealNew(s);
    tick(s, 0.1);
    expect(level(s, 'spore-sacs')).toBe(0);
    s.mutations.instinct = 1;
    setAutoUpgrade(s, 'sporangium', false);
    tick(s, 0.1);
    expect(level(s, 'spore-sacs')).toBe(0);
    expect(level(s, 'hypha-vigor')).toBeGreaterThan(0);
    setAutoUpgrade(s, 'sporangium', true);
    tick(s, 0.1);
    expect(level(s, 'spore-sacs')).toBeGreaterThan(0);
  });

  it('keeps the toggles when you sporulate', () => {
    const s = newGame(0);
    s.mutations.instinct = 1;
    setAutoUpgrade(s, 'hypha', false);
    s.runNutrients = 1e12;
    sporulate(s);
    expect(autoUpgradeOn(s, 'hypha')).toBe(false);
    expect(hasAutomation(s, 'autoUpgrade')).toBe(true);
  });
});

describe('auto-buying sporangia', () => {
  it('buys sporangia with Instinct unless switched off', () => {
    const s = newGame(0);
    s.mutations.instinct = 1;
    for (const id of Object.keys(s.upgrades)) delete s.upgrades[id];
    s.autoUpgradeOff = ['hypha', 'sporangium', 'rot', 'sclerotium', 'knot', 'mat', 'fruit', 'ring', 'elder', 'undermind'];
    setAutoBuy(s, 'sporangium', false);
    s.amounts.nutrients = 1000;
    tick(s, 0.01);
    expect(amount(s, 'sporangium')).toBe(START.amounts.sporangium);
    setAutoBuy(s, 'sporangium', true);
    tick(s, 0.01);
    expect(amount(s, 'sporangium')).toBeGreaterThan(START.amounts.sporangium);
    expect(amount(s, 'nutrients')).toBeLessThan(1000);
  });
});

describe('lifetime stats', () => {
  it('carry across sporulating', () => {
    const s = newGame(0);
    s.time = 500;
    s.runNutrients = 1e12;
    s.lifetime.nutrients = 1e12;
    s.lifetime.purges = 3;
    const gain = sporulate(s);
    expect(s.lifetime.genes).toBe(gain);
    expect(s.lifetime.bestGenes).toBe(gain);
    expect(s.lifetime.purges).toBe(3);
    expect(s.lifetime.nutrients).toBe(1e12);
    expect(s.runStart).toBe(500);
  });
});

describe('forest resistance', () => {
  it('starts when sporulating unlocks and halves growth at the set time', () => {
    const s = newGame(0);
    s.time = RESISTANCE.hours * 3600;
    expect(resistance(s)).toBe(1);
    s.revealed.push('sporulate');
    expect(resistance(s)).toBeCloseTo(0.5);
    s.runStart = s.time;
    expect(resistance(s)).toBe(1);
  });

  it('sets in later with Deep Roots, up to its cap', () => {
    const s = newGame(0);
    s.revealed.push('sporulate');
    s.mutations = { 'deep-roots': 5 };
    expect(resistanceHours(s)).toBeCloseTo(RESISTANCE.hours * 1.5);
    s.time = RESISTANCE.hours * 1.5 * 3600;
    expect(resistance(s)).toBeCloseTo(0.5);
    s.genes = 1e9;
    expect(buyMutation(s, 'deep-roots')).toBe(false);
  });
});

describe('gene spore bonus', () => {
  it('adds spore output for every gene ever earned, spent or not', () => {
    const s = newGame(0);
    const sporangium = unitById.get('sporangium')!;
    const base = outputPerUnit(s, sporangium);
    s.lifetime.genes = 50;
    s.genes = 0;
    expect(outputPerUnit(s, sporangium)).toBeCloseTo(base * (1 + 50 * PRESTIGE.sporesPerGene));
    expect(outputPerUnit(s, unitById.get('hypha')!)).toBe(unitById.get('hypha')!.produces!.rate);
  });
});
