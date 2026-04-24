'use client';

import React from 'react';
import { useTranslations } from 'next-intl';
import { ArrowRight } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { BlogCard } from '@/components/blog/blog-card';
import { LandingHeader } from '@/components/landing/ai-native/landing-header';
import { LandingFooter } from '@/components/landing/ai-native/landing-footer';
import { BlogPost } from '@/lib/blog';

export function BlogListing({ posts }: { posts: BlogPost[] }) {
  const t = useTranslations('blogListing');
  const tCta = useTranslations('aiNative.blogListingCta');
  const [featuredPost, ...restPosts] = posts;
  const ctaHeadlineLines = tCta('headline').split('\n');
  const ctaDescriptionLines = tCta('description').split('\n');

  return (
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen">
      <LandingHeader />

      <main>
        {/* Hero */}
        <section className="px-6 md:px-12 lg:px-[72px] flex flex-col items-center gap-6 pt-20 md:pt-28 pb-12 md:pb-16">
          <div className="flex items-center gap-2.5">
            <span className="w-7 h-px bg-[#FF6D1F]" />
            <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#FF6D1F]">
              {t('label')}
            </span>
            <span className="w-7 h-px bg-[#FF6D1F]" />
          </div>
          <h1 className="font-playfair font-semibold text-[#1A1A1A] text-center text-[40px] sm:text-[56px] md:text-[68px] lg:text-[80px] leading-[1.04] tracking-[-0.025em] max-w-[1100px] whitespace-pre-line">
            {t('title')}
          </h1>
          <p className="font-sans text-[#555555] text-center text-[15px] md:text-[17px] leading-[1.6] max-w-[640px]">
            {t('subtitle')}
          </p>
        </section>

        {posts.length === 0 ? (
          <section className="px-6 md:px-12 lg:px-[72px] py-24 text-center">
            <p className="font-playfair italic text-[18px] text-[#777777]">
              {t('noPosts')}
            </p>
          </section>
        ) : (
          <>
            {featuredPost && (
              <section className="px-6 md:px-12 lg:px-[72px] pb-16 md:pb-20">
                <div className="max-w-[1280px] mx-auto">
                  <BlogCard post={featuredPost} featured />
                </div>
              </section>
            )}

            {restPosts.length > 0 && (
              <section className="px-6 md:px-12 lg:px-[72px] pb-24 md:pb-28">
                <div className="max-w-[1280px] mx-auto flex flex-col gap-8">
                  <div className="flex items-end justify-between gap-4">
                    <h2 className="font-playfair font-semibold text-[28px] md:text-[32px] text-[#1A1A1A] tracking-[-0.02em]">
                      {t('latestPosts')}
                    </h2>
                    <span className="font-sans text-[12px] text-[#777777]">
                      {t('postCount', { count: posts.length })}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {restPosts.map((post) => (
                      <BlogCard key={post.slug} post={post} />
                    ))}
                  </div>
                </div>
              </section>
            )}

            {/* Closing CTA — pulls the journal back to product */}
            <section className="bg-[#17151B] px-6 md:px-12 lg:px-[72px] py-24 md:py-28">
              <div className="max-w-[1100px] mx-auto flex flex-col items-center gap-6 text-center">
                <div className="flex items-center gap-2.5">
                  <span className="w-7 h-px bg-[#FF6D1F]" />
                  <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#FF6D1F]">
                    {tCta('eyebrow')}
                  </span>
                  <span className="w-7 h-px bg-[#FF6D1F]" />
                </div>
                <h2 className="font-playfair font-semibold text-[#FDFCF9] text-[36px] md:text-[52px] lg:text-[60px] leading-[1.05] tracking-[-0.02em] max-w-[900px]">
                  {ctaHeadlineLines.map((line, i) => (
                    <React.Fragment key={i}>
                      {line}
                      {i < ctaHeadlineLines.length - 1 && <br className="hidden sm:block" />}
                    </React.Fragment>
                  ))}
                </h2>
                <p className="font-sans text-[#AAAAAA] text-[15px] md:text-[16px] leading-[1.65] max-w-[640px]">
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
                    className="inline-flex items-center gap-2.5 px-7 py-3.5 bg-[#FF6D1F] text-[#1A1A1A] font-sans text-[15px] font-semibold hover:bg-[#FF6D1F]/90 transition-colors"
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
