import type { WalkthroughVideo } from '@/components/video/walkthrough-video';
import fs from 'fs';
import path from 'path';
import matter from 'gray-matter';
import readingTime from 'reading-time';
import { developersApiTokens, fillTokens } from '@/lib/developers-api-facts';

/**
 * How each competitor bills, for the roundup table on `/compare`.
 *
 * WHY THIS IS A CONSTANT AND NOT PROSE. `/compare` used to be a wall of cards
 * titled "Antwork vs Competitors", which targets a phrase nobody types. The
 * query with the volume is "<competitor> alternative" — and that query wants a
 * list it can scan, not four links to click through one at a time. A table is
 * the difference between the page matching that intent and not.
 *
 * EVERY FIGURE HERE IS ALREADY SOURCED. These are not new claims: each line is
 * the same one the matching `content/compare/<locale>/antwork-vs-*.mdx` makes
 * in its own overview table, and `source` is the vendor's published pricing
 * page that it cites. Do not add a competitor here without a page of its own
 * carrying the same figure and the same link — an unsourced number on a public
 * page is the one thing this table must never become, and vendor pricing moves
 * often enough that an invented one would be wrong within a quarter.
 *
 * `per` leads the row because the SHAPE of the bill is what actually decides
 * the comparison: per seat, per channel and per brand-count scale very
 * differently from per plan. `price` and `unit` are the vendor's own figure,
 * split so the table can set the number apart from what it is per.
 */
export interface CompetitorBilling {
  /** Matches the MDX slug, so the table row can link to the full comparison. */
  slug: string;
  /** The tool's alternatives roundup, linked from its row. */
  alternatives: string;
  name: string;
  /**
   * The whole sourced line, as the vs page states it. It comes first in each
   * row on purpose: `scripts/content-facts/check.mjs` reads the first `en:`
   * string before `source` as the row's price claim. `price` must only quote
   * figures this line holds (`compare-billing.test.ts`).
   */
  billing: { en: string; es: string };
  /** What the bill counts: "Seat", "Channel", "Brand count". */
  per: { en: string; es: string };
  /** The headline figure, as the vendor page states it: "$99–399". */
  price: { en: string; es: string };
  /** What the figure is per, and how it is billed: "/user/mo, yearly". */
  unit: { en: string; es: string };
  /** The vendor's own pricing page — rendered as the citation on the row. */
  source: string;
  /**
   * The day `billing` (and so `price`) was last read off `source` (YYYY-MM-DD), shown under the
   * table. `scripts/content-facts/check.mjs` re-reads `source` every week and
   * opens a "Content data drift" issue when a price here is gone from it.
   */
  checked: string;
}

export const COMPETITOR_BILLING: readonly CompetitorBilling[] = [
  {
    slug: 'antwork-vs-hootsuite',
    alternatives: 'hootsuite-alternatives',
    name: 'Hootsuite',
    billing: {
      en: 'Per seat, $69/mo for 1 user (Essentials), $99–399/user/mo for teams, billed annually',
      es: 'Por asiento, 69 $/mes para 1 usuario (Essentials), 99–399 $/usuario/mes para equipos, facturación anual',
    },
    per: { en: 'Seat', es: 'Asiento' },
    price: { en: 'from $69', es: 'desde 69 $' },
    unit: { en: '/user/mo, yearly', es: '/usuario/mes, anual' },
    source: 'https://www.hootsuite.com/plans',
    checked: '2026-12-18',
  },
  {
    slug: 'antwork-vs-sprout-social',
    alternatives: 'sprout-social-alternatives',
    name: 'Sprout Social',
    billing: {
      en: 'Per seat, from $79/seat/mo (Essentials, billed annually)',
      es: 'Por asiento, desde 79 $/asiento/mes (Essentials, facturación anual)',
    },
    per: { en: 'Seat', es: 'Asiento' },
    price: { en: 'from $79', es: 'desde 79 $' },
    unit: { en: '/seat/mo, yearly', es: '/asiento/mes, anual' },
    source: 'https://sproutsocial.com/pricing/',
    checked: '2026-12-18',
  },
  {
    slug: 'antwork-vs-buffer',
    alternatives: 'buffer-alternatives',
    name: 'Buffer',
    billing: {
      en: 'Per channel, $5/channel/mo (Essentials), $10 (Team)',
      es: 'Por canal, 5 $/canal/mes (Essentials), 10 $ (Team)',
    },
    per: { en: 'Channel', es: 'Canal' },
    price: { en: '$5–10', es: '5–10 $' },
    unit: { en: '/channel/mo', es: '/canal/mes' },
    source: 'https://buffer.com/pricing',
    checked: '2026-12-18',
  },
  {
    slug: 'antwork-vs-metricool',
    alternatives: 'metricool-alternatives',
    name: 'Metricool',
    billing: {
      en: 'Per brand count, €16–29/mo (to 10 brands), €43–130 (to 50), billed yearly',
      es: 'Por número de marcas, 16–29 €/mes (hasta 10), 43–130 € (hasta 50), pago anual',
    },
    per: { en: 'Brand count', es: 'Número de marcas' },
    price: { en: '€16–29', es: '16–29 €' },
    unit: { en: '/mo to 10 brands, yearly', es: '/mes hasta 10 marcas, anual' },
    source: 'https://metricool.com/pricing/',
    checked: '2026-12-18',
  },
] as const;

