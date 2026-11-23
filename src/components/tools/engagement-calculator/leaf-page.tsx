import React from 'react';
import { Metadata } from 'next';
import Image from 'next/image';
import { ArrowUpRight, Calculator } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { generatePageMetadata, faqStructuredData } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import { StructuredData } from '@/components/seo/structured-data';
import ToolLayout from '@/components/tools/tool-layout';
import { ToolFooterAction } from '@/components/tools/tool-cta';
import { FaqAccordion } from '@/components/marketing/faq-section';
import PlatformPages from '@/components/tools/platform-pages';
import ToolBreadcrumb from '@/components/tools/tool-breadcrumb';
import RelatedTools from '@/components/tools/related-tools';
import { getPlatformLogo } from '@/lib/platform-utils';
import type { SocialSlug } from '@/lib/cross-links';
import EngagementCalculator from './calculator';
import { DENOMINATORS, benchmarkFor } from './benchmarks';
import { ENGAGEMENT_LEAVES, leafPath, type EngagementLeaf } from './leaves';

/**
 * One per-platform engagement calculator page, rendered by each thin route
 * under `/tools/engagement-calculator/<slug>`.
 *
 * Every figure on it comes from `benchmarks.ts`: the medians, which
 * denominators exist, and the sources. The messages carry only words, so a
 * benchmark that changes in the data changes on every page that cites it.
 */

const messageKey = (leaf: EngagementLeaf) => `tools.engagementCalculatorLeaf.${leaf.slug}`;

export async function leafMetadata(locale: string, leaf: EngagementLeaf): Promise<Metadata> {
  const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development';
  const t = createTranslator(getMessages(locale), `${messageKey(leaf)}.meta`);
  return generatePageMetadata({
    locale,
    title: t('title'),
    description: t('description'),
    type: 'tool',
    path: leafPath(leaf),
    noIndex: isDev,
  });
}

