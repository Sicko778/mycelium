import { afterEach, describe, expect, it, vi } from 'vitest';
import { announceIfUpdated, isDesktop, isNewer, poll } from '../src/updates.ts';

describe('updates', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('compares versions number by number', () => {
    expect(isNewer('0.1.12', '0.1.9')).toBe(true);
    expect(isNewer('0.1.9', '0.1.12')).toBe(false);
    expect(isNewer('0.2.0', '0.1.99')).toBe(true);
    expect(isNewer('0.1.5', '0.1.5')).toBe(false);
    expect(isNewer('0.1.5', '0')).toBe(true);
  });

  it('only runs in the Windows app', () => {
    expect(isDesktop()).toBe(false);
  });

  it('offers each newer version once while you play', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('localStorage', { getItem: () => null, setItem() {} });
    let latest = '0.1.2';
    const offers: string[] = [];
    poll('0.1.2', async () => latest, { offer: (v) => offers.push(v) }, async () => {});
    await vi.advanceTimersByTimeAsync(0);
    expect(offers).toEqual([]); // already on the latest
    latest = '0.1.3';
    await vi.advanceTimersByTimeAsync(15 * 60_000);
    expect(offers).toEqual(['0.1.3']);
    await vi.advanceTimersByTimeAsync(15 * 60_000);
    expect(offers).toEqual(['0.1.3']); // "Later" means not again for the same version
    latest = '0.1.4';
    await vi.advanceTimersByTimeAsync(15 * 60_000);
    expect(offers).toEqual(['0.1.3', '0.1.4']);
  });

  it('says "updated" once after a newer version starts', () => {
    const m = new Map<string, string>([['mycelium-version', '0.1.1']]);
    vi.stubGlobal('localStorage', { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) });
    const updated: string[] = [];
    announceIfUpdated('0.1.2', { updated: (v) => updated.push(v) });
    announceIfUpdated('0.1.2', { updated: (v) => updated.push(v) });
    expect(updated).toEqual(['0.1.2']);
  });
});
