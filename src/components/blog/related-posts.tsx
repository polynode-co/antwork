'use client';

import Image from 'next/image';
import { Link } from '@/i18n/routing';
import { useTranslations } from 'next-intl';
import { BlogPost } from '@/lib/blog-shared';
import { raisedCardClass } from '@/components/ui/raised-button';

export function RelatedPosts({ posts }: { posts: BlogPost[] }) {
  const t = useTranslations('blogPost');
  if (posts.length === 0) return null;

  return (
    <section className="mt-20 md:mt-24 flex flex-col gap-8">
      <div className="flex items-end justify-between gap-4">
        <h2 className="font-sans font-bold text-[24px] md:text-[27px] tracking-[-0.02em] text-ink">
          {t('relatedPosts')}
        </h2>
        <Link
          href="/blog"
          className="font-sans text-[12px] font-semibold text-flame hover:text-ink transition-colors"
        >
          {t('viewAll')} →
        </Link>
      </div>
      <div className="flex gap-6 overflow-x-auto pb-6 scrollbar-hide">
        {posts.map((post) => {
          const primaryTag = post.tags[0];
          const dateLabel = post.dateLabel;
          const postHref = `/blog/${post.slug}`;
          return (
            <div
              key={post.slug}
              className={raisedCardClass(
                'group flex flex-col w-[300px] flex-shrink-0 overflow-hidden'
              )}
            >
              <Link href={postHref} className="relative block h-[160px] w-full overflow-hidden bg-shell border-b-[1.5px] border-ink">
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
                <span className="font-sans text-[10px] font-bold tracking-[0.22em] text-flame uppercase">
                  {primaryTag && <span>{primaryTag}</span>}
                  {primaryTag ? `  ·  ${post.readingTime}` : post.readingTime}
                </span>
                <Link href={postHref} className="block">
                  <h3 className="font-sans text-[16px] font-bold text-ink leading-[1.3] tracking-[-0.01em] line-clamp-3 group-hover:text-flame transition-colors">
                    {post.title}
                  </h3>
                </Link>
                <span className="font-sans text-[11.5px] text-ink-muted mt-auto">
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
