// Blog types and pure helpers, kept free of `fs`/`path` so client components can
// import them. `blog.ts` reads MDX off disk; anything a 'use client' tree touches
// has to live here or the whole filesystem module lands in the browser graph.
// Webpack masked that with a `resolve.fallback.fs = false`, but Turbopack ignores
// the webpack() hook entirely, so under `next dev --turbo` it is a hard error.

export interface BlogPost {
  slug: string;
  title: string;
  seoTitle?: string; // Optional shorter title for SEO (used in <title> tag if present)
  /** Breadcrumb name; falls back to the title before its colon. */
  shortTitle?: string;
  description: string;
  date: string;
  /** When the content was last materially revised (new data, rewritten sections). Feeds `dateModified`. */
  updated?: string;
  dateLabel: string; // Server-formatted short date; pre-computed so client trees stay hydration-safe.
  author: string;
  tags: string[];
  image?: string;
  tldr?: string[];
  /** Optional FAQ band under the article, also emitted as FAQPage JSON-LD. */
  faqs?: { question: string; answer: string }[];
  faqTitle?: string;
  /** Which layout the post page uses; front matter `type`, `article` when missing. */
  type: PostType;
  /** A data study's headline numbers, shown first (front matter `finding`). */
  finding?: PostFinding;
  /** The slug of the same post in the other locale, when one was written (front matter `translation`). */
  translation?: string;
  /** The platform the post is about, a platform id such as `instagram` (front matter `platform`; read off the tags when missing, `blog-conversion.ts`). */
  platform?: string;
  /** What the post is about, one of `POST_TOPICS` in `blog-conversion.ts` (front matter `topic`; read off the tags when missing). */
  topic?: string;
  published: boolean;
  readingTime: string;
  content: string;
}

/**
 * The post's kind, which picks its page layout (Pencil "Blog post: one
 * template by type"):
 * - `guide`: how-tos, setup, MCP and connector guides. Numbered steps, a
 *   progress rail, a sticky try button.
 * - `data`: a study built on Antwork's own numbers. The finding first.
 * - `article`: essays, opinion, news, building in public, comparisons. The
 *   classic long-read, and the default.
 */
export type PostType = 'guide' | 'data' | 'article';
export const POST_TYPES: readonly PostType[] = ['guide', 'data', 'article'];

export function parsePostType(value: unknown): PostType {
  return typeof value === 'string' && (POST_TYPES as readonly string[]).includes(value) ? (value as PostType) : 'article';
}

/** A data study's opener: the big number, two supporting stats, a bar chart and the method in one line. */
export interface PostFinding {
  big: string;
  line: string;
  stats?: { value: string; label: string }[];
  chart?: { title: string; note?: string; bars: { label: string; value: number; highlight?: boolean }[] };
  method?: string;
}

/** Front matter `finding`, kept only when it has the two fields the opener cannot do without. */
export function parsePostFinding(value: unknown): PostFinding | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const f = value as Partial<PostFinding>;
  if (typeof f.big !== 'string' || typeof f.line !== 'string') return undefined;
  return f as PostFinding;
}

// Manual month tables — bypassing Intl avoids Node-vs-browser ICU divergence
// (e.g. "abr" vs "abr." in es-ES) that triggers React hydration error #418
// when card-level date strings render inside client trees.
const MONTHS_SHORT: Record<string, string[]> = {
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  es: ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'],
};

export function formatPostDateShort(dateString: string, locale: string): string {
  const d = new Date(dateString);
  const months = MONTHS_SHORT[locale] || MONTHS_SHORT.en;
  const month = months[d.getUTCMonth()];
  const day = d.getUTCDate();
  const year = d.getUTCFullYear();
  return locale === 'es' ? `${day} ${month} ${year}` : `${month} ${day}, ${year}`;
}
