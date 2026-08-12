'use client';

import Image from 'next/image';
import { Link } from '@/i18n/routing';
import { useTranslations } from 'next-intl';
import { BlogPost, slugifyTag } from '@/lib/blog-shared';

export function RelatedPosts({ posts }: { posts: BlogPost[] }) {
  const t = useTranslations('blogPost');
  if (posts.length === 0) return null;

  return (
    <section className="mt-20 md:mt-24 flex flex-col gap-8">
      <div className="flex items-end justify-between gap-4">
        <h2 className="font-sans font-bold text-[24px] md:text-[27px] tracking-[-0.02em] text-[#1A1A1A]">
          {t('relatedPosts')}
        </h2>
        <Link
          href="/blog"
          className="font-sans text-[12px] font-semibold text-[#FF6D1F] hover:text-[#FF6D1F]/80"
        >
          {t('viewAll')} →
        </Link>
      </div>
      <div className="flex gap-6 overflow-x-auto pb-4 scrollbar-hide">
        {posts.map((post) => {
          const primaryTag = post.tags[0];
          const dateLabel = post.dateLabel;
          const postHref = `/blog/${post.slug}`;
          return (
            <div
              key={post.slug}
              className="group flex flex-col w-[300px] flex-shrink-0 bg-[#FDFCF9] border border-[#E5E2DC] hover:border-[#FF6D1F] transition-colors overflow-hidden"
            >
              <Link href={postHref} className="relative block h-[160px] w-full overflow-hidden bg-[#FAF7F1]">
                {post.image ? (
                  <Image
                    src={post.image}
                    alt={post.title}
                    fill
                    className="object-cover group-hover:scale-[1.03] transition-transform duration-500"
                  />
                ) : (
                  <div
                    className="absolute inset-0"
                    style={{ background: 'linear-gradient(135deg, #F5D38B 0%, #FF6D1F 100%)' }}
                  />
                )}
              </Link>
              <div className="flex flex-col flex-1 px-5 py-5 gap-2.5">
                <span className="font-sans text-[10px] font-bold tracking-[0.22em] text-[#FF6D1F] uppercase">
                  {primaryTag && (
                    <Link
                      href={`/blog/tags/${slugifyTag(primaryTag)}` as never}
                      className="hover:underline underline-offset-2"
                    >
                      {primaryTag}
                    </Link>
                  )}
                  {primaryTag ? `  ·  ${post.readingTime}` : post.readingTime}
                </span>
                <Link href={postHref} className="block">
                  <h3 className="font-sans text-[16px] font-bold text-[#1A1A1A] leading-[1.3] tracking-[-0.01em] line-clamp-3 group-hover:text-[#FF6D1F] transition-colors">
                    {post.title}
                  </h3>
                </Link>
                <span className="font-sans text-[11.5px] text-[#777777] mt-auto">
                  {dateLabel}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
