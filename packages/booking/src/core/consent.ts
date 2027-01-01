/**
 * The marketing opt-in on the details step, in one place because two ends need
 * the same one: the checkbox that renders it and the route handler that files
 * it.
 *
 * A consent is not a boolean column. It is a record of a sentence somebody
 * agreed to, on a day, in a wording — which is why the engine's endpoint takes
 * `consent_text` and `version` alongside `granted`, and why the sentence cannot
 * live only inside the component. Two copies would drift on the first rewrite,
 * and the drift would be silent: the box would say one thing and the record
 * would keep another.
 *
 * The sentence and its version are the SITE's (`config.consent.marketing`) —
 * it names the business, and only the business can say what it promises. The
 * version must be bumped whenever the sentence changes: the point of storing it
 * is to answer, years later, *which* wording a given customer agreed to.
 *
 * The box is unticked by default wherever it is rendered. A pre-ticked box is
 * not a consent under GDPR, however much traffic it would buy.
 *
 * A page in another language shows that language's sentence, which is a wording
 * of its own and so has a version of its own (`translations`). The browser says
 * which version it drew, and the server files that one.
 *
 * Deliberately free of React so a `server-only` route can import it.
 */

import type { BookingConfig } from './config';

/** How the record says where the consent came from — the same word the CRM
 * files the contact itself under. */
export const CONSENT_SOURCE = 'booking';

export interface MarketingConsent {
  text: string;
  version: string;
  source: typeof CONSENT_SOURCE;
}

const filed = ({ text, version }: { text: string; version: string }): MarketingConsent => ({
  text,
  version,
  source: CONSENT_SOURCE,
});

/** One language under three tags, as `labelPackFor` reads them. Nynorsk may read
 * the Bokmål sentence; never the other way around. */
const NORWEGIAN = ['nb', 'no', 'nn'];

/**
 * The marketing consent a page in `config.locale` shows: its language's own
 * sentence, else the site's first one. `null` when it offers no marketing box.
 */
export function marketingConsent(
  config: Pick<BookingConfig, 'consent' | 'locale'>
): MarketingConsent | null {
  const marketing = config.consent.marketing;
  if (marketing === null) return null;
  const { language } = new Intl.Locale(config.locale);
  const tags = NORWEGIAN.includes(language) ? [language, 'nb', 'no'] : [language];
  const own = tags.map((tag) => marketing.translations?.[tag]).find(Boolean);
  return filed(own ?? marketing);
}

/**
 * The marketing consent to file for a page that showed `version`. A page that
 * named none, or one this site does not have, gets the site's first sentence:
 * it is the only one there was before a page could name it.
 */
export function shownMarketingConsent(
  config: Pick<BookingConfig, 'consent'>,
  version: unknown
): MarketingConsent | null {
  const marketing = config.consent.marketing;
  if (marketing === null) return null;
  const shown = Object.values(marketing.translations ?? {}).find(
    (translation) => translation.version === version
  );
  return filed(shown ?? marketing);
}
