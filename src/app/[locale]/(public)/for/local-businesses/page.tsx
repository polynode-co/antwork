import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata, faqStructuredData, breadcrumbStructuredData, siteConfig } from '@/lib/seo';
import { StructuredData } from '@/components/seo/structured-data';
import { LocalBusinessesPage } from '@/components/for/local-businesses-page';
import { LOCAL } from '@/components/for/local-businesses-content';
import { fill } from '@/components/socials/socials-content';
import { getPlatformFacts } from '@/lib/automation-pages';
import { PLAN_COPY_VARS } from '@/lib/billing/plan-copy-vars';
import { MAX_SCHEDULE_DAYS } from '@/lib/posts/schedule-window';
import { PUBLIC_PLATFORMS } from '@/lib/platforms/gated';

export const revalidate = 3600;

const PATH = '/for/local-businesses';

/** The numbers the copy refers to, read from where they are enforced. */
function localVars(locale: string) {
  const facts = getPlatformFacts('google_business', locale === 'es' ? 'es' : 'en');
  return {
    ...PLAN_COPY_VARS,
    days: MAX_SCHEDULE_DAYS,
    networks: PUBLIC_PLATFORMS.length,
    gbpChars: facts.textLimit.toLocaleString(locale === 'es' ? 'es-ES' : 'en-US'),
    gbpPhotos: facts.media.find((row) => row.type === 'image')?.maxItems ?? 1,
  };
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  setRequestLocale(locale);
  const es = locale === 'es';
  const vars = localVars(locale);
  const isDev =
    process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development';
  return generatePageMetadata({
    locale,
    title: fill(es ? LOCAL.meta.title.es : LOCAL.meta.title.en, vars),
    description: fill(es ? LOCAL.meta.description.es : LOCAL.meta.description.en, vars),
    type: 'solution',
    path: PATH,
    noIndex: isDev,
  });
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const es = locale === 'es';
  const vars = localVars(locale);
  const localePath = es ? '/es' : '';

  return (
    <>
      <LocalBusinessesPage locale={locale} vars={vars} />
      <StructuredData
        data={[
          breadcrumbStructuredData([
            { name: es ? 'Inicio' : 'Home', url: `${siteConfig.url}${localePath}` },
            { name: es ? LOCAL.crumb.es : LOCAL.crumb.en, url: `${siteConfig.url}${localePath}${PATH}` },
          ]),
          faqStructuredData(
            LOCAL.faq.map((f) => ({
              question: fill(es ? f.q.es : f.q.en, vars),
              answer: fill(es ? f.a.es : f.a.en, vars),
            })),
          ),
        ]}
      />
    </>
  );
}
