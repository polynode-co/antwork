'use client';
import type { ReactNode } from 'react';

import { useTranslations } from 'next-intl';
import Image from 'next/image';
import { ArrowRight, ArrowLeft } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { BlogCard } from '@/components/blog/blog-card';
import { CoverPlaceholder } from '@/components/blog/cover-placeholder';
import { BlogPost } from '@/lib/blog-shared';
import { readingMinutes } from '@/lib/article-content';
import { raisedCardClass, raisedClass } from '@/components/ui/raised-button';

interface BlogListingProps {
  featured: BlogPost | null;
  /** Hand-picked guides beside the featured post, page 1 only. */
  startHere?: BlogPost[];
  posts: BlogPost[];
  totalPosts: number;
  page: number;
  totalPages: number;
  /** Overrides the default hero title/subtitle. */
  title?: string;
  subtitle?: string;
  /** `<LandingHeader />`, from the server page: it is a server component and this is not. */
  header?: ReactNode;
  /** `<LandingFooter />`, from the server page: it is a server component and this is not. */
  footer?: ReactNode;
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

export function BlogListing({ featured, startHere = [], posts, totalPosts, page, totalPages, title, subtitle, header, footer }: BlogListingProps) {
  const t = useTranslations('blogListing');
  const pageItems = buildPageItems(page, totalPages);
  const hasPrev = page > 1;
  const hasNext = page < totalPages;
  // First page lives at /blog (no ?page=1) for canonical hygiene.
  const pageHref = (n: number) => (n === 1 ? '/blog' : `/blog?page=${n}`);

  return (
    <div className="bg-paper text-ink min-h-screen">
      {header}

      <main>
        {/* Hero, left-aligned like the compare hub (Pencil "Hub - Blog (redesign)"). */}
        <section className="mx-auto w-full max-w-[calc(1200px+2.25rem)] md:max-w-[calc(1200px+5rem)] px-[18px] md:px-10 flex flex-col gap-4 md:gap-5 pt-12 md:pt-20 pb-7 md:pb-10">
          <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-flame">{t('label')}</span>
          <h1 className="font-ibm-plex font-semibold text-ink text-[32px] sm:text-[44px] lg:text-[56px] leading-[1.05] tracking-[-0.025em] max-w-[900px] whitespace-pre-line">
            {title ?? t('title')}
          </h1>
          <p className="font-sans text-ink-soft text-[15px] md:text-[17px] leading-[1.55] max-w-[640px]">
            {subtitle ?? t('subtitle')}
          </p>
        </section>

        {totalPosts === 0 ? (
          <section className="mx-auto w-full max-w-[calc(1280px+5rem)] px-[18px] md:px-10 py-24 text-center">
            <p className="font-sans text-[16px] text-ink-muted">
              {t('noPosts')}
            </p>
          </section>
        ) : (
          <>
            {featured && (
              <section className="mx-auto w-full max-w-[calc(1200px+2.25rem)] md:max-w-[calc(1200px+5rem)] px-[18px] md:px-10 pb-8 md:pb-16 grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px]">
                <FeaturedPost post={featured} />
                {startHere.length > 0 && <StartHere posts={startHere} />}
              </section>
            )}

            {posts.length > 0 && (
              <section className="bg-band border-t border-rule-strong">
                <div className="mx-auto w-full max-w-[calc(1200px+2.25rem)] md:max-w-[calc(1200px+5rem)] px-[18px] md:px-10 pt-8 md:pt-14 pb-12 md:pb-16 flex flex-col gap-6 md:gap-8">
                  <div className="flex items-end justify-between gap-4">
                    <h2 className="font-ibm-plex font-semibold text-[24px] md:text-[32px] text-ink tracking-[-0.02em]">
                      {t('latestPosts')}
                    </h2>
                    <span className="font-sans text-[12px] text-ink-muted">
                      {totalPages > 1
                        ? t('pageOf', { page, totalPages })
                        : t('postCount', { count: totalPosts })}
                    </span>
                  </div>
                  {/* Phones: a list with the cover as a thumbnail, so a screen
                      shows four posts instead of one cover. */}
                  <ul className="flex flex-col md:hidden">
                    {posts.map((post) => (
                      <li key={post.slug} className="border-b border-rule last:border-b-0">
                        <PostRow post={post} />
                      </li>
                    ))}
                  </ul>
                  <div className="hidden md:grid grid-cols-2 lg:grid-cols-3 gap-6">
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

                      <ol className="hidden sm:flex items-center gap-1 mx-2">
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

          </>
        )}
      </main>

      {footer}
    </div>
  );
}

function Eyebrow({ post }: { post: BlogPost }) {
  const t = useTranslations('blogListing');
  const tag = post.tags[0];
  const minRead = t('minRead', { count: readingMinutes(post.readingTime) });
  return (
    <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-flame">
      {tag ? `${tag} · ${minRead}` : minRead}
    </span>
  );
}

/** The newest post. Its cover is contained, not cropped: covers are often
 *  text-heavy art ("Product of the Day"), and `object-cover` cut them mid-word. */
function FeaturedPost({ post }: { post: BlogPost }) {
  const t = useTranslations('blogListing');
  const href = `/blog/${post.slug}`;
  return (
    <article className={raisedCardClass('group flex flex-col overflow-hidden')}>
      <Link href={href} className="relative block h-[190px] sm:h-[300px] lg:h-[380px] bg-band border-b-[1.5px] border-ink">
        {post.image ? <Image src={post.image} alt={post.title} fill priority className="object-contain" sizes="(min-width: 1024px) 800px, 100vw" /> : <CoverPlaceholder />}
      </Link>
      <div className="flex flex-col gap-2.5 px-4 sm:px-6 pt-4 sm:pt-5 pb-5 sm:pb-6">
        <div className="flex items-center gap-2.5">
          <span className="px-1.5 py-0.5 rounded-[3px] bg-flame font-mono text-[9.5px] font-bold uppercase tracking-[0.08em] text-white">
            {t('latestBadge')}
          </span>
          <Eyebrow post={post} />
        </div>
        <h2 className="font-ibm-plex font-semibold text-[21px] sm:text-[30px] leading-[1.2] tracking-[-0.015em]">
          <Link href={href} className="group-hover:text-flame transition-colors">{post.title}</Link>
        </h2>
        <p className="hidden sm:block font-sans text-[15px] leading-[1.55] text-ink-soft line-clamp-2">{post.description}</p>
        <span className="font-mono text-[11.5px] text-ink-muted">{post.dateLabel}</span>
      </div>
    </article>
  );
}

function StartHere({ posts }: { posts: BlogPost[] }) {
  const t = useTranslations('blogListing');
  return (
    <aside className="flex flex-col gap-3.5 -mx-[18px] px-[18px] py-6 bg-band border-y border-rule-strong lg:m-0 lg:p-0 lg:bg-transparent lg:border-0">
      <div className="flex items-center justify-between pb-2.5 border-b-[1.5px] border-ink">
        <span className="font-mono text-[11px] font-bold uppercase tracking-[0.13em]">{t('startHere')}</span>
        <span className="hidden lg:inline font-sans text-[12px] text-ink-muted">{t('startHereHint')}</span>
      </div>
      <ol className="flex flex-col gap-3.5">
        {posts.map((post, i) => (
          <li key={post.slug} className="pb-3.5 border-b border-rule last:border-b-0">
            <Link href={`/blog/${post.slug}`} className="group flex gap-3.5">
              <span className="relative shrink-0 w-[72px] h-[54px] lg:w-[88px] lg:h-[66px] overflow-hidden rounded-[3px] border border-rule-strong bg-shell">
                {post.image ? <Image src={post.image} alt="" fill className="object-cover" sizes="88px" /> : <CoverPlaceholder />}
              </span>
              <span className="flex flex-col gap-1">
                <span className="font-mono text-[11px] font-bold text-flame">{String(i + 1).padStart(2, '0')}</span>
                <span className="font-sans text-[14px] lg:text-[14.5px] font-semibold leading-[1.3] group-hover:text-flame transition-colors">
                  {post.shortTitle ?? post.title}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </aside>
  );
}

function PostRow({ post }: { post: BlogPost }) {
  return (
    <Link href={`/blog/${post.slug}`} className="group flex gap-3 py-4">
      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
        <Eyebrow post={post} />
        <span className="font-ibm-plex font-semibold text-[15px] leading-[1.3] group-hover:text-flame transition-colors">{post.title}</span>
        <span className="font-mono text-[11px] text-ink-muted">{post.dateLabel}</span>
      </span>
      <span className="relative shrink-0 w-24 h-[72px] overflow-hidden rounded-[3px] border border-rule-strong bg-shell">
        {post.image ? <Image src={post.image} alt="" fill className="object-cover" sizes="96px" /> : <CoverPlaceholder />}
      </span>
    </Link>
  );
}
