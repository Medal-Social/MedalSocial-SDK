import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  articleData,
  articleMeta,
  createHelp,
  dataScript,
  getHelp,
  type HelpArticleData,
  type HelpBlock,
  helpWords,
  sitemapEntries,
} from '../src/core/index';
import { HelpArticle, HelpCenter, HelpText } from '../src/react/index';

const article: HelpArticleData = {
  slug: 'start-here/glossary',
  title: 'Ordliste',
  description: 'Ord vi bruker.',
  section: 'start',
  locale: 'nb',
  updatedAt: Date.UTC(2026, 11, 23),
  languages: { en: 'start-here/glossary', nb: 'start-here/glossary' },
  body: [{ _type: 'helpQuestion', _key: 'q', question: 'Gratis?', answer: 'Nei. </script>' }],
};
const index = {
  locale: 'nb' as const,
  sections: [{ key: 'start', title: 'Start her' }],
  articles: [article, { ...article, slug: 'x', title: 'Uten del', section: null }].map(
    ({ body: _b, locale: _l, ...entry }) => entry
  ),
};

/** Medal, as the package sees it. */
function medal() {
  const state = {
    version: 1,
    down: false,
    title: 'Ordliste',
    gone: false,
    off: false,
    failing: false,
    broken: '',
    proxy: false,
    stalled: false,
  };
  const onError = vi.fn();
  const asked: string[] = [];
  const send = vi.fn(async (input: string | URL | Request) => {
    const url = new URL(String(input));
    asked.push(url.pathname.split('/').pop() + url.search);
    if (state.down) throw new Error('down');
    if (state.proxy) return new Response('<h1>Not found</h1>', { status: 404 });
    if (state.stalled)
      return new Response(new ReadableStream({ pull: (c) => c.error(new Error('stalled')) }));
    if (state.failing) return Response.json({ error: 'unavailable' }, { status: 503 });
    if (state.broken && url.pathname.endsWith(state.broken)) return Response.json({});
    if (state.off) return Response.json({ error: 'not_found' }, { status: 404 });
    if (url.pathname.endsWith('/version')) return Response.json({ version: state.version });
    if (url.pathname.endsWith('/index')) return Response.json(index);
    if (url.pathname.endsWith('/search')) return Response.json({ results: [] });
    if (state.gone) return Response.json({ error: 'not_found' }, { status: 404 });
    if (url.searchParams.get('slug') === 'a/b/c/d/e')
      return Response.json({ error: 'slug' }, { status: 400 });
    if (url.searchParams.get('slug') === 'old')
      return Response.json({ movedTo: 'start-here/glossary' });
    return Response.json({ article: { ...article, title: state.title } });
  });
  return {
    state,
    asked,
    onError,
    help: createHelp({
      key: 'pk_help_test',
      origin: 'https://example.com',
      fetch: send,
      onError,
    }),
  };
}

afterEach(() => vi.useRealTimers());

