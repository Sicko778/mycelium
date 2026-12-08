import { afterEach, describe, expect, it, vi } from 'vitest';
import { isDesktop, isNewer } from '../src/updates.ts';

const memoryStorage = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

describe('updates', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('compares versions number by number', () => {
    expect(isNewer('0.1.12', '0.1.9')).toBe(true);
    expect(isNewer('0.1.9', '0.1.12')).toBe(false);
    expect(isNewer('0.2.0', '0.1.99')).toBe(true);
    expect(isNewer('0.1.5', '0.1.5')).toBe(false);
    expect(isNewer('0.1.5', '0')).toBe(true);
  });

  it('knows the browser from the desktop app', () => {
    expect(isDesktop()).toBe(false);
  });

  it('offers each newer version once while you play, and says so after updating', async () => {
    vi.useFakeTimers();
    vi.stubEnv('VITE_APP_VERSION', '0.1.2');
    vi.resetModules();
    let latest = '0.1.2';
    vi.stubGlobal('fetch', async () => ({ json: async () => ({ version: latest }) }));
    const storage = memoryStorage();
    storage.setItem('mycelium-version', '0.1.1');
    vi.stubGlobal('localStorage', storage);
    const { startUpdateChecks } = await import('../src/updates.ts');
    const offers: string[] = [], updated: string[] = [];
    startUpdateChecks({ offer: (v) => offers.push(v), updated: (v) => updated.push(v), save() {} });
    await vi.advanceTimersByTimeAsync(0);
    expect(updated).toEqual(['0.1.2']); // this launch is newer than the last one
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
});
