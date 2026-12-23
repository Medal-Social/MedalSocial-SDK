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
  /** For the date an article was updated, `Europe/Oslo`. `UTC` by default. */
  timeZone?: string;
  /** Told each time Medal gives no usable answer, also when an earlier copy is shown instead. */
  onError?: (error: Error, path: string) => void;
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
  timeZone: string;
  index(locale: HelpLocale): Promise<HelpAnswer<HelpIndex>>;
  article(locale: HelpLocale, slug: string): Promise<HelpAnswer<HelpArticleData>>;
  search(locale: HelpLocale, words: string): Promise<HelpAnswer<HelpMatch[]>>;
};

const API = 'https://io.medalsocial.com/api/help/v1';
const RETRY_MS = 30_000;
const MAX_COPIES = 500;
const MAX_MISSING = 5000;
/** The addresses an article can have. Medal is not asked for others. */
const SLUG = /^[a-z0-9]+([/-][a-z0-9]+)*$/;

type Fields = Record<string, unknown>;
const isArticle = (a: Fields | undefined) =>
  typeof a?.slug === 'string' &&
  typeof a.title === 'string' &&
  typeof a.updatedAt === 'number' &&
  Array.isArray(a.body);

export function createHelp({
  key,
  basePath = '/docs',
  origin = '',
  defaultLocale = 'en',
  api = API,
  fetch: send = fetch,
  timeoutMs = 4000,
  timeZone = 'UTC',
  onError,
}: HelpConfig): Help {
  const place = basePath.replace(/^\/+|\/+$/g, '');
  const base = place && `/${place}`;
  /** The last good answer for each address, with the version it was read at. */
  const copies = new Map<string, { version: number; answer: HelpAnswer<unknown> }>();
  /** Addresses with nothing there in this version. Apart, so that they push out no copy. */
  const missing = new Set<string>();
  let version: { value: number; readAt: number } | null = null;
  /** Medal is not asked before this time, so that pages do not each wait for it. */
  let awayUntil = 0;

  /** Medal's answer, or null when there is no such thing. Throws when it is not usable. */
  async function ask(
    path: string,
    query: Record<string, string>,
    isUsable: (body: Fields) => boolean
  ): Promise<Fields | null> {
    // One visitor's search must not stop the articles: searches have a lower limit.
    const isRead = path !== '/search';
    try {
      const url = `${api}${path}?${new URLSearchParams({ key, ...query })}`;
      // Until there is a whole answer. The text can stop after the headers, too.
      let isDown = true;
      let status = 0;
      let body: Fields | null = null;
      try {
        // Called without an owner: a browser's fetch refuses another `this`.
        const response = await send(url, { signal: AbortSignal.timeout(timeoutMs) });
        status = response.status;
        const text = await response.text();
        isDown = status === 429 || status > 501;
        body = JSON.parse(text) as Fields;
      } finally {
        if (isRead) awayUntil = isDown ? Date.now() + RETRY_MS : 0;
      }
      // Only Medal's own words: a 404 from something in between must not drop the copies.
      if (status === 404 && body.error === 'not_found') return null;
      // An address no article can have.
      if (status === 400 && body.error === 'slug') return null;
      if (status !== 200 || !isUsable(body))
        throw new Error(`Medal answered ${status}, not usable`);
      return body;
    } catch (error) {
      onError?.(error as Error, path);
      throw error;
    }
  }
  const isAway = () => Date.now() < awayUntil;

  async function currentVersion(): Promise<number | null> {
    const before = version?.value ?? null;
    if (isAway() || (version && Date.now() - version.readAt < RETRY_MS)) return before;
    try {
      const body = await ask('/version', {}, (b) => Number.isFinite(b.version));
      if (!body) {
        // The help center was turned off: its texts must not live on in the copies.
        copies.clear();
        missing.clear();
        version = null;
        return null;
      }
      const value = body.version as number;
      if (value !== before) missing.clear();
      version = { value, readAt: Date.now() };
      return value;
    } catch {
      // Asked again in 30 seconds. Until then the one we know.
      if (before !== null) version = { value: before, readAt: Date.now() };
      return before;
    }
  }

  async function read<T>(
    path: string,
    query: Record<string, string>,
    isUsable: (body: Fields) => boolean,
    open: (body: never) => HelpAnswer<T>
  ): Promise<HelpAnswer<T>> {
    const id = `${path}?${new URLSearchParams(query)}`;
    const now = await currentVersion();
    const copy = copies.get(id) as { version: number; answer: HelpAnswer<T> } | undefined;
    if (copy && copy.version === now) return copy.answer;
    if (missing.has(id)) return { status: 'missing' };
    if (!isAway()) {
      try {
        const body = await ask(path, now === null ? query : { ...query, v: String(now) }, isUsable);
        // An article taken down must not live on in the copy.
        copies.delete(id);
        if (!body) {
          if (missing.size >= MAX_MISSING) missing.clear();
          if (now !== null) missing.add(id);
          return { status: 'missing' };
        }
        const answer = open(body as never);
        if (now !== null) copies.set(id, { version: now, answer });
        const [oldest] = copies.keys();
        if (copies.size > MAX_COPIES && oldest !== undefined) copies.delete(oldest);
        return answer;
      } catch {
        // Below: the last good copy.
      }
    }
    return copy?.answer ?? { status: 'unavailable' };
  }

  return {
    timeZone,
    origin: origin.replace(/\/+$/, ''),
    href(locale, slug) {
      const prefix = locale === defaultLocale ? '' : `/${locale}`;
      return `${prefix}${base}${slug ? `/${slug}` : ''}` || '/';
    },
    index: (locale) =>
      read<HelpIndex>(
        '/index',
        { locale },
        (b) => Array.isArray(b.sections) && Array.isArray(b.articles),
        (data) => ({ status: 'found', data })
      ),
    article: async (locale, slug) =>
      SLUG.test(slug)
        ? read<HelpArticleData>(
            '/article',
            { locale, slug },
            (b) => (b.movedTo ? typeof b.movedTo === 'string' : isArticle(b.article as Fields)),
            (body: { movedTo?: string; article: HelpArticleData }) =>
              body.movedTo
                ? { status: 'moved', slug: body.movedTo }
                : { status: 'found', data: body.article }
          )
        : { status: 'missing' },
    async search(locale, words) {
      const q = words.trim().slice(0, 100);
      if (!q) return { status: 'found', data: [] };
      if (isAway()) return { status: 'unavailable' };
      try {
        const body = await ask('/search', { locale, q }, (b) => Array.isArray(b.results));
        return body
          ? { status: 'found', data: body.results as HelpMatch[] }
          : { status: 'missing' };
      } catch {
        return { status: 'unavailable' };
      }
    },
  };
}
