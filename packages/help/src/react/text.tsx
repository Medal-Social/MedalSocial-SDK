import type { ReactNode } from 'react';
import type { HelpBlock, HelpLink, HelpPicture, HelpSpan, HelpTextBlock } from '../core/types';

const TAGS: Record<string, 'strong' | 'em' | 'code' | 'u' | 's'> = {
  strong: 'strong',
  em: 'em',
  code: 'code',
  underline: 'u',
  'strike-through': 's',
};

function Words({ spans, links }: { spans: HelpSpan[]; links: HelpLink[] }) {
  return spans.map((span) => {
    let out: ReactNode = span.text;
    for (const mark of span.marks ?? []) {
      const Tag = TAGS[mark];
      if (Tag) out = <Tag>{out}</Tag>;
    }
    const link = links.find(({ _key }) => span.marks?.includes(_key));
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

/** List items that follow each other are one list. A deeper one sits in the item before it. */
function List({ items }: { items: HelpTextBlock[] }) {
  const level = items[0]?.level ?? 1;
  const own: { item: HelpTextBlock; inside: HelpTextBlock[] }[] = [];
  for (const item of items) {
    const last = own.at(-1);
    if (last && (item.level ?? 1) > level) last.inside.push(item);
    else own.push({ item, inside: [] });
  }
  const Tag = items[0]?.listItem === 'number' ? 'ol' : 'ul';
  return (
    <Tag>
      {own.map(({ item, inside }) => (
        <li key={item._key}>
          {wordsOf(item)}
          {inside.length > 0 ? <List items={inside} /> : null}
        </li>
      ))}
    </Tag>
  );
}

function Block({ block }: { block: HelpBlock }) {
  switch (block._type) {
    case 'block': {
      const Tag = block.style === 'normal' ? 'p' : block.style;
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
      return (
        <details className="mh-question">
          <summary>{block.question}</summary>
          {block.answer.split(/\n{2,}/).map((part) => (
            <p key={part}>{part}</p>
          ))}
        </details>
      );
    case 'table':
      return (
        <div className="mh-table">
          <table>
            <tbody>
              {block.rows.map((row) => (
                <tr key={row._key}>
                  {row.cells.map((cell) => {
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

const listOf = (block: HelpBlock) =>
  block._type === 'block' && block.listItem ? block.listItem : null;

/** Draws an article's text. Never runs HTML from it. */
export function HelpText({ body }: { body: HelpBlock[] }) {
  const groups: [HelpBlock, ...HelpBlock[]][] = [];
  for (const block of body) {
    const last = groups.at(-1);
    const [first] = last ?? [];
    const joins =
      first &&
      listOf(first) &&
      listOf(block) &&
      (listOf(first) === listOf(block) || ((block as HelpTextBlock).level ?? 1) > 1);
    if (last && joins) last.push(block);
    else groups.push([block]);
  }
  return groups.map((group) => {
    const [first] = group;
    return listOf(first) ? (
      <List key={first._key} items={group as HelpTextBlock[]} />
    ) : (
      <Block key={first._key} block={first} />
    );
  });
}
