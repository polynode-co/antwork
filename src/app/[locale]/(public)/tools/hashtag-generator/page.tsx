import React from 'react';
import { Metadata } from 'next';
import Image from 'next/image';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata, faqStructuredData } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import { StructuredData } from '@/components/seo/structured-data';
import ToolLayout from '@/components/tools/tool-layout';
import { ToolFooterAction } from '@/components/tools/tool-cta';
import ToolBreadcrumb from '@/components/tools/tool-breadcrumb';
import ToolProse, { type ProseBlock } from '@/components/tools/tool-prose';
import RelatedTools from '@/components/tools/related-tools';
import { FaqAccordion } from '@/components/marketing/faq-section';
import { PLATFORM_BRAND } from '@/components/socials/platform-brand';
import HashtagGenerator from '@/components/tools/hashtag-generator/hashtag-generator';
import {
  HASHTAG_PLATFORMS, HASHTAG_RULES, hashtagParams, type HashtagPlatform,
} from '@/components/tools/hashtag-generator/hashtag-rules';
import { PLATFORM_TEXT_LIMITS } from '@/lib/platforms/common/text-validations';
import { PLAN_COPY_VARS } from '@/lib/billing/plan-copy-vars';

export const revalidate = 3600;

/**
 * Hashtag generator, built 2026-10-22.
 *
 * DataForSEO (US, Sep 2026): "hashtag generator" 2,900/mo (KD 31; 40,500 in
 * India), "instagram hashtag generator" 1,000. The generic term outweighs any
 * platform variant, so one page with a platform toggle, per the free-tools
 * split rule.
 *
 * No model writes anything here: Antwork removed its own server-side text
 * generation, and the reader's AI does that through the MCP server. The tool
 * is deterministic (`generate.ts`), and every per-platform number on the page
 * is either derived from `platform-rules.json` (caption limits) or cited from
 * the platform's own page (`hashtag-rules.ts`).
 */

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params;
  setRequestLocale(locale);

  const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development';

  const messages = getMessages(locale);
  const t = createTranslator(messages, 'tools.hashtagGenerator.meta');

  return generatePageMetadata({
    locale,
    title: t('title'),
    description: t('description', hashtagParams(locale)),
    type: 'tool',
    path: '/tools/hashtag-generator',
    noIndex: isDev,
  });
}

