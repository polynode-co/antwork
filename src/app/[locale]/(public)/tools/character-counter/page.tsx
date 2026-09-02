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
import { PLATFORM_TEXT_LIMITS } from '@/lib/platforms/common/text-validations';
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
    type: 'tool',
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
  const tCrumb = createTranslator(messages, 'tools.breadcrumb');
  const tAbout = createTranslator(messages, 'tools.characterCounter.about');
  const tLimits = createTranslator(messages, 'tools.characterCounter.about.characterLimits.platforms');
  const tUnits = createTranslator(messages, 'tools.characterCounter.about.characterLimits');

  /**
   * The four post limits below are the ones Antwork enforces, so they are read
   * from `platform-rules.json` through the same accessor the publishers use —
   * the counter component beside this table already does. Typed here, they were
   * a fifth copy of numbers this repo has had wrong before.
   *
   * The rest (usernames, bios, headlines, comments, hashtags per post) are real
   * platform limits that Antwork does not model, so there is nothing to derive
   * them from. They stay typed, and stay in this one place.
   */
  const nf = new Intl.NumberFormat(locale === 'es' ? 'es-ES' : 'en-US');
  const chars = (n: number) => `${nf.format(n)} ${tUnits('unitCharacters')}`;
  const hashtags = (n: number) => `${nf.format(n)} ${tUnits('unitHashtags')}`;

  return (
    <ToolLayout>
      <ToolHero
        breadcrumb={
          <ToolBreadcrumb
            locale={locale}
            items={[
              { name: tCrumb('root'), href: '/tools' },
              { name: t('title'), href: '/tools/character-counter' },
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

      {/* Counter Component */}
      <CharacterCounter />

      {/* Character Limits Reference */}
      <section className="py-16 bg-[#FDFCF9]">
        <div className="container mx-auto px-4">
          <div className="max-w-4xl mx-auto">
            <h2 className="text-2xl font-bold text-[#1A1A1A] mb-6 text-center">
              {tAbout('characterLimits.title')}
            </h2>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-[#FAF7F1] p-6 rounded-lg border border-[#E5E2DC]">
                <h3 className="font-bold text-[#1A1A1A] mb-3">{tLimits('x.name')}</h3>
                <div className="space-y-2 text-sm text-[#555555]">
                  <div className="flex justify-between">
                    <span>{tLimits('x.postRegular')}:</span>
                    <span className="text-palette-orange font-semibold">{chars(PLATFORM_TEXT_LIMITS.x)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{tLimits('x.postPremium')}:</span>
                    <span className="text-palette-orange font-semibold">{chars(25000)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{tLimits('x.username')}:</span>
                    <span className="text-palette-orange font-semibold">{chars(15)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{tLimits('x.displayName')}:</span>
                    <span className="text-palette-orange font-semibold">{chars(50)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{tLimits('x.bio')}:</span>
                    <span className="text-palette-orange font-semibold">{chars(160)}</span>
                  </div>
                </div>
              </div>

              <div className="bg-[#FAF7F1] p-6 rounded-lg border border-[#E5E2DC]">
                <h3 className="font-bold text-[#1A1A1A] mb-3">{tLimits('instagram.name')}</h3>
                <div className="space-y-2 text-sm text-[#555555]">
                  <div className="flex justify-between">
                    <span>{tLimits('instagram.caption')}:</span>
                    <span className="text-palette-orange font-semibold">{chars(PLATFORM_TEXT_LIMITS.instagram)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{tLimits('instagram.username')}:</span>
                    <span className="text-palette-orange font-semibold">{chars(30)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{tLimits('instagram.bio')}:</span>
                    <span className="text-palette-orange font-semibold">{chars(150)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{tLimits('instagram.hashtagsPerPost')}:</span>
                    <span className="text-palette-orange font-semibold">{hashtags(30)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{tLimits('instagram.comment')}:</span>
                    <span className="text-palette-orange font-semibold">{chars(2200)}</span>
                  </div>
                </div>
              </div>

              <div className="bg-[#FAF7F1] p-6 rounded-lg border border-[#E5E2DC]">
                <h3 className="font-bold text-[#1A1A1A] mb-3">{tLimits('linkedin.name')}</h3>
                <div className="space-y-2 text-sm text-[#555555]">
                  <div className="flex justify-between">
                    <span>{tLimits('linkedin.post')}:</span>
                    <span className="text-palette-orange font-semibold">{chars(PLATFORM_TEXT_LIMITS.linkedin)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{tLimits('linkedin.article')}:</span>
                    <span className="text-palette-orange font-semibold">{chars(125000)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{tLimits('linkedin.headline')}:</span>
                    <span className="text-palette-orange font-semibold">{chars(220)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{tLimits('linkedin.summary')}:</span>
                    <span className="text-palette-orange font-semibold">{chars(2600)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{tLimits('linkedin.comment')}:</span>
                    <span className="text-palette-orange font-semibold">{chars(1250)}</span>
                  </div>
                </div>
              </div>

              <div className="bg-[#FAF7F1] p-6 rounded-lg border border-[#E5E2DC]">
                <h3 className="font-bold text-[#1A1A1A] mb-3">{tLimits('facebook.name')}</h3>
                <div className="space-y-2 text-sm text-[#555555]">
                  <div className="flex justify-between">
                    <span>{tLimits('facebook.post')}:</span>
                    <span className="text-palette-orange font-semibold">{chars(PLATFORM_TEXT_LIMITS.facebook)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{tLimits('facebook.username')}:</span>
                    <span className="text-palette-orange font-semibold">{chars(50)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{tLimits('facebook.bio')}:</span>
                    <span className="text-palette-orange font-semibold">{chars(101)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{tLimits('facebook.comment')}:</span>
                    <span className="text-palette-orange font-semibold">{chars(8000)}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Tips Section */}
      <section className="py-16 bg-[#FAF7F1]">
        <div className="container mx-auto px-4">
          <div className="max-w-4xl mx-auto space-y-8 text-[#555555]">
            <div>
              <h2 className="text-2xl font-bold text-[#1A1A1A] mb-4">{tAbout('threadTips.title')}</h2>
              <ul className="list-disc list-inside space-y-2 ml-4">
                {(tAbout.raw('threadTips.items') as string[]).map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-[#1A1A1A] mb-4">{tAbout('characterCountTips.title')}</h2>
              <ul className="list-disc list-inside space-y-2 ml-4">
                {(tAbout.raw('characterCountTips.items') as string[]).map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-[#1A1A1A] mb-4">{tAbout('whyItMatters.title')}</h2>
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
