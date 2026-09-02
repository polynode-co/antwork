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
import FontGenerator from '@/components/tools/font-generator/generator';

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
  const t = createTranslator(messages, 'tools.fontGenerator.meta');
  
  return generatePageMetadata({
    locale,
    title: t('title'),
    description: t('description'),
    type: 'tool',
    path: '/tools/font-generator',
    noIndex: isDev,
  });
}

export default async function FontGeneratorPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const messages = getMessages(locale);
  const t = createTranslator(messages, 'tools.fontGenerator');
  const tCrumb = createTranslator(messages, 'tools.breadcrumb');
  const tAbout = createTranslator(messages, 'tools.fontGenerator.about');

  return (
    <ToolLayout>
      <ToolHero
        breadcrumb={
          <ToolBreadcrumb
            locale={locale}
            items={[
              { name: tCrumb('root'), href: '/tools' },
              { name: t('title'), href: '/tools/font-generator' },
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

      {/* Font Generator Component */}
      <FontGenerator />

      {/* About Section */}
      <section className="py-16 bg-[#FDFCF9]">
        <div className="container mx-auto px-4">
          <div className="max-w-4xl mx-auto space-y-8 text-[#555555]">
            <div>
              <h2 className="text-2xl font-bold text-[#1A1A1A] mb-4">
                {tAbout('howToUse.title')}
              </h2>
              <p className="mb-4">
                {tAbout('howToUse.paragraph1')}
              </p>
              <p>
                {tAbout('howToUse.paragraph2')}
              </p>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-[#1A1A1A] mb-4">
                {tAbout('whereToUse.title')}
              </h2>
              <ul className="list-disc list-inside space-y-2 ml-4">
                {(tAbout.raw('whereToUse.items') as string[]).map((item, idx) => (
                  <li key={idx} dangerouslySetInnerHTML={{ __html: item }} />
                ))}
              </ul>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-[#1A1A1A] mb-4">
                {tAbout('popularStyles.title')}
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-[#FAF7F1] p-4 rounded-lg border border-[#E5E2DC]">
                  <h3 className="font-bold text-[#1A1A1A] mb-2">{tAbout('popularStyles.boldItalic.title')}</h3>
                  <p className="text-sm">{tAbout('popularStyles.boldItalic.description')}</p>
                </div>
                <div className="bg-[#FAF7F1] p-4 rounded-lg border border-[#E5E2DC]">
                  <h3 className="font-bold text-[#1A1A1A] mb-2">{tAbout('popularStyles.monospace.title')}</h3>
                  <p className="text-sm">{tAbout('popularStyles.monospace.description')}</p>
                </div>
                <div className="bg-[#FAF7F1] p-4 rounded-lg border border-[#E5E2DC]">
                  <h3 className="font-bold text-[#1A1A1A] mb-2">{tAbout('popularStyles.cursiveScript.title')}</h3>
                  <p className="text-sm">{tAbout('popularStyles.cursiveScript.description')}</p>
                </div>
                <div className="bg-[#FAF7F1] p-4 rounded-lg border border-[#E5E2DC]">
                  <h3 className="font-bold text-[#1A1A1A] mb-2">{tAbout('popularStyles.outlinedBubble.title')}</h3>
                  <p className="text-sm">{tAbout('popularStyles.outlinedBubble.description')}</p>
                </div>
              </div>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-[#1A1A1A] mb-4">
                {tAbout('tips.title')}
              </h2>
              <ul className="list-disc list-inside space-y-2 ml-4">
                {(tAbout.raw('tips.items') as string[]).map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-[#1A1A1A] mb-4">
                {tAbout('areTheySafe.title')}
              </h2>
              <p className="mb-4">
                {tAbout('areTheySafe.paragraph1')}
              </p>
              <p>
                {tAbout('areTheySafe.paragraph2')}
              </p>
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
      <RelatedTools currentTool="font-generator" />
    </ToolLayout>
  );
}
