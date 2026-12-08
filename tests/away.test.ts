import { describe, expect, it } from 'vitest';
import { AWAY_REPORT_AFTER_MS, AwayTracker } from '../src/away.ts';
import { catchUp, newGame } from '../src/engine.ts';

const MIN = 60_000;

describe('away report', () => {
  it('stays quiet through short absences, however often the tab wakes up', () => {
    const s = newGame(0);
    s.amounts.hypha = 10;
    const away = new AwayTracker(() => s, 0);
    // A background tab catching up once a minute, with the player back at 20 minutes.
    for (let m = 1; m <= 20; m++) catchUp(s, 60);
    expect(away.activity(20 * MIN)).toBeNull();
  });

  it('gives one report covering the whole absence after 30 minutes idle', () => {
    const s = newGame(0);
    s.amounts.hypha = 10;
    const away = new AwayTracker(() => s, 0);
    for (let m = 1; m <= 45; m++) catchUp(s, 60);
    const r = away.activity(45 * MIN)!;
    expect(r.ms).toBe(45 * MIN);
    expect(r.gained.nutrients).toBeCloseTo(10 * 45 * 60, -1);
    // Activity right after doesn't report again.
    expect(away.activity(45 * MIN + 5000)).toBeNull();
  });

  it('activity keeps resetting the clock', () => {
    const s = newGame(0);
    const away = new AwayTracker(() => s, 0);
    expect(away.activity(25 * MIN)).toBeNull();
    expect(away.activity(50 * MIN)).toBeNull();
    expect(away.activity(50 * MIN + AWAY_REPORT_AFTER_MS)).not.toBeNull();
  });
});
