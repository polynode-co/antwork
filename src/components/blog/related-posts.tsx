import Image from 'next/image';
import { ArrowRight } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { useTranslations } from 'next-intl';
import { BlogPost } from '@/lib/blog-shared';
import { CoverPlaceholder } from '@/components/blog/cover-placeholder';
import { ARTICLE_CONTAINER } from '@/components/blog/article-chrome';
import { cn } from '@/lib/utils';

/**
 * "Keep reading" (Pencil `b8vpc`; mobile `HVLv1`): three related posts with
 * their real covers. Cards on desktop, thumbnail rows on phones.
 */
export function RelatedPosts({ posts }: { posts: BlogPost[] }) {
  const t = useTranslations('blogPost');
  if (posts.length === 0) return null;
  const shown = posts.slice(0, 3);

  return (
    <section className="border-t border-rule md:bg-band">
      <div className={cn(ARTICLE_CONTAINER, 'flex flex-col gap-4 md:gap-6 pt-2 pb-10 md:pt-14 md:pb-[88px]')}>
        <div className="flex items-end justify-between gap-4">
          <h2 className="font-ibm-plex font-bold text-[22px] md:text-[28px] text-ink">{t('relatedPosts')}</h2>
          <Link
            href="/blog"
            className="hidden md:inline-flex items-center gap-1 font-sans text-[14px] font-semibold text-flame hover:text-ink transition-colors"
          >
            {t('allPosts')}
            <ArrowRight className="w-3.5 h-3.5" aria-hidden />
          </Link>
        </div>

        <ul className="flex flex-col md:grid md:grid-cols-3 md:gap-6">
          {shown.map((post) => {
            const href = `/blog/${post.slug}`;
            return (
              <li key={post.slug} className="border-b border-rule md:border-0">
                <Link
                  href={href}
                  className="group flex md:flex-col gap-3 md:gap-0 py-3.5 md:py-0 h-full md:bg-white md:border md:border-rule-strong md:rounded-[4px] md:overflow-hidden md:hover:border-ink transition-colors"
                >
                  <span className="relative block shrink-0 w-24 h-[60px] md:w-full md:h-[200px] overflow-hidden rounded-[3px] md:rounded-none border border-rule md:border-0 md:border-b bg-band">
                    {post.image ? (
                      <Image
                        src={post.image}
                        alt=""
                        fill
                        sizes="(min-width: 768px) 384px, 96px"
                        className="object-cover md:group-hover:scale-[1.03] transition-transform duration-500"
                      />
                    ) : (
                      <CoverPlaceholder />
                    )}
                  </span>
                  <span className="flex flex-col gap-1 md:gap-2.5 md:px-5 md:pt-[18px] md:pb-5 min-w-0">
                    {post.tags[0] && (
                      <span className="font-mono text-[10.5px] md:text-[11px] font-semibold tracking-[1.2px] uppercase text-flame">
                        {post.tags[0]}
                      </span>
                    )}
                    <span className="font-ibm-plex font-semibold text-[15px] md:text-[18px] leading-[1.3] text-ink group-hover:text-flame transition-colors line-clamp-3">
                      {post.title}
                    </span>
                    <span className="hidden md:block font-sans text-[13px] text-ink-muted">{post.dateLabel}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
