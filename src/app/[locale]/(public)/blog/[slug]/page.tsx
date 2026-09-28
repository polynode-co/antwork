import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { getAllPosts, getPostBySlug, getRelatedPosts, postExistsInLocale } from '@/lib/blog';
import { isNoindexPost } from '@/lib/blog-retired';
import { siteConfig, blogPostingStructuredData, breadcrumbStructuredData, ogImageUrl } from '@/lib/seo';
import { StructuredData } from '@/components/seo/structured-data';
import { mdxComponents } from '@/components/blog/mdx-components';
import { MDXRemote } from 'next-mdx-remote/rsc';
import rehypeSlug from 'rehype-slug';
import remarkGfm from 'remark-gfm';
import { remarkResponsiveIframes } from '@/lib/remark-responsive-iframes';
import Image from 'next/image';
import { RelatedPosts } from '@/components/blog/related-posts';
import { BlogCta } from '@/components/blog/blog-cta';
import { BlogBackLink } from '@/components/blog/blog-back-link';
import { CtaSidebar } from '@/components/blog/blog-post-sidebar';
import { BlogTableOfContents } from '@/components/blog/blog-table-of-contents';
import { BlogTldr } from '@/components/blog/blog-tldr';
import { LandingHeader } from '@/components/landing/ai-native/landing-header';
import { LandingFooter } from '@/components/landing/ai-native/landing-footer';
import { Link } from '@/i18n/routing';

// Allow dynamic params so that non-existent locale+slug combos get a proper 404
// instead of a hard crash (blog posts don't have 1:1 locale translations)
export const dynamicParams = true;

