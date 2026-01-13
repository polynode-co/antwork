import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { getAllPosts, getPostBySlug, postExistsInLocale, getAvailableLocalesForPost } from '@/lib/blog';
import { siteConfig } from '@/lib/seo';
import { Header } from '@/components/layout/header';
import { Footer } from '@/components/layout/footer';
import { mdxComponents } from '@/components/blog/mdx-components';
import { MDXRemote } from 'next-mdx-remote/rsc';
import Link from 'next/link';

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
  
  // Get available locales for this specific post
  const availableLocales = getAvailableLocalesForPost(slug);
  
  // Double-check: only include locales where the post actually exists
  // This prevents hreflang pointing to non-existent translations
  const verifiedLocales = availableLocales.filter(locale => 
    postExistsInLocale(slug, locale)
  );
  
  // Only generate hreflang if we have at least one verified locale
  // (which should always be the current locale, but be safe)
  const alternates: Record<string, string> = {};
  if (verifiedLocales.length > 0) {
    for (const availableLocale of verifiedLocales) {
      const localePath = availableLocale === 'en' ? '' : `/${availableLocale}`;
      alternates[availableLocale] = `${siteConfig.url}${localePath}/blog/${slug}`;
    }
    
    // Set x-default to English if available, otherwise first available locale
    alternates['x-default'] = verifiedLocales.includes('en')
      ? `${siteConfig.url}/blog/${slug}`
      : `${siteConfig.url}/${verifiedLocales[0]}/blog/${slug}`;
  }
  
  // Build canonical URL
  const localePath = locale === 'en' ? '' : `/${locale}`;
  const canonicalUrl = `${siteConfig.url}${localePath}/blog/${slug}`;
  
  // Determine Open Graph locale
  const ogLocale = locale === 'es' ? 'es_ES' : 'en_US';
  const ogLocaleAlternates = verifiedLocales
    .filter(l => l !== locale)
    .map(l => l === 'es' ? 'es_ES' : 'en_US');
  
  return {
    title: `${post.title} - Antwork Blog`,
    description: post.description,
    keywords: post.tags.join(', '),
    authors: [{ name: post.author }],
    metadataBase: new URL(siteConfig.url),
    alternates: {
      canonical: canonicalUrl,
      // Only include languages if we have verified locales (prevents broken hreflang)
      ...(Object.keys(alternates).length > 0 && { languages: alternates }),
    },
    openGraph: {
      type: 'article',
      locale: ogLocale,
      alternateLocale: ogLocaleAlternates,
      url: canonicalUrl,
      title: `${post.title} - Antwork Blog`,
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
      title: `${post.title} - Antwork Blog`,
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
  
  return (
    <main className="bg-[#222222] min-h-screen">
      <Header />
      
      <article className="pt-32 pb-20">
        <div className="container mx-auto px-4 max-w-4xl">
          {/* Back link */}
          <Link 
            href={`/${locale}/blog`}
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
          
          {/* Footer CTA */}
          <div className="mt-16 pt-8 border-t border-palette-cream/10">
            <div className="bg-palette-cream text-palette-dark rounded-2xl p-8 text-center">
              <h3 className="text-2xl font-bold mb-4">
                Try Antwork Today
              </h3>
              <p className="text-palette-dark/80 mb-6">
                Automate your social media content with AI-powered brand learning
              </p>
              <Link
                href={`/${locale}/login`}
                className="inline-block bg-palette-orange text-white px-8 py-3 rounded-lg font-semibold hover:bg-palette-orange/90 transition-colors"
              >
                Get Started Free
              </Link>
            </div>
          </div>
        </div>
      </article>
      
      <Footer />
    </main>
  );
}

