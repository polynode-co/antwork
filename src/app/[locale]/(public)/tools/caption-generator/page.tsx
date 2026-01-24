import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import ToolLayout from '@/components/tools/tool-layout';
import ToolHero from '@/components/tools/tool-hero';
import ToolCTA from '@/components/tools/tool-cta';
import RelatedTools from '@/components/tools/related-tools';
import CaptionGenerator from '@/components/tools/caption-generator/generator';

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
  const t = createTranslator(messages, 'tools.captionGenerator.meta');
  
  return generatePageMetadata({
    locale,
    title: t('title'),
    description: t('description'),
    path: '/tools/caption-generator',
    noIndex: isDev,
  });
}

export default async function CaptionGeneratorPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale} = await params;
  setRequestLocale(locale);

  const messages = getMessages(locale);
  const t = createTranslator(messages, 'tools.captionGenerator');
  const tAbout = createTranslator(messages, 'tools.captionGenerator.about');

  return (
    <ToolLayout>
      <ToolHero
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

      {/* Caption Generator Component */}
      <CaptionGenerator />

      {/* About Section */}
      <section className="py-16 bg-palette-dark">
        <div className="container mx-auto px-4">
          <div className="max-w-4xl mx-auto space-y-8 text-palette-cream/80">
            <div>
              <h2 className="text-2xl font-bold text-palette-cream mb-4">
                {tAbout('howToWrite.title')}
              </h2>
              <p className="mb-4">
                {tAbout('howToWrite.paragraph1')}
              </p>
              <p>
                {tAbout('howToWrite.paragraph2')}
              </p>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-palette-cream mb-4">
                {tAbout('bestPractices.title')}
              </h2>
              <ul className="list-disc list-inside space-y-2 ml-4">
                {(tAbout.raw('bestPractices.items') as string[]).map((item, idx) => (
                  <li key={idx} dangerouslySetInnerHTML={{ __html: item }} />
                ))}
              </ul>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-palette-cream mb-4">
                {tAbout('hashtagStrategy.title')}
              </h2>
              <p className="mb-4">
                {tAbout('hashtagStrategy.intro')}
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-palette-dark-lighter p-4 rounded-lg border border-palette-cream/10">
                  <h3 className="font-bold text-palette-cream mb-2">{tAbout('hashtagStrategy.mixSizes.title')}</h3>
                  <p className="text-sm">{tAbout('hashtagStrategy.mixSizes.description')}</p>
                </div>
                <div className="bg-palette-dark-lighter p-4 rounded-lg border border-palette-cream/10">
                  <h3 className="font-bold text-palette-cream mb-2">{tAbout('hashtagStrategy.beSpecific.title')}</h3>
                  <p className="text-sm">{tAbout('hashtagStrategy.beSpecific.description')}</p>
                </div>
                <div className="bg-palette-dark-lighter p-4 rounded-lg border border-palette-cream/10">
                  <h3 className="font-bold text-palette-cream mb-2">{tAbout('hashtagStrategy.stayRelevant.title')}</h3>
                  <p className="text-sm">{tAbout('hashtagStrategy.stayRelevant.description')}</p>
                </div>
                <div className="bg-palette-dark-lighter p-4 rounded-lg border border-palette-cream/10">
                  <h3 className="font-bold text-palette-cream mb-2">{tAbout('hashtagStrategy.optimalCount.title')}</h3>
                  <p className="text-sm">{tAbout('hashtagStrategy.optimalCount.description')}</p>
                </div>
              </div>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-palette-cream mb-4">
                {tAbout('captionTones.title')}
              </h2>
              <div className="space-y-4">
                <div className="bg-palette-dark-lighter p-4 rounded-lg border border-palette-cream/10">
                  <h3 className="font-bold text-palette-cream mb-2">{tAbout('captionTones.professional.title')}</h3>
                  <p className="text-sm mb-2">
                    {tAbout('captionTones.professional.description')}
                  </p>
                  <p className="text-xs text-palette-cream/60 italic">
                    {tAbout('captionTones.professional.example')}
                  </p>
                </div>

                <div className="bg-palette-dark-lighter p-4 rounded-lg border border-palette-cream/10">
                  <h3 className="font-bold text-palette-cream mb-2">{tAbout('captionTones.casual.title')}</h3>
                  <p className="text-sm mb-2">
                    {tAbout('captionTones.casual.description')}
                  </p>
                  <p className="text-xs text-palette-cream/60 italic">
                    {tAbout('captionTones.casual.example')}
                  </p>
                </div>

                <div className="bg-palette-dark-lighter p-4 rounded-lg border border-palette-cream/10">
                  <h3 className="font-bold text-palette-cream mb-2">{tAbout('captionTones.funny.title')}</h3>
                  <p className="text-sm mb-2">
                    {tAbout('captionTones.funny.description')}
                  </p>
                  <p className="text-xs text-palette-cream/60 italic">
                    {tAbout('captionTones.funny.example')}
                  </p>
                </div>

                <div className="bg-palette-dark-lighter p-4 rounded-lg border border-palette-cream/10">
                  <h3 className="font-bold text-palette-cream mb-2">{tAbout('captionTones.inspirational.title')}</h3>
                  <p className="text-sm mb-2">
                    {tAbout('captionTones.inspirational.description')}
                  </p>
                  <p className="text-xs text-palette-cream/60 italic">
                    {tAbout('captionTones.inspirational.example')}
                  </p>
                </div>
              </div>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-palette-cream mb-4">
                {tAbout('aiTips.title')}
              </h2>
              <ul className="list-disc list-inside space-y-2 ml-4">
                {(tAbout.raw('aiTips.items') as string[]).map((item, idx) => (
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
      <RelatedTools currentTool="caption-generator" />
    </ToolLayout>
  );
}