describe('reading from Medal', () => {
  it('asks once for each version, and shows a publish within 30 seconds', async () => {
    vi.useFakeTimers();
    const { help, state, asked } = medal();
    await help.article('nb', 'start-here/glossary');
    await help.article('nb', 'start-here/glossary');
    expect(asked).toHaveLength(2);
    expect(asked[1]).toContain('v=1');
    Object.assign(state, { version: 2, title: 'Ny' });
    vi.advanceTimersByTime(31_000);
    expect(await help.article('nb', 'start-here/glossary')).toMatchObject({
      data: { title: 'Ny' },
    });
  });
  it('shows the last good copy when Medal is away, and says so when there is none', async () => {
    vi.useFakeTimers();
    const { help, state } = medal();
    await help.article('nb', 'start-here/glossary');
    state.down = true;
    vi.advanceTimersByTime(31_000);
    expect(await help.article('nb', 'start-here/glossary')).toMatchObject({ status: 'found' });
    expect(await getHelp(help, { locale: 'nb', path: 'other' })).toEqual({ kind: 'unavailable' });
    expect(await getHelp(help, { locale: 'nb', words: 'a' })).toEqual({ kind: 'unavailable' });
  });
  it('does not keep an article that was taken down', async () => {
    vi.useFakeTimers();
    const { help, state } = medal();
    await help.article('nb', 'start-here/glossary');
    Object.assign(state, { gone: true, version: 2 });
    vi.advanceTimersByTime(31_000);
    expect(await help.article('nb', 'start-here/glossary')).toEqual({ status: 'missing' });
    state.down = true;
    expect(await help.article('nb', 'start-here/glossary')).toEqual({ status: 'missing' });
  });
  it('shows nothing after the help center was turned off, also when Medal is away', async () => {
    vi.useFakeTimers();
    const { help, state, asked, onError } = medal();
    await help.article('nb', 'start-here/glossary');
    state.off = true;
    // Right away for a search, which keeps no copy.
    expect(await help.search('nb', 'a')).toEqual({ status: 'missing' });
    vi.advanceTimersByTime(31_000);
    expect(await getHelp(help, { locale: 'nb', path: 'start-here/glossary' })).toEqual({
      kind: 'missing',
    });
    expect(await getHelp(help, { locale: 'nb' })).toEqual({ kind: 'missing' });
    expect(await getHelp(help, { locale: 'nb', words: 'a' })).toEqual({ kind: 'missing' });
    // Told once: a wrong key looks the same.
    expect(onError).toHaveBeenCalledExactlyOnceWith(expect.any(Error), '/version');
    // Remembered as well: no question for each page.
    const before = asked.length;
    expect(await help.article('nb', 'other')).toEqual({ status: 'missing' });
    expect(asked).toHaveLength(before);
    vi.advanceTimersByTime(31_000);
    expect(await help.article('nb', 'other')).toEqual({ status: 'missing' });
    expect(asked).toHaveLength(before + 1);
    expect(onError).toHaveBeenCalledOnce();
    state.down = true;
    expect(await help.article('nb', 'start-here/glossary')).toEqual({ status: 'missing' });
    vi.advanceTimersByTime(31_000);
    expect(await getHelp(help, { locale: 'nb', words: 'a' })).toEqual({ kind: 'missing' });
  });
  it('answers missing for an address no article can have', async () => {
    const { help, asked } = medal();
    expect(await getHelp(help, { locale: 'nb', path: 'a/b/c/d/e' })).toEqual({ kind: 'missing' });
    const before = asked.length;
    expect(await getHelp(help, { locale: 'nb', path: 'wp-login.php' })).toEqual({
      kind: 'missing',
    });
    expect(asked).toHaveLength(before);
  });
  it('asks once in a version for an address with nothing there', async () => {
    vi.useFakeTimers();
    const { help, state, asked } = medal();
    state.gone = true;
    expect(await help.article('nb', 'new')).toEqual({ status: 'missing' });
    const before = asked.length;
    expect(await help.article('nb', 'new')).toEqual({ status: 'missing' });
    expect(asked).toHaveLength(before);
    // Nothing was published: only the version is asked for again.
    vi.advanceTimersByTime(31_000);
    expect(await help.article('nb', 'new')).toEqual({ status: 'missing' });
    expect(asked.slice(before)).toEqual([expect.stringContaining('version')]);
    Object.assign(state, { gone: false, version: 2 });
    vi.advanceTimersByTime(31_000);
    expect(await help.article('nb', 'new')).toMatchObject({ status: 'found' });
  });
  it('asks once for an article many open at the same time', async () => {
    const { help, asked } = medal();
    const all = await Promise.all([1, 2, 3].map(() => help.article('nb', 'a')));
    expect(all.map(({ status }) => status)).toEqual(['found', 'found', 'found']);
    expect(asked).toHaveLength(2);
  });
  it('waits 30 seconds before it asks again for an answer it could not use', async () => {
    vi.useFakeTimers();
    const { help, state, asked } = medal();
    state.broken = '/article';
    expect(await help.article('nb', 'a')).toEqual({ status: 'unavailable' });
    expect(await help.article('nb', 'a')).toEqual({ status: 'unavailable' });
    expect(asked).toHaveLength(2);
    // Others are asked for as before.
    expect(await help.index('nb')).toMatchObject({ status: 'found' });
    state.broken = '';
    vi.advanceTimersByTime(31_000);
    expect(await help.article('nb', 'a')).toMatchObject({ status: 'found' });
  });
  it('remembers only so many answers it could not use', async () => {
    const { help, state, asked } = medal();
    state.broken = '/article';
    for (let n = 0; n <= 5000; n++) await help.article('nb', `a${n}`);
    const before = asked.length;
    await help.article('nb', 'a0');
    expect(asked).toHaveLength(before + 1);
  });
  it('does not show a search result without its fields', async () => {
    const send = async (input: string | URL | Request) =>
      Response.json(
        String(input).includes('/version') ? { version: 1 } : { results: [{ slug: 'a' }] }
      );
    const help = createHelp({ key: 'k', fetch: send });
    expect(await help.search('nb', 'a')).toEqual({ status: 'unavailable' });
  });
  it('does not let a late answer replace a newer copy', async () => {
    vi.useFakeTimers();
    let answerLate: (response: Response) => void = () => {};
    let version = 1;
    const send = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('/version')) return Response.json({ version });
      if (url.includes('v=1')) return await new Promise<Response>((done) => (answerLate = done));
      return Response.json({ article: { ...article, title: 'Ny' } });
    });
    const help = createHelp({ key: 'k', fetch: send });
    const late = help.article('nb', 'a');
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    version = 2;
    vi.advanceTimersByTime(31_000);
    await help.article('nb', 'a');
    answerLate(Response.json({ article }));
    await late;
    expect(await help.article('nb', 'a')).toMatchObject({ data: { title: 'Ny' } });
  });
  it('asks for the version once for pages drawn at the same time', async () => {
    const { help, asked } = medal();
    await Promise.all([help.article('nb', 'a'), help.article('nb', 'b'), help.index('nb')]);
    expect(asked.filter((path) => path.startsWith('version'))).toHaveLength(1);
  });
  it('does not remember a late answer against a newer version', async () => {
    vi.useFakeTimers();
    let answerLate: (response: Response) => void = () => {};
    let version = 1;
    const send = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('/version')) return Response.json({ version });
      if (url.includes('/index')) return Response.json(index);
      if (url.includes('v=1')) return await new Promise<Response>((done) => (answerLate = done));
      return Response.json({ article });
    });
    const help = createHelp({ key: 'k', fetch: send });
    const late = help.article('nb', 'new');
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    version = 2;
    vi.advanceTimersByTime(31_000);
    await help.index('nb');
    answerLate(Response.json({ error: 'not_found' }, { status: 404 }));
    expect(await late).toEqual({ status: 'missing' });
    expect(await help.article('nb', 'new')).toMatchObject({ status: 'found' });
  });
  it('asks again after ten minutes, also in the same version', async () => {
    vi.useFakeTimers();
    const { help, state } = medal();
    const path = 'start-here/glossary';
    await help.index('nb');
    state.off = true;
    expect(await help.article('nb', path)).toEqual({ status: 'missing' });
    state.off = false;
    vi.advanceTimersByTime(601_000);
    expect(await help.article('nb', path)).toMatchObject({ status: 'found' });
  });
  it('remembers only so many of them', async () => {
    const { help, state, asked } = medal();
    state.gone = true;
    for (let n = 0; n <= 5000; n++) await help.article('nb', `a${n}`);
    const before = asked.length;
    await help.article('nb', 'a0');
    expect(asked).toHaveLength(before + 1);
  });
  it('keeps its copies when a 404 is not from Medal', async () => {
    vi.useFakeTimers();
    const { help, state, onError } = medal();
    await help.article('nb', 'start-here/glossary');
    state.proxy = true;
    vi.advanceTimersByTime(31_000);
    expect(await help.article('nb', 'start-here/glossary')).toMatchObject({ status: 'found' });
    expect(onError).toHaveBeenCalled();
  });
  it('waits before it asks again when an answer stops half way', async () => {
    const { help, state, asked } = medal();
    state.stalled = true;
    expect(await help.article('nb', 'x')).toEqual({ status: 'unavailable' });
    expect(await help.article('nb', 'x')).toEqual({ status: 'unavailable' });
    expect(asked).toHaveLength(1);
  });
  it('takes an error from Medal as no answer', async () => {
    const { help, state } = medal();
    state.failing = true;
    expect(await help.search('nb', 'a')).toEqual({ status: 'unavailable' });
    expect(await getHelp(help, { locale: 'nb' })).toEqual({ kind: 'unavailable' });
    expect(await help.search('nb', 'a')).toEqual({ status: 'unavailable' });
    expect(await help.search('nb', ' ')).toEqual({ status: 'found', data: [] });
  });
  it('does not make every page wait while Medal is away', async () => {
    vi.useFakeTimers();
    const { help, state, asked, onError } = medal();
    const path = 'start-here/glossary';
    // A cold start: one question, then none for 30 seconds.
    state.down = true;
    expect(await help.article('nb', path)).toEqual({ status: 'unavailable' });
    expect(await help.article('nb', path)).toEqual({ status: 'unavailable' });
    expect(asked).toHaveLength(1);
    expect(onError).toHaveBeenCalledExactlyOnceWith(new Error('down'), '/version');
    // It comes back, publishes, and goes away before the article is read again.
    state.down = false;
    vi.advanceTimersByTime(31_000);
    expect(await help.article('nb', path)).toMatchObject({ status: 'found' });
    state.version = 2;
    vi.advanceTimersByTime(31_000);
    await help.index('nb');
    state.down = true;
    expect(await help.article('nb', path)).toMatchObject({ status: 'found' });
    const before = asked.length;
    expect(await help.article('nb', path)).toMatchObject({ status: 'found' });
    expect(asked).toHaveLength(before);
  });
  it.each([
    ['/version', 'found'],
    ['/index', 'unavailable'],
  ])('does not wait for ever on %s when the visitor who asked left', async (path, status) => {
    vi.useFakeTimers();
    let dead = path;
    const help = createHelp({
      key: 'k',
      fetch: async (input) => {
        const { pathname } = new URL(String(input));
        // Cloudflare stops the work: no answer, no error, no timeout.
        if (pathname.endsWith(dead)) return new Promise<Response>(() => {});
        return Response.json(pathname.endsWith('/version') ? { version: 1 } : index);
      },
    });
    void help.index('nb');
    const next = help.index('nb');
    const alsoNext = help.index('nb');
    await vi.advanceTimersByTimeAsync(4_500);
    expect(await next).toMatchObject({ status });
    expect(await alsoNext).toMatchObject({ status });
    dead = 'none';
    expect(await help.index('nb')).toMatchObject({ status: 'found' });
  });
  it('pauses one slow address, and all of them when Medal says it is too much', async () => {
    let status = 504;
    const asked: string[] = [];
    const help = createHelp({
      key: 'k',
      fetch: async (input) => {
        const url = new URL(String(input));
        asked.push(url.pathname);
        if (url.pathname.endsWith('/version')) return Response.json({ version: 1 });
        if (url.searchParams.get('slug') === 'slow') return Response.json({}, { status });
        return Response.json(index);
      },
    });
    expect(await help.article('nb', 'slow')).toEqual({ status: 'unavailable' });
    expect(await help.article('nb', 'slow')).toEqual({ status: 'unavailable' });
    expect(asked).toHaveLength(2);
    expect(await help.index('nb')).toMatchObject({ status: 'found' });
    status = 429;
    vi.useFakeTimers({ now: Date.now() + 31_000 });
    expect(await help.article('nb', 'slow')).toEqual({ status: 'unavailable' });
    expect(await help.index('en')).toEqual({ status: 'unavailable' });
  });
  it('keeps reading articles when only the search fails', async () => {
    const { help, state } = medal();
    state.broken = '/search';
    expect(await help.search('nb', 'a')).toEqual({ status: 'unavailable' });
    expect(await help.index('nb')).toMatchObject({ status: 'found' });
  });
  it('does not let an answer without its fields replace a good copy', async () => {
    vi.useFakeTimers();
    const { help, state, onError } = medal();
    const path = 'start-here/glossary';
    await help.article('nb', path);
    Object.assign(state, { version: 2, broken: '/article' });
    vi.advanceTimersByTime(31_000);
    expect(await help.article('nb', path)).toMatchObject({ data: { title: 'Ordliste' } });
    expect(await getHelp(help, { locale: 'nb', path: 'other' })).toEqual({ kind: 'unavailable' });
    // One broken article is not Medal being away.
    expect(await help.index('nb')).toMatchObject({ status: 'found' });
    state.broken = '/version';
    vi.advanceTimersByTime(31_000);
    expect(await help.index('nb')).toMatchObject({ status: 'found' });
    expect(onError).toHaveBeenLastCalledWith(expect.any(Error), '/version');
  });
  it('shows an article also when the list of articles is not there', async () => {
    const { help, state } = medal();
    state.broken = '/index';
    expect(await getHelp(help, { locale: 'nb', path: 'x' })).toMatchObject({
      kind: 'article',
      index: null,
    });
  });
  it('reads without a version when only that answer is broken, and keeps no copy', async () => {
    const { help, state, asked } = medal();
    state.broken = '/version';
    expect(await help.index('nb')).toMatchObject({ status: 'found' });
    expect(await help.index('nb')).toMatchObject({ status: 'found' });
    expect(asked.filter((path) => path.startsWith('index'))).toHaveLength(2);
    // The version is asked for again in 30 seconds, not for every page.
    expect(asked.filter((path) => path.startsWith('version'))).toHaveLength(1);
  });
  it('keeps at most 500 copies, and drops the oldest', async () => {
    const { help, asked } = medal();
    for (let n = 0; n <= 500; n++) await help.article('nb', `a${n}`);
    const before = asked.length;
    await help.article('nb', 'a500');
    expect(asked).toHaveLength(before);
    await help.article('nb', 'a0');
    expect(asked).toHaveLength(before + 1);
  });
  it('sends an old address on, in the right language', async () => {
    const { help } = medal();
    expect(await getHelp(help, { locale: 'nb', path: '/old/' })).toEqual({
      kind: 'moved',
      to: '/nb/docs/start-here/glossary',
    });
    expect(await getHelp(help, { locale: 'nb', path: 'start-here/glossary' })).toEqual({
      kind: 'article',
      article,
      index,
    });
    expect(await getHelp(help, { locale: 'en' })).toMatchObject({ kind: 'center' });
    expect(await getHelp(help, { locale: 'en', words: ' x ' })).toEqual({
      kind: 'search',
      words: 'x',
      results: [],
    });
  });
});

