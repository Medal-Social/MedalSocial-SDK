import type { ReactNode } from 'react';
import type { HelpBlock, HelpLink, HelpPicture, HelpSpan, HelpTextBlock } from '../core/types';

const TAGS: Record<string, 'strong' | 'em' | 'code' | 'u' | 's'> = {
  strong: 'strong',
  em: 'em',
  code: 'code',
  underline: 'u',
  'strike-through': 's',
};

const STYLES = new Set<string>(['h2', 'h3', 'h4', 'blockquote']);

/** A line break in the text is one on the page. */
function lines(text: string): ReactNode {
  if (!text.includes('\n')) return text;
  return text.split('\n').flatMap((line, i) => {
    // biome-ignore lint/suspicious/noArrayIndexKey: the lines of one text never move
    return i === 0 ? [line] : [<br key={i} />, line];
  });
}

/** What this package does not know, or cannot draw, is left out. The rest of the article stays. */
const textIn = (spans?: HelpSpan[]) =>
  (spans ?? []).filter((span) => typeof span?.text === 'string');

function Words({
  spans,
  links = [],
}: {
  spans?: HelpSpan[] | undefined;
  links?: HelpLink[] | undefined;
}) {
  return textIn(spans).map((span) => {
    let out = lines(span.text);
    for (const mark of span.marks ?? []) {
      const Tag = TAGS[mark];
      if (Tag) out = <Tag>{out}</Tag>;
    }
    const link = links.find((mark) => mark?.href && span.marks?.includes(mark._key));
    return <span key={span._key}>{link ? <a href={link.href}>{out}</a> : out}</span>;
  });
}

const wordsOf = (block: HelpTextBlock) => <Words spans={block.children} links={block.markDefs} />;

function Picture({ picture }: { picture: HelpPicture }) {
  const { url, darkUrl, phoneUrl, phoneDarkUrl, alt, caption, width, height } = picture;
  const phone = '(max-width: 640px)';
  const dark = '(prefers-color-scheme: dark)';
  return (
    <figure>
      <picture>
        {phoneDarkUrl ? <source media={`${phone} and ${dark}`} srcSet={phoneDarkUrl} /> : null}
        {phoneUrl ? <source media={phone} srcSet={phoneUrl} /> : null}
        {darkUrl ? <source media={dark} srcSet={darkUrl} /> : null}
        <img src={url} alt={alt} width={width} height={height} loading="lazy" decoding="async" />
      </picture>
      {caption ? <figcaption>{caption}</figcaption> : null}
    </figure>
  );
}

type Group<B> = [B, ...B[]];
const listOf = (block: HelpBlock) =>
  block._type === 'block' && block.listItem ? block.listItem : null;
const levelOf = (block: HelpBlock) => (block._type === 'block' && block.level) || 1;

/** List items that follow each other are one list, until the kind changes. Deeper ones go along. */
function groupsOf<B extends HelpBlock>(blocks: B[]): Group<B>[] {
  const groups: Group<B>[] = [];
  for (const block of blocks) {
    const last = groups.at(-1);
    const joins =
      last &&
      listOf(last[0]) &&
      listOf(block) &&
      (listOf(last[0]) === listOf(block) || levelOf(block) > levelOf(last[0]));
    if (joins) last.push(block);
    else groups.push([block]);
  }
  return groups;
}

/** A deeper item sits in the item before it. */
function List({ items }: { items: Group<HelpTextBlock> }) {
  const level = levelOf(items[0]);
  const own: { item: HelpTextBlock; inside: HelpTextBlock[] }[] = [];
  for (const item of items) {
    const last = own.at(-1);
    if (last && levelOf(item) > level) last.inside.push(item);
    else own.push({ item, inside: [] });
  }
  const Tag = items[0].listItem === 'number' ? 'ol' : 'ul';
  return (
    <Tag>
      {own.map(({ item, inside }) => (
        <li key={item._key}>
          {wordsOf(item)}
          {groupsOf(inside).map((group) => (
            <List key={group[0]._key} items={group} />
          ))}
        </li>
      ))}
    </Tag>
  );
}

function Block({ block }: { block: HelpBlock }) {
  switch (block._type) {
    case 'block': {
      const Tag = STYLES.has(block.style) ? (block.style as 'h2') : 'p';
      return <Tag id={block.anchor}>{wordsOf(block)}</Tag>;
    }
    case 'image':
      return <Picture picture={block} />;
    case 'code':
      return (
        <pre dir="ltr">
          <code>{block.code}</code>
        </pre>
      );
    case 'helpQuestion':
      if (!block.question || !block.answer) return null;
      return (
        <details className="mh-question">
          <summary>{block.question}</summary>
          {block.answer.split(/\n{2,}/).map((part) => (
            <p key={part}>{lines(part)}</p>
          ))}
        </details>
      );
    case 'table':
      return (
        <div className="mh-table">
          <table>
            <tbody>
              {(block.rows ?? []).map((row) => (
                <tr key={row._key}>
                  {(row.cells ?? []).map((cell) => {
                    const Cell = cell.isHeader ? 'th' : 'td';
                    return (
                      <Cell key={cell._key}>
                        <Words spans={cell.content} links={cell.markDefs} />
                      </Cell>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    // A block newer than this package: nothing, rather than a broken page.
    default:
      return null;
  }
}

/** Draws an article's text. Never runs HTML from it. */
export function HelpText({ body }: { body: HelpBlock[] }) {
  return groupsOf(body).map((group) =>
    listOf(group[0]) ? (
      <List key={group[0]._key} items={group as Group<HelpTextBlock>} />
    ) : (
      <Block key={group[0]._key} block={group[0]} />
    )
  );
}
