import type { ReactNode } from 'react';
import type { Help } from '../core/client';
import type { HelpArticleData, HelpEntry, HelpIndex, HelpLocale, HelpMatch } from '../core/types';
import { type HelpWords, helpWords } from '../core/words';
import { HelpText } from './text';

export { HelpText };

type Common = { help: Help; words?: Partial<HelpWords> | undefined };
const direction = (locale: HelpLocale) => (locale === 'ar' ? 'rtl' : 'ltr');

/** The site's own part. The package's styles do not reach into it. */
function Own({ children }: { children: ReactNode }) {
  return children ? <div className="mh-own">{children}</div> : null;
}

/** A plain form: works without any code in the browser. */
export function HelpSearch({
  help,
  locale,
  value,
  words,
}: Common & { locale: HelpLocale; value?: string | undefined }) {
  const w = helpWords(locale, words);
  return (
    <search className="mh" dir={direction(locale)}>
      <form className="mh-search" action={help.href(locale)}>
        <input
          type="search"
          name="q"
          defaultValue={value}
          aria-label={w.searchPlaceholder}
          placeholder={w.searchPlaceholder}
          maxLength={100}
        />
        <button type="submit">{w.search}</button>
      </form>
    </search>
  );
}

function Entries({
  help,
  locale,
  entries,
}: {
  help: Help;
  locale: HelpLocale;
  entries: (HelpEntry | HelpMatch)[];
}) {
  return (
    <ul className="mh-entries">
      {entries.map((entry) => (
        <li key={entry.slug}>
          <a href={help.href(locale, entry.slug)}>{entry.title}</a>
          {entry.description ? <p>{entry.description}</p> : null}
        </li>
      ))}
    </ul>
  );
}

export function HelpCenter({
  help,
  index,
  search,
  words,
  children,
}: Common & {
  index: HelpIndex;
  /** Shown instead of the sections after a search. */
  search?: { words: string; results: HelpMatch[] };
  /** The site's own part, under the search field. */
  children?: ReactNode;
}) {
  const { locale } = index;
  const w = helpWords(locale, words);
  const known = new Set(index.sections.map(({ key }) => key));
  const groups = [
    ...index.sections.map((section) => ({
      ...section,
      entries: index.articles.filter((article) => article.section === section.key),
    })),
    {
      key: '',
      title: w.other,
      line: undefined,
      entries: index.articles.filter(({ section }) => !section || !known.has(section)),
    },
  ].filter(({ entries }) => entries.length > 0);
  return (
    <div className="mh mh-center" dir={direction(locale)}>
      <h1>{w.helpCenter}</h1>
      <HelpSearch help={help} locale={locale} value={search?.words} words={words} />
      <Own>{children}</Own>
      {search ? (
        search.results.length > 0 ? (
          <Entries help={help} locale={locale} entries={search.results} />
        ) : (
          <p role="status">{w.noMatches}</p>
        )
      ) : (
        groups.map((group) => (
          <section key={group.key}>
            <h2>{group.title}</h2>
            {group.line ? <p>{group.line}</p> : null}
            <Entries help={help} locale={locale} entries={group.entries} />
          </section>
        ))
      )}
    </div>
  );
}

export function HelpArticle({
  help,
  article,
  words,
  before,
  after,
}: Common & {
  article: HelpArticleData;
  /** The site's own parts, such as share buttons or Ask Pilot. */
  before?: ReactNode;
  after?: ReactNode;
}) {
  const { locale } = article;
  const w = helpWords(locale, words);
  const updated = new Date(article.updatedAt);
  return (
    <article className="mh mh-article" dir={direction(locale)} lang={locale}>
      <nav aria-label={w.helpCenter}>
        <a href={help.href(locale)}>{w.helpCenter}</a>
      </nav>
      <h1>{article.title}</h1>
      <Own>{before}</Own>
      <HelpText body={article.body} />
      <p className="mh-updated">
        {w.updated}{' '}
        <time dateTime={updated.toISOString()}>
          {new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: help.timeZone }).format(
            updated
          )}
        </time>
      </p>
      <Own>{after}</Own>
    </article>
  );
}
