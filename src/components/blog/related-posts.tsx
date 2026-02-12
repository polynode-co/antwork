'use client';

import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { BlogPost } from '@/lib/blog';
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselPrevious,
  CarouselNext,
} from '@/components/ui/carousel';

export function RelatedPosts({ posts }: { posts: BlogPost[] }) {
  const t = useTranslations('blogPost');

  if (posts.length === 0) return null;

  return (
    <section className="mt-16">
      <h2 className="text-2xl font-bold text-palette-cream mb-6">
        {t('relatedPosts')}
      </h2>
      <Carousel opts={{ align: 'start', loop: false }}>
        <CarouselContent>
          {posts.map((post) => (
            <CarouselItem key={post.slug} className="basis-full md:basis-1/3">
              <Link
                href={`/blog/${post.slug}`}
                className="group block bg-palette-dark-lighter border border-palette-cream/10 rounded-2xl overflow-hidden hover:shadow-xl hover:border-palette-cream/20 transition-all duration-300 h-full"
              >
                {post.image && (
                  <div className="relative h-36 w-full overflow-hidden">
                    <Image
                      src={post.image}
                      alt={post.title}
                      fill
                      className="object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  </div>
                )}
                <div className="p-4">
                  {post.tags.length > 0 && (
                    <div className="flex flex-wrap gap-2 mb-2">
                      {post.tags.slice(0, 2).map((tag) => (
                        <span
                          key={tag}
                          className="text-xs font-medium px-2 py-0.5 bg-palette-orange/10 text-palette-orange rounded"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                  <h3 className="text-base font-bold text-palette-cream mb-1 line-clamp-2 group-hover:text-palette-orange transition-colors">
                    {post.title}
                  </h3>
                  <p className="text-sm text-palette-cream/70 line-clamp-2">
                    {post.description}
                  </p>
                </div>
              </Link>
            </CarouselItem>
          ))}
        </CarouselContent>
        <CarouselPrevious className="hidden md:inline-flex border-palette-cream/20 text-palette-cream hover:bg-palette-cream/10 hover:text-palette-cream" />
        <CarouselNext className="hidden md:inline-flex border-palette-cream/20 text-palette-cream hover:bg-palette-cream/10 hover:text-palette-cream" />
      </Carousel>
    </section>
  );
}
