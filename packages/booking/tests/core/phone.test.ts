import { describe, expect, it } from 'vitest';
import { createPhone, telHref } from '../../src/core/phone';
import { PARITY_CONFIG } from '../support/parity-config';

describe('phone — the strict Norwegian rule', () => {
  const phone = createPhone(PARITY_CONFIG);

  it('dials digits', () => {
    expect(telHref('22 33 44 55')).toBe('tel:22334455');
    expect(phone.telHref('+47 22 33 44 55')).toBe('tel:+4722334455');
  });

  it('strips spacing and a pasted +47 or 0047, never a bare leading 47', () => {
    expect(phone.validate).toBe('strict');
    expect(phone.nationalDigits('400 00 000')).toBe('40000000');
    expect(phone.nationalDigits('+47 400 00 000')).toBe('40000000');
    expect(phone.nationalDigits('0047 (400) 00-000')).toBe('40000000');
    expect(phone.nationalDigits('47 12 34 56')).toBe('47123456');
  });

  it('asks for eight digits and nothing about the first one', () => {
    expect(phone.looksValid('22 33 44 55')).toBe(true);
    expect(phone.looksValid('+4740000000')).toBe(true);
    expect(phone.looksValid('4000000')).toBe(false);
    expect(phone.looksValid('400000000')).toBe(false);
  });

  it('takes a number from another country, written with its country code', () => {
    expect(phone.looksValid('+46 70 123 45 67')).toBe(true);
    expect(phone.looksValid('0046 70 123 45 67')).toBe(true);
    expect(phone.nationalDigits('+46 70 123 45 67')).toBe('+46701234567');
    expect(phone.nationalDigits('0046 (70) 123-45.67')).toBe('+46701234567');
    // The trunk `(0)` written beside the country code is not part of the number.
    expect(phone.nationalDigits('+46 (0)70 123 45 67')).toBe('+46701234567');
    expect(phone.nationalDigits('+44 (0) 20 7946 0958')).toBe('+442079460958');
    expect(phone.looksValid('+46 (0)70 123 45 67')).toBe(true);
    expect(phone.looksValid('+1 212 555 0100')).toBe(true);
  });

  it('keeps +47 Norwegian and refuses a foreign number of the wrong shape', () => {
    expect(phone.nationalDigits('+47 400 00 000')).toBe('40000000');
    expect(phone.looksValid('+47 400 00 0000')).toBe(false);
    expect(phone.nationalDigits('47 12 34 56')).toBe('47123456');
    expect(phone.looksValid('47 12 34 56')).toBe(true);
    expect(phone.looksValid('+46 70 12')).toBe(false);
    expect(phone.looksValid('+46 7012 3456 7890 12')).toBe(false);
    expect(phone.looksValid('+046 70 123 45 67')).toBe(false);
    expect(phone.looksValid('46 70 123 45 67')).toBe(false);
    expect(phone.nationalDigits('+46 70 12')).toBe('+467012');
  });

  it('keeps a 0 the visitor typed, unless it is the trunk (0) beside the code', () => {
    // Inside the number, (0) is a digit: dropping it would book a different phone.
    expect(phone.nationalDigits('+46 70 (0)123 45 67')).toBe('+467001234567');
    expect(phone.nationalDigits('0046 (0) 70 123 45 67')).toBe('+46701234567');
  });

  it('refuses a Norwegian number typed with a stray plus', () => {
    // Eight digits after the + is a Norwegian number, not a country code and a number.
    expect(phone.looksValid('40000000')).toBe(true);
    expect(phone.looksValid('+40000000')).toBe(false);
    expect(phone.looksValid('+4 00 00 000')).toBe(false);
    // Nine is the shortest a foreign number gets (Faroe Islands, +298 + six digits).
    expect(phone.looksValid('+298 123456')).toBe(true);
  });

  it('is loose when the site asks for loose, even in Norway', () => {
    const loose = createPhone({ phone: { country: 'NO', validate: 'loose' } });
    expect(loose.validate).toBe('loose');
    expect(loose.looksValid('+47 400 00 000')).toBe(true);
    expect(loose.nationalDigits('+47 400.00.000')).toBe('+4740000000');
  });
});
