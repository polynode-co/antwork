'use client';

import React from 'react';
import { useTranslations } from 'next-intl';
import { ArrowRight, ArrowLeft } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { BlogCard } from '@/components/blog/blog-card';
import { LandingHeader } from '@/components/landing/ai-native/landing-header';
import { LandingFooter } from '@/components/landing/ai-native/landing-footer';
import { BlogPost } from '@/lib/blog-shared';
import { raisedClass } from '@/components/ui/raised-button';
import { DotGrid } from '@/components/marketing/page-sections';

interface BlogListingProps {
  featured: BlogPost | null;
  posts: BlogPost[];
  totalPosts: number;
  page: number;
  totalPages: number;
  /** Overrides the default hero title/subtitle. */
  title?: string;
  subtitle?: string;
}

/** Compact pagination model: 1 … N-1 N N+1 … last (with ellipses where needed). */
function buildPageItems(current: number, total: number): (number | 'ellipsis')[] {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const items: (number | 'ellipsis')[] = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);
  if (left > 2) items.push('ellipsis');
  for (let i = left; i <= right; i++) items.push(i);
  if (right < total - 1) items.push('ellipsis');
  items.push(total);
  return items;
}

export function BlogListing({ featured, posts, totalPosts, page, totalPages, title, subtitle }: BlogListingProps) {
  const t = useTranslations('blogListing');
  const tCta = useTranslations('aiNative.blogListingCta');
  const ctaHeadlineLines = tCta('headline').split('\n');
  const ctaDescriptionLines = tCta('description').split('\n');

  const pageItems = buildPageItems(page, totalPages);
  const hasPrev = page > 1;
  const hasNext = page < totalPages;
  // First page lives at /blog (no ?page=1) for canonical hygiene.
  const pageHref = (n: number) => (n === 1 ? '/blog' : `/blog?page=${n}`);

  return (
    <div className="bg-paper text-ink min-h-screen">
      <LandingHeader />

      <main>
        {/* Hero */}
        <section className="relative overflow-hidden px-6 md:px-12 lg:px-[72px] flex flex-col items-center gap-6 pt-20 md:pt-28 pb-12 md:pb-16">
          <DotGrid />
          <div className="relative flex items-center gap-3">
            <span className="w-6 h-px bg-flame" aria-hidden />
            <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-flame uppercase">
              {t('label')}
            </span>
          </div>
          <h1 className="font-sans font-bold text-ink text-center text-[34px] sm:text-[44px] md:text-[54px] lg:text-[60px] leading-[1.08] tracking-[-0.035em] max-w-[1100px] whitespace-pre-line relative">
            {title ?? t('title')}
          </h1>
          <p className="relative font-sans text-ink-soft text-center text-[15px] md:text-[17px] leading-[1.6] max-w-[640px]">
            {subtitle ?? t('subtitle')}
          </p>
        </section>

        {totalPosts === 0 ? (
          <section className="px-6 md:px-12 lg:px-[72px] py-24 text-center">
            <p className="font-sans text-[16px] text-ink-muted">
              {t('noPosts')}
            </p>
          </section>
        ) : (
          <>
            {featured && (
              <section className="px-6 md:px-12 lg:px-[72px] pb-16 md:pb-20">
                <div className="max-w-[1280px] mx-auto">
                  <BlogCard post={featured} featured />
                </div>
              </section>
            )}

            {posts.length > 0 && (
              <section className="px-6 md:px-12 lg:px-[72px] pb-16 md:pb-20">
                <div className="max-w-[1280px] mx-auto flex flex-col gap-8">
                  <div className="flex items-end justify-between gap-4">
                    <h2 className="font-sans font-bold text-[24px] md:text-[27px] text-ink tracking-[-0.02em]">
                      {t('latestPosts')}
                    </h2>
                    <span className="font-sans text-[12px] text-ink-muted">
                      {totalPages > 1
                        ? t('pageOf', { page, totalPages })
                        : t('postCount', { count: totalPosts })}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {posts.map((post) => (
                      <BlogCard key={post.slug} post={post} />
                    ))}
                  </div>

                  {totalPages > 1 && (
                    <nav
                      aria-label={t('paginationLabel')}
                      className="flex items-center justify-center gap-1 pt-8"
                    >
                      {hasPrev ? (
                        <Link
                          href={pageHref(page - 1) as never}
                          className={raisedClass('neutral', 'gap-1.5 px-4 py-2 font-sans text-[13px] font-semibold')}
                          aria-label={t('previous')}
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">{t('previous')}</span>
                        </Link>
                      ) : (
                        <span
                          aria-disabled="true"
                          className="inline-flex items-center gap-1.5 px-4 py-2 border-[1.5px] border-rule bg-paper text-ink-faint font-sans text-[13px] font-semibold cursor-not-allowed"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">{t('previous')}</span>
                        </span>
                      )}

                      <ol className="flex items-center gap-1 mx-2">
                        {pageItems.map((item, i) => {
                          if (item === 'ellipsis') {
                            return (
                              <li
                                key={`e-${i}`}
                                className="font-sans text-[13px] text-ink-faint px-1.5 select-none"
                                aria-hidden="true"
                              >
                                …
                              </li>
                            );
                          }
                          const isCurrent = item === page;
                          return (
                            <li key={item}>
                              {isCurrent ? (
                                <span
                                  aria-current="page"
                                  className="inline-flex items-center justify-center min-w-[36px] h-9 px-3 bg-ink text-paper border-[1.5px] border-ink font-sans text-[13px] font-semibold"
                                >
                                  {item}
                                </span>
                              ) : (
                                <Link
                                  href={pageHref(item) as never}
                                  className="inline-flex items-center justify-center min-w-[36px] h-9 px-3 border-[1.5px] border-rule bg-paper text-ink font-sans text-[13px] font-semibold hover:border-ink hover:bg-band transition-colors"
                                  aria-label={t('goToPage', { page: item })}
                                >
                                  {item}
                                </Link>
                              )}
                            </li>
                          );
                        })}
                      </ol>

                      {hasNext ? (
                        <Link
                          href={pageHref(page + 1) as never}
                          className={raisedClass('neutral', 'gap-1.5 px-4 py-2 font-sans text-[13px] font-semibold')}
                          aria-label={t('next')}
                        >
                          <span className="hidden sm:inline">{t('next')}</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </Link>
                      ) : (
                        <span
                          aria-disabled="true"
                          className="inline-flex items-center gap-1.5 px-4 py-2 border-[1.5px] border-rule bg-paper text-ink-faint font-sans text-[13px] font-semibold cursor-not-allowed"
                        >
                          <span className="hidden sm:inline">{t('next')}</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </span>
                      )}
                    </nav>
                  )}
                </div>
              </section>
            )}

            {/* Closing CTA — pulls the journal back to product */}
            <section className="bg-ink px-6 md:px-12 lg:px-[72px] py-24 md:py-28">
              <div className="max-w-[1100px] mx-auto flex flex-col items-center gap-6 text-center">
                <h2 className="font-sans font-bold text-paper text-[30px] md:text-[42px] lg:text-[48px] leading-[1.1] tracking-[-0.03em] max-w-[900px]">
                  {ctaHeadlineLines.map((line, i) => (
                    <React.Fragment key={i}>
                      {line}
                      {i < ctaHeadlineLines.length - 1 && <br className="hidden sm:block" />}
                    </React.Fragment>
                  ))}
                </h2>
                <p className="font-sans text-[#A8A29B] text-[15px] md:text-[16px] leading-[1.65] max-w-[640px]">
                  {ctaDescriptionLines.map((line, i) => (
                    <React.Fragment key={i}>
                      {line}
                      {i < ctaDescriptionLines.length - 1 && ' '}
                    </React.Fragment>
                  ))}
                </p>
                <div className="flex flex-col sm:flex-row items-center gap-3.5 pt-2">
                  <Link
                    href="/#install"
                    className={raisedClass(
                      'primary',
                      'gap-2.5 px-7 py-3.5 font-sans text-[15px] font-semibold'
                    )}
                  >
                    {tCta('button')}
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>
              </div>
            </section>
          </>
        )}
      </main>

      <LandingFooter />
    </div>
  );
}
