import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { getDevelopersSubpage } from '@/lib/compare';
import { siteConfig, localeAlternates, markdownAlternate, ogImageUrl } from '@/lib/seo';
import { developersApiTokens, fillTokens } from '@/lib/developers-api-facts';
import { DevelopersArticle } from '@/components/developers/developers-article';

/**
 * `/developers/social-media-api`: the page for "social media API", "social
 * media posting API", "social media scheduler API" and "instagram posting
 * API" (DataForSEO, 2026-10-22), where Ayrshare, Blotato and Buffer rank.
 *
 * What it must not do is promise a REST endpoint that does not exist. The REST
 * API publishes to the platforms in `PLATFORM_OPTIONS` only; the rest,
 * Instagram included, are reached with the SAME key on the MCP endpoint
 * (`agent-service/app/mcp/api_keys.py`). Both lists are computed, never typed,
 * so the day a platform joins the REST API this page says so on its own.
 *
 * Content: `content/developers/social-media-api/<locale>.mdx`. Antwork numbers
 * are `{{token}}` holes; competitor cells are typed, each with its vendor URL.
 */
export const revalidate = 3600;

const PATH = '/developers/social-media-api';
const SLUG = 'social-media-api';

function load(locale: string) {
  return getDevelopersSubpage(SLUG, locale, (raw, l) => fillTokens(raw, developersApiTokens(l)));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const page = load(locale);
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

export default async function SocialMediaApiPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <DevelopersArticle page={load(locale)} locale={locale} path={PATH} copy="socialMediaApi" />;
}
