import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata, faqStructuredData } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import { StructuredData } from '@/components/seo/structured-data';
import ToolLayout from '@/components/tools/tool-layout';
import { ToolFooterAction } from '@/components/tools/tool-cta';
import ToolBreadcrumb from '@/components/tools/tool-breadcrumb';
import RelatedTools from '@/components/tools/related-tools';
import PlatformPages from '@/components/tools/platform-pages';
import { FaqAccordion } from '@/components/marketing/faq-section';
import ThreadMaker from '@/components/tools/thread-maker/thread-maker';
import { X_LIMIT } from '@/components/tools/thread-maker/split';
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
  const t = createTranslator(messages, 'tools.threadMaker.meta');

  return generatePageMetadata({
    locale,
    title: t('title'),
    description: t('description'),
    type: 'tool',
    path: '/tools/thread-maker',
    noIndex: isDev,
  });
}

/**
 * X thread maker, built 2026-10-12 for the free tools.
 *
 * "thread maker" is 1,000 US searches a month, "twitter thread maker" 110,
 * and the splitting already existed inside the character counter, which only
 * offered it once a draft ran over. This page leads with it. The split lives in
 * `thread-maker/split.ts` so the two pages cannot drift apart.
 */
export default async function ThreadMakerPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const messages = getMessages(locale);
  const t = createTranslator(messages, 'tools.threadMaker');
  const tHero = createTranslator(messages, 'tools.threadMaker.hero');
  const tRules = createTranslator(messages, 'tools.threadMaker.rules');
  const tFaq = createTranslator(messages, 'tools.threadMaker.faq');
  const tCrumb = createTranslator(messages, 'tools.breadcrumb');
  const faqs = tFaq.raw('items') as { question: string; answer: string }[];
  const rules = tRules.raw('items') as { title: string; body: string }[];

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
              { name: t('title'), href: '/tools/thread-maker' },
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
                {tHero('description', { limit: X_LIMIT })}
              </p>
            </div>

            <dl className="flex flex-row flex-wrap lg:flex-col gap-x-8 gap-y-2.5 lg:items-end shrink-0">
              {[
                { k: tHero('stats.limitKey'), v: tHero('stats.limitValue', { limit: X_LIMIT }) },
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

      <ThreadMaker />

      {/* ------------------------------------------------------- how it splits */}
      <section className="py-16 px-4 bg-[#FAF7F1] border-y border-[#E5E2DC]">
        <div className="container mx-auto">
          <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-2">
            {tRules('eyebrow')}
          </p>
          <h2 className="font-ibm-plex text-[30px] md:text-[34px] font-semibold tracking-[-0.9px] text-[#1A1A1A] mb-7">
            {tRules('title')}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {rules.map((rule, idx) => (
              <div
                key={rule.title}
                className={`border-[1.5px] border-[#1A1A1A] rounded shadow-[0px_3px_0px_0px_#525252] px-6 py-5 ${
                  idx === 0 ? 'bg-[#FFF1E8]' : 'bg-[#FDFCF9]'
                }`}
              >
                <div className="flex items-center gap-2.5 mb-2">
                  <span
                    className={`font-mono text-[10px] font-semibold tracking-[1.4px] ${
                      idx === 0 ? 'text-[#FF6D1F]' : 'text-[#8C857D]'
                    }`}
                  >
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <h3 className="font-ibm-plex text-[19px] font-semibold tracking-[-0.3px] text-[#1A1A1A]">
                    {rule.title}
                  </h3>
                </div>
                <p className="text-[13.5px] leading-[21px] text-[#555555]">
                  {rule.body}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="py-16 px-4 bg-[#FDFCF9]">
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

      <PlatformPages locale={locale} platforms={['x']} />

      <RelatedTools currentTool="thread-maker" />
    </ToolLayout>
  );
}
