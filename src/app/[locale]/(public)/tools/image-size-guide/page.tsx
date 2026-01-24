import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import ToolLayout from '@/components/tools/tool-layout';
import ToolHero from '@/components/tools/tool-hero';
import ToolCTA from '@/components/tools/tool-cta';
import RelatedTools from '@/components/tools/related-tools';
import ImageSizeGuide from '@/components/tools/image-size-guide/guide';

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
  const t = createTranslator(messages, 'tools.imageSizeGuide.meta');
  
  return generatePageMetadata({
    locale,
    title: t('title'),
    description: t('description'),
    path: '/tools/image-size-guide',
    noIndex: isDev,
  });
}

export default async function ImageSizeGuidePage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const messages = getMessages(locale);
  const t = createTranslator(messages, 'tools.imageSizeGuide');
  const tAbout = createTranslator(messages, 'tools.imageSizeGuide.about');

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

      {/* Image Size Guide Component */}
      <ImageSizeGuide />

      {/* About Section */}
      <section className="py-16 bg-palette-dark">
        <div className="container mx-auto px-4">
          <div className="max-w-4xl mx-auto space-y-8 text-palette-cream/80">
            <div>
              <h2 className="text-2xl font-bold text-palette-cream mb-4">
                {tAbout('whyDimensionsMatter.title')}
              </h2>
              <p className="mb-4">
                {tAbout('whyDimensionsMatter.paragraph1')}
              </p>
              <p>
                {tAbout('whyDimensionsMatter.paragraph2')}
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
                {tAbout('imageFormats.title')}
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-palette-dark-lighter p-4 rounded-lg border border-palette-cream/10">
                  <h3 className="font-bold text-palette-cream mb-2">{tAbout('imageFormats.jpeg.title')}</h3>
                  <p className="text-sm mb-2">{tAbout('imageFormats.jpeg.bestFor')}</p>
                  <p className="text-xs text-palette-cream/60">
                    {tAbout('imageFormats.jpeg.description')}
                  </p>
                </div>
                <div className="bg-palette-dark-lighter p-4 rounded-lg border border-palette-cream/10">
                  <h3 className="font-bold text-palette-cream mb-2">{tAbout('imageFormats.png.title')}</h3>
                  <p className="text-sm mb-2">{tAbout('imageFormats.png.bestFor')}</p>
                  <p className="text-xs text-palette-cream/60">
                    {tAbout('imageFormats.png.description')}
                  </p>
                </div>
                <div className="bg-palette-dark-lighter p-4 rounded-lg border border-palette-cream/10">
                  <h3 className="font-bold text-palette-cream mb-2">{tAbout('imageFormats.webp.title')}</h3>
                  <p className="text-sm mb-2">{tAbout('imageFormats.webp.bestFor')}</p>
                  <p className="text-xs text-palette-cream/60">
                    {tAbout('imageFormats.webp.description')}
                  </p>
                </div>
                <div className="bg-palette-dark-lighter p-4 rounded-lg border border-palette-cream/10">
                  <h3 className="font-bold text-palette-cream mb-2">{tAbout('imageFormats.gif.title')}</h3>
                  <p className="text-sm mb-2">{tAbout('imageFormats.gif.bestFor')}</p>
                  <p className="text-xs text-palette-cream/60">
                    {tAbout('imageFormats.gif.description')}
                  </p>
                </div>
              </div>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-palette-cream mb-4">
                {tAbout('commonMistakes.title')}
              </h2>
              <ul className="list-disc list-inside space-y-2 ml-4">
                {(tAbout.raw('commonMistakes.items') as string[]).map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-palette-cream mb-4">
                {tAbout('howToResize.title')}
              </h2>
              <p className="mb-4">
                {tAbout('howToResize.intro')}
              </p>
              <ul className="list-disc list-inside space-y-2 ml-4">
                {(tAbout.raw('howToResize.items') as string[]).map((item, idx) => (
                  <li key={idx} dangerouslySetInnerHTML={{ __html: item }} />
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
      <RelatedTools currentTool="image-size-guide" />
    </ToolLayout>
  );
}
