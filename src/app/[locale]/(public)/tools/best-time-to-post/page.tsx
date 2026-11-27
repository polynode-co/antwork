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
import RelatedTools from '@/components/tools/related-tools';
import BestTimeHub from '@/components/tools/best-time-to-post/best-time-hub';
import ToolBreadcrumb from '@/components/tools/tool-breadcrumb';
import DataSources from '@/components/tools/best-time-to-post/data-sources';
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
  const t = createTranslator(messages, 'tools.bestTimeToPost.meta');

  return generatePageMetadata({
    locale,
    title: t('title'),
    description: t('description'),
    type: 'tool',
    path: '/tools/best-time-to-post',
    noIndex: isDev,
  });
}

export default async function BestTimeToPostPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const messages = getMessages(locale);
  const t = createTranslator(messages, 'tools.bestTimeToPost');
  const tAbout = createTranslator(messages, 'tools.bestTimeToPost.about');
  const tCrumb = createTranslator(messages, 'tools.breadcrumb');

  const faqs = tAbout.raw('faq.items') as { question: string; answer: string }[];
  const tips = tAbout.raw('tips.items') as { title: string; body: string }[];
  const steps = tAbout.raw('test.steps') as { title: string; body: string }[];

  return (
    <ToolLayout
      cta={{
        title: t('cta.bottom.title'),
        description: t('cta.bottom.description', PLAN_COPY_VARS),
        action: <ToolFooterAction label={t('cta.bottom.ctaText')} />,
      }}
    >
      <StructuredData data={faqStructuredData(faqs)} />

      <BestTimeHub
        locale={locale}
        breadcrumb={
          <ToolBreadcrumb
            locale={locale}
            className="mb-6"
            items={[
              { name: tCrumb('root'), href: '/tools' },
              { name: tCrumb('bestTime'), href: '/tools/best-time-to-post' },
            ]}
          />
        }
      />

      <DataSources locale={locale} />

      {/* Prose answer to the head query. Not in the redesign, kept deliberately:
          it is the only place the page answers "when is the best time to post"
          in sentences rather than in a table. */}
      <section className="py-14 px-4 bg-[#FDFCF9]">
        <div className="container mx-auto">
          <div className="max-w-3xl space-y-4 text-[#555555]">
            <h2 className="font-ibm-plex text-[30px] font-semibold tracking-[-0.6px] text-[#1A1A1A] mb-2">
              {tAbout('whatIs.title')}
            </h2>
            <p>{tAbout('whatIs.paragraph1')}</p>
            <p>{tAbout('whatIs.paragraph2')}</p>
          </div>
        </div>
      </section>

      {/* Four things that matter more than the exact minute */}
      <section className="py-16 px-4 bg-[#FAF7F1] border-y border-[#E5E2DC]">
        <div className="container mx-auto">
          <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-2">
            {tAbout('tips.eyebrow')}
          </p>
          <h2 className="font-ibm-plex text-[30px] font-semibold tracking-[-0.6px] text-[#1A1A1A] mb-7">
            {tAbout('tips.title')}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {tips.map((tip, idx) => (
              <div
                key={idx}
                className="bg-[#FDFCF9] border border-[#D8D3C9] rounded px-5 py-5 flex flex-col gap-3"
              >
                <span className="font-mono text-[11px] font-semibold tracking-[1px] text-[#FF6D1F]">
                  {String(idx + 1).padStart(2, '0')}
                </span>
                <h3 className="font-ibm-plex text-base font-semibold tracking-[-0.2px] leading-5 text-[#1A1A1A]">
                  {tip.title}
                </h3>
                <p className="text-[13.5px] leading-[21px] text-[#555555]">{tip.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How to test your own time. It used to sit on every network page,
          word for word, which is most of what made those eight pages
          near-duplicates; it answers the same way for every network, so it
          lives here once (#3507). */}
      <section className="py-16 px-4 bg-[#FDFCF9]">
        <div className="container mx-auto">
          <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-2">
            {tAbout('test.eyebrow')}
          </p>
          <h2 className="font-ibm-plex text-[26px] sm:text-[30px] font-semibold tracking-[-0.6px] text-[#1A1A1A] mb-3">
            {tAbout('test.title')}
          </h2>
          <p className="text-[14.5px] leading-[23px] text-[#555555] max-w-3xl mb-7">{tAbout('test.sub')}</p>
          <ol className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {steps.map((step, idx) => (
              <li
                key={step.title}
                className="bg-[#FAF7F1] border border-[#D8D3C9] rounded px-5 py-5 flex gap-3 lg:flex-col lg:gap-2.5"
              >
                <span className="font-mono text-[10.5px] font-semibold tracking-[0.6px] text-[#FF6D1F] pt-1 lg:pt-0">
                  {String(idx + 1).padStart(2, '0')}
                </span>
                <div className="flex-1 min-w-0">
                  <p className="font-ibm-plex text-[17px] font-semibold text-[#1A1A1A] mb-1.5">{step.title}</p>
                  <p className="text-[13.5px] leading-[21px] text-[#555555]">{step.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* FAQ */}
      <section className="py-16 px-4 bg-[#FAF7F1] border-t border-[#E5E2DC]">
        <div className="container mx-auto">
          <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-2">
            {tAbout('faq.eyebrow')}
          </p>
          <h2 className="font-ibm-plex text-[30px] font-semibold tracking-[-0.6px] text-[#1A1A1A] mb-7">
            {tAbout('faq.title')}
          </h2>
          <FaqAccordion items={faqs} />
        </div>
      </section>

      <PlatformPages locale={locale} platforms={platformsForTool('best-time-to-post')} />


      <RelatedTools currentTool="best-time-to-post" />
    </ToolLayout>
  );
}
