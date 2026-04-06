import { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { getAllPosts, getPostBySlug, getRelatedPosts, postExistsInLocale } from '@/lib/blog';
import { siteConfig } from '@/lib/seo';
import { mdxComponents } from '@/components/blog/mdx-components';
import { MDXRemote } from 'next-mdx-remote/rsc';
import rehypeSlug from 'rehype-slug';
import remarkGfm from 'remark-gfm';
import Image from 'next/image';
import { RelatedPosts } from '@/components/blog/related-posts';
import { BlogCta } from '@/components/blog/blog-cta';
import { BlogBackLink } from '@/components/blog/blog-back-link';
import { CtaSidebar } from '@/components/blog/blog-post-sidebar';
import { BlogTableOfContents } from '@/components/blog/blog-table-of-contents';
import { BlogTldr } from '@/components/blog/blog-tldr';
import { Link } from '@/i18n/routing';

// Allow dynamic params so that non-existent locale+slug combos get a proper 404
// instead of a hard crash (blog posts don't have 1:1 locale translations)
export const dynamicParams = true;

export async function generateStaticParams() {
  // Only generate paths for posts that actually exist in each locale
  const locales = ['en', 'es'];
  const params = [];

  for (const locale of locales) {
    const posts = await getAllPosts(locale);
    // Only add params for posts that exist in this specific locale
    for (const post of posts) {
      // Double-check the post file actually exists for this locale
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

  // Check if post exists in the requested locale
  if (!postExistsInLocale(slug, locale)) {
    // If it exists in the other locale, metadata will be generated after redirect
    const otherLocale = locale === 'en' ? 'es' : 'en';
    if (postExistsInLocale(slug, otherLocale)) {
      return {};
    }
    return {
      title: 'Post Not Found',
      robots: {
        index: false,
        follow: false,
      },
    };
  }

  const post = getPostBySlug(slug, locale);

  // Blog posts are unique per language (not translations of each other)
  // So we DO NOT generate hreflang links to avoid linking to non-existent translations
  const localePath = locale === 'en' ? '' : `/${locale}`;
  const canonicalUrl = `${siteConfig.url}${localePath}/blog/${slug}`;

  // Determine Open Graph locale
  const ogLocale = locale === 'es' ? 'es_ES' : 'en_US';

  // Use seoTitle if available (shorter for search results), otherwise use full title
  const metaTitle = post.seoTitle || post.title;
  const fullMetaTitle = `${metaTitle} - Antwork Blog`;

  return {
    title: fullMetaTitle,
    description: post.description,
    keywords: post.tags.join(', '),
    authors: [{ name: post.author }],
    metadataBase: new URL(siteConfig.url),
    alternates: {
      canonical: canonicalUrl,
      // Do NOT set languages - blog posts don't have translations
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
      images: post.image ? [
        {
          url: post.image,
          width: 1200,
          height: 630,
          alt: post.title,
        },
      ] : [],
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

export default async function BlogPostPage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale, slug } = await params;
  setRequestLocale(locale);

  // Check if post exists BEFORE trying to load it
  // If it doesn't exist in this locale but exists in the other, redirect there
  // (handles Accept-Language redirects from LinkedIn in-app browser etc.)
  if (!postExistsInLocale(slug, locale)) {
    const otherLocale = locale === 'en' ? 'es' : 'en';
    if (postExistsInLocale(slug, otherLocale)) {
      const prefix = otherLocale === 'en' ? '' : `/${otherLocale}`;
      redirect(`${prefix}/blog/${slug}`);
    }
    notFound();
  }

  const post = getPostBySlug(slug, locale);
  const relatedPosts = await getRelatedPosts(slug, locale, 8);

  return (
    <article className="pt-24 pb-20 bg-[#0A0A0A] min-h-screen">
      <div className="max-w-7xl mx-auto px-4 sm:px-8 lg:px-16">
        {/* Back link */}
        <BlogBackLink />

        {/* Cover Section */}
        <header className="mb-12 pt-8">
          {/* Tags */}
          {post.tags.length > 0 && (
            <div className="flex flex-wrap gap-2 mb-5">
              {post.tags.map((tag, i) => (
                <span
                  key={tag}
                  className={`font-jetbrains text-[11px] font-semibold px-2.5 py-1 rounded ${
                    i === 0
                      ? 'bg-palette-orange/15 text-palette-orange'
                      : 'bg-[#1a1a1a] text-[#999999]'
                  }`}
                >
                  {tag}
                </span>
              ))}
            </div>
          )}

          {/* Title */}
          <h1 className="text-3xl sm:text-4xl lg:text-[40px] font-bold text-white !leading-snug mb-6">
            {post.title}
          </h1>

          {/* Meta */}
          <div className="flex items-center gap-4 flex-wrap">
            <div className="flex items-center gap-2">
              <Image
                src="/profile-croped.jpg"
                alt="Iker G."
                width={32}
                height={32}
                className="rounded-full object-cover object-top w-8 h-8"
              />
              <Link href="https://www.linkedin.com/in/ikgonzal/" target="_blank" rel="noopener noreferrer" className="text-[13px] font-medium text-white hover:text-palette-orange transition-colors">Iker G.</Link>
            </div>
            <span className="text-[#333333]">·</span>
            <time dateTime={post.date} className="font-jetbrains text-xs text-[#555555]">
              {new Date(post.date).toLocaleDateString(locale === 'es' ? 'es-ES' : 'en-US', {
                year: 'numeric',
                month: 'short',
                day: 'numeric',
              })}
            </time>
            <span className="text-[#333333]">·</span>
            <span className="font-jetbrains text-xs text-[#555555]">{post.readingTime}</span>
          </div>
        </header>

        {/* Two-column layout */}
        <div className="flex gap-12">
          {/* Left sidebar - hidden on mobile */}
          <aside className="hidden lg:block w-[240px] shrink-0">
            <div className="sticky top-24 space-y-6">
              <BlogTableOfContents />
              <CtaSidebar />
            </div>
          </aside>

          {/* Right content */}
          <div className="flex-1 min-w-0">
            {/* TL;DR */}
            {post.tldr && post.tldr.length > 0 && <BlogTldr items={post.tldr} />}

            {/* Post Content */}
            <div className="prose prose-xl max-w-none">
              <MDXRemote source={post.content} components={mdxComponents} options={{ mdxOptions: { remarkPlugins: [remarkGfm], rehypePlugins: [rehypeSlug] } }} />
            </div>
          </div>
        </div>

        {/* Related Posts */}
        <RelatedPosts posts={relatedPosts} locale={locale} />

        {/* Footer CTA */}
        <BlogCta />
      </div>
    </article>
  );
}
