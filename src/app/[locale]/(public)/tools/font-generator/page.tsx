import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import ToolLayout from '@/components/tools/tool-layout';
import { ToolFooterAction } from '@/components/tools/tool-cta';
import ToolBreadcrumb from '@/components/tools/tool-breadcrumb';
import ToolProse, { type ProseBlock } from '@/components/tools/tool-prose';
import RelatedTools from '@/components/tools/related-tools';
import FontGenerator from '@/components/tools/font-generator/generator';
import { FONT_STYLE_COUNT } from '@/components/tools/font-generator/fonts';
import FontsOnInstagram from '@/components/tools/font-generator/on-instagram';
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
  const t = createTranslator(messages, 'tools.fontGenerator.meta');

  return generatePageMetadata({
    locale,
    title: t('title', { count: FONT_STYLE_COUNT }),
    description: t('description', { count: FONT_STYLE_COUNT }),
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
  const tHero = createTranslator(messages, 'tools.fontGenerator.hero');
  const tAbout = createTranslator(messages, 'tools.fontGenerator.about');
  const tCrumb = createTranslator(messages, 'tools.breadcrumb');

  const blocks: ProseBlock[] = [
    { title: tAbout('howToUse.title'), paragraphs: [tAbout('howToUse.paragraph1'), tAbout('howToUse.paragraph2')] },
    { title: tAbout('areTheySafe.title'), paragraphs: [tAbout('areTheySafe.paragraph1'), tAbout('areTheySafe.paragraph2')] },
    { title: tAbout('whereToUse.title'), items: tAbout.raw('whereToUse.items') as string[] },
    { title: tAbout('tips.title'), items: tAbout.raw('tips.items') as string[] },
  ];

  return (
    <ToolLayout
      cta={{
        title: t('cta.bottom.title'),
        description: t('cta.bottom.description', PLAN_COPY_VARS),
        action: <ToolFooterAction label={t('cta.bottom.ctaText')} />,
      }}
    >
      <section className="pt-32 md:pt-36 pb-10 px-4">
        <div className="container mx-auto">
          <ToolBreadcrumb
            locale={locale}
            className="mb-6"
            items={[
              { name: tCrumb('root'), href: '/tools' },
              { name: t('title'), href: '/tools/font-generator' },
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
                {tHero('title', { count: FONT_STYLE_COUNT })}
              </h1>
              <p className="text-base leading-[26px] text-[#555555] max-w-2xl">
                {tHero('description', { count: FONT_STYLE_COUNT })}
              </p>
            </div>

            <dl className="flex flex-row flex-wrap lg:flex-col gap-x-8 gap-y-2.5 lg:items-end shrink-0">
              {[
                { k: tHero('stats.stylesKey'), v: String(FONT_STYLE_COUNT) },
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

      <FontGenerator />

      <FontsOnInstagram locale={locale} />

      <ToolProse blocks={blocks} />


      <RelatedTools currentTool="font-generator" />
    </ToolLayout>
  );
}
