import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { getAllPosts } from '@/lib/blog';
import { generatePageMetadata, collectionPageStructuredData, localizedPath, siteConfig } from '@/lib/seo';
import { faqAnchor, postHeadings, readingMinutes } from '@/lib/article-content';
import { BlogSearch, type BlogSearchQuestion, type BlogSearchRow } from '@/components/blog/blog-search';
import { StructuredData } from '@/components/seo/structured-data';
import { LandingFooter } from '@/components/landing/ai-native/landing-footer';
import { LandingHeader } from '@/components/landing/ai-native/landing-header';

// Use ISR for caching with dynamic rendering for locale headers
export const revalidate = 3600; // Cache for 1 hour with on-demand revalidation

const TITLES = {
  en: 'Social Media Marketing Blog | Antwork',
  es: 'Blog de Marketing en Redes Sociales | Antwork',
};

const DESCRIPTIONS = {
  en: 'Insights on AI agents, API architecture, and scaling content across social media platforms. Learn how to automate and grow your brand.',
  es: 'Artículos sobre agentes de IA, arquitectura de APIs y escalado de contenido en redes sociales. Aprende a automatizar y hacer crecer tu marca.',
};

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const { locale } = await params;
  const sp = (await searchParams) ?? {};

  return generatePageMetadata({
    locale,
    title: TITLES[locale as keyof typeof TITLES] || TITLES.en,
    description: DESCRIPTIONS[locale as keyof typeof DESCRIPTIONS] || DESCRIPTIONS.en,
    path: '/blog',
    // The list is one page now (search-first). Old `?page=N` links, and a
    // search's `?q=`, render the same list and must not compete with /blog.
    noIndex: sp.page !== undefined || sp.q !== undefined,
  });
}

/**
 * /blog: search-first (Pencil "Blog index: F · Search-first"). Every
 * published post of the locale, newest first, searchable on the client over
 * title, summary, tags and headings.
 */
export default async function BlogPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);

  const posts = await getAllPosts(locale);

  const rows: BlogSearchRow[] = posts.map((p) => ({
    slug: p.slug,
    title: p.title,
    description: p.description,
    tags: p.tags,
    headings: postHeadings(p.content).map((h) => h.text),
    type: p.type,
    dateLabel: p.dateLabel,
    minutes: readingMinutes(p.readingTime),
  }));

  // The posts' own FAQ questions, newest post first, each linking to its answer.
  const questions: BlogSearchQuestion[] = posts.flatMap((p) =>
    (p.faqs ?? []).map((f) => ({ question: f.question, slug: p.slug, anchor: faqAnchor(f.question) }))
  );

  const url = `${siteConfig.url}${localizedPath(locale, '/blog')}`;

  return (
    <div className="bg-paper text-ink min-h-screen">
      <StructuredData
        data={collectionPageStructuredData({
          name: TITLES[locale as keyof typeof TITLES] || TITLES.en,
          description: DESCRIPTIONS[locale as keyof typeof DESCRIPTIONS] || DESCRIPTIONS.en,
          url,
          locale,
          items: posts.map((p) => ({ name: p.title, url: `${siteConfig.url}${localizedPath(locale, `/blog/${p.slug}`)}` })),
        })}
      />
      <LandingHeader />
      <BlogSearch rows={rows} questions={questions} />
      <LandingFooter />
    </div>
  );
}
