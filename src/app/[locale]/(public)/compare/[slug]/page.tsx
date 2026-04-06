import { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { getAllComparePosts, getComparePostBySlug, comparePostExistsInLocale } from '@/lib/compare';
import { siteConfig } from '@/lib/seo';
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
  const otherLocalePath = otherLocale === 'en' ? '' : `/${otherLocale}`;
  const hasOtherLocale = comparePostExistsInLocale(slug, otherLocale);

  const metaTitle = post.seoTitle || post.title;
  const fullMetaTitle = `${metaTitle} - Antwork`;

  return {
    title: fullMetaTitle,
    description: post.description,
    keywords: post.tags.join(', '),
    authors: [{ name: post.author }],
    metadataBase: new URL(siteConfig.url),
    alternates: {
      canonical: canonicalUrl,
      languages: hasOtherLocale
        ? { [otherLocale]: `${siteConfig.url}${otherLocalePath}/compare/${slug}` }
        : undefined,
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
      images: post.image ? [{ url: post.image, width: 1200, height: 630, alt: post.title }] : [],
    },
    twitter: {
      card: 'summary_large_image',
      title: fullMetaTitle,
      description: post.description,
      images: post.image ? [post.image] : [],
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

  return (
    <article className="pt-24 pb-20 bg-[#0A0A0A] min-h-screen">
      <div className="container mx-auto px-4">
        {/* Back Link */}
        <Link
          href="/compare"
          className="inline-flex items-center gap-1.5 text-[13px] text-[#555555] hover:text-[#777777] transition-colors mb-8"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          {backLabel}
        </Link>

        {/* Cover Section */}
        <header className="mb-8">
          {/* Tags */}
          {post.tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mb-5">
              {post.tags.map((tag, i) => (
                <span
                  key={tag}
                  className={`font-jetbrains text-[10px] font-semibold px-2.5 py-1 rounded ${
                    i === 0
                      ? 'bg-palette-orange/10 text-palette-orange'
                      : 'bg-[#1a1a1a] text-[#777777]'
                  }`}
                >
                  {tag}
                </span>
              ))}
            </div>
          )}

          {/* Title */}
          <h1 className="text-3xl lg:text-[40px] font-extrabold text-white leading-[1.15] mb-5 max-w-3xl">
            {post.title}
          </h1>

          {/* Meta */}
          <div className="flex items-center gap-4 text-sm">
            <div className="flex items-center gap-2">
              <Image
                src="/profile-croped.jpg"
                alt="Iker G."
                width={28}
                height={28}
                className="rounded-full object-cover object-top w-7 h-7"
              />
              <Link href="https://www.linkedin.com/in/ikgonzal/" target="_blank" rel="noopener noreferrer" className="text-[13px] font-semibold text-white hover:text-palette-orange transition-colors">
                Iker G.
              </Link>
            </div>
            <span className="text-[#333333]">·</span>
            <time dateTime={post.date} className="font-jetbrains text-xs text-[#555555]">
              {new Date(post.date).toLocaleDateString(locale === 'es' ? 'es-ES' : 'en-US', {
                year: 'numeric',
                month: 'long',
                day: 'numeric',
              })}
            </time>
            <span className="text-[#333333]">·</span>
            <span className="font-jetbrains text-xs text-[#555555]">{post.readingTime}</span>
          </div>
        </header>

        {/* VS Banner */}
        <div className="flex items-center justify-center gap-8 h-[120px] mb-10 bg-gradient-to-b from-[#FF6D1F08] to-[#0A0A0A] border-y border-[#1a1a1a]">
          <div className="w-16 h-16 rounded-2xl bg-palette-orange/10 border border-palette-orange/20 flex items-center justify-center">
            <span className="font-jetbrains text-2xl font-bold text-palette-orange">&gt;</span>
          </div>
          <span className="text-lg font-bold text-white">Antwork</span>
          <div className="w-12 h-12 rounded-full bg-palette-orange flex items-center justify-center">
            <span className="font-jetbrains text-sm font-extrabold text-[#0A0A0A]">vs</span>
          </div>
          <span className="text-lg font-bold text-white">{post.competitor || 'Competitor'}</span>
          <div className="w-16 h-16 rounded-2xl bg-white/[0.06] border border-white/[0.12] flex items-center justify-center">
            {post.competitorLogo ? (
              <Image
                src={post.competitorLogo}
                alt={post.competitor || 'Competitor'}
                width={36}
                height={36}
              />
            ) : (
              <span className="text-[28px] font-bold text-white/40">
                {post.competitor?.charAt(0) || '?'}
              </span>
            )}
          </div>
        </div>

        {/* Two Column Layout */}
        <div className="flex gap-12">
          {/* Sidebar */}
          <aside className="hidden lg:block w-[240px] shrink-0">
            <div className="sticky top-32 space-y-6">
              <BlogTableOfContents />
              <CtaSidebar />
            </div>
          </aside>

          {/* Article Content */}
          <div className="flex-1 min-w-0">
            {/* TL;DR */}
            {post.tldr && post.tldr.length > 0 && <BlogTldr items={post.tldr} />}

            <div className="prose prose-xl max-w-none">
              <MDXRemote source={post.content} components={mdxComponents} options={{ mdxOptions: { remarkPlugins: [remarkGfm], rehypePlugins: [rehypeSlug] } }} />
            </div>
          </div>
        </div>

        {/* Divider */}
        <div className="h-px bg-[#1a1a1a] mt-12" />

        {/* Related Comparisons */}
        <RelatedComparisons posts={otherComparisons} locale={locale} />

        {/* Footer CTA */}
        <BlogCta />
      </div>
    </article>
  );
}
