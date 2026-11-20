import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata, faqStructuredData, breadcrumbStructuredData, siteConfig } from '@/lib/seo';
import { StructuredData } from '@/components/seo/structured-data';
import { VerticalPage } from '@/components/for/vertical-page';
import { CREATORS, CREATORS_META } from '@/components/for/creators-content';
import { fill } from '@/components/socials/socials-content';
import { getPlatformFacts } from '@/lib/automation-pages';
import { PLAN_COPY_VARS } from '@/lib/billing/plan-copy-vars';
import { MAX_SCHEDULE_DAYS } from '@/lib/posts/schedule-window';
import { PUBLIC_PLATFORMS } from '@/lib/platforms/gated';
import { shortsMaxDurationSeconds } from '@/lib/platforms/common/media-specs';

export const revalidate = 3600;

const PATH = '/for/creators';

/** The largest video a network takes, as the platform rules word it ("1 GB"). */
function videoSize(platform: 'youtube' | 'tiktok' | 'instagram'): string {
  const size = getPlatformFacts(platform).media.find((row) => row.type === 'video')?.maxSize;
  if (!size) throw new Error(`for/creators: no video rule for "${platform}"`);
  return size;
}

/** The numbers the copy refers to, read from where they are enforced. */
function creatorVars() {
  const shortsSeconds = shortsMaxDurationSeconds('youtube');
  const titleLimit = getPlatformFacts('youtube').derivedTitleLimit;
  if (!shortsSeconds || !titleLimit) throw new Error('for/creators: no YouTube Shorts or title rule');
  return {
    ...PLAN_COPY_VARS,
    days: MAX_SCHEDULE_DAYS,
    networks: PUBLIC_PLATFORMS.length,
    shortsMinutes: shortsSeconds / 60,
    ytTitle: titleLimit,
    ytSize: videoSize('youtube'),
    tiktokSize: videoSize('tiktok'),
    igSize: videoSize('instagram'),
  };
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  setRequestLocale(locale);
  const es = locale === 'es';
  const vars = creatorVars();
  const isDev =
    process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development';
  return generatePageMetadata({
    locale,
    title: fill(es ? CREATORS_META.title.es : CREATORS_META.title.en, vars),
    description: fill(es ? CREATORS_META.description.es : CREATORS_META.description.en, vars),
    type: 'solution',
    path: PATH,
    noIndex: isDev,
  });
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const es = locale === 'es';
  const vars = creatorVars();
  const localePath = es ? '/es' : '';

  return (
    <>
      <VerticalPage content={CREATORS} locale={locale} vars={vars} />
      <StructuredData
        data={[
          breadcrumbStructuredData([
            { name: es ? 'Inicio' : 'Home', url: `${siteConfig.url}${localePath}` },
            { name: es ? CREATORS_META.crumb.es : CREATORS_META.crumb.en, url: `${siteConfig.url}${localePath}${PATH}` },
          ]),
          faqStructuredData(
            CREATORS.faq.map((f) => ({
              question: fill(es ? f.q.es : f.q.en, vars),
              answer: fill(es ? f.a.es : f.a.en, vars),
            })),
          ),
        ]}
      />
    </>
  );
}
