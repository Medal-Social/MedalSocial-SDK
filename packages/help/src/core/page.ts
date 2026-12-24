import type { Help } from './client';
import type { HelpArticleData, HelpIndex, HelpLocale, HelpMatch } from './types';

export type HelpPage =
  | { kind: 'center'; index: HelpIndex }
  | { kind: 'search'; words: string; results: HelpMatch[] }
  | { kind: 'article'; article: HelpArticleData; index: HelpIndex | null }
  /** Send a permanent redirect. */
  | { kind: 'moved'; to: string }
  | { kind: 'missing' }
  | { kind: 'unavailable' };

/** Everything one address needs. `path` is what comes after the help center's own address. */
export async function getHelp(
  help: Help,
  { locale, path = '', words = '' }: { locale: HelpLocale; path?: string; words?: string }
): Promise<HelpPage> {
  const slug = path.replace(/^\/+|\/+$/g, '');
  if (slug) {
    const [answer, index] = await Promise.all([help.article(locale, slug), help.index(locale)]);
    if (answer.status === 'moved') return { kind: 'moved', to: help.href(locale, answer.slug) };
    if (answer.status !== 'found') return { kind: answer.status };
    return {
      kind: 'article',
      article: answer.data,
      index: index.status === 'found' ? index.data : null,
    };
  }
  if (words.trim()) {
    const answer = await help.search(locale, words);
    if (answer.status === 'found')
      return { kind: 'search', words: words.trim(), results: answer.data };
    return { kind: answer.status === 'missing' ? 'missing' : 'unavailable' };
  }
  const answer = await help.index(locale);
  if (answer.status === 'found') return { kind: 'center', index: answer.data };
  return { kind: answer.status === 'missing' ? 'missing' : 'unavailable' };
}
