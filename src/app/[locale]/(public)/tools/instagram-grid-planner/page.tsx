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
import { FaqAccordion } from '@/components/marketing/faq-section';
import InstagramGridPlanner from '@/components/tools/instagram-grid-planner/planner';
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
  const t = createTranslator(messages, 'tools.instagramGridPlanner.meta');

  return generatePageMetadata({
    locale,
    title: t('title'),
    description: t('description'),
    type: 'tool',
    path: '/tools/instagram-grid-planner',
    noIndex: isDev,
  });
}

/**
 * Instagram grid planner, built 2026-10-12 for the free tools.
 *
 * DataForSEO US, Sep 2026: "instagram grid maker" 6,600 a month at KD 13,
 * "instagram grid planner" 720 at KD 18, "instagram feed preview" 210. The
 * results are small tool sites, with Canva at #5. Planning a grid is planning
 * a posting order, so the result CTA hands that order to the reader's AI.
 *
 * Runs entirely in the browser (see `planner.tsx`): the page says nothing is
 * uploaded, and that has to stay true.
 */
export default async function InstagramGridPlannerPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const messages = getMessages(locale);
  const t = createTranslator(messages, 'tools.instagramGridPlanner');
  const tHero = createTranslator(messages, 'tools.instagramGridPlanner.hero');
  const tFaq = createTranslator(messages, 'tools.instagramGridPlanner.faq');
  const tCrumb = createTranslator(messages, 'tools.breadcrumb');
  // Answers quote the plans through placeholders, so they are formatted, not read raw.
  const faqs = (tFaq.raw('items') as { question: string; answer: string }[]).map((item, i) => ({
    question: item.question,
    answer: String(tFaq(`items.${i}.answer`, PLAN_COPY_VARS)),
  }));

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
              { name: t('title'), href: '/tools/instagram-grid-planner' },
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
                { k: tHero('stats.gridKey'), v: tHero('stats.gridValue') },
                { k: tHero('stats.signupKey'), v: tHero('stats.signupValue') },
                { k: tHero('stats.uploadsKey'), v: tHero('stats.uploadsValue') },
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

      <InstagramGridPlanner />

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

      <RelatedTools currentTool="instagram-grid-planner" />
    </ToolLayout>
  );
}
