/** A language tag (`nb`, `en-GB`), at most the 35 characters Medal Social takes. */
const LANGUAGE_TAG = /^(?=.{2,35}$)[A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8})*$/;

/**
 * The language of the page the customer booked on, or null when it is not a
 * language tag. Medal Social writes their e-mails about the booking in it.
 *
 * Never an error: it only picks the words, so a value of another shape is
 * left out and the booking goes ahead in the business's own language.
 */
export function customerLocaleOf(raw: unknown): string | null {
  return typeof raw === 'string' && LANGUAGE_TAG.test(raw) ? raw : null;
}
