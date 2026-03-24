import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { getAllPosts } from '@/lib/blog';
import { generatePageMetadata } from '@/lib/seo';
import { BlogCard } from '@/components/blog/blog-card';

// Use ISR for caching with dynamic rendering for locale headers
export const revalidate = 3600; // Cache for 1 hour with on-demand revalidation

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;

  const titles = {
    en: 'Social Media Marketing Blog | Antwork',
    es: 'Blog de Marketing en Redes Sociales | Antwork',
  };

  return generatePageMetadata({
    locale,
    title: titles[locale as keyof typeof titles] || titles.en,
    description: 'Insights on AI agents, API architecture, and scaling content across social media platforms.',
    path: '/blog',
  });
}

export default async function BlogPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const posts = await getAllPosts(locale);
  const [featuredPost, ...restPosts] = posts;

  return (
    <main className="bg-[#0A0A0A] min-h-screen">
      <div className="pt-32 pb-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 lg:px-16">
          {/* Hero */}
          <div className="text-center mb-16 space-y-4">
            <span className="font-jetbrains text-xs font-semibold text-palette-orange tracking-[3px]">
              {'// BLOG'}
            </span>
            <h1 className="text-4xl md:text-5xl font-bold text-white leading-tight">
              Engineering the future<br />of social media
            </h1>
            <p className="text-base text-[#777777] max-w-xl mx-auto">
              Insights on AI agents, API architecture, and scaling content across platforms.
            </p>
          </div>

          {posts.length === 0 ? (
            <div className="text-center py-20">
              <p className="text-[#555555] font-jetbrains">No posts yet. Check back soon!</p>
            </div>
          ) : (
            <>
              {/* Featured Post */}
              {featuredPost && (
                <div className="mb-16">
                  <BlogCard post={featuredPost} featured />
                </div>
              )}

              {/* Grid Section */}
              {restPosts.length > 0 && (
                <div className="space-y-8">
                  <div className="flex items-center justify-between">
                    <span className="font-jetbrains text-xs font-semibold text-palette-orange tracking-[3px]">
                      {'// LATEST POSTS'}
                    </span>
                    <span className="font-jetbrains text-xs text-[#555555]">
                      {posts.length} posts
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {restPosts.map(post => (
                      <BlogCard key={post.slug} post={post} />
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </main>
  );
}
