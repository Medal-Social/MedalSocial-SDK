/**
 * The e-mail shape the details step and the create route both check: one
 * `@`, something on each side, a dot in the domain, no spaces — the same rule
 * as meda's `looksLikeEmail`.
 *
 * Loose on purpose: the only job is to refuse an address that cannot receive
 * anything. A stricter pattern rejects real addresses.
 */
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The longest address the engine stores. */
const EMAIL_MAX_LENGTH = 320;

/**
 * Whether `value`, trimmed, is a non-blank address of that shape. The length
 * is checked FIRST: the pattern's cost grows with the square of its input.
 */
export function isEmailAddress(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= EMAIL_MAX_LENGTH && EMAIL_SHAPE.test(trimmed);
}