export default async function HashtagGeneratorPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const messages = getMessages(locale);
  const t = createTranslator(messages, 'tools.hashtagGenerator');
  const tHero = createTranslator(messages, 'tools.hashtagGenerator.hero');
  const tRules = createTranslator(messages, 'tools.hashtagGenerator.rules');
  const tAbout = createTranslator(messages, 'tools.hashtagGenerator.about');
  const tFaq = createTranslator(messages, 'tools.hashtagGenerator.faq');
  const tCrumb = createTranslator(messages, 'tools.breadcrumb');
  const p = hashtagParams(locale);

  const faqs = (tFaq.raw('items') as unknown[]).map((_, i) => ({
    question: tFaq(`items.${i}.question`, p),
    answer: tFaq(`items.${i}.answer`, p),
  }));

  const blocks: ProseBlock[] = [
    { title: tAbout('how.title'), paragraphs: [tAbout('how.paragraph1', p), tAbout('how.paragraph2', p)] },
    {
      title: tAbout('tips.title'),
      items: (tAbout.raw('tips.items') as unknown[]).map((_, i) => tAbout(`tips.items.${i}`, p)),
    },
  ];

  const ruleText = (platform: HashtagPlatform) => {
    const rule = HASHTAG_RULES[platform];
    if (rule.max !== undefined) return tRules('max', { max: rule.max });
    if (rule.recommended !== undefined) return tRules('recommended', { recommended: rule.recommended });
    if (rule.shownByTitle !== undefined) {
      return tRules('youtube', { shown: rule.shownByTitle, ignored: rule.ignoredAbove ?? '' });
    }
    return tRules('none');
  };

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
              { name: t('title'), href: '/tools/hashtag-generator' },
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
                { k: tHero('stats.platformsKey'), v: String(HASHTAG_PLATFORMS.length) },
                { k: tHero('stats.aiKey'), v: tHero('stats.aiValue') },
                { k: tHero('stats.signupKey'), v: tHero('stats.signupValue') },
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

      <HashtagGenerator />

      {/* ---------------------------------------- what each platform says */}
      <section className="py-16 px-4 bg-[#FAF7F1] border-y border-[#E5E2DC]">
        <div className="container mx-auto">
          <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-2">
            {tRules('eyebrow')}
          </p>
          <h2 className="font-ibm-plex text-[30px] md:text-[34px] font-semibold tracking-[-0.9px] text-[#1A1A1A] mb-3">
            {tRules('title')}
          </h2>
          <p className="text-[15px] leading-[23px] text-[#555555] max-w-2xl mb-7">{tRules('intro')}</p>
          <div className="overflow-x-auto border-[1.5px] border-[#1A1A1A] rounded shadow-[0px_3px_0px_0px_#525252] bg-[#FDFCF9]">
            <table className="w-full min-w-[620px] text-left">
              <thead>
                <tr className="border-b border-[#D8D3C9] bg-[#FAF7F1]">
                  {(['platform', 'hashtags', 'caption', 'source'] as const).map((col) => (
                    <th
                      key={col}
                      scope="col"
                      className="font-mono text-[10px] font-semibold tracking-[1.2px] text-[#8C857D] uppercase px-5 py-3"
                    >
                      {tRules(`columns.${col}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {HASHTAG_PLATFORMS.map((platform) => {
                  const brand = PLATFORM_BRAND[platform];
                  const source = HASHTAG_RULES[platform].source;
                  return (
                    <tr key={platform} className="border-b border-[#E5E2DC] last:border-b-0 align-top">
                      <th scope="row" className="px-5 py-3.5">
                        <span className="inline-flex items-center gap-2 text-[14px] font-semibold text-[#1A1A1A]">
                          <Image src={brand.logo} alt="" width={16} height={16} unoptimized className="w-4 h-4 object-contain" />
                          {brand.name}
                        </span>
                      </th>
                      <td className="px-5 py-3.5 text-[13.5px] leading-[20px] text-[#1A1A1A]">{ruleText(platform)}</td>
                      <td className="px-5 py-3.5 font-mono text-[13px] text-[#555555] whitespace-nowrap">
                        {tRules('captionLimit', { limit: PLATFORM_TEXT_LIMITS[platform].toLocaleString(locale) })}
                      </td>
                      <td className="px-5 py-3.5 text-[13px] leading-[19px]">
                        {source ? (
                          <a
                            href={source.url}
                            target="_blank"
                            rel="noopener nofollow"
                            className="font-semibold text-[#1A1A1A] underline decoration-[#D8D3C9] underline-offset-2 hover:decoration-[#FF6D1F]"
                          >
                            {source.publisher}
                          </a>
                        ) : (
                          <span className="text-[#777777]">{tRules('noSource')}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-[12.5px] leading-[19px] text-[#777777] mt-4 max-w-3xl">{tRules('footnote')}</p>
        </div>
      </section>

      <ToolProse blocks={blocks} />

      <section className="py-16 px-4 bg-[#FAF7F1] border-t border-[#E5E2DC]">
        <div className="container mx-auto">
          <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-2">
            {tFaq('eyebrow')}
          </p>
          <h2 className="font-ibm-plex text-[30px] md:text-[34px] font-semibold tracking-[-0.9px] text-[#1A1A1A] mb-7">
            {tFaq('title')}
          </h2>
          <FaqAccordion items={faqs} />
        </div>
      </section>

      <RelatedTools currentTool="hashtag-generator" />
    </ToolLayout>
  );
}
