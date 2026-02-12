import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { getAllPosts, getPostBySlug, getRelatedPosts, postExistsInLocale } from '@/lib/blog';
import { siteConfig } from '@/lib/seo';
import { mdxComponents } from '@/components/blog/mdx-components';
import { MDXRemote } from 'next-mdx-remote/rsc';
import { Link } from '@/i18n/routing';
import { RelatedPosts } from '@/components/blog/related-posts';

// Prevent Next.js from attempting to render params not in generateStaticParams
export const dynamicParams = false;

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
    // Return noindex metadata if post doesn't exist
    // Actual 404 will be handled by the page component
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
  if (!postExistsInLocale(slug, locale)) {
    notFound(); // This will return proper 404
  }

  const post = getPostBySlug(slug, locale);
  const relatedPosts = await getRelatedPosts(slug, locale);

  return (
    <article className="pt-32 pb-20 bg-palette-dark min-h-screen">
      <div className="container mx-auto px-4 max-w-4xl">
        {/* Back link */}
        <Link
          href="/blog"
          className="inline-flex items-center text-palette-orange hover:underline mb-8"
        >
          ← Back to Blog
        </Link>

        {/* Post Header */}
        <header className="mb-12">
          {/* Tags */}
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

          {/* Title */}
          <h1 className="text-5xl font-black text-palette-cream mb-6">
            {post.title}
          </h1>

          {/* Meta */}
          <div className="flex items-center gap-4 text-palette-cream/60">
            <span>{post.author}</span>
            <span>•</span>
            <time dateTime={post.date}>
              {new Date(post.date).toLocaleDateString('en-US', {
                year: 'numeric',
                month: 'long',
                day: 'numeric',
              })}
            </time>
            <span>•</span>
            <span>{post.readingTime}</span>
          </div>
        </header>

        {/* Post Content */}
        <div className="prose prose-lg max-w-none">
          <MDXRemote source={post.content} components={mdxComponents} />
        </div>

        {/* Related Posts */}
        <RelatedPosts posts={relatedPosts} />

        {/* Footer CTA */}
        <div className="mt-16 pt-8 border-t border-palette-cream/10">
          <div className="relative overflow-hidden bg-gradient-to-br from-palette-dark-lighter via-palette-dark-lighter to-palette-orange/5 border border-palette-orange/20 rounded-2xl p-10 text-center">
            {/* Decorative glow */}
            <div className="absolute -top-16 -right-16 h-40 w-40 rounded-full bg-palette-orange/10 blur-3xl" />
            <div className="absolute -bottom-12 -left-12 h-32 w-32 rounded-full bg-palette-orange/5 blur-2xl" />

            {/* Decorative ants */}
            <svg className="absolute top-4 left-6 w-6 h-6 text-palette-orange/20 -rotate-45" viewBox="0 0 24 24" fill="currentColor">
              <circle cx="12" cy="3" r="2.5" />
              <ellipse cx="12" cy="9.5" rx="3.5" ry="3" />
              <ellipse cx="12" cy="18" rx="4" ry="4" />
              <line x1="8.5" y1="8" x2="5" y2="4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
              <line x1="15.5" y1="8" x2="19" y2="4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
              <line x1="8" y1="12" x2="4" y2="13" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
              <line x1="16" y1="12" x2="20" y2="13" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
              <line x1="8" y1="18" x2="4" y2="21" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
              <line x1="16" y1="18" x2="20" y2="21" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
            </svg>
            <svg className="absolute top-10 left-16 w-4 h-4 text-palette-orange/15 -rotate-12" viewBox="0 0 24 24" fill="currentColor">
              <circle cx="12" cy="3" r="2.5" />
              <ellipse cx="12" cy="9.5" rx="3.5" ry="3" />
              <ellipse cx="12" cy="18" rx="4" ry="4" />
              <line x1="8.5" y1="8" x2="5" y2="4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
              <line x1="15.5" y1="8" x2="19" y2="4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
              <line x1="8" y1="12" x2="4" y2="13" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
              <line x1="16" y1="12" x2="20" y2="13" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
              <line x1="8" y1="18" x2="4" y2="21" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
              <line x1="16" y1="18" x2="20" y2="21" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
            </svg>
            <svg className="absolute bottom-6 right-8 w-7 h-7 text-palette-orange/20 rotate-[135deg]" viewBox="0 0 24 24" fill="currentColor">
              <circle cx="12" cy="3" r="2.5" />
              <ellipse cx="12" cy="9.5" rx="3.5" ry="3" />
              <ellipse cx="12" cy="18" rx="4" ry="4" />
              <line x1="8.5" y1="8" x2="5" y2="4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
              <line x1="15.5" y1="8" x2="19" y2="4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
              <line x1="8" y1="12" x2="4" y2="13" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
              <line x1="16" y1="12" x2="20" y2="13" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
              <line x1="8" y1="18" x2="4" y2="21" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
              <line x1="16" y1="18" x2="20" y2="21" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
            </svg>
            <svg className="absolute bottom-12 right-20 w-4 h-4 text-palette-orange/10 rotate-[160deg]" viewBox="0 0 24 24" fill="currentColor">
              <circle cx="12" cy="3" r="2.5" />
              <ellipse cx="12" cy="9.5" rx="3.5" ry="3" />
              <ellipse cx="12" cy="18" rx="4" ry="4" />
              <line x1="8.5" y1="8" x2="5" y2="4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
              <line x1="15.5" y1="8" x2="19" y2="4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
              <line x1="8" y1="12" x2="4" y2="13" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
              <line x1="16" y1="12" x2="20" y2="13" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
              <line x1="8" y1="18" x2="4" y2="21" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
              <line x1="16" y1="18" x2="20" y2="21" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
            </svg>

            <h3 className="relative text-2xl font-bold text-palette-cream mb-4">
              Try Antwork Today
            </h3>
            <p className="relative text-palette-cream/70 mb-6">
              Automate your social media content with AI-powered brand learning
            </p>
            <Link
              href="/login"
              className="relative inline-block bg-palette-orange text-white px-8 py-3 rounded-lg font-semibold hover:brightness-110 transition-all"
            >
              Get Started Free
            </Link>
          </div>
        </div>
      </div>
    </article>
  );
}
