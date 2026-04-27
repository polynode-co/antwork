'use client';

import Image from 'next/image';
import { Link } from '@/i18n/routing';
import { ComparePost } from '@/lib/compare';

export function RelatedComparisons({ posts, locale = 'en' }: { posts: ComparePost[]; locale?: string }) {
  if (posts.length === 0) return null;

  const title = locale === 'es' ? 'Otras comparativas' : 'Other comparisons';
  const viewAll = locale === 'es' ? 'Ver todas' : 'View all';

  return (
    <section className="mt-20 md:mt-24 flex flex-col gap-8">
      <div className="flex items-end justify-between gap-4">
        <h2 className="font-playfair font-semibold text-[28px] md:text-[32px] tracking-[-0.02em] text-[#1A1A1A]">
          {title}
        </h2>
        <Link
          href="/compare"
          className="font-sans text-[12px] font-semibold text-[#FF6D1F] hover:text-[#FF6D1F]/80"
        >
          {viewAll} →
        </Link>
      </div>

      <div className="flex gap-6 overflow-x-auto pb-4 scrollbar-hide">
        {posts.map((post) => {
          const primaryTag = post.tags[0];
          const dateLabel = new Date(post.date).toLocaleDateString(
            locale === 'es' ? 'es-ES' : 'en-US',
            { month: 'short', day: 'numeric' }
          );
          const competitorName = post.competitor || 'Competitor';

          return (
            <Link
              key={post.slug}
              href={`/compare/${post.slug}`}
              className="group flex flex-col w-[300px] flex-shrink-0 bg-[#FDFCF9] border border-[#E5E2DC] hover:border-[#FF6D1F] transition-colors overflow-hidden"
            >
              {/* Mini VS header — cream pillarbox */}
              <div className="flex items-center justify-center gap-4 h-[120px] bg-[#FAF7F1] border-b border-[#E5E2DC]">
                <div className="w-10 h-10 bg-[#FF6D1F] flex items-center justify-center">
                  <span className="font-playfair italic font-bold text-[16px] text-[#FDFCF9]">A</span>
                </div>
                <span className="font-playfair italic font-semibold text-[15px] text-[#777777]">vs</span>
                <div className="w-10 h-10 bg-[#FDFCF9] border border-[#E5E2DC] flex items-center justify-center">
                  {post.competitorLogo ? (
                    <Image
                      src={post.competitorLogo}
                      alt={competitorName}
                      width={22}
                      height={22}
                      className="object-contain"
                    />
                  ) : (
                    <span className="font-playfair font-semibold text-[15px] text-[#777777]">
                      {competitorName.charAt(0)}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-col flex-1 px-5 py-5 gap-2.5">
                <span className="font-sans text-[10px] font-bold tracking-[0.22em] text-[#FF6D1F] uppercase">
                  {primaryTag ? `${primaryTag}  ·  ${post.readingTime}` : post.readingTime}
                </span>
                <h3 className="font-playfair text-[17px] font-semibold text-[#1A1A1A] leading-[1.2] tracking-[-0.012em] line-clamp-3 group-hover:text-[#FF6D1F] transition-colors">
                  {post.title}
                </h3>
                <span className="font-sans text-[11.5px] text-[#777777] mt-auto">
                  {dateLabel}
                </span>
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
