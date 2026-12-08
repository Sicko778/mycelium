import { describe, expect, it } from 'vitest';
import { THREAT, UNITS, UPGRADES } from '../src/content.ts';
import {
  amount, buyUnit, buyUpgrade, catchUp, maxPurchases, newGame, purge, purgeEta, purgeLoss, setDormant, tick, unitById, unitCost,
} from '../src/engine.ts';
import { fmt } from '../src/format.ts';
import { deserialize, serialize } from '../src/save.ts';

describe('content', () => {
  it('only refers to ids that exist', () => {
    const ids = new Set(['nutrients', 'spores', 'ground', ...UNITS.map((u) => u.id)]);
    for (const u of UNITS) {
      for (const k of Object.keys(u.cost)) expect(ids, `${u.id} cost ${k}`).toContain(k);
      if (u.produces) expect(ids, `${u.id} produces`).toContain(u.produces.id);
      if (u.revealWhen !== 'start') expect(ids, `${u.id} reveal`).toContain(u.revealWhen.id);
    }
    for (const up of UPGRADES) expect(ids, `${up.id} on`).toContain(up.on);
  });
});

describe('buying', () => {
  it('charges every cost and adds the unit', () => {
    const s = newGame(0);
    s.amounts.nutrients = 40;
    expect(buyUnit(s, 'hypha', 2)).toBe(2);
    expect(amount(s, 'hypha')).toBe(2);
    expect(amount(s, 'nutrients')).toBe(10);
    expect(amount(s, 'spores')).toBe(3);
  });

  it('refuses what you cannot afford or have not unlocked', () => {
    const s = newGame(0);
    expect(buyUnit(s, 'hypha', 100)).toBe(1); // only 15 nutrients
    expect(buyUnit(s, 'undermind', 1)).toBe(0);
  });

  it('prices rising-cost units as a geometric series, and max matches', () => {
    const s = newGame(0);
    s.amounts.nutrients = 1e6;
    const u = unitById.get('sporangium')!;
    const n = maxPurchases(s, u);
    expect(unitCost(s, u, n).nutrients).toBeLessThanOrEqual(1e6);
    expect(unitCost(s, u, n + 1).nutrients).toBeGreaterThan(1e6);
    expect(buyUnit(s, 'sporangium', Infinity)).toBe(n);
  });

  it('efficiency cuts every part of the cost and stops at its cap', () => {
    const s = newGame(0);
    s.amounts.nutrients = 1e12;
    s.amounts.spores = 100;
    s.revealed.push('hypha-efficiency');
    expect(buyUpgrade(s, 'hypha-efficiency')).toBe(true);
    expect(buyUpgrade(s, 'hypha-efficiency')).toBe(true);
    expect(buyUpgrade(s, 'hypha-efficiency')).toBe(false);
    expect(unitCost(s, unitById.get('hypha')!, 1)).toEqual({ nutrients: 15 / 4, spores: 0.25 });
    s.amounts.spores = 1;
    expect(buyUnit(s, 'hypha', Infinity)).toBe(4);
    expect(amount(s, 'hypha')).toBe(4);
  });
});

describe('time', () => {
  it('each tier grows the one below it', () => {
    const s = newGame(0);
    s.amounts = { nutrients: 1e6, knot: 10 };
    tick(s, 1);
    expect(amount(s, 'hypha')).toBeCloseTo(10 * unitById.get('knot')!.produces!.rate);
  });

  it('starving kills eaters and floors nutrients at zero', () => {
    const s = newGame(0);
    s.amounts = { nutrients: 0, knot: 100 };
    tick(s, 1);
    expect(s.starving).toBe(true);
    expect(amount(s, 'nutrients')).toBe(0);
    expect(amount(s, 'knot')).toBeCloseTo(100 * (1 - THREAT.starveRate));
  });

  it('threat only starts once you break ground, and a full bar purges', () => {
    const s = newGame(0);
    s.amounts.hypha = 100;
    tick(s, 10);
    expect(s.threat).toBe(0);
    s.groundClaimed = 1;
    s.threat = 0.9999999;
    const loss = purgeLoss(s);
    tick(s, 1);
    expect(s.purges).toBe(1);
    expect(s.threat).toBe(0);
    expect(amount(s, 'hypha')).toBeCloseTo((100 + 0) * (1 - loss), 0);
  });

  it('sclerotia soften purges and spare sporangia', () => {
    const s = newGame(0);
    s.groundClaimed = 1;
    const bare = purgeLoss(s);
    s.amounts.sclerotium = 1000;
    expect(purgeLoss(s)).toBeLessThan(bare / 5);
    s.amounts.sporangium = 10;
    purge(s);
    expect(amount(s, 'sporangium')).toBe(10);
  });

  it('a purge says exactly what it destroyed', () => {
    const s = newGame(0);
    s.amounts.hypha = 100;
    s.amounts.knot = 10;
    purge(s);
    const n = s.notices[0];
    expect(n.kind).toBe('bad');
    expect(n.title).toContain('40% destroyed');
    expect(n.text).toBe('Lost 40 hyphae, 4 mycelial knots.');
  });

  it('dormancy freezes growth and drains threat', () => {
    const s = newGame(0);
    s.amounts.hypha = 10;
    s.threat = 0.5;
    setDormant(s, true);
    tick(s, 60);
    expect(amount(s, 'nutrients')).toBe(15);
    expect(s.threat).toBeCloseTo(0.5 - 60 / THREAT.dormantDrainSeconds);
  });

  it('offline catch-up is capped and reports gains', () => {
    const s = newGame(0);
    s.amounts.hypha = 10;
    const r = catchUp(s, 1e9);
    expect(r.seconds).toBe(12 * 3600);
    expect(r.gained.nutrients).toBeGreaterThan(0);
  });
});

