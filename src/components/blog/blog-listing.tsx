'use client';

import { useTranslations } from 'next-intl';
import { BlogCard } from '@/components/blog/blog-card';
import { BlogPost } from '@/lib/blog';

export function BlogListing({ posts }: { posts: BlogPost[] }) {
  const t = useTranslations('blogListing');
  const [featuredPost, ...restPosts] = posts;

  return (
    <main className="bg-[#0A0A0A] min-h-screen">
      <div className="pt-32 pb-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 lg:px-16">
          {/* Hero */}
          <div className="text-center mb-16 space-y-4">
            <span className="font-jetbrains text-xs font-semibold text-palette-orange tracking-[3px]">
              {t('label')}
            </span>
            <h1 className="text-4xl md:text-5xl font-bold text-white leading-tight whitespace-pre-line">
              {t('title')}
            </h1>
            <p className="text-base text-[#777777] max-w-xl mx-auto">
              {t('subtitle')}
            </p>
          </div>

          {posts.length === 0 ? (
            <div className="text-center py-20">
              <p className="text-[#555555] font-jetbrains">{t('noPosts')}</p>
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
                      {t('latestPosts')}
                    </span>
                    <span className="font-jetbrains text-xs text-[#555555]">
                      {t('postCount', { count: posts.length })}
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
