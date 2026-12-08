/**
 * Decides when to show "while you were away": only after a long stretch with no sign of the player,
 * and as one report covering that whole stretch.
 */
import type { GameState } from './engine.ts';

export const AWAY_REPORT_AFTER_MS = 30 * 60 * 1000;

export interface AwayReport { ms: number; gained: Record<string, number>; purges: number; starved: boolean }

export class AwayTracker {
  private lastActive: number;
  private lastSnapshot = 0;
  private baseline: { amounts: Record<string, number>; purges: number } = { amounts: {}, purges: 0 };
  private starved = false;
  private getState: () => GameState;

  /** `lastActive` is when the player was last seen: now, or when they closed the game. */
  constructor(getState: () => GameState, lastActive: number) {
    this.getState = getState;
    this.lastActive = lastActive;
    this.resetBaseline(lastActive);
  }

  /** Call on any sign the player is here. Returns a report if they had been gone long enough. */
  activity(now: number): AwayReport | null {
    const gone = now - this.lastActive;
    const report = gone >= AWAY_REPORT_AFTER_MS ? this.buildReport(gone) : null;
    this.lastActive = now;
    // Moving the baseline at most once a second keeps mouse movement cheap.
    if (report || now - this.lastSnapshot >= 1000) this.resetBaseline(now);
    return report;
  }

  noteStarved() { this.starved = true; }

  /** Starts counting afresh from the current state (after loading or wiping a save). */
  resetBaseline(now: number) {
    const s = this.getState();
    this.baseline = { amounts: { ...s.amounts }, purges: s.purges };
    this.starved = false;
    this.lastSnapshot = now;
  }

  private buildReport(ms: number): AwayReport {
    const s = this.getState();
    const gained: Record<string, number> = {};
    for (const id of new Set([...Object.keys(this.baseline.amounts), ...Object.keys(s.amounts)])) {
      const d = (s.amounts[id] ?? 0) - (this.baseline.amounts[id] ?? 0);
      if (Math.abs(d) >= 1) gained[id] = d;
    }
    return { ms, gained, purges: s.purges - this.baseline.purges, starved: this.starved };
  }
}
