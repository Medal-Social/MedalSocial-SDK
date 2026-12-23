import type { Help } from './client';
import type { HelpArticleData, HelpIndex, HelpLanguages, HelpLocale } from './types';
import { helpWords } from './words';

export type HelpMeta = {
  title: string;
  description: string;
  canonical: string;
  /** For `hreflang`: language to full address. */
  languages: Partial<Record<HelpLocale, string>>;
};

function addresses(help: Help, languages: HelpLanguages): HelpMeta['languages'] {
  return Object.fromEntries(
    Object.entries(languages).map(([locale, slug]) => [
      locale,
      help.origin + help.href(locale as HelpLocale, slug),
    ])
  );
}

export function articleMeta(help: Help, article: HelpArticleData): HelpMeta {
  return {
    title: article.title,
    description: article.description,
    canonical: help.origin + help.href(article.locale, article.slug),
    languages: addresses(help, article.languages),
  };
}

/** Structured data for search engines: the way to the article, and its questions. */
export function articleData(help: Help, article: HelpArticleData): Record<string, unknown>[] {
  const url = (slug?: string) => help.origin + help.href(article.locale, slug);
  const crumbs = [
    { name: helpWords(article.locale).helpCenter, item: url() },
    { name: article.title, item: url(article.slug) },
  ];
  const questions = article.body.flatMap((block) =>
    block._type === 'helpQuestion' && block.question && block.answer
      ? [
          {
            '@type': 'Question',
            name: block.question,
            acceptedAnswer: { '@type': 'Answer', text: block.answer },
          },
        ]
      : []
  );
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: crumbs.map((crumb, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        ...crumb,
      })),
    },
    ...(questions.length > 0
      ? [{ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: questions }]
      : []),
  ];
}

/** For `<script type="application/ld+json">`. A `<` in a text cannot end the script. */
export function dataScript(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

export function sitemapEntries(
  help: Help,
  index: HelpIndex
): { url: string; lastModified: Date; languages: HelpMeta['languages'] }[] {
  return index.articles.map((article) => ({
    url: help.origin + help.href(index.locale, article.slug),
    lastModified: new Date(article.updatedAt),
    languages: addresses(help, article.languages),
  }));
}
