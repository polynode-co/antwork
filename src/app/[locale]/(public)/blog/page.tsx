import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { getAllPosts } from '@/lib/blog';
import { generatePageMetadata } from '@/lib/seo';
import { BlogListing } from '@/components/blog/blog-listing';
import { LandingFooter } from '@/components/landing/ai-native/landing-footer';
import { LandingHeader } from '@/components/landing/ai-native/landing-header';
import { START_HERE } from '@/lib/blog-start-here';

// Use ISR for caching with dynamic rendering for locale headers
export const revalidate = 3600; // Cache for 1 hour with on-demand revalidation

const POSTS_PER_PAGE = 9;


function parsePage(raw: string | string[] | undefined): number {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const n = Number(value);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
}

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const { locale } = await params;
  const sp = (await searchParams) ?? {};
  const page = parsePage(sp.page);

  const titles = {
    en: 'Social Media Marketing Blog | Antwork',
    es: 'Blog de Marketing en Redes Sociales | Antwork',
  };

  const descriptions = {
    en: 'Insights on AI agents, API architecture, and scaling content across social media platforms. Learn how to automate and grow your brand.',
    es: 'Artículos sobre agentes de IA, arquitectura de APIs y escalado de contenido en redes sociales. Aprende a automatizar y hacer crecer tu marca.',
  };

  const baseTitle = titles[locale as keyof typeof titles] || titles.en;
  // Pagination pages get a "Page N" suffix so search engines can distinguish them.
  const title = page > 1 ? `${baseTitle.replace(' | Antwork', '')} — Page ${page} | Antwork` : baseTitle;

  return generatePageMetadata({
    locale,
    title,
    description: descriptions[locale as keyof typeof descriptions] || descriptions.en,
    path: '/blog',
    // Subsequent pages shouldn't compete with /blog for the canonical signal.
    noIndex: page > 1,
  });
}

export default async function BlogPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const sp = (await searchParams) ?? {};
  const requestedPage = parsePage(sp.page);

  const allPosts = await getAllPosts(locale);

  // Featured post is the most recent — only shown on page 1.
  const [featured, ...rest] = allPosts;
  const totalPostsToPaginate = rest.length;
  const totalPages = Math.max(1, Math.ceil(totalPostsToPaginate / POSTS_PER_PAGE));
  const page = Math.min(requestedPage, totalPages);

  const start = (page - 1) * POSTS_PER_PAGE;
  const pagePosts = rest.slice(start, start + POSTS_PER_PAGE);

  // A slug that isn't a live post in this locale simply drops out.
  const startHere =
    page === 1
      ? (START_HERE[locale === 'es' ? 'es' : 'en']
          .map((slug) => allPosts.find((p) => p.slug === slug))
          .filter((p): p is NonNullable<typeof p> => Boolean(p) && p !== featured))
      : [];

  return (
    <BlogListing
      startHere={startHere}
      featured={page === 1 ? featured : null}
      posts={pagePosts}
      totalPosts={allPosts.length}
      page={page}
      totalPages={totalPages}
      header={<LandingHeader />}
      footer={<LandingFooter />}
    />
  );
}
