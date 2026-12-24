import { describe, expect, it } from 'vitest';
import { accountMarker } from '../../src/core/account-marker';

describe('accountMarker', () => {
  it('is one marker per address, however it is written, and never the address', () => {
    const kari = accountMarker('kari@example.no');
    expect(kari).toMatch(/^[0-9a-z]+$/);
    expect(accountMarker(' Kari@Example.no ')).toBe(kari);
    expect(accountMarker('ola@example.no')).not.toBe(kari);
  });

  it('is null for a guest', () => {
    expect(accountMarker(null)).toBeNull();
    expect(accountMarker(undefined)).toBeNull();
    expect(accountMarker('  ')).toBeNull();
  });
});
