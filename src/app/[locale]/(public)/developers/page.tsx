import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { getDevelopersPage } from '@/lib/compare';
import { siteConfig, localeAlternates, markdownAlternate, ogImageUrl } from '@/lib/seo';
import { DevelopersArticle } from '@/components/developers/developers-article';

/**
 * `/developers`: the REST API pitched at terminal-first developers (Pencil
 * `jGsog`, mobile `V4kklM`), added 2026-10-13.
 *
 * The page is a compare post in shape (hero + short answer, takeaways, a table
 * lifted into its own band, an article, FAQ) and renders through the same
 * components, from `content/developers/<locale>.mdx`. Every per-platform claim
 * in that file is sourced; "live for customers" is only written where the
 * publish path for that platform runs in production.
 */
export const revalidate = 3600;

const PATH = '/developers';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const page = getDevelopersPage(locale);
  const isDev =
    process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development';
  const localePath = locale === 'en' ? '' : `/${locale}`;
  const canonicalUrl = `${siteConfig.url}${localePath}${PATH}`;
  const title = page.seoTitle ?? page.title;
  const ogImage = ogImageUrl({ title: page.title, type: 'compare', locale });

  return {
    title,
    description: page.description,
    keywords: page.tags.join(', '),
    metadataBase: new URL(siteConfig.url),
    alternates: { canonical: canonicalUrl, languages: localeAlternates(PATH), types: markdownAlternate(`${localePath}${PATH}`) },
    openGraph: {
      type: 'website',
      locale: locale === 'es' ? 'es_ES' : 'en_US',
      url: canonicalUrl,
      title,
      description: page.description,
      siteName: siteConfig.name,
      images: [{ url: ogImage, width: 1200, height: 630, alt: page.title }],
    },
    twitter: { card: 'summary_large_image', title, description: page.description, images: [ogImage], creator: siteConfig.creator },
    ...(isDev ? { robots: { index: false, follow: false } } : {}),
  };
}

export default async function DevelopersPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <DevelopersArticle page={getDevelopersPage(locale)} locale={locale} path={PATH} />;
}
