import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata, faqStructuredData } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import { StructuredData } from '@/components/seo/structured-data';
import ToolLayout from '@/components/tools/tool-layout';
import { ToolFooterAction } from '@/components/tools/tool-cta';
import PlatformPages from '@/components/tools/platform-pages';
import { platformsForTool } from '@/lib/cross-links';
import ToolBreadcrumb from '@/components/tools/tool-breadcrumb';
import RelatedTools from '@/components/tools/related-tools';
import EngagementCalculator from '@/components/tools/engagement-calculator/calculator';
import { SOURCES, platformsWithBenchmark } from '@/components/tools/engagement-calculator/benchmarks';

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
  const t = createTranslator(messages, 'tools.engagementCalculator.meta');

  return generatePageMetadata({
    locale,
    title: t('title'),
    description: t('description'),
    type: 'tool',
    path: '/tools/engagement-calculator',
    noIndex: isDev,
  });
}

export default async function EngagementCalculatorPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const messages = getMessages(locale);
  const t = createTranslator(messages, 'tools.engagementCalculator');
  const tHero = createTranslator(messages, 'tools.engagementCalculator.hero');
  const tFormulas = createTranslator(messages, 'tools.engagementCalculator.formulas');
  const tSources = createTranslator(messages, 'tools.engagementCalculator.sources');
  const tFaq = createTranslator(messages, 'tools.engagementCalculator.about.faq');
  const tCrumb = createTranslator(messages, 'tools.breadcrumb');

  const faqs = tFaq.raw('items') as { question: string; answer: string }[];
  const formulas = tFormulas.raw('items') as {
    name: string; question: string; formula: string; body: string;
  }[];

  // Counted, not typed: the page says how many platforms it can actually score,
  // and YouTube is not one of them because nobody publishes a rate for it.
  const covered = new Set([
    ...platformsWithBenchmark('followers'),
    ...platformsWithBenchmark('reach'),
    ...platformsWithBenchmark('impressions'),
  ]).size;

  return (
    <ToolLayout
      cta={{
        title: t('cta.bottom.title'),
        description: t('cta.bottom.description'),
        action: <ToolFooterAction label={t('cta.bottom.ctaText')} />,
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
              { name: t('title'), href: '/tools/engagement-calculator' },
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
                {tHero('title')}
              </h1>
              <p className="text-base leading-[26px] text-[#555555] max-w-2xl">
                {tHero('description')}
              </p>
            </div>

            <dl className="flex flex-row lg:flex-col gap-x-8 gap-y-2.5 lg:items-end shrink-0">
              {[
                { k: tHero('stats.platformsKey'), v: String(covered) },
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

      <EngagementCalculator />

      {/* ----------------------------------------------------- the formulas */}
      <section className="py-16 px-4 bg-[#FAF7F1] border-y border-[#E5E2DC]">
        <div className="container mx-auto">
          <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-2">
            {tFormulas('eyebrow')}
          </p>
          <h2 className="font-ibm-plex text-[30px] md:text-[34px] font-semibold tracking-[-0.9px] text-[#1A1A1A] mb-7">
            {tFormulas('title')}
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {formulas.map((item, idx) => (
              <div
                key={item.name}
                className={`flex flex-col border-[1.5px] border-[#1A1A1A] rounded shadow-[0px_3px_0px_0px_#525252] overflow-hidden ${
                  idx === 0 ? 'bg-[#FFF1E8]' : 'bg-[#FDFCF9]'
                }`}
              >
                <div className="px-6 pt-5 pb-4">
                  <div className="flex items-center gap-2.5 mb-1.5">
                    <span
                      className={`font-mono text-[10px] font-semibold tracking-[1.4px] ${
                        idx === 0 ? 'text-[#FF6D1F]' : 'text-[#8C857D]'
                      }`}
                    >
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <h3 className="font-ibm-plex text-[19px] font-semibold tracking-[-0.3px] text-[#1A1A1A]">
                      {item.name}
                    </h3>
                  </div>
                  <p className="text-sm leading-[21px] font-medium text-[#555555]">{item.question}</p>
                </div>
                <p
                  className={`px-6 py-3 font-mono text-xs font-medium text-[#1A1A1A] border-y border-[#E5E2DC] ${
                    idx === 0 ? 'bg-[#FDFCF9]' : 'bg-[#FAF7F1]'
                  }`}
                >
                  {item.formula}
                </p>
                <p className="px-6 pt-4 pb-5 text-[13.5px] leading-[21px] text-[#555555]">
                  {item.body}
                </p>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-baseline gap-3 mt-6">
            <span className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#1A1A1A] uppercase">
              {tFormulas('keepSameKey')}
            </span>
            <span className="text-sm leading-[22px] text-[#555555]">{tFormulas('keepSameBody')}</span>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------- the sources */}
      <section className="py-12 px-4 bg-[#FDFCF9]">
        <div className="container mx-auto">
          <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-3">
            {tSources('eyebrow')}
          </p>
          <p className="text-[13.5px] leading-[21px] text-[#555555] max-w-3xl mb-5">
            {tSources('intro')}
          </p>
          <ul className="flex flex-col gap-3 max-w-3xl">
            {SOURCES.map((source) => (
              <li key={source.url} className="text-[13px] leading-[20px] text-[#555555]">
                <a
                  href={source.url}
                  target="_blank"
                  rel="noopener nofollow"
                  className="font-semibold text-[#1A1A1A] underline decoration-[#D8D3C9] underline-offset-2 hover:decoration-[#FF6D1F]"
                >
                  {source.publisher}, &ldquo;{source.title}&rdquo;
                </a>
                <span className="text-[#777777]">
                  {' '}&mdash; {source.dataset}. {tSources('publishedOn', { date: source.published })}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ------------------------------------------------------------- FAQ */}
      <section className="py-16 px-4 bg-[#FAF7F1] border-t border-[#E5E2DC]">
        <div className="container mx-auto">
          <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-2">
            {tFaq('eyebrow')}
          </p>
          <h2 className="font-ibm-plex text-[30px] md:text-[34px] font-semibold tracking-[-0.9px] text-[#1A1A1A] mb-7">
            {tFaq('title')}
          </h2>
          <div className="bg-[#FDFCF9] border-[1.5px] border-[#1A1A1A] rounded shadow-[0px_3px_0px_0px_#525252] overflow-hidden">
            {faqs.map((faq, idx) => (
              <div
                key={idx}
                className="flex flex-col md:flex-row gap-4 md:gap-14 px-7 py-6 border-b border-[#E5E2DC] last:border-b-0"
              >
                <div className="md:w-[430px] shrink-0 flex gap-3.5">
                  <span className="font-mono text-xs font-semibold text-[#FF6D1F] pt-1">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <h3 className="text-[17px] leading-[23px] font-semibold text-[#1A1A1A]">
                    {faq.question}
                  </h3>
                </div>
                <p className="flex-1 text-[15px] leading-[26px] text-[#555555]">{faq.answer}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <PlatformPages locale={locale} platforms={platformsForTool('engagement-calculator')} />


      <RelatedTools currentTool="engagement-calculator" />
    </ToolLayout>
  );
}
