import { ArrowRight } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { ComparePost } from '@/lib/compare';
import { ARTICLE_CONTAINER } from '@/components/blog/article-chrome';
import { CompareCard, compareKind } from '@/components/compare/compare-card';
import { cn } from '@/lib/utils';

/** "Keep comparing" (Pencil `UhOvz`; mobile swipe row `k4tyW`). */
export function RelatedComparisons({
  posts,
  labels,
}: {
  posts: ComparePost[];
  labels: { title: string; all: string; headToHead: string; alternatives: string };
}) {
  if (posts.length === 0) return null;
  const shown = posts.slice(0, 4);

  return (
    <section className="pt-8 md:pt-6 pb-10 md:pb-[88px]">
      <div className={cn(ARTICLE_CONTAINER, 'flex flex-col gap-3.5 md:gap-6 pr-0 md:pr-10')}>
        <div className="flex items-end justify-between gap-4 pr-4 md:pr-0">
          <h2 className="font-ibm-plex font-bold text-[22px] md:text-[28px] text-ink">{labels.title}</h2>
          <Link
            href="/compare"
            className="hidden md:inline-flex items-center gap-1 font-sans text-[14px] font-semibold text-flame hover:text-ink transition-colors"
          >
            {labels.all}
            <ArrowRight className="w-3.5 h-3.5" aria-hidden />
          </Link>
        </div>

        <div className="hidden md:grid md:grid-cols-2 lg:grid-cols-4 gap-5">
          {shown.map((post) => (
            <CompareCard key={post.slug} post={post} kind={compareKind(post, labels)} />
          ))}
        </div>
        <div className="md:hidden flex gap-3 overflow-x-auto scrollbar-hide snap-x snap-mandatory pr-4">
          {shown.map((post) => (
            <CompareCard
              key={post.slug}
              post={post}
              kind={compareKind(post, labels)}
              compact
              className="w-[260px] shrink-0 snap-start"
            />
          ))}
        </div>
      </div>
    </section>
  );
}