export async function generateStaticParams() {
  const locales = ['en', 'es'];
  const params = [];

  for (const locale of locales) {
    const posts = await getAllPosts(locale);
    for (const post of posts) {
      if (postExistsInLocale(post.slug, locale)) {
        params.push({
          locale,
          slug: post.slug
        });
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

  // Blog posts have no translation pairs — each slug lives in exactly one
  // locale. A miss at the requested locale is a legitimate 404, not a
  // candidate for falling back to /the/other/locale (the slug there would
  // be either nonexistent or, by coincidence, unrelated content).
  if (!postExistsInLocale(slug, locale)) {
    return {
      title: 'Post Not Found',
      robots: {
        index: false,
        follow: false,
      },
    };
  }

  const post = getPostBySlug(slug, locale);
  // Retired from search (content/blog/retired.json): still readable, not indexed.
  const noIndex = isNoindexPost(slug, locale);

  const localePath = locale === 'en' ? '' : `/${locale}`;
  const canonicalUrl = `${siteConfig.url}${localePath}/blog/${slug}`;

  const ogLocale = locale === 'es' ? 'es_ES' : 'en_US';

  // " | Antwork" not " - Antwork Blog": the old 15-char suffix pushed 34 posts
  // past the ~60-char SERP cutoff on its own, and it matches the brand suffix
  // every other page on the site already uses.
  const metaTitle = post.seoTitle || post.title;
  const fullMetaTitle = `${metaTitle} | Antwork`;

  const ogImage = ogImageUrl({ title: post.title, type: 'blog', locale, image: post.image });

  return {
    title: fullMetaTitle,
    description: post.description,
    keywords: post.tags.join(', '),
    authors: [{ name: post.author }],
    metadataBase: new URL(siteConfig.url),
    ...(noIndex ? { robots: { index: false, follow: true } } : {}),
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      type: 'article',
      locale: ogLocale,
      url: canonicalUrl,
      title: fullMetaTitle,
      description: post.description,
      siteName: siteConfig.name,
      publishedTime: post.date,
      ...(post.updated ? { modifiedTime: post.updated } : {}),
      authors: [post.author],
      images: [
        {
          url: ogImage,
          width: 1200,
          height: 630,
          alt: post.title,
        },
      ],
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

export default async function BlogPostPage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale, slug } = await params;
  setRequestLocale(locale);

  // See generateMetadata above — no cross-locale fallback.
  if (!postExistsInLocale(slug, locale)) {
    notFound();
  }

  const post = getPostBySlug(slug, locale);
  const relatedPosts = await getRelatedPosts(slug, locale, 8);
  const dateLabel = new Date(post.date).toLocaleDateString(
    locale === 'es' ? 'es-ES' : 'en-US',
    { year: 'numeric', month: 'long', day: 'numeric' }
  );
  const updatedLabel = post.updated
    ? new Date(post.updated).toLocaleDateString(locale === 'es' ? 'es-ES' : 'en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
    : null;
  const primaryTag = post.tags[0];

  const localePath = locale === 'en' ? '' : `/${locale}`;
  const canonicalUrl = `${siteConfig.url}${localePath}/blog/${slug}`;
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
      { name: 'Blog', url: `${siteConfig.url}${localePath}/blog` },
      { name: post.title, url: canonicalUrl },
    ]),
  ];

  return (
    <div className="bg-paper text-ink min-h-screen">
      <StructuredData data={structuredData} />
      <LandingHeader />

      <article className="pb-20">
        <div className="mx-auto w-full max-w-[calc(1280px+5rem)] px-[18px] md:px-10">
          {/* Back link */}
          <div className="pt-10">
            <BlogBackLink />
          </div>

          {/* Editorial header — matches the journal voice */}
          <header className="flex flex-col gap-5 pt-10 md:pt-14 pb-12 md:pb-16 max-w-[860px]">
            {primaryTag && (
              <div className="flex items-center gap-2.5">
                <span className="w-6 h-px bg-flame" aria-hidden />
                <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-flame uppercase">
                  {primaryTag}
                  {'  ·  '}{post.readingTime}
                </span>
              </div>
            )}

            <h1 className="font-sans font-bold text-ink text-[34px] sm:text-[40px] md:text-[44px] leading-[1.1] tracking-[-0.03em]">
              {post.title}
            </h1>

            {post.description && (
              <p className="font-sans text-ink-soft text-[18px] md:text-[19px] leading-[1.5]">
                {post.description}
              </p>
            )}

            <div className="flex items-center gap-3 pt-3 font-sans text-[14px]">
              <Image
                src="/profile-croped.jpg"
                alt="Iker G."
                width={32}
                height={32}
                className="object-cover object-top w-8 h-8 border-[1.5px] border-ink"
              />
              <Link
                href="https://www.linkedin.com/in/ikgonzal/"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-ink hover:text-flame transition-colors"
              >
                Iker G.
              </Link>
              <span className="w-3 h-px bg-rule" aria-hidden />
              <time dateTime={post.date} className="text-ink-muted">{dateLabel}</time>
              {/* Visible, not only in JSON-LD: a reader (or an answer engine
                  quoting the page) should see how current the figures are. */}
              {updatedLabel && (
                <>
                  <span className="w-3 h-px bg-rule" aria-hidden />
                  <span className="text-ink-muted">
                    {locale === 'es' ? 'Actualizado' : 'Updated'}{' '}
                    <time dateTime={post.updated}>{updatedLabel}</time>
                  </span>
                </>
              )}
            </div>
          </header>

          {/* Two-column layout */}
          <div className="flex gap-12 lg:gap-16">
            <aside className="hidden lg:block w-[260px] shrink-0">
              <div className="sticky top-24 space-y-8">
                <BlogTableOfContents />
                <CtaSidebar />
              </div>
            </aside>

            <div className="flex-1 min-w-0 max-w-[760px]">
              {post.tldr && post.tldr.length > 0 && <BlogTldr items={post.tldr} />}

              {/* Post content — `prose` reset; mdxComponents owns the cream styling. */}
              <div className="max-w-none">
                <MDXRemote
                  source={post.content}
                  components={mdxComponents}
                  options={{ mdxOptions: { remarkPlugins: [remarkGfm, remarkResponsiveIframes], rehypePlugins: [rehypeSlug] } }}
                />
              </div>
            </div>
          </div>

          <RelatedPosts posts={relatedPosts} />

          <BlogCta />
        </div>
      </article>

      <LandingFooter />
    </div>
  );
}
