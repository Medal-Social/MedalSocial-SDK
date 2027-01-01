import { describe, expect, it } from 'vitest';
import { CONSENT_SOURCE, marketingConsent, shownMarketingConsent } from '../../src/core/consent';
import { PARITY_CONFIG } from '../support/parity-config';

describe('marketingConsent', () => {
  it('is the site’s sentence and version, filed under the booking source', () => {
    expect(marketingConsent(PARITY_CONFIG)).toEqual({
      text: PARITY_CONFIG.consent.marketing?.text,
      version: 'demo-booking-2026-08',
      source: CONSENT_SOURCE,
    });
    expect(CONSENT_SOURCE).toBe('booking');
  });

  it('is null for a site that offers no marketing box', () => {
    const none = { locale: 'nb-NO', consent: { termsUrl: null, marketing: null } };
    expect(marketingConsent(none)).toBeNull();
    expect(shownMarketingConsent(none, 'v1')).toBeNull();
  });
});

describe('a marketing consent in more languages', () => {
  const consent = {
    termsUrl: null,
    marketing: {
      text: 'Send meg tilbud.',
      version: 'nb-1',
      translations: { en: { text: 'Send me offers.', version: 'en-1' } },
    },
  };

  it.each([
    ['en-GB', 'Send me offers.', 'en-1'],
    ['EN', 'Send me offers.', 'en-1'],
    ['nb-NO', 'Send meg tilbud.', 'nb-1'],
    ['ar', 'Send meg tilbud.', 'nb-1'],
  ])('shows a page in %s «%s»', (locale, text, version) => {
    expect(marketingConsent({ locale, consent })).toEqual({
      text,
      version,
      source: CONSENT_SOURCE,
    });
  });

  it.each(['nb-NO', 'no', 'nn-NO'])(
    'reads %s as Norwegian on a site that starts in English',
    (locale) => {
      const nb = { text: 'Send meg tilbud.', version: 'nb-1' };
      const marketing = { text: 'Send me offers.', version: 'en-1', translations: { nb } };
      expect(marketingConsent({ locale, consent: { termsUrl: null, marketing } })).toMatchObject(
        nb
      );
    }
  );

  it('never shows Bokmål readers a Nynorsk sentence', () => {
    const nn = { text: 'Send meg tilbod.', version: 'nn-1' };
    const marketing = { text: 'Send meg tilbud.', version: 'nb-1', translations: { nn } };
    const shown = (locale: string) =>
      marketingConsent({ locale, consent: { termsUrl: null, marketing } })?.version;
    expect([shown('nb-NO'), shown('no'), shown('nn-NO')]).toEqual(['nb-1', 'nb-1', 'nn-1']);
  });

  it.each([
    ['en-1', 'Send me offers.'],
    ['nb-1', 'Send meg tilbud.'],
    ['gone', 'Send meg tilbud.'],
    [undefined, 'Send meg tilbud.'],
    [{}, 'Send meg tilbud.'],
  ])('files a page that showed %s as «%s»', (version, text) => {
    expect(shownMarketingConsent({ consent }, version)?.text).toBe(text);
  });
});
