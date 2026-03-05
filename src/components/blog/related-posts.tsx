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

export function RelatedPosts({ posts, locale = 'en' }: { posts: BlogPost[]; locale?: string }) {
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
            <CarouselItem key={post.slug} className="basis-full sm:basis-1/2 lg:basis-1/4">
              <Link
                href={`/blog/${post.slug}`}
                className="group flex flex-col bg-palette-dark-lighter border border-palette-cream/10 rounded-2xl overflow-hidden hover:shadow-xl hover:border-palette-cream/20 transition-all duration-300 h-full"
              >
                {post.image && (
                  <div className="relative h-56 w-full overflow-hidden">
                    <Image
                      src={post.image}
                      alt={post.title}
                      fill
                      className="object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  </div>
                )}
                <div className="flex flex-col flex-1 p-5">
                  <h3 className="text-xl font-bold text-palette-cream mb-3 line-clamp-2 group-hover:text-palette-orange transition-colors">
                    {post.title}
                  </h3>
                  <p className="text-base text-palette-cream/60 line-clamp-3 mb-4">
                    {post.description}
                  </p>
                  <time
                    dateTime={post.date}
                    className="mt-auto text-sm text-palette-cream/40"
                  >
                    {new Date(post.date).toLocaleDateString(locale === 'es' ? 'es-ES' : 'en-US', {
                      year: 'numeric',
                      month: 'short',
                      day: 'numeric',
                    })}
                  </time>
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
