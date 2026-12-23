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
const MISSING_MS = 600_000;
const MAX_COPIES = 500;
const MAX_REMEMBERED = 5000;
/** The addresses an article can have. Medal is not asked for others. */
const SLUG = /^[a-z0-9]+([/-][a-z0-9]+)*$/;

/** `off`: the help center is turned off. Null: not known, because Medal did not say. */
type Version = number | 'off' | null;
type Fields = Record<string, unknown>;
const isText = (value: unknown) => typeof value === 'string';
const all = (value: unknown, isGood: (item: Fields) => boolean) =>
  Array.isArray(value) && value.every((item) => item instanceof Object && isGood(item));
const isEntry = (a: Fields) =>
  isText(a.slug) &&
  isText(a.title) &&
  typeof a.updatedAt === 'number' &&
  a.languages instanceof Object;
const isIndex = (b: Fields) =>
  isText(b.locale) && all(b.sections, () => true) && all(b.articles, isEntry);
const isAnswer = ({ movedTo, article }: Fields) =>
  movedTo
    ? isText(movedTo)
    : all([article], (a) => isEntry(a) && isText(a.locale) && all(a.body, () => true));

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
  /** Forgotten after a while also in the same version: Medal can close a help center for a moment. */
  let missingUntil = 0;
  /** Null in it: Medal was asked and did not say. */
  let version: { value: Version; readAt: number } | null = null;
  /** Addresses whose answer was not usable, and when to ask for them again. */
  const failed = new Map<string, number>();
  /** Questions that Medal has not answered yet. */
  const running = new Map<string, Promise<unknown>>();
  /** Medal is not asked before this time, so that pages do not each wait for it. */
  let awayUntil = 0;

  /** Medal's answer, or null when there is no such thing. Throws when it is not usable. */
  async function ask(
    path: string,
    query: Record<string, string>,
    isUsable: (body: Fields) => boolean
  ): Promise<Fields | null> {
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
        // One slow article is not Medal being away. Searches have a lower limit of their own.
        const isForAll = path === '/version' || (path !== '/search' && status === 429);
        if (isDown && isForAll) awayUntil = Date.now() + RETRY_MS;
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

  /**
   * Pages drawn at the same time ask once between them. A page that waits for another one's
   * question has a clock of its own: on Cloudflare that question stops, without an answer,
   * when the visitor who asked it leaves.
   */
  async function share<T>(name: string, start: () => Promise<T>, late: () => T): Promise<T> {
    const forget = () => {
      if (running.get(name) === question) running.delete(name);
    };
    const other = running.get(name) as Promise<T> | undefined;
    const question = other ?? start().finally(() => forget());
    if (!other) {
      running.set(name, question);
      return question;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const clock = new Promise<T>((resolve) => {
      timer = setTimeout(() => {
        forget();
        resolve(late());
      }, timeoutMs + 500);
    });
    return Promise.race([question, clock]).finally(() => clearTimeout(timer));
  }
  const isAway = () => Date.now() < awayUntil;

  async function readVersion(): Promise<Version> {
    const before = version?.value ?? null;
    let value = before;
    try {
      const body = await ask('/version', {}, (b) => Number.isFinite(b.version));
      value = body ? (body.version as number) : 'off';
    } catch {
      // Asked again in 30 seconds. Until then the one we know.
    }
    if (value !== before || Date.now() > missingUntil) {
      missing.clear();
      missingUntil = Date.now() + MISSING_MS;
    }
    // Turned off: its texts must not live on in the copies.
    if (value === 'off') {
      copies.clear();
      if (before !== 'off')
        onError?.(new Error('Help center turned off, or wrong key'), '/version');
    }
    version = { value, readAt: Date.now() };
    return value;
  }

  function currentVersion(): Promise<Version> | Version {
    if (isAway() || (version && Date.now() - version.readAt < RETRY_MS))
      return version?.value ?? null;
    return share('/version', readVersion, () => version?.value ?? null);
  }

  async function fetchCopy(
    path: string,
    query: Record<string, string>,
    id: string,
    now: number | null,
    isUsable: (body: Fields) => boolean,
    open: (body: never) => HelpAnswer<unknown>
  ): Promise<HelpAnswer<unknown>> {
    try {
      const body = await ask(path, now === null ? query : { ...query, v: String(now) }, isUsable);
      const answer: HelpAnswer<unknown> = body ? open(body as never) : { status: 'missing' };
      // Kept only while its version is the newest: a late answer is older than what is there.
      if (now !== null && version?.value === now) {
        // An article taken down must not live on in the copy.
        copies.delete(id);
        if (body) copies.set(id, { version: now, answer });
        else {
          if (missing.size >= MAX_REMEMBERED) missing.clear();
          missing.add(id);
        }
        const [oldest] = copies.keys();
        if (copies.size > MAX_COPIES && oldest !== undefined) copies.delete(oldest);
      }
      return answer;
    } catch {
      if (failed.size >= MAX_REMEMBERED) failed.clear();
      failed.set(id, Date.now() + RETRY_MS);
      return copies.get(id)?.answer ?? { status: 'unavailable' };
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
    if (now === 'off' || missing.has(id)) return { status: 'missing' };
    const copy = copies.get(id);
    let answer: Promise<HelpAnswer<unknown>> | HelpAnswer<unknown> | undefined = copy?.answer;
    const isWaiting = isAway() || Date.now() < (failed.get(id) ?? 0);
    if (copy?.version !== now && !isWaiting) {
      // After a publish, everyone who comes at the same time waits for one answer.
      answer = share(
        `${now} ${id}`,
        () => fetchCopy(path, query, id, now, isUsable, open),
        () => copy?.answer ?? { status: 'unavailable' }
      );
    }
    return ((await answer) ?? { status: 'unavailable' }) as HelpAnswer<T>;
  }

  return {
    timeZone,
    origin: origin.replace(/\/+$/, ''),
    href(locale, slug) {
      const prefix = locale === defaultLocale ? '' : `/${locale}`;
      return `${prefix}${base}${slug ? `/${slug}` : ''}` || '/';
    },
    index: (locale) =>
      read<HelpIndex>('/index', { locale }, isIndex, (data) => ({ status: 'found', data })),
    article: async (locale, slug) =>
      SLUG.test(slug)
        ? read<HelpArticleData>(
            '/article',
            { locale, slug },
            isAnswer,
            (body: { movedTo?: string; article: HelpArticleData }) =>
              body.movedTo
                ? { status: 'moved', slug: body.movedTo }
                : { status: 'found', data: body.article }
          )
        : { status: 'missing' },
    async search(locale, words) {
      const q = words.trim().slice(0, 100);
      if (!q) return { status: 'found', data: [] };
      if ((await currentVersion()) === 'off') return { status: 'missing' };
      if (isAway()) return { status: 'unavailable' };
      try {
        const body = await ask('/search', { locale, q }, (b) =>
          all(b.results, (r) => isText(r.slug) && isText(r.title))
        );
        return body
          ? { status: 'found', data: body.results as HelpMatch[] }
          : { status: 'missing' };
      } catch {
        return { status: 'unavailable' };
      }
    },
  };
}
