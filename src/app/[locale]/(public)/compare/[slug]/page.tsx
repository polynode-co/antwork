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

  return (
    <article className="pt-24 pb-20 bg-palette-dark min-h-screen">
      <div className="container mx-auto px-4">
        {/* Cover Section */}
        <header className="mb-12 rounded-2xl overflow-hidden bg-palette-dark-lighter border border-palette-cream/10">
          <div className="flex flex-col lg:flex-row">
            {/* Left: Title + Meta */}
            <div className="flex-1 p-8 lg:p-12 flex flex-col justify-center">
              {post.tags.length > 0 && (
                <div className="flex flex-wrap gap-2 mb-4">
                  {post.tags.map(tag => (
                    <span
                      key={tag}
                      className="text-sm font-medium px-3 py-1 bg-palette-orange/10 text-palette-orange rounded-full"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              )}

              <h1 className="text-4xl lg:text-5xl font-black text-palette-cream mb-6">
                {post.title}
              </h1>

              <div className="flex items-center gap-4 text-palette-cream/60">
                <Image
                  src="/profile-croped.jpg"
                  alt="Iker G."
                  width={36}
                  height={36}
                  className="rounded-full object-cover object-top w-9 h-9"
                />
                <Link href="/#founder" className="font-semibold text-palette-cream hover:text-palette-gold transition-colors">Iker G.</Link>
                <span className="text-palette-cream/30">|</span>
                <time dateTime={post.date} className="text-palette-cream/60">
                  {new Date(post.date).toLocaleDateString(locale === 'es' ? 'es-ES' : 'en-US', {
                    year: 'numeric',
                    month: 'long',
                    day: 'numeric',
                  })}
                </time>
                <span className="text-palette-cream/30">|</span>
                <span className="text-palette-cream/60">{post.readingTime}</span>
              </div>
            </div>

            {/* Right: Logo vs Logo */}
            <div className="lg:w-[45%] min-h-[250px] lg:min-h-[350px] flex items-center justify-center bg-palette-cream/5 p-8">
              <div className="flex items-center gap-6 lg:gap-10">
                {/* Antwork Logo */}
                <div className="flex flex-col items-center gap-3">
                  <div className="w-20 h-20 lg:w-28 lg:h-28 rounded-2xl bg-palette-orange/10 border border-palette-orange/20 flex items-center justify-center p-4">
                    <Image
                      src="/logo.svg"
                      alt="Antwork"
                      width={80}
                      height={80}
                      className="filter brightness-0 invert"
                    />
                  </div>
                  <span className="text-sm lg:text-base font-semibold text-palette-cream">Antwork</span>
                </div>

                {/* VS Badge */}
                <span className="text-2xl lg:text-3xl font-black text-palette-orange">vs.</span>

                {/* Competitor Logo */}
                <div className="flex flex-col items-center gap-3">
                  <div className="w-20 h-20 lg:w-28 lg:h-28 rounded-2xl bg-palette-cream/10 border border-palette-cream/20 flex items-center justify-center p-4">
                    {post.competitorLogo ? (
                      <Image
                        src={post.competitorLogo}
                        alt={post.competitor || 'Competitor'}
                        width={80}
                        height={80}
                      />
                    ) : (
                      <span className="text-3xl font-bold text-palette-cream/60">
                        {post.competitor?.charAt(0) || '?'}
                      </span>
                    )}
                  </div>
                  <span className="text-sm lg:text-base font-semibold text-palette-cream">
                    {post.competitor || 'Competitor'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </header>

        <div className="flex gap-8">
          <aside className="hidden lg:block w-[280px] shrink-0">
            <div className="sticky top-32 space-y-6">
              <CtaSidebar />
              <BlogTableOfContents />
            </div>
          </aside>

          <div className="flex-1 min-w-0">
            {/* TL;DR */}
            {post.tldr && post.tldr.length > 0 && <BlogTldr items={post.tldr} />}

            <div className="prose prose-xl max-w-none">
              <MDXRemote source={post.content} components={mdxComponents} options={{ mdxOptions: { remarkPlugins: [remarkGfm], rehypePlugins: [rehypeSlug] } }} />
            </div>
          </div>
        </div>

        <RelatedComparisons posts={otherComparisons} locale={locale} />

        <BlogCta />
      </div>
    </article>
  );
}
