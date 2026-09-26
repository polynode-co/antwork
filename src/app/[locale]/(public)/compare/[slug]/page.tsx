import { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { getAllComparePosts, getComparePostBySlug, comparePostExistsInLocale } from '@/lib/compare';
import { siteConfig, blogPostingStructuredData, breadcrumbStructuredData, faqStructuredData, localeAlternates, ogImageUrl } from '@/lib/seo';
import { StructuredData } from '@/components/seo/structured-data';
import { mdxComponents } from '@/components/blog/mdx-components';
import { MDXRemote } from 'next-mdx-remote/rsc';
import rehypeSlug from 'rehype-slug';
import remarkGfm from 'remark-gfm';
import Image from 'next/image';
import { BlogCta } from '@/components/blog/blog-cta';
import { CtaSidebar } from '@/components/blog/blog-post-sidebar';
import { BlogTableOfContents } from '@/components/blog/blog-table-of-contents';
import { Link } from '@/i18n/routing';
import { BlogTldr } from '@/components/blog/blog-tldr';
import { RelatedComparisons } from '@/components/compare/related-comparisons';
import { CompareFaq } from '@/components/compare/compare-faq';
import { CompareVisual } from '@/components/compare/compare-visual';
import { CompareVideo, compareVideoSrc } from '@/components/compare/compare-video';
import { LandingHeader } from '@/components/landing/ai-native/landing-header';
import { LandingFooter } from '@/components/landing/ai-native/landing-footer';
import { ArrowLeft } from 'lucide-react';

export const dynamicParams = true;

export async function generateStaticParams() {
  const locales = ['en', 'es'];
  const params = [];

  for (const locale of locales) {
    const posts = await getAllComparePosts(locale);
    for (const post of posts) {
      if (comparePostExistsInLocale(post.slug, locale)) {
        params.push({ locale, slug: post.slug });
      }
    }
  }

  return params;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
  const { locale, slug } = await params;

  if (!comparePostExistsInLocale(slug, locale)) {
    const otherLocale = locale === 'en' ? 'es' : 'en';
    if (comparePostExistsInLocale(slug, otherLocale)) {
      return {};
    }
    return {
      title: 'Comparison Not Found',
      robots: { index: false, follow: false },
    };
  }

  const post = getComparePostBySlug(slug, locale);
  const localePath = locale === 'en' ? '' : `/${locale}`;
  const canonicalUrl = `${siteConfig.url}${localePath}/compare/${slug}`;
  const ogLocale = locale === 'es' ? 'es_ES' : 'en_US';
  const otherLocale = locale === 'en' ? 'es' : 'en';
  const hasOtherLocale = comparePostExistsInLocale(slug, otherLocale);

  const metaTitle = post.seoTitle || post.title;
  const fullMetaTitle = `${metaTitle} - Antwork`;

  const ogImage = ogImageUrl({ title: post.title, type: 'compare', locale, image: post.image });

  return {
    title: fullMetaTitle,
    description: post.description,
    keywords: post.tags.join(', '),
    authors: [{ name: post.author }],
    metadataBase: new URL(siteConfig.url),
    alternates: {
      canonical: canonicalUrl,
      languages: localeAlternates(`/compare/${slug}`, hasOtherLocale),
    },
    openGraph: {
      type: 'article',
      locale: ogLocale,
      url: canonicalUrl,
      title: fullMetaTitle,
      description: post.description,
      siteName: siteConfig.name,
      publishedTime: post.date,
      authors: [post.author],
      images: [{ url: ogImage, width: 1200, height: 630, alt: post.title }],
    },
    twitter: {
      card: 'summary_large_image',
      title: fullMetaTitle,
      description: post.description,
      images: [ogImage],
      creator: siteConfig.creator,
    },
  };
}

export default async function ComparePostPage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale, slug } = await params;
  setRequestLocale(locale);

  if (!comparePostExistsInLocale(slug, locale)) {
    const otherLocale = locale === 'en' ? 'es' : 'en';
    if (comparePostExistsInLocale(slug, otherLocale)) {
      const prefix = otherLocale === 'en' ? '' : `/${otherLocale}`;
      redirect(`${prefix}/compare/${slug}`);
    }
    notFound();
  }

  const post = getComparePostBySlug(slug, locale);
  const allPosts = await getAllComparePosts(locale);
  const otherComparisons = allPosts.filter(p => p.slug !== slug);

  const backLabel = locale === 'es' ? 'Volver a comparativas' : 'Back to comparisons';
  const eyebrow = locale === 'es' ? 'COMPARATIVA' : 'COMPARISON';
  const dateLabel = new Date(post.date).toLocaleDateString(
    locale === 'es' ? 'es-ES' : 'en-US',
    { year: 'numeric', month: 'long', day: 'numeric' }
  );
  const competitorName = post.competitor || 'Competitor';
  const updatedLabel = post.updated && post.updated !== post.date
    ? new Date(post.updated).toLocaleDateString(locale === 'es' ? 'es-ES' : 'en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
    : null;

  const localePath = locale === 'en' ? '' : `/${locale}`;
  const canonicalUrl = `${siteConfig.url}${localePath}/compare/${slug}`;
  const structuredData = [
    blogPostingStructuredData({
      title: post.title,
      description: post.description,
      url: canonicalUrl,
      datePublished: post.date,
      dateModified: post.updated,
      authorName: post.author,
      image: post.image,
      locale,
    }),
    breadcrumbStructuredData([
      { name: locale === 'es' ? 'Inicio' : 'Home', url: `${siteConfig.url}${localePath}` },
      { name: locale === 'es' ? 'Comparativas' : 'Compare', url: `${siteConfig.url}${localePath}/compare` },
      { name: post.title, url: canonicalUrl },
    ]),
    ...(post.faqs && post.faqs.length > 0 ? [faqStructuredData(post.faqs)] : []),
    ...(post.video
      ? [{
          '@context': 'https://schema.org',
          '@type': 'VideoObject',
          name: post.video.title,
          description: post.video.description,
          thumbnailUrl: `${siteConfig.url}${post.video.poster}`,
          uploadDate: post.video.uploadDate,
          duration: `PT${Math.round(post.video.duration)}S`,
          contentUrl: compareVideoSrc(post.video.file),
          inLanguage: 'en',
        }]
      : []),
  ];

  return (
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen">
      <StructuredData data={structuredData} />
      <LandingHeader />

      <article className="pb-20">
        {/* Wider than the blog: comparisons are table-first, and a seven-column
            table in a 760px column was cut off with the scrollbar hidden. The
            content column is one width for everything in it (960px, enough for
            the widest table), since mixed widths read as a layout bug. */}
        <div className="mx-auto w-full max-w-[calc(1440px+5rem)] px-[18px] md:px-10">
          {/* Back link */}
          <div className="pt-10">
            <Link
              href="/compare"
              className="inline-flex items-center gap-2 font-sans text-[13px] text-[#777777] hover:text-[#FF6D1F] transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              {backLabel}
            </Link>
          </div>

          {/* Editorial header */}
          <header className="flex flex-col gap-5 pt-10 md:pt-14 pb-10 md:pb-12 max-w-[860px]">
            <h1 className="font-semibold text-[#1A1A1A] text-[40px] sm:text-[52px] md:text-[64px] leading-[1.04] tracking-[-0.025em]">
              {post.title}
            </h1>

            {post.description && (
              <p className="text-[#555555] text-[19px] md:text-[22px] leading-[1.5]">
                {post.description}
              </p>
            )}

            <div className="flex items-center gap-3 pt-3 font-sans text-[14px]">
              <Image
                src="/profile-croped.jpg"
                alt="Iker G."
                width={32}
                height={32}
                className="rounded-full object-cover object-top w-8 h-8"
              />
              <Link
                href="https://www.linkedin.com/in/ikgonzal/"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-[#1A1A1A] hover:text-[#FF6D1F] transition-colors"
              >
                Iker G.
              </Link>
              <span className="text-[#CCCCCC]">·</span>
              <time dateTime={post.date} className="text-[#777777]">{dateLabel}</time>
              {updatedLabel && (
                <>
                  <span className="text-[#CCCCCC]">·</span>
                  <span className="text-[#777777]">
                    {locale === 'es' ? 'Actualizado ' : 'Updated '}
                    <time dateTime={post.updated}>{updatedLabel}</time>
                  </span>
                </>
              )}
            </div>
          </header>

          {/* VS Banner — cream pillarbox, mirrors compare-card visual. A roundup
              has no single competitor, so it gets its label instead. */}
          {post.competitor ? (
            <div className="flex items-center justify-center gap-6 md:gap-10 h-[140px] md:h-[160px] mb-12 md:mb-14 bg-[#FAF7F1] border-y border-[#E5E2DC]">
              <div className="flex items-center gap-3 md:gap-4">
                <Image
                  src="/logo.svg"
                  alt="Antwork"
                  width={64}
                  height={64}
                  className="w-14 h-14 md:w-16 md:h-16"
                />
                <span className="font-semibold text-[18px] md:text-[20px] text-[#1A1A1A] tracking-[-0.012em]">
                  Antwork
                </span>
              </div>
              <span className="font-semibold text-[20px] md:text-[24px] text-[#777777]">vs</span>
              <div className="flex items-center gap-3 md:gap-4">
                <div className="w-14 h-14 md:w-16 md:h-16 flex items-center justify-center">
                  {post.competitorLogo ? (
                    <Image
                      src={post.competitorLogo}
                      alt={competitorName}
                      width={36}
                      height={36}
                      className="object-contain"
                    />
                  ) : (
                    <span className="font-semibold text-[24px] md:text-[26px] text-[#777777]">
                      {competitorName.charAt(0)}
                    </span>
                  )}
                </div>
                <span className="font-semibold text-[18px] md:text-[20px] text-[#1A1A1A] tracking-[-0.012em]">
                  {competitorName}
                </span>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-center gap-6 md:gap-10 h-[140px] md:h-[160px] mb-12 md:mb-14 bg-[#FAF7F1] border-y border-[#E5E2DC]">
              <CompareVisual post={post} size="lg" />
            </div>
          )}

          {/* Two-column layout */}
          <div className="flex gap-12 lg:gap-16">
            <aside className="hidden lg:block w-[260px] shrink-0">
              <div className="sticky top-24 space-y-8">
                <BlogTableOfContents />
                <CtaSidebar />
              </div>
            </aside>

            <div className="flex-1 min-w-0 max-w-[960px]">
              {post.tldr && post.tldr.length > 0 && <BlogTldr items={post.tldr} />}
              {post.video && <CompareVideo video={post.video} locale={locale} />}

              <div className="max-w-none">
                <MDXRemote
                  source={post.content}
                  components={mdxComponents}
                  options={{ mdxOptions: { remarkPlugins: [remarkGfm], rehypePlugins: [rehypeSlug] } }}
                />
              </div>

              <CompareFaq faqs={post.faqs || []} locale={locale} />
            </div>
          </div>

          <RelatedComparisons posts={otherComparisons} locale={locale} />

          <BlogCta />
        </div>
      </article>

      <LandingFooter />
    </div>
  );
}

