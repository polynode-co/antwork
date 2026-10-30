import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata, faqStructuredData } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import { StructuredData } from '@/components/seo/structured-data';
import ToolLayout from '@/components/tools/tool-layout';
import { ToolFooterAction } from '@/components/tools/tool-cta';
import { FaqAccordion } from '@/components/marketing/faq-section';
import PlatformPages from '@/components/tools/platform-pages';
import { platformsForTool } from '@/lib/cross-links';
import ToolBreadcrumb from '@/components/tools/tool-breadcrumb';
import ToolProse, { type ProseBlock } from '@/components/tools/tool-prose';
import RelatedTools from '@/components/tools/related-tools';
import ImageSizeGuide from '@/components/tools/image-size-guide/guide';
import { GUIDE_PLATFORMS, hubParams } from '@/components/tools/image-size-guide/size-data';
import LeafLinks from '@/components/tools/image-size-guide/leaf-links';
import { PLAN_COPY_VARS } from '@/lib/billing/plan-copy-vars';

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
    // Every dimension in it is a placeholder filled from `size-data.tsx`.
    description: t('description', hubParams()),
    type: 'tool',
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
  const tHero = createTranslator(messages, 'tools.imageSizeGuide.hero');
  const tAbout = createTranslator(messages, 'tools.imageSizeGuide.about');
  const tCrumb = createTranslator(messages, 'tools.breadcrumb');

  const faqs = tAbout.raw('faq.items') as { question: string; answer: string }[];

  const blocks: ProseBlock[] = [
    { title: tAbout('whyDimensionsMatter.title'), paragraphs: [tAbout('whyDimensionsMatter.paragraph1'), tAbout('whyDimensionsMatter.paragraph2')] },
    { title: tAbout('bestPractices.title'), items: tAbout.raw('bestPractices.items') as string[] },
    { title: tAbout('commonMistakes.title'), items: tAbout.raw('commonMistakes.items') as string[] },
    { title: tAbout('howToResize.title'), intro: tAbout('howToResize.intro'), items: tAbout.raw('howToResize.items') as string[] },
  ];

  return (
    <ToolLayout
      cta={{
        title: t('cta.bottom.title'),
        description: t('cta.bottom.description', PLAN_COPY_VARS),
        action: <ToolFooterAction label={t('cta.bottom.ctaText')} />,
      }}
    >
      <StructuredData data={faqStructuredData(faqs)} />

      <section className="pt-32 md:pt-36 pb-10 px-4">
        <div className="container mx-auto">
          <ToolBreadcrumb
            locale={locale}
            className="mb-6"
            items={[
              { name: tCrumb('root'), href: '/tools' },
              { name: t('title'), href: '/tools/image-size-guide' },
            ]}
          />

          <div className="flex flex-col lg:flex-row gap-10 lg:gap-16 lg:items-end">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-5">
                <span className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#FF6D1F] uppercase">
                  {tHero('badge')}
                </span>
                <span className="w-[3px] h-[3px] rounded-full bg-[#D8D3C9]" aria-hidden />
                <span className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase">
                  {tHero('noSignup')}
                </span>
              </div>
              <h1 className="font-ibm-plex text-4xl sm:text-5xl xl:text-[52px] font-semibold text-[#1A1A1A] tracking-[-1.4px] leading-[1.06] max-w-3xl mb-4">
                {tHero('title')}
              </h1>
              <p className="text-base leading-[26px] text-[#555555] max-w-2xl">
                {tHero('description', hubParams())}
              </p>
            </div>

            <dl className="flex flex-row flex-wrap lg:flex-col gap-x-8 gap-y-2.5 lg:items-end shrink-0">
              {[
                { k: tHero('stats.platformsKey'), v: String(GUIDE_PLATFORMS.length) },
                { k: tHero('stats.signupKey'), v: tHero('stats.signupValue') },
                { k: tHero('stats.runsKey'), v: tHero('stats.runsValue') },
              ].map((stat) => (
                <div key={stat.k} className="flex items-center gap-2.5">
                  <dt className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase">
                    {stat.k}
                  </dt>
                  <dd className="font-ibm-plex text-[15px] font-semibold text-[#1A1A1A]">{stat.v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>

      <ImageSizeGuide />

      <LeafLinks locale={locale} />

      <ToolProse blocks={blocks} />

      <section className="py-16 px-4 bg-[#FAF7F1] border-y border-[#E5E2DC]">
        <div className="container mx-auto">
          <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-2">
            FAQ
          </p>
          <h2 className="font-ibm-plex text-[30px] font-semibold tracking-[-0.6px] text-[#1A1A1A] mb-7">
            {tAbout('faq.title')}
          </h2>
          <FaqAccordion items={faqs} />
        </div>
      </section>

      <PlatformPages locale={locale} platforms={platformsForTool('image-size-guide')} />


      <RelatedTools currentTool="image-size-guide" />
    </ToolLayout>
  );
}