describe('for search engines', () => {
  const { help } = medal();
  it('has canonical, languages, questions and sitemap', () => {
    expect(articleMeta(help, article)).toMatchObject({
      canonical: 'https://example.com/nb/docs/start-here/glossary',
      languages: { en: 'https://example.com/docs/start-here/glossary' },
    });
    expect(articleData(help, article).map((d) => d['@type'])).toEqual([
      'BreadcrumbList',
      'FAQPage',
    ]);
    expect(dataScript(articleData(help, article))).not.toContain('</script>');
    expect(sitemapEntries(help, index)).toHaveLength(2);
  });
  it('has no question data without a full question', () => {
    const body: HelpBlock[] = [{ _type: 'helpQuestion', _key: 'q', question: 'A?', answer: '' }];
    expect(articleData(help, { ...article, body })).toHaveLength(1);
    expect(articleData(help, { ...article, body: [] })).toHaveLength(1);
  });
  it.each([
    ['/', '/', '/nb', '/a/b', '/nb/a/b'],
    ['', '/', '/nb', '/a/b', '/nb/a/b'],
    ['docs/', '/docs', '/nb/docs', '/docs/a/b', '/nb/docs/a/b'],
  ])('makes addresses for a help center at "%s"', (basePath, home, nbHome, page, nbPage) => {
    const at = createHelp({ key: 'k', basePath, origin: 'https://example.com/' });
    expect([at.href('en'), at.href('nb'), at.href('en', 'a/b'), at.href('nb', 'a/b')]).toEqual([
      home,
      nbHome,
      page,
      nbPage,
    ]);
    expect(at.origin).toBe('https://example.com');
  });
});

