import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import ToolLayout from '@/components/tools/tool-layout';
import { ToolFooterAction } from '@/components/tools/tool-cta';
import PlatformPages from '@/components/tools/platform-pages';
import { platformsForTool } from '@/lib/cross-links';
import ToolBreadcrumb from '@/components/tools/tool-breadcrumb';
import ToolProse, { type ProseBlock } from '@/components/tools/tool-prose';
import RelatedTools from '@/components/tools/related-tools';
import CharacterCounter from '@/components/tools/character-counter/counter';
import { PLATFORM_TEXT_LIMITS } from '@/lib/platforms/common/text-validations';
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
  const tHero = createTranslator(messages, 'tools.characterCounter.hero');
  const tAbout = createTranslator(messages, 'tools.characterCounter.about');
  const tCrumb = createTranslator(messages, 'tools.breadcrumb');

  const blocks: ProseBlock[] = [
    { title: tAbout('whyItMatters.title'), paragraphs: [tAbout('whyItMatters.paragraph1'), tAbout('whyItMatters.paragraph2')] },
    { title: tAbout('threadTips.title'), items: tAbout.raw('threadTips.items') as string[] },
    { title: tAbout('characterCountTips.title'), items: tAbout.raw('characterCountTips.items') as string[] },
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
              { name: t('title'), href: '/tools/character-counter' },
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
                {tHero('description')}
              </p>
            </div>

            <dl className="flex flex-row flex-wrap lg:flex-col gap-x-8 gap-y-2.5 lg:items-end shrink-0">
              {[
                { k: tHero('stats.platformsKey'), v: String(Object.keys(PLATFORM_TEXT_LIMITS).length) },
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

      <CharacterCounter />

      <ToolProse blocks={blocks} />

      <PlatformPages locale={locale} platforms={platformsForTool('character-counter')} />


      <RelatedTools currentTool="character-counter" />
    </ToolLayout>
  );
}
