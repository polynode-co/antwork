import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata, faqStructuredData } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import { Link } from '@/i18n/routing';
import { StructuredData } from '@/components/seo/structured-data';
import ToolLayout from '@/components/tools/tool-layout';
import ToolHero from '@/components/tools/tool-hero';
import ToolCTA from '@/components/tools/tool-cta';
import RelatedTools from '@/components/tools/related-tools';
import BestTimes from '@/components/tools/best-time-to-post/best-times';

export const revalidate = 3600;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params;
  setRequestLocale(locale);

  const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development';

  const messages = getMessages(locale);
  const t = createTranslator(messages, 'tools.bestTimeToPostPinterest.meta');

  return generatePageMetadata({
    locale,
    title: t('title'),
    description: t('description'),
    type: 'tool',
    path: '/tools/best-time-to-post/pinterest',
    noIndex: isDev,
  });
}

export default async function BestTimeToPostPinterestPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const messages = getMessages(locale);
  const t = createTranslator(messages, 'tools.bestTimeToPostPinterest');
  const tAbout = createTranslator(messages, 'tools.bestTimeToPostPinterest.about');

  const faqs = tAbout.raw('faq.items') as { question: string; answer: string }[];

  return (
    <ToolLayout>
      <StructuredData data={faqStructuredData(faqs)} />

      <ToolHero
        badge={t('hero.badge')}
        title={t('hero.title')}
        description={t('hero.description')}
      />

      <ToolCTA
        variant="compact"
        title={t('cta.topCompact.title')}
        description={t('cta.topCompact.description')}
        ctaText={t('cta.topCompact.ctaText')}
      />

      <div className="container mx-auto px-4 pt-8">
        <div className="max-w-4xl mx-auto">
          <Link
            href="/tools/best-time-to-post"
            className="inline-flex items-center gap-1.5 text-sm text-[#777777] hover:text-[#FF6D1F] transition-colors"
          >
            <span aria-hidden>←</span> {t('backLink')}
          </Link>
        </div>
      </div>

      <BestTimes locale={locale} lockedPlatform="pinterest" />

      <section className="py-16 bg-[#FDFCF9]">
        <div className="container mx-auto px-4">
          <div className="max-w-4xl mx-auto space-y-8 text-[#555555]">
            <div>
              <h2 className="text-2xl font-bold text-[#1A1A1A] mb-4">{tAbout('whatIs.title')}</h2>
              <p className="mb-4">{tAbout('whatIs.paragraph1')}</p>
              <p>{tAbout('whatIs.paragraph2')}</p>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-[#1A1A1A] mb-4">{tAbout('tips.title')}</h2>
              <ul className="list-disc list-inside space-y-2 ml-4">
                {(tAbout.raw('tips.items') as string[]).map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-[#1A1A1A] mb-4">{tAbout('faq.title')}</h2>
              <div className="space-y-5">
                {faqs.map((faq, idx) => (
                  <div key={idx}>
                    <h3 className="font-semibold text-[#1A1A1A] mb-1">{faq.question}</h3>
                    <p className="text-sm">{faq.answer}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      <ToolCTA
        title={t('cta.bottom.title')}
        description={t('cta.bottom.description')}
        ctaText={t('cta.bottom.ctaText')}
      />

      <RelatedTools currentTool="best-time-to-post" />
    </ToolLayout>
  );
}
