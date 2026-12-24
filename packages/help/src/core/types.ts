export type HelpLocale = 'en' | 'nb' | 'ar';
/** The article's address in each language it is written in. */
export type HelpLanguages = Partial<Record<HelpLocale, string>>;

export type HelpSpan = { _type: 'span'; _key: string; text: string; marks?: string[] };
export type HelpLink = { _type: 'link'; _key: string; href: string };
export type HelpTextBlock = {
  _type: 'block';
  _key: string;
  style: 'normal' | 'h2' | 'h3' | 'h4' | 'blockquote';
  listItem?: 'bullet' | 'number';
  level?: number;
  anchor?: string;
  children: HelpSpan[];
  markDefs: HelpLink[];
};
export type HelpPicture = {
  _type: 'image';
  _key: string;
  url: string;
  alt: string;
  caption?: string;
  width?: number;
  height?: number;
  darkUrl?: string;
  phoneUrl?: string;
  phoneDarkUrl?: string;
};
export type HelpTable = {
  _type: 'table';
  _key: string;
  rows: {
    _key: string;
    cells: { _key: string; content: HelpSpan[]; markDefs: HelpLink[]; isHeader?: boolean }[];
  }[];
};
export type HelpCode = { _type: 'code'; _key: string; code: string; language?: string };
export type HelpQuestion = {
  _type: 'helpQuestion';
  _key: string;
  question: string;
  answer: string;
};
export type HelpBlock = HelpTextBlock | HelpPicture | HelpTable | HelpCode | HelpQuestion;

export type HelpSection = { key: string; title: string; line?: string };
export type HelpEntry = {
  slug: string;
  title: string;
  description: string;
  section: string | null;
  /** Milliseconds since 1970. */
  updatedAt: number;
  languages: HelpLanguages;
};
export type HelpArticleData = HelpEntry & { locale: HelpLocale; body: HelpBlock[] };
export type HelpIndex = { locale: HelpLocale; sections: HelpSection[]; articles: HelpEntry[] };
export type HelpMatch = Pick<HelpEntry, 'slug' | 'title' | 'description'>;
