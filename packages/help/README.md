# @medalsocial/help

Shows the help articles a business writes in Medal on its own website. Drawn on the server: visitors
download no code.

```bash
pnpm add @medalsocial/help
```

```ts
import { createHelp, getHelp } from '@medalsocial/help/core';

export const help = createHelp({ key: 'pk_help_…', origin: 'https://example.com' });
const page = await getHelp(help, { locale: 'en', path: 'start-here/hours' });
```

`page.kind` is `center`, `search`, `article`, `moved` (send a 301 to `page.to`), `missing` (404) or
`unavailable` (503: Medal did not answer and there is no earlier copy).

When Medal does not answer, the site shows the last copy it read and asks again after 30 seconds. Pass
`onError: (error, path) => …` to `createHelp` to log it, and `timeZone: 'Europe/Oslo'` for the dates. For a help center at the root of its own
domain, set `basePath: '/'`.

```tsx
import '@medalsocial/help/styles.css';
import { HelpArticle, HelpCenter } from '@medalsocial/help/react';

<HelpArticle help={help} article={page.article} after={<AskUs />} />
```

- `articleMeta`, `articleData` with `dataScript`, and `sitemapEntries` give metadata, structured data and the sitemap.
- It takes the site's own font and colours, in light and dark. Change more with `--mh-accent`, `--mh-muted`, `--mh-line`, `--mh-soft`, `--mh-radius`, `--mh-width` and `--mh-heading-weight`.
- Set the words with `words`. English, Norwegian and Arabic are included.
- The key is public. It gives only what the business published for everyone.

A full site is in [`examples/astro-help`](../../examples/astro-help).