describe('drawing', () => {
  const { help } = medal();
  const t = (text: string, more: object = {}): HelpBlock => ({
    _type: 'block',
    _key: text,
    style: 'normal',
    children: [{ _type: 'span', _key: 's', text }],
    markDefs: [],
    ...more,
  });
  it('nests lists and keeps two kinds apart', () => {
    const html = renderToStaticMarkup(
      <HelpText
        body={[
          t('1', { listItem: 'number' }),
          t('a', { listItem: 'bullet', level: 2 }),
          t('2', { listItem: 'number' }),
          t('b', { listItem: 'bullet' }),
        ]}
      />
    );
    expect(html).toBe(
      '<ol><li><span>1</span><ul><li><span>a</span></li></ul></li><li><span>2</span></li></ol><ul><li><span>b</span></li></ul>'
    );
  });
  it('keeps two kinds apart inside an item too', () => {
    const html = renderToStaticMarkup(
      <HelpText
        body={[
          t('1', { listItem: 'number' }),
          t('a', { listItem: 'bullet', level: 2 }),
          t('b', { listItem: 'number', level: 2 }),
        ]}
      />
    );
    expect(html).toBe(
      '<ol><li><span>1</span><ul><li><span>a</span></li></ul><ol><li><span>b</span></li></ol></li></ol>'
    );
  });
  it('keeps line breaks, in a text and in an answer', () => {
    const answer = 'One\ntwo\n\nThree';
    const html = renderToStaticMarkup(
      <HelpText
        body={[t('Mon\nTue'), { _type: 'helpQuestion', _key: 'q', question: 'Q', answer }]}
      />
    );
    expect(html).toContain('<p><span>Mon<br/>Tue</span></p>');
    expect(html).toContain('<p>One<br/>two</p><p>Three</p>');
  });
  it('writes text as text, and skips a block it does not know', () => {
    const html = renderToStaticMarkup(
      <HelpText
        body={[
          t('<img onerror=x>', { style: 'h2', anchor: 's-one' }),
          { _type: 'new', _key: 'n' } as never,
        ]}
      />
    );
    expect(html).toBe('<h2 id="s-one"><span>&lt;img onerror=x&gt;</span></h2>');
  });
  it('leaves out what it cannot draw, and keeps the rest', () => {
    const span = { _type: 'span', _key: 's', text: 'Kept', marks: ['x'] };
    const body = [
      { _type: 'block', _key: 'a', children: [{ _type: 'icon' }, span], markDefs: [{ _key: 'x' }] },
      { _type: 'block', _key: 'b', style: 'new' },
      { _type: 'block', _key: 'n', children: [span], markDefs: null },
      { _type: 'helpQuestion', _key: 'c', question: 'Q' },
      { _type: 'table', _key: 'd', rows: [{ _key: 'r' }] },
      { _type: 'table', _key: 'e' },
    ] as never;
    expect(renderToStaticMarkup(<HelpText body={body} />)).toBe(
      `<p><span>Kept</span></p><p></p><p><span>Kept</span></p>${'<div class="mh-table"><table><tbody><tr></tr></tbody></table></div><div class="mh-table"><table><tbody></tbody></table></div>'}`
    );
  });
  it('draws marks and links', () => {
    const html = renderToStaticMarkup(
      <HelpText
        body={[
          t('x', {
            children: [
              { _type: 'span', _key: 'a', text: 'bold', marks: ['strong', 'unknown'] },
              { _type: 'span', _key: 'b', text: 'link', marks: ['em', 'l'] },
            ],
            markDefs: [{ _type: 'link', _key: 'l', href: 'https://example.com' }],
          }),
        ]}
      />
    );
    expect(html).toBe(
      '<p><span><strong>bold</strong></span><span><a href="https://example.com"><em>link</em></a></span></p>'
    );
  });
  it('draws a picture, also its dark and phone versions', () => {
    const picture = { _type: 'image' as const, _key: 'i', url: '/a.png', alt: 'A' };
    expect(renderToStaticMarkup(<HelpText body={[picture]} />)).toBe(
      '<figure><picture><img src="/a.png" alt="A" loading="lazy" decoding="async"/></picture></figure>'
    );
    const html = renderToStaticMarkup(
      <HelpText
        body={[{ ...picture, caption: 'C', darkUrl: '/d', phoneUrl: '/p', phoneDarkUrl: '/pd' }]}
      />
    );
    expect(html.match(/srcSet="[^"]+"/g)).toEqual(['srcSet="/pd"', 'srcSet="/p"', 'srcSet="/d"']);
    expect(html).toContain('<figcaption>C</figcaption>');
  });
  it('draws a table and code', () => {
    const cell = (text: string, isHeader?: boolean) => ({
      _key: text,
      content: [{ _type: 'span' as const, _key: 's', text }],
      markDefs: [],
      ...(isHeader ? { isHeader } : {}),
    });
    const html = renderToStaticMarkup(
      <HelpText
        body={[
          { _type: 'table', _key: 't', rows: [{ _key: 'r', cells: [cell('H', true), cell('D')] }] },
          { _type: 'code', _key: 'c', code: 'a < b' },
        ]}
      />
    );
    expect(html).toContain('<tr><th><span>H</span></th><td><span>D</span></td></tr>');
    expect(html).toContain('<pre dir="ltr"><code>a &lt; b</code></pre>');
  });
  it('shows what a search found, and the line under a section', () => {
    const found = renderToStaticMarkup(
      <HelpCenter
        help={help}
        index={index}
        search={{ words: 'o', results: [{ slug: 'x', title: 'Treff', description: '' }] }}
      />
    );
    expect(found).toContain('<li><a href="/nb/docs/x">Treff</a></li>');
    const sections = [{ key: 'start', title: 'Start her', line: 'Det første.' }];
    expect(
      renderToStaticMarkup(<HelpCenter help={help} index={{ ...index, sections }} />)
    ).toContain('<p>Det første.</p>');
  });
  it('draws the article and the center', () => {
    const html = renderToStaticMarkup(
      <HelpArticle help={help} article={article} after={<b>Ask</b>} />
    );
    expect(html).toContain('<summary>Gratis?</summary>');
    expect(html).toContain('23. desember 2026');
    expect(html).toContain('<div class="mh-own"><b>Ask</b></div>');
    // 23 December in UTC, already the 24th in Oslo.
    const late = { ...article, updatedAt: Date.UTC(2026, 11, 23, 23, 30) };
    const oslo = createHelp({ key: 'k', timeZone: 'Europe/Oslo' });
    expect(renderToStaticMarkup(<HelpArticle help={oslo} article={late} />)).toContain(
      '24. desember 2026'
    );
    const center = renderToStaticMarkup(<HelpCenter help={help} index={index} />);
    expect(center).toContain('Start her');
    expect(center).toContain(helpWords('nb').other);
    expect(
      renderToStaticMarkup(
        <HelpCenter
          help={help}
          index={{ ...index, locale: 'ar' }}
          search={{ words: 'x', results: [] }}
        />
      )
    ).toContain('dir="rtl"');
  });
});
