'use client';

import Image from 'next/image';
import { Link } from '@/i18n/routing';
import { BlogPost } from '@/lib/blog';

export function RelatedPosts({ posts, locale = 'en' }: { posts: BlogPost[]; locale?: string }) {
  if (posts.length === 0) return null;

  return (
    <section className="mt-16">
      <div className="flex items-center justify-between mb-6">
        <span className="font-jetbrains text-xs font-semibold text-palette-orange tracking-[3px]">
          {'// RELATED POSTS'}
        </span>
        <Link href="/blog" className="text-xs text-[#555555] hover:text-[#999999] transition-colors">
          View all →
        </Link>
      </div>
      <div className="flex gap-5 overflow-x-auto pb-4 scrollbar-hide">
        {posts.map((post, i) => (
          <Link
            key={post.slug}
            href={`/blog/${post.slug}`}
            className="group flex flex-col w-[300px] flex-shrink-0 bg-[#141414] border border-[#222222] rounded-xl overflow-hidden hover:border-[#333333] transition-all duration-300"
          >
            {post.image ? (
              <div className="relative h-[140px] w-full overflow-hidden">
                <Image
                  src={post.image}
                  alt={post.title}
                  fill
                  className="object-cover group-hover:scale-105 transition-transform duration-300"
                />
              </div>
            ) : (
              <div className="h-[140px] w-full bg-gradient-to-br from-palette-orange/10 to-[#141414]" />
            )}
            <div className="flex flex-col flex-1 p-4 gap-2">
              {post.tags.length > 0 && (
                <div className="flex gap-1.5">
                  {post.tags.slice(0, 1).map((tag) => (
                    <span
                      key={tag}
                      className={`font-jetbrains text-[10px] font-semibold px-2 py-0.5 rounded ${
                        i === 0
                          ? 'bg-palette-orange/15 text-palette-orange'
                          : 'bg-[#1a1a1a] text-[#999999]'
                      }`}
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              )}
              <h3 className="text-[15px] font-semibold text-white leading-snug line-clamp-2 group-hover:text-palette-orange transition-colors">
                {post.title}
              </h3>
              <span className="font-jetbrains text-[10px] text-[#555555] mt-auto">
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
