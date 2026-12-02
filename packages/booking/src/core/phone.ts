/**
 * The booking flow's "never a dead end" affordances hand the visitor to the
 * telephone: a service the business does not take online, a slot inside the
 * lead time, a fully-booked day, a change asked for inside the cancellation
 * window. They all dial the same number, so they all build the link the same
 * way — one rule, in one place.
 *
 * The number itself is always a prop (`config.contact.phone`), and may be
 * missing, so every one of those sentences also has an unlinked form: a `tel:`
 * that dials nothing looks like an offer and fails in the visitor's hand.
 */

import type { BookingConfig } from './config';

/** `22 33 44 55` → `tel:22334455`. Spaces are typography; a phone dials digits. */
export function telHref(phone: string): string {
  return `tel:${phone.replace(/\s/g, '')}`;
}

export interface Phone {
  readonly country: string;
  /** `strict` only for a country with a built-in rule set (`NO` in 0.x). */
  readonly validate: 'strict' | 'loose';
  telHref(phone: string): string;
  /**
   * What the details step submits, out of what the visitor typed: the national
   * digits, or `+<digits>` for a number from another country under `strict`.
   */
  nationalDigits(value: string): string;
  /**
   * Whether the typed value is plausibly a number for this country — under
   * `strict`, or a number from another country written with its `+`/`00`
   * country code.
   */
  looksValid(value: string): boolean;
}

/**
 * Norway, the one strict rule set — for Norwegian numbers. A visitor with a
 * foreign mobile (a Swede on holiday, a parent with a Polish SIM) types it
 * with its own country code, and that is a number too: see
 * {@link internationalDigits}.
 *
 * The contact is deduplicated on this number, so «400 00 000» and
 * «+4740000000» from one parent must not become two families in the CRM.
 * Spacing goes, and so does a country code they pasted in on top of the `+47`
 * the field already shows.
 *
 * Only `+47` and `0047` are stripped, never a bare leading `47`: `47 12 34 56`
 * is an ordinary eight-digit Norwegian number, and taking the first two digits
 * off it would submit somebody else's phone.
 *
 * A number that says it is from another country (`+46 70 123 45 67`,
 * `0046 70 123 45 67`) comes back as `+46701234567`, one spelling for both, so
 * the dedup still compares like with like. Medal Social reads a leading `+` as
 * international and an eight-digit number as Norwegian, so both are safe to
 * submit as they are.
 */
function norwegianDigits(value: string): string {
  return internationalDigits(value) ?? value.replace(/[\s()-]/g, '').replace(/^(?:\+47|0047)/, '');
}

/**
 * An explicitly international number that is not Norwegian, as `+<digits>`,
 * or `null` when the value is not one.
 *
 * Explicit means a leading `+` or `00`: without one the digits are read as a
 * Norwegian number, never guessed at. `+47`/`0047` is not international here —
 * it is the Norwegian rule's to strip. The rest is E.164's shape, 9–15 digits
 * after the prefix, and a country code never starts with 0.
 *
 * Nine, not E.164's floor of seven: a country code plus a national number is
 * nine digits or more for every country a Norwegian salon will meet, and an
 * eight-digit Norwegian number typed with a stray `+` (`+40000000`) is exactly
 * eight. Accepting it would submit a different contact than the one saved.
 *
 * A `(0)` is the domestic trunk prefix written beside the country code
 * (`+46 (0)70 123 45 67`, the British and German habit too), and only there is
 * it dropped: kept, it would submit `+460701234567`, which has the right shape
 * and dials nobody. Anywhere else (`+46 70 (0)123 45 67`) its 0 is a digit the
 * visitor typed, and stays.
 */
function internationalDigits(value: string): string | null {
  const trunkless = value.replace(/^(\s*(?:\+|00)\s*\d{1,3})\s*\(\s*0\s*\)/, '$1');
  const match = /^(?:\+|00)(\d+)$/.exec(trunkless.replace(/[\s().-]/g, ''));
  if (match === null) return null;
  const digits = match[1] as string;
  if (digits.startsWith('47') || !/^[1-9]\d{8,14}$/.test(digits)) return null;
  return `+${digits}`;
}

/**
 * Eight digits, and nothing about which digit comes first — or a number from
 * another country, written with its country code.
 *
 * A claim about length, so a rule about length: requiring a leading 4 or 9
 * would be a *mobile* rule, and would answer a parent who typed a landline by
 * telling them a digit was missing when eight were present.
 */
function looksNorwegian(value: string): boolean {
  return internationalDigits(value) !== null || /^\d{8}$/.test(norwegianDigits(value));
}

/** Anywhere else: separators go, a leading `+` stays, and 6–15 digits is E.164-ish. */
function looseDigits(value: string): string {
  return value.replace(/[\s().-]/g, '');
}

function looksE164ish(value: string): boolean {
  return /^\+?\d{6,15}$/.test(looseDigits(value));
}

export function createPhone(config: Pick<BookingConfig, 'phone'>): Phone {
  const { country } = config.phone;
  if (country === 'NO' && config.phone.validate === 'strict') {
    return {
      country,
      validate: 'strict',
      telHref,
      nationalDigits: norwegianDigits,
      looksValid: looksNorwegian,
    };
  }
  return {
    country,
    validate: 'loose',
    telHref,
    nationalDigits: looseDigits,
    looksValid: looksE164ish,
  };
}
