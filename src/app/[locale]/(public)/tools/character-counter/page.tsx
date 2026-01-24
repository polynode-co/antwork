import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import ToolLayout from '@/components/tools/tool-layout';
import ToolHero from '@/components/tools/tool-hero';
import ToolCTA from '@/components/tools/tool-cta';
import RelatedTools from '@/components/tools/related-tools';
import CharacterCounter from '@/components/tools/character-counter/counter';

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
  const t = createTranslator(messages, 'tools.characterCounter.meta');
  
  return generatePageMetadata({
    locale,
    title: t('title'),
    description: t('description'),
    path: '/tools/character-counter',
    noIndex: isDev,
  });
}

export default async function CharacterCounterPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const messages = getMessages(locale);
  const t = createTranslator(messages, 'tools.characterCounter');
  const tAbout = createTranslator(messages, 'tools.characterCounter.about');
  const tLimits = createTranslator(messages, 'tools.characterCounter.about.characterLimits.platforms');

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

      {/* Counter Component */}
      <CharacterCounter />

      {/* Character Limits Reference */}
      <section className="py-16 bg-palette-dark">
        <div className="container mx-auto px-4">
          <div className="max-w-4xl mx-auto">
            <h2 className="text-2xl font-bold text-palette-cream mb-6 text-center">
              {tAbout('characterLimits.title')}
            </h2>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-palette-dark-lighter p-6 rounded-lg border border-palette-cream/10">
                <h3 className="font-bold text-palette-cream mb-3">{tLimits('x.name')}</h3>
                <div className="space-y-2 text-sm text-palette-cream/80">
                  <div className="flex justify-between">
                    <span>{tLimits('x.postRegular')}:</span>
                    <span className="text-palette-orange font-semibold">280 characters</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{tLimits('x.postPremium')}:</span>
                    <span className="text-palette-orange font-semibold">25,000 characters</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{tLimits('x.username')}:</span>
                    <span className="text-palette-orange font-semibold">15 characters</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{tLimits('x.displayName')}:</span>
                    <span className="text-palette-orange font-semibold">50 characters</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{tLimits('x.bio')}:</span>
                    <span className="text-palette-orange font-semibold">160 characters</span>
                  </div>
                </div>
              </div>

              <div className="bg-palette-dark-lighter p-6 rounded-lg border border-palette-cream/10">
                <h3 className="font-bold text-palette-cream mb-3">{tLimits('instagram.name')}</h3>
                <div className="space-y-2 text-sm text-palette-cream/80">
                  <div className="flex justify-between">
                    <span>{tLimits('instagram.caption')}:</span>
                    <span className="text-palette-orange font-semibold">2,200 characters</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{tLimits('instagram.username')}:</span>
                    <span className="text-palette-orange font-semibold">30 characters</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{tLimits('instagram.bio')}:</span>
                    <span className="text-palette-orange font-semibold">150 characters</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{tLimits('instagram.hashtagsPerPost')}:</span>
                    <span className="text-palette-orange font-semibold">30 hashtags</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{tLimits('instagram.comment')}:</span>
                    <span className="text-palette-orange font-semibold">2,200 characters</span>
                  </div>
                </div>
              </div>

              <div className="bg-palette-dark-lighter p-6 rounded-lg border border-palette-cream/10">
                <h3 className="font-bold text-palette-cream mb-3">{tLimits('linkedin.name')}</h3>
                <div className="space-y-2 text-sm text-palette-cream/80">
                  <div className="flex justify-between">
                    <span>{tLimits('linkedin.post')}:</span>
                    <span className="text-palette-orange font-semibold">3,000 characters</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{tLimits('linkedin.article')}:</span>
                    <span className="text-palette-orange font-semibold">125,000 characters</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{tLimits('linkedin.headline')}:</span>
                    <span className="text-palette-orange font-semibold">220 characters</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{tLimits('linkedin.summary')}:</span>
                    <span className="text-palette-orange font-semibold">2,600 characters</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{tLimits('linkedin.comment')}:</span>
                    <span className="text-palette-orange font-semibold">1,250 characters</span>
                  </div>
                </div>
              </div>

              <div className="bg-palette-dark-lighter p-6 rounded-lg border border-palette-cream/10">
                <h3 className="font-bold text-palette-cream mb-3">{tLimits('facebook.name')}</h3>
                <div className="space-y-2 text-sm text-palette-cream/80">
                  <div className="flex justify-between">
                    <span>{tLimits('facebook.post')}:</span>
                    <span className="text-palette-orange font-semibold">63,206 characters</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{tLimits('facebook.username')}:</span>
                    <span className="text-palette-orange font-semibold">50 characters</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{tLimits('facebook.bio')}:</span>
                    <span className="text-palette-orange font-semibold">101 characters</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{tLimits('facebook.comment')}:</span>
                    <span className="text-palette-orange font-semibold">8,000 characters</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Tips Section */}
      <section className="py-16 bg-palette-dark-lighter">
        <div className="container mx-auto px-4">
          <div className="max-w-4xl mx-auto space-y-8 text-palette-cream/80">
            <div>
              <h2 className="text-2xl font-bold text-palette-cream mb-4">{tAbout('threadTips.title')}</h2>
              <ul className="list-disc list-inside space-y-2 ml-4">
                {(tAbout.raw('threadTips.items') as string[]).map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-palette-cream mb-4">{tAbout('characterCountTips.title')}</h2>
              <ul className="list-disc list-inside space-y-2 ml-4">
                {(tAbout.raw('characterCountTips.items') as string[]).map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-palette-cream mb-4">{tAbout('whyItMatters.title')}</h2>
              <p className="mb-4">
                {tAbout('whyItMatters.paragraph1')}
              </p>
              <p>
                {tAbout('whyItMatters.paragraph2')}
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
      <RelatedTools currentTool="character-counter" />
    </ToolLayout>
  );
}
