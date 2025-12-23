import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { getAllPosts, getPostBySlug } from '@/lib/blog';
import { generatePageMetadata } from '@/lib/seo';
import { Header } from '@/components/layout/header';
import { Footer } from '@/components/layout/footer';
import { mdxComponents } from '@/components/blog/mdx-components';
import { MDXRemote } from 'next-mdx-remote/rsc';
import Link from 'next/link';

export async function generateStaticParams() {
  // Generate paths for all locales
  const locales = ['en', 'es'];
  const params = [];
  
  for (const locale of locales) {
    const posts = await getAllPosts(locale);
    params.push(...posts.map(post => ({ 
      locale,
      slug: post.slug 
    })));
  }
  
  return params;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
  const { locale, slug } = await params;
  
  try {
    const post = getPostBySlug(slug, locale);
    
    // Use generatePageMetadata helper for canonical and hreflang support
    const baseMetadata = generatePageMetadata({
      locale,
      title: `${post.title} - Antwork Blog`,
      description: post.description,
      path: `/blog/${slug}`,
      image: post.image,
    });
    
    // Merge with article-specific Open Graph data
    return {
      ...baseMetadata,
      openGraph: {
        ...baseMetadata.openGraph,
        type: 'article',
        publishedTime: post.date,
        authors: [post.author],
      },
    };
  } catch {
    return {
      title: 'Post Not Found',
    };
  }
}

export default async function BlogPostPage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  
  let post;
  try {
    post = getPostBySlug(slug, locale);
  } catch {
    notFound();
  }
  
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

