import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import ToolLayout from '@/components/tools/tool-layout';
import ToolHero from '@/components/tools/tool-hero';
import ToolBreadcrumb from '@/components/tools/tool-breadcrumb';
import ToolCTA from '@/components/tools/tool-cta';
import RelatedTools from '@/components/tools/related-tools';
import EngagementCalculator from '@/components/tools/engagement-calculator/calculator';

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
  const t = createTranslator(messages, 'tools.engagementCalculator.meta');
  
  return generatePageMetadata({
    locale,
    title: t('title'),
    description: t('description'),
    type: 'tool',
    path: '/tools/engagement-calculator',
    noIndex: isDev,
  });
}

export default async function EngagementCalculatorPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const messages = getMessages(locale);
  const t = createTranslator(messages, 'tools.engagementCalculator');
  const tCrumb = createTranslator(messages, 'tools.breadcrumb');
  const tAbout = createTranslator(messages, 'tools.engagementCalculator.about');

  return (
    <ToolLayout>
      <ToolHero
        breadcrumb={
          <ToolBreadcrumb
            locale={locale}
            items={[
              { name: tCrumb('root'), href: '/tools' },
              { name: t('title'), href: '/tools/engagement-calculator' },
            ]}
          />
        }
        badge={t('hero.badge')}
        title={t('hero.title')}
        description={t('hero.description')}
      />

      {/* Top CTA Banner */}
      <ToolCTA
        variant="compact"
        title={t('cta.topCompact.title')}
        description={t('cta.topCompact.description')}
        ctaText={t('cta.topCompact.ctaText')}
      />

      {/* Calculator Component */}
      <EngagementCalculator />

      {/* About Section */}
      <section className="py-16 bg-[#FDFCF9]">
        <div className="container mx-auto px-4">
          <div className="max-w-4xl mx-auto space-y-8 text-[#555555]">
            <div>
              <h2 className="text-2xl font-bold text-[#1A1A1A] mb-4">{tAbout('whatIs.title')}</h2>
              <p className="mb-4">
                {tAbout('whatIs.paragraph1')}
              </p>
              <p>
                {tAbout('whatIs.paragraph2')}
              </p>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-[#1A1A1A] mb-4">{tAbout('howToCalculate.title')}</h2>
              <p className="mb-4">
                {tAbout('howToCalculate.intro')}
              </p>
              <ul className="list-disc list-inside space-y-2 ml-4">
                <li>
                  <strong className="text-[#1A1A1A]">{tAbout('howToCalculate.byFollowers.formula')}</strong>
                  <br />
                  <span className="text-sm text-[#555555]">{tAbout('howToCalculate.byFollowers.bestFor')}</span>
                </li>
                <li>
                  <strong className="text-[#1A1A1A]">{tAbout('howToCalculate.byReach.formula')}</strong>
                  <br />
                  <span className="text-sm text-[#555555]">{tAbout('howToCalculate.byReach.bestFor')}</span>
                </li>
                <li>
                  <strong className="text-[#1A1A1A]">{tAbout('howToCalculate.byImpressions.formula')}</strong>
                  <br />
                  <span className="text-sm text-[#555555]">{tAbout('howToCalculate.byImpressions.bestFor')}</span>
                </li>
              </ul>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-[#1A1A1A] mb-4">{tAbout('benchmarks.title')}</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-[#FAF7F1] p-4 rounded-lg border border-[#E5E2DC]">
                  <h3 className="font-bold text-[#1A1A1A] mb-2">{tAbout('benchmarks.instagram.title')}</h3>
                  <p className="text-sm">{tAbout('benchmarks.instagram.average')}</p>
                  <p className="text-sm text-[#555555]">{tAbout('benchmarks.instagram.good')}</p>
                </div>
                <div className="bg-[#FAF7F1] p-4 rounded-lg border border-[#E5E2DC]">
                  <h3 className="font-bold text-[#1A1A1A] mb-2">{tAbout('benchmarks.tiktok.title')}</h3>
                  <p className="text-sm">{tAbout('benchmarks.tiktok.average')}</p>
                  <p className="text-sm text-[#555555]">{tAbout('benchmarks.tiktok.good')}</p>
                </div>
                <div className="bg-[#FAF7F1] p-4 rounded-lg border border-[#E5E2DC]">
                  <h3 className="font-bold text-[#1A1A1A] mb-2">{tAbout('benchmarks.linkedin.title')}</h3>
                  <p className="text-sm">{tAbout('benchmarks.linkedin.average')}</p>
                  <p className="text-sm text-[#555555]">{tAbout('benchmarks.linkedin.good')}</p>
                </div>
                <div className="bg-[#FAF7F1] p-4 rounded-lg border border-[#E5E2DC]">
                  <h3 className="font-bold text-[#1A1A1A] mb-2">{tAbout('benchmarks.twitter.title')}</h3>
                  <p className="text-sm">{tAbout('benchmarks.twitter.average')}</p>
                  <p className="text-sm text-[#555555]">{tAbout('benchmarks.twitter.good')}</p>
                </div>
              </div>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-[#1A1A1A] mb-4">{tAbout('tips.title')}</h2>
              <ul className="list-disc list-inside space-y-2 ml-4">
                {(tAbout.raw('tips.items') as string[]).map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* Bottom CTA */}
      <ToolCTA
        title={t('cta.bottom.title')}
        description={t('cta.bottom.description')}
        ctaText={t('cta.bottom.ctaText')}
      />

      {/* Related Tools */}
      <RelatedTools currentTool="engagement-calculator" />
    </ToolLayout>
  );
}