export default function EngagementLeafPage({ locale, leaf }: { locale: string; leaf: EngagementLeaf }) {
  const messages = getMessages(locale);
  const t = createTranslator(messages, messageKey(leaf));
  const tCommon = createTranslator(messages, 'tools.engagementCalculatorLeaf.common');
  const tHub = createTranslator(messages, 'tools.engagementCalculator');
  const tHero = createTranslator(messages, 'tools.engagementCalculator.hero');
  const tCalc = createTranslator(messages, 'tools.engagementCalculator.component');
  const tPlatform = createTranslator(messages, 'tools.bestTimeToPost.component');
  const tSources = createTranslator(messages, 'tools.engagementCalculator.sources');
  const tCrumb = createTranslator(messages, 'tools.breadcrumb');

  const name = tPlatform(`platforms.${leaf.platform}`);
  const faqs = t.raw('faq.items') as { question: string; answer: string }[];
  const definitions = t.raw('definitions') as Record<string, string>;
  const logo = getPlatformLogo(leaf.platform);

  const medians = DENOMINATORS.flatMap((d) => {
    const b = benchmarkFor(leaf.platform, d);
    return b ? [{ denominator: d, ...b }] : [];
  });
  const word = (d: string) => tCalc(`denominatorWord.${d}`);

  return (
    <ToolLayout
      cta={{
        title: tHub('cta.bottom.title'),
        description: tHub('cta.bottom.description'),
        action: <ToolFooterAction label={tHub('cta.bottom.ctaText')} />,
      }}
    >
      <StructuredData data={faqStructuredData(faqs)} />

      {/* --------------------------------------------------------------- hero */}
      <section className="pt-32 md:pt-36 pb-10 px-4">
        <div className="container mx-auto">
          <ToolBreadcrumb
            locale={locale}
            className="mb-6"
            items={[
              { name: tCrumb('root'), href: '/tools' },
              { name: tHub('title'), href: '/tools/engagement-calculator' },
              { name, href: leafPath(leaf) },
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
              <h1 className="font-ibm-plex text-4xl sm:text-5xl xl:text-[52px] font-semibold text-[#1A1A1A] tracking-[-1.6px] leading-[1.06] max-w-3xl mb-4">
                {t('hero.title')}
              </h1>
              <p className="text-base leading-[26px] text-[#555555] max-w-2xl">
                {t('hero.description')}
              </p>
            </div>

            <dl className="flex flex-row flex-wrap lg:flex-col gap-x-8 gap-y-2.5 lg:items-end shrink-0">
              {medians.map((m) => (
                <div key={m.denominator} className="flex items-center gap-2.5">
                  <dt className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase">
                    {tCommon('statKey', { denominator: word(m.denominator) })}
                  </dt>
                  <dd className="font-ibm-plex text-[15px] font-semibold text-[#1A1A1A]">{m.rate}%</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>

      <EngagementCalculator initialPlatform={leaf.platform} initialDenominator={leaf.denominator} />

      {/* --------------------------------------------- this platform's medians */}
      <section className="py-16 px-4 bg-[#FAF7F1] border-y border-[#E5E2DC]">
        <div className="container mx-auto">
          <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-2">
            {tCommon('benchmarks.eyebrow', { platform: name })}
          </p>
          <h2 className="font-ibm-plex text-[30px] md:text-[34px] font-semibold tracking-[-0.9px] text-[#1A1A1A] mb-3">
            {tCommon('benchmarks.title', { platform: name, count: medians.length })}
          </h2>
          <p className="text-[15px] leading-[23px] text-[#555555] max-w-2xl mb-7">
            {tCommon('benchmarks.intro')}
          </p>

          <div className={`grid grid-cols-1 ${medians.length > 1 ? 'md:grid-cols-2' : ''} gap-4`}>
            {medians.map((m, idx) => (
              <div
                key={m.denominator}
                className={`flex flex-col gap-3 border-[1.5px] border-[#1A1A1A] rounded shadow-[0px_3px_0px_0px_#525252] px-6 py-5 ${
                  idx === 0 ? 'bg-[#FFF1E8]' : 'bg-[#FDFCF9]'
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <span
                    className={`font-mono text-[10px] font-semibold tracking-[1.4px] uppercase ${
                      idx === 0 ? 'text-[#FF6D1F]' : 'text-[#8C857D]'
                    }`}
                  >
                    {tCommon('benchmarks.by', { denominator: word(m.denominator) })}
                  </span>
                  {logo && (
                    <Image src={logo} alt="" width={20} height={20} className="w-5 h-5 object-contain" unoptimized />
                  )}
                </div>
                <p className="font-ibm-plex text-5xl font-semibold tracking-[-2px] text-[#1A1A1A]">{m.rate}%</p>
                <p className="text-[14px] leading-[21px] font-medium text-[#1A1A1A]">
                  {definitions[m.denominator]}
                </p>
                <div className="pt-3 border-t border-[#E5E2DC] flex flex-col gap-1">
                  <a
                    href={m.source.url}
                    target="_blank"
                    rel="noopener nofollow"
                    className="text-[13px] font-semibold text-[#1A1A1A] underline decoration-[#D8D3C9] underline-offset-2 hover:decoration-[#FF6D1F]"
                  >
                    {m.source.publisher}, &ldquo;{m.source.title}&rdquo;
                  </a>
                  <span className="text-[12.5px] leading-[19px] text-[#777777]">
                    {tSources(`datasets.${m.source.datasetKey}`)}. {tSources('publishedOn', { date: m.source.published })}
                  </span>
                </div>
              </div>
            ))}
          </div>

          {medians.length > 1 && (
            <div className="mt-5 bg-[#FFF1E8] border border-[#FF6D1F] rounded px-5 py-4">
              <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#1A1A1A] uppercase mb-1.5">
                {tCommon('benchmarks.insightKey')}
              </p>
              <p className="text-[14px] leading-[22px] text-[#555555]">
                {tCommon('benchmarks.insightBody', {
                  platform: name,
                  a: `${medians[0].rate}%`,
                  aBy: word(medians[0].denominator),
                  b: `${medians[1].rate}%`,
                  bBy: word(medians[1].denominator),
                })}
              </p>
            </div>
          )}
        </div>
      </section>

      {/* ------------------------------------------------------- how to work it out */}
      <section className="py-16 px-4 bg-[#FDFCF9]">
        <div className="container mx-auto">
          <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-2">
            {tCommon('howEyebrow')}
          </p>
          <h2 className="font-ibm-plex text-[30px] md:text-[34px] font-semibold tracking-[-0.9px] text-[#1A1A1A] mb-5">
            {t('howTo.title')}
          </h2>
          <p className="font-mono text-[12.5px] leading-[20px] font-medium text-[#1A1A1A] bg-[#FAF7F1] border border-[#E5E2DC] rounded px-4 py-3 mb-5 break-words">
            {t('howTo.formula')}
          </p>
          <div className="space-y-4 text-[15px] leading-[25px] text-[#555555] max-w-3xl">
            {(t.raw('howTo.paragraphs') as string[]).map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </div>
        </div>
      </section>

      <EngagementLeafLinks
        locale={locale}
        exclude={leaf.slug}
        eyebrow={tCommon('others.eyebrow')}
        title={tCommon('others.title')}
      />

      {/* ------------------------------------------------------------- FAQ */}
      <section className="py-16 px-4 bg-[#FDFCF9] border-t border-[#E5E2DC]">
        <div className="container mx-auto">
          <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-2">
            {tCommon('faqEyebrow')}
          </p>
          <h2 className="font-ibm-plex text-[30px] md:text-[34px] font-semibold tracking-[-0.9px] text-[#1A1A1A] mb-7">
            {t('faq.title')}
          </h2>
          <FaqAccordion items={faqs} />
        </div>
      </section>

      <PlatformPages locale={locale} platforms={[leaf.slug as SocialSlug]} />

      <RelatedTools currentTool="engagement-calculator" />
    </ToolLayout>
  );
}

/**
 * Links to every per-platform calculator, plus the hub. Used at the foot of
 * each leaf (without itself) and on the hub (all of them), so the leaves and
 * the hub always link each other both ways.
 */
export function EngagementLeafLinks({
  locale,
  exclude,
  eyebrow,
  title,
  showHub = true,
}: {
  locale: string;
  exclude?: string;
  eyebrow: string;
  title: string;
  showHub?: boolean;
}) {
  const messages = getMessages(locale);
  const tCommon = createTranslator(messages, 'tools.engagementCalculatorLeaf.common');
  const tCalc = createTranslator(messages, 'tools.engagementCalculator.component');
  const tPlatform = createTranslator(messages, 'tools.bestTimeToPost.component');
  const word = (d: string) => tCalc(`denominatorWord.${d}`);
  const others = ENGAGEMENT_LEAVES.filter((l) => l.slug !== exclude);

  return (
    <section className="py-14 px-4 bg-[#FAF7F1] border-t border-[#E5E2DC]">
      <div className="container mx-auto">
        <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-2">
          {eyebrow}
        </p>
        <h2 className="font-ibm-plex text-[26px] font-semibold tracking-[-0.5px] text-[#1A1A1A] mb-6">
          {title}
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {others.map((other) => {
            const otherName = tPlatform(`platforms.${other.platform}`);
            const b = benchmarkFor(other.platform, other.denominator)!;
            const otherLogo = getPlatformLogo(other.platform);
            return (
              <Link
                key={other.slug}
                href={leafPath(other)}
                className="group flex items-center gap-3 bg-[#FDFCF9] border border-[#D8D3C9] rounded px-4 py-3 hover:border-[#FF6D1F] transition-colors"
              >
                {otherLogo && (
                  <Image src={otherLogo} alt="" width={20} height={20} className="w-5 h-5 object-contain shrink-0" unoptimized />
                )}
                <span className="flex-1 min-w-0 flex flex-col">
                  <span className="font-ibm-plex text-[14.5px] font-semibold tracking-[-0.15px] text-[#1A1A1A]">
                    {tCommon('others.leafLabel', { platform: otherName })}
                  </span>
                  <span className="text-[12.5px] text-[#777777]">
                    {tCommon('others.leafSub', { rate: `${b.rate}%`, denominator: word(other.denominator) })}
                  </span>
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 text-[#8C857D] group-hover:text-[#FF6D1F] transition-colors shrink-0" aria-hidden />
              </Link>
            );
          })}
          {showHub && (
            <Link
              href="/tools/engagement-calculator"
              className="group flex items-center gap-3 bg-[#FDFCF9] border border-[#D8D3C9] rounded px-4 py-3 hover:border-[#FF6D1F] transition-colors"
            >
              <Calculator className="w-5 h-5 text-[#FF6D1F] shrink-0" aria-hidden />
              <span className="flex-1 min-w-0 flex flex-col">
                <span className="font-ibm-plex text-[14.5px] font-semibold tracking-[-0.15px] text-[#1A1A1A]">
                  {tCommon('others.hubLabel')}
                </span>
                <span className="text-[12.5px] text-[#777777]">{tCommon('others.hubSub')}</span>
              </span>
              <ArrowUpRight className="w-3.5 h-3.5 text-[#8C857D] group-hover:text-[#FF6D1F] transition-colors shrink-0" aria-hidden />
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}
