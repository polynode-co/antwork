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
  published: boolean;
  readingTime: string;
  content: string;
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
