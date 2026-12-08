import { describe, expect, it } from 'vitest';
import { isDesktop, isNewer } from '../src/desktop.ts';

describe('desktop updates', () => {
  it('compares versions number by number', () => {
    expect(isNewer('0.1.12', '0.1.9')).toBe(true);
    expect(isNewer('0.1.9', '0.1.12')).toBe(false);
    expect(isNewer('0.2.0', '0.1.99')).toBe(true);
    expect(isNewer('0.1.5', '0.1.5')).toBe(false);
    expect(isNewer('0.1.5', '0')).toBe(true);
  });

  it('stays out of the way in a browser', () => {
    expect(isDesktop()).toBe(false);
  });
});
