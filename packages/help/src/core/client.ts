import type { HelpArticleData, HelpIndex, HelpLocale, HelpMatch } from './types';

export type HelpConfig = {
  /** The public key from Medal, `pk_help_…`. It is not a secret. */
  key: string;
  /** Where the help center is on the site. `/docs` by default. */
  basePath?: string;
  /** The site itself, `https://example.com`. For canonical addresses. */
  origin?: string;
  /** The language without a prefix in its address. `en` by default. */
  defaultLocale?: HelpLocale;
  /** Medal's address. Only for tests and staging. */
  api?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
};

export type HelpAnswer<T> =
  | { status: 'found'; data: T }
  | { status: 'moved'; slug: string }
  | { status: 'missing' }
  /** Medal did not answer and there is no earlier copy. Answer 503, never 404. */
  | { status: 'unavailable' };

export type Help = {
  /** An address on the site: the help center itself, or an article. */
  href(locale: HelpLocale, slug?: string): string;
  origin: string;
  index(locale: HelpLocale): Promise<HelpAnswer<HelpIndex>>;
  article(locale: HelpLocale, slug: string): Promise<HelpAnswer<HelpArticleData>>;
  search(locale: HelpLocale, words: string): Promise<HelpAnswer<HelpMatch[]>>;
};

const API = 'https://io.medalsocial.com/api/help/v1';
const VERSION_MS = 30_000;
const MAX_COPIES = 500;

export function createHelp({
  key,
  basePath = '/docs',
  origin = '',
  defaultLocale = 'en',
  api = API,
  fetch: send = fetch,
  timeoutMs = 4000,
}: HelpConfig): Help {
  /** The last good answer for each address, with the version it was read at. */
  const copies = new Map<string, { version: number; answer: HelpAnswer<unknown> }>();
  let version: { value: number; readAt: number } | null = null;

  async function ask(path: string, query: Record<string, string>): Promise<Response> {
    const url = `${api}${path}?${new URLSearchParams({ key, ...query })}`;
    // Called without an owner: a browser's fetch refuses another `this`.
    return await send(url, { signal: AbortSignal.timeout(timeoutMs) });
  }

  async function currentVersion(): Promise<number | null> {
    if (version && Date.now() - version.readAt < VERSION_MS) return version.value;
    const before = version?.value ?? null;
    try {
      const response = await ask('/version', {});
      if (response.ok) {
        const { version: value } = (await response.json()) as { version: number };
        version = { value, readAt: Date.now() };
        return value;
      }
      if (response.status === 404) {
        // The help center was turned off: its texts must not live on in the copies.
        copies.clear();
        version = null;
        return null;
      }
    } catch {
      // Below: keep the one we know.
    }
    // Asked again in 30 seconds, not on every page while Medal is away.
    if (before !== null) version = { value: before, readAt: Date.now() };
    return before;
  }

  async function read<T>(
    path: string,
    query: Record<string, string>,
    open: (body: never) => HelpAnswer<T>
  ): Promise<HelpAnswer<T>> {
    const id = `${path}?${new URLSearchParams(query)}`;
    const now = await currentVersion();
    const copy = copies.get(id) as { version: number; answer: HelpAnswer<T> } | undefined;
    if (copy && copy.version === now) return copy.answer;
    try {
      const response = await ask(path, now === null ? query : { ...query, v: String(now) });
      // An address no article can have is refused with 400, and is a 404 on the site.
      const refused =
        response.status === 400 && ((await response.json()) as { error: string }).error === 'slug';
      if (response.ok || response.status === 404 || refused) {
        const answer: HelpAnswer<T> = response.ok
          ? open((await response.json()) as never)
          : { status: 'missing' };
        // An article taken down must not live on in the copy.
        copies.delete(id);
        if (now !== null && answer.status !== 'missing') copies.set(id, { version: now, answer });
        const [oldest] = copies.keys();
        if (copies.size > MAX_COPIES && oldest !== undefined) copies.delete(oldest);
        return answer;
      }
    } catch {
      // Below: the last good copy.
    }
    return copy?.answer ?? { status: 'unavailable' };
  }

  return {
    origin,
    href(locale, slug) {
      const prefix = locale === defaultLocale ? '' : `/${locale}`;
      return `${prefix}${basePath}${slug ? `/${slug}` : ''}`;
    },
    index: (locale) => read<HelpIndex>('/index', { locale }, (data) => ({ status: 'found', data })),
    article: (locale, slug) =>
      read<HelpArticleData>(
        '/article',
        { locale, slug },
        (body: { movedTo: string } | { article: HelpArticleData }) =>
          'movedTo' in body
            ? { status: 'moved', slug: body.movedTo }
            : { status: 'found', data: body.article }
      ),
    async search(locale, words) {
      const q = words.trim().slice(0, 100);
      if (!q) return { status: 'found', data: [] };
      try {
        const response = await ask('/search', { locale, q });
        if (response.ok) {
          const { results } = (await response.json()) as { results: HelpMatch[] };
          return { status: 'found', data: results };
        }
      } catch {
        // Below.
      }
      return { status: 'unavailable' };
    },
  };
}
