import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import ToolLayout from '@/components/tools/tool-layout';
import { ToolFooterAction } from '@/components/tools/tool-cta';
import { PLAN_COPY_VARS } from '@/lib/billing/plan-copy-vars';
import PlatformPages from '@/components/tools/platform-pages';
import { platformsForTool } from '@/lib/cross-links';
import ToolBreadcrumb from '@/components/tools/tool-breadcrumb';
import ToolProse, { type ProseBlock } from '@/components/tools/tool-prose';
import RelatedTools from '@/components/tools/related-tools';
import CharacterCounter from '@/components/tools/character-counter/counter';
import Image from 'next/image';
import { ArrowUpRight } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { PLATFORM_BRAND } from '@/components/socials/platform-brand';
import { COUNTER_LEAVES, counterLeafPath } from '@/components/tools/character-counter/leaves';
import { HASHTAG_RULES } from '@/components/tools/hashtag-generator/hashtag-rules';
import { PLATFORM_TEXT_LIMITS } from '@/lib/platforms/common/text-validations';
import { countingRules } from '@/lib/platforms/common/weighted-count';
import { PUBLIC_PLATFORMS } from '@/lib/platforms/gated';

/** Every number the hub's copy interpolates, read from the rules file. */
function hubParams(locale: string): Record<string, string | number> {
  const x = countingRules('x');
  return {
    x: PLATFORM_TEXT_LIMITS.x.toLocaleString(locale),
    instagram: PLATFORM_TEXT_LIMITS.instagram.toLocaleString(locale),
    linkedin: PLATFORM_TEXT_LIMITS.linkedin.toLocaleString(locale),
    url: x?.transformedUrlLength ?? '',
    heavy: x?.defaultWeight ?? '',
    xHashtags: HASHTAG_RULES.x.recommended ?? '',
  };
}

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
    description: t('description', hubParams(locale)),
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
  const p = hubParams(locale);
  const withParams = (key: string) => (tAbout.raw(key) as unknown[]).map((_, i) => tAbout(`${key}.${i}`, p));

  const blocks: ProseBlock[] = [
    { title: tAbout('whyItMatters.title'), paragraphs: [tAbout('whyItMatters.paragraph1'), tAbout('whyItMatters.paragraph2')] },
    { title: tAbout('threadTips.title'), items: withParams('threadTips.items') },
    { title: tAbout('characterCountTips.title'), items: withParams('characterCountTips.items') },
    { title: tAbout('spanishText.title'), items: withParams('spanishText.items') },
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
                {tHero('description', p)}
              </p>
            </div>

            <dl className="flex flex-row flex-wrap lg:flex-col gap-x-8 gap-y-2.5 lg:items-end shrink-0">
              {[
                { k: tHero('stats.platformsKey'), v: String(PUBLIC_PLATFORMS.length) },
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

      {/* The per-platform counters, so the hub and its leaves link both ways. */}
      <section className="px-4 pb-14">
        <div className="container mx-auto">
          <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-2">
            {t('hubLinks.eyebrow')}
          </p>
          <h2 className="font-ibm-plex text-[24px] font-semibold tracking-[-0.5px] text-[#1A1A1A] mb-5">
            {t('hubLinks.title')}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {COUNTER_LEAVES.map((leaf) => (
              <Link
                key={leaf.slug}
                href={counterLeafPath(leaf)}
                className="group flex items-center gap-3 bg-[#FDFCF9] border border-[#D8D3C9] rounded px-4 py-3 hover:border-[#FF6D1F] transition-colors"
              >
                <Image
                  src={PLATFORM_BRAND[leaf.platform].logo}
                  alt=""
                  width={20}
                  height={20}
                  unoptimized
                  className="w-5 h-5 object-contain shrink-0"
                />
                <span className="flex-1 min-w-0 font-ibm-plex text-[14.5px] font-semibold tracking-[-0.15px] text-[#1A1A1A]">
                  {createTranslator(messages, `tools.characterCounterLeaf.${leaf.slug}`)('linkLabel')}
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 text-[#8C857D] group-hover:text-[#FF6D1F] transition-colors shrink-0" aria-hidden />
              </Link>
            ))}
          </div>
        </div>
      </section>

      <ToolProse blocks={blocks} />

      <PlatformPages locale={locale} platforms={platformsForTool('character-counter')} />


      <RelatedTools currentTool="character-counter" />
    </ToolLayout>
  );
}
