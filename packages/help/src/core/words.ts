import type { HelpLocale } from './types';

export type HelpWords = {
  helpCenter: string;
  search: string;
  searchPlaceholder: string;
  noMatches: string;
  other: string;
  updated: string;
};

const WORDS: Record<HelpLocale, HelpWords> = {
  en: {
    helpCenter: 'Help center',
    search: 'Search',
    searchPlaceholder: 'Search for help',
    noMatches: 'Nothing found. Try other words.',
    other: 'More articles',
    updated: 'Updated',
  },
  nb: {
    helpCenter: 'Hjelpesenter',
    search: 'Søk',
    searchPlaceholder: 'Søk etter hjelp',
    noMatches: 'Ingen treff. Prøv andre ord.',
    other: 'Flere artikler',
    updated: 'Oppdatert',
  },
  ar: {
    helpCenter: 'مركز المساعدة',
    search: 'بحث',
    searchPlaceholder: 'ابحث عن مساعدة',
    noMatches: 'لا توجد نتائج. جرّب كلمات أخرى.',
    other: 'مقالات أخرى',
    updated: 'آخر تحديث',
  },
};

export function helpWords(locale: HelpLocale, own?: Partial<HelpWords>): HelpWords {
  return { ...WORDS[locale], ...own };
}