export interface ComparePost {
  slug: string;
  title: string;
  seoTitle?: string;
  description: string;
  date: string;
  /** Last substantive revision, for roundups whose facts are re-verified. */
  updated?: string;
  author: string;
  tags: string[];
  image?: string;
  competitor?: string;
  competitorLogo?: string;
  tldr?: string[];
  faqs?: { question: string; answer: string }[];
  /** A narrated walkthrough shown under the TL;DR. */
  video?: WalkthroughVideo;
  /*
   * Optional fields for the v2 template (Pencil `R0CZK`). Every one falls back
   * to nothing: a page without them renders single-column with no card.
   */
  /** Breadcrumb / card name, e.g. "Social media MCP servers". */
  shortTitle?: string;
  /** Middle breadcrumb, e.g. "MCP servers". Falls back to the first tag. */
  category?: string;
  /** "Short answer · pick by job" card in the hero. */
  shortAnswer?: { job: string; pick: string; ours?: boolean }[];
  /** Small print under the short-answer card. */
  disclosure?: string;
  /** "How we checked" card in the right rail. */
  methodology?: string[];
  /** The `##` heading whose section (the main table) is lifted into the
   *  full-width band above the article. */
  tableHeading?: string;
  /** "8" + "servers": the eyebrow count and the mobile "Show the other N". */
  itemCount?: number;
  itemNoun?: string;
  /** FAQ headline; defaults to "Frequently asked questions". */
  faqTitle?: string;
  /** Adds "every cell links to the vendor's own page" to the context bar. */
  cellsLinked?: boolean;
  published: boolean;
  readingTime: string;
  content: string;
}

export async function getAllComparePosts(locale: string = 'en'): Promise<ComparePost[]> {
  const postsDirectory = path.join(process.cwd(), 'content', 'compare', locale);

  if (!fs.existsSync(postsDirectory)) {
    return [];
  }

  const fileNames = fs.readdirSync(postsDirectory);

  const posts = fileNames
    .filter(fileName => fileName.endsWith('.mdx'))
    .map(fileName => {
      const slug = fileName.replace(/\.mdx$/, '');
      return getComparePostBySlug(slug, locale);
    })
    .filter(post => post.published)
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  return posts;
}

export function comparePostExistsInLocale(slug: string, locale: string = 'en'): boolean {
  const fullPath = path.join(
    process.cwd(),
    'content',
    'compare',
    locale,
    `${slug}.mdx`
  );

  return fs.existsSync(fullPath);
}

export function getComparePostBySlug(slug: string, locale: string = 'en'): ComparePost {
  const fullPath = path.join(
    process.cwd(),
    'content',
    'compare',
    locale,
    `${slug}.mdx`
  );
  // Antwork's own platform count and list are `{{platformCount}}` /
  // `{{platformList}}` holes, filled from the rules file, so a new platform
  // cannot leave a comparison quoting the old number. Competitor figures stay
  // typed, next to the vendor URL they were read from.
  const tokens = developersApiTokens(locale === 'es' ? 'es' : 'en');
  return readComparePostFile(fullPath, slug, (raw) => fillTokens(raw, tokens));
}

/**
 * The developers page (`/developers`) is written in the same frontmatter shape
 * as a compare post, so it renders through the same components. It lives in
 * `content/developers/<locale>.mdx`, outside `content/compare`, so it is never
 * listed as a comparison.
 */
export function getDevelopersPage(locale: string = 'en'): ComparePost {
  const file = path.join(process.cwd(), 'content', 'developers', `${locale}.mdx`);
  const fallback = path.join(process.cwd(), 'content', 'developers', 'en.mdx');
  // The plan figures are `{{token}}` holes, filled from `PLANS` like a compare post's.
  const tokens = developersApiTokens(locale === 'es' ? 'es' : 'en');
  return readComparePostFile(fs.existsSync(file) ? file : fallback, 'developers', (raw) => fillTokens(raw, tokens));
}

/**
 * A page beneath `/developers`, from `content/developers/<slug>/<locale>.mdx`,
 * in the same shape. `fill` rewrites the raw file before it is parsed: the
 * social-media-api page leaves `{{token}}` holes for every Antwork number,
 * filled from the constants the server enforces (`developers-api-facts.ts`).
 */
export function getDevelopersSubpage(
  slug: string,
  locale: string = 'en',
  fill?: (raw: string, locale: 'en' | 'es') => string,
): ComparePost {
  const dir = path.join(process.cwd(), 'content', 'developers', slug);
  const file = path.join(dir, `${locale}.mdx`);
  const resolved = fs.existsSync(file) ? file : path.join(dir, 'en.mdx');
  const fileLocale = resolved.endsWith('es.mdx') ? 'es' : 'en';
  return readComparePostFile(resolved, slug, fill ? (raw) => fill(raw, fileLocale) : undefined);
}

function readComparePostFile(fullPath: string, slug: string, fill?: (raw: string) => string): ComparePost {
  const raw = fs.readFileSync(fullPath, 'utf8');
  const fileContents = fill ? fill(raw) : raw;
  const { data, content } = matter(fileContents);
  const stats = readingTime(content);

  return {
    slug,
    title: data.title,
    seoTitle: data.seoTitle,
    description: data.description,
    date: data.date,
    updated: data.updated,
    author: data.author,
    tags: data.tags || [],
    image: data.image,
    competitor: data.competitor,
    competitorLogo: data.competitorLogo,
    tldr: data.tldr || [],
    faqs: data.faqs || [],
    video: data.video,
    shortTitle: data.shortTitle,
    category: data.category,
    shortAnswer: Array.isArray(data.shortAnswer) ? data.shortAnswer : undefined,
    disclosure: data.disclosure,
    methodology: Array.isArray(data.methodology) ? data.methodology : undefined,
    tableHeading: data.tableHeading,
    itemCount: typeof data.itemCount === 'number' ? data.itemCount : undefined,
    itemNoun: data.itemNoun,
    faqTitle: data.faqTitle,
    cellsLinked: data.cellsLinked === true,
    published: data.published ?? true,
    readingTime: stats.text,
    content,
  };
}