describe('saves', () => {
  it('round-trips through export', () => {
    const s = newGame(0);
    buyUnit(s, 'hypha', 1);
    const back = deserialize(serialize(s));
    expect(back.amounts).toEqual(s.amounts);
    expect(back.revealed).toEqual(s.revealed);
  });

  it('turns old Budding levels into Efficiency levels', () => {
    const s = newGame(0) as unknown as Record<string, unknown>;
    s.upgrades = { 'knot-budding': 2 };
    const back = deserialize(btoa(JSON.stringify(s)));
    expect(back.upgrades).toEqual({ 'knot-efficiency': 2 });
  });

  it('rejects junk', () => {
    expect(() => deserialize('hello')).toThrow();
  });

  it('accepts a save pasted with line breaks, spaces or quotes around it', () => {
    const s = newGame(0);
    buyUnit(s, 'hypha', 1);
    const text = serialize(s);
    const mangled = `"${text.slice(0, 40)}\n  ${text.slice(40, 90)}\r\n${text.slice(90)} "`;
    expect(deserialize(mangled).amounts).toEqual(s.amounts);
    expect(deserialize('```' + text + '```').amounts).toEqual(s.amounts);
  });

  it('fills in fields that a save from an older version is missing', () => {
    const s = newGame(0) as unknown as Record<string, any>;
    delete s.lifetime.bestGenes;
    delete s.settings;
    delete s.autoBuyOff;
    const back = deserialize(btoa(JSON.stringify(s)));
    expect(back.lifetime.bestGenes).toBe(0);
    expect(back.settings.purgeWarning).toBe(true);
    expect(back.autoBuyOff).toEqual([]);
  });
});

describe('format', () => {
  it('abbreviates big numbers', () => {
    expect(fmt(999)).toBe('999');
    expect(fmt(1234)).toBe('1.23K');
    expect(fmt(5.5e9)).toBe('5.5B');
    expect(fmt(1e40)).toBe('1.00e40');
    expect(fmt(1.5e18)).toBe('1.5Qi');
    expect(fmt(2.47e21)).toBe('2.47e21');
  });
});

describe('purge warning', () => {
  it('warns once, 30 seconds before the purge', () => {
    const s = newGame(0);
    s.groundClaimed = 1;
    const rate = (1 - s.threat) / purgeEta(s);
    s.threat = 1 - rate * (THREAT.warnSeconds + 2);
    const warnings = () => s.notices.filter((n) => n.title.startsWith('Purge in')).length;
    tick(s, 1);
    expect(warnings()).toBe(0);
    tick(s, 2);
    expect(warnings()).toBe(1);
    tick(s, 1);
    expect(warnings()).toBe(1);
  });
  it("doesn't warn again when the countdown jumps back over 30 seconds", () => {
    const s = newGame(0);
    s.groundClaimed = 1;
    const rate = (1 - s.threat) / purgeEta(s);
    const warnings = () => s.notices.filter((n) => n.title.startsWith('Purge in')).length;
    for (let i = 0; i < 3; i++) {
      s.threat = 1 - rate * (THREAT.warnSeconds + 0.005); // crosses the line during this tick
      tick(s, 0.01);
      s.threat = 1 - rate * 40; // the threat rate dropped, pushing the purge back out
      tick(s, 0.01);
    }
    expect(warnings()).toBe(1);
    s.threat = 1;
    tick(s, 0.01); // the purge
    s.threat = 1 - rate * 20;
    tick(s, 0.01);
    expect(warnings()).toBe(2);
  });
  it('stays quiet when the purge warning is switched off', () => {
    const s = newGame(0);
    s.groundClaimed = 1;
    s.settings.purgeWarning = false;
    const rate = (1 - s.threat) / purgeEta(s);
    s.threat = 1 - rate * (THREAT.warnSeconds + 1);
    tick(s, 2);
    expect(s.notices.filter((n) => n.title.startsWith('Purge in')).length).toBe(0);
  });
});

describe('purge summary setting', () => {
  it('purges quietly when switched off, and old saves get it switched on', () => {
    const s = newGame(0);
    s.settings.purgeSummary = false;
    s.amounts.hypha = 100;
    purge(s);
    expect(s.notices.length).toBe(0);
    expect(amount(s, 'hypha')).toBeLessThan(100);
    const old = JSON.parse(JSON.stringify(newGame(0)));
    old.settings = { purgeWarning: false };
    const loaded = deserialize(btoa(JSON.stringify(old)));
    expect(loaded.settings).toEqual({ purgeWarning: false, purgeSummary: true });
  });
});
