import { describe, expect, it } from 'vitest';
import {
  accountMarker,
  isKnownAccount,
  mayOwnRecord,
  ownsRecord,
  UNREAD_ACCOUNT,
} from '../../src/core/account-marker';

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

describe('ownsRecord', () => {
  it('is the same account, or the same guest', () => {
    expect(ownsRecord('kari', 'kari')).toBe(true);
    expect(ownsRecord(null, null)).toBe(true);
    expect(ownsRecord('kari', 'ola')).toBe(false);
    expect(ownsRecord('kari', null)).toBe(false);
    expect(ownsRecord(null, 'kari')).toBe(false);
  });

  it('is never an unread login’s: two of them can be two people', () => {
    expect(ownsRecord(UNREAD_ACCOUNT, 'kari')).toBe(false);
    expect(ownsRecord(UNREAD_ACCOUNT, null)).toBe(false);
    expect(ownsRecord(UNREAD_ACCOUNT, UNREAD_ACCOUNT)).toBe(false);
    expect([null, UNREAD_ACCOUNT, 'kari'].map(isKnownAccount)).toEqual([false, false, true]);
    expect(mayOwnRecord(UNREAD_ACCOUNT, 'kari')).toBe(true);
    expect(mayOwnRecord('kari', null)).toBe(true);
    expect(mayOwnRecord('kari', 'ola')).toBe(false);
  });
});
