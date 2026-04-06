'use client';

import Image from 'next/image';
import { Link } from '@/i18n/routing';
import { ComparePost } from '@/lib/compare';

export function RelatedComparisons({ posts, locale = 'en' }: { posts: ComparePost[]; locale?: string }) {
  if (posts.length === 0) return null;

  const title = locale === 'es' ? '// OTRAS COMPARATIVAS' : '// OTHER COMPARISONS';
  const viewAll = locale === 'es' ? 'Ver todas →' : 'View all →';

  return (
    <section className="mt-10">
      <div className="flex items-center justify-between mb-5">
        <span className="font-jetbrains text-xs font-semibold text-palette-orange tracking-[3px]">
          {title}
        </span>
        <Link href="/compare" className="text-xs text-[#555555] hover:text-[#777777] transition-colors">
          {viewAll}
        </Link>
      </div>

      <div className="flex gap-5 overflow-x-auto pb-2 scrollbar-hide">
        {posts.map((post) => (
          <Link
            key={post.slug}
            href={`/compare/${post.slug}`}
            className="group flex flex-col bg-[#141414] border border-[#222222] rounded-xl overflow-hidden hover:border-[#333333] transition-all duration-300 w-[300px] shrink-0"
          >
            {/* Mini VS Header */}
            <div className="flex items-center justify-center gap-4 h-24 bg-gradient-to-br from-[#FF6D1F08] to-[#141414]">
              <div className="w-10 h-10 rounded-lg bg-palette-orange/10 flex items-center justify-center">
                <span className="font-jetbrains text-base font-bold text-palette-orange">&gt;</span>
              </div>
              <span className="font-jetbrains text-sm font-extrabold text-palette-orange">vs</span>
              <div className="w-10 h-10 rounded-lg bg-white/[0.06] flex items-center justify-center">
                {post.competitorLogo ? (
                  <Image
                    src={post.competitorLogo}
                    alt={post.competitor || 'Competitor'}
                    width={20}
                    height={20}
                    className="rounded"
                  />
                ) : (
                  <span className="text-lg font-bold text-white/40">
                    {post.competitor?.charAt(0) || '?'}
                  </span>
                )}
              </div>
            </div>

            {/* Body */}
            <div className="flex flex-col gap-2 p-4">
              <div className="flex flex-wrap gap-1.5">
                {post.tags.slice(0, 1).map(tag => (
                  <span
                    key={tag}
                    className="font-jetbrains text-[10px] font-semibold px-2 py-0.5 bg-palette-orange/10 text-palette-orange rounded"
                  >
                    {tag}
                  </span>
                ))}
              </div>
              <h3 className="text-[15px] font-semibold text-white leading-snug line-clamp-2 group-hover:text-palette-orange transition-colors">
                {post.title}
              </h3>
              <span className="font-jetbrains text-[10px] text-[#555555]">
                {new Date(post.date).toLocaleDateString(locale === 'es' ? 'es-ES' : 'en-US', {
                  month: 'short',
                  day: 'numeric',
                })} · {post.readingTime}
              </span>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
