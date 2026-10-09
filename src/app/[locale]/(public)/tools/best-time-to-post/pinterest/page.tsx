import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata, faqStructuredData } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import { StructuredData } from '@/components/seo/structured-data';
import ToolLayout from '@/components/tools/tool-layout';
import { ToolFooterAction } from '@/components/tools/tool-cta';
import PlatformPages from '@/components/tools/platform-pages';
import RelatedTools from '@/components/tools/related-tools';
import PlatformView from '@/components/tools/best-time-to-post/platform-view';
import OtherPlatforms from '@/components/tools/best-time-to-post/other-platforms';
import ToolBreadcrumb from '@/components/tools/tool-breadcrumb';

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
  const t = createTranslator(messages, 'tools.bestTimeToPostPinterest.meta');

  return generatePageMetadata({
    locale,
    title: t('title'),
    description: t('description'),
    type: 'tool',
    path: '/tools/best-time-to-post/pinterest',
    noIndex: isDev,
  });
}

export default async function BestTimeToPostPinterestPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const messages = getMessages(locale);
  const t = createTranslator(messages, 'tools.bestTimeToPostPinterest');
  const tAbout = createTranslator(messages, 'tools.bestTimeToPostPinterest.about');
  const tPage = createTranslator(messages, 'tools.bestTimeToPost.platformPage');
  const tPlatform = createTranslator(messages, 'tools.bestTimeToPost.component');

  const faqs = tAbout.raw('faq.items') as { question: string; answer: string }[];
  const tips = tAbout.raw('tips.items') as string[];
  const tCrumb = createTranslator(messages, 'tools.breadcrumb');
  const name = tPlatform('platforms.pinterest');

  return (
    <ToolLayout
      cta={{
        title: t('cta.bottom.title'),
        description: t('cta.bottom.description'),
        action: <ToolFooterAction label={t('cta.bottom.ctaText')} />,
      }}
    >
      <StructuredData data={faqStructuredData(faqs)} />

      <PlatformView
        locale={locale}
        platform="pinterest"
        title={t('hero.title')}
        intro={t('hero.description')}
        breadcrumb={
          <ToolBreadcrumb
            locale={locale}
            items={[
              { name: tCrumb('root'), href: '/tools' },
              { name: tCrumb('bestTime'), href: '/tools/best-time-to-post' },
              { name, href: '/tools/best-time-to-post/pinterest' },
            ]}
          />
        }
      />

      {/* Why this shape, beside what to do about it. */}
      <section className="py-16 px-4 bg-[#FDFCF9]">
        <div className="container mx-auto flex flex-col lg:flex-row gap-12 lg:gap-20">
          <div className="flex-1 min-w-0">
            <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-3">
              {tPage('behaves.eyebrow')}
            </p>
            <h2 className="font-ibm-plex text-[30px] font-semibold tracking-[-0.6px] text-[#1A1A1A] mb-4">
              {tPage('behaves.title', { platform: name })}
            </h2>
            <div className="space-y-4 text-[15px] leading-[25px] text-[#555555]">
              <p>{tAbout('whatIs.paragraph1')}</p>
              <p>{tAbout('whatIs.paragraph2')}</p>
            </div>
          </div>

          <div className="w-full lg:w-[520px] shrink-0 bg-[#FAF7F1] border border-[#D8D3C9] rounded overflow-hidden self-start">
            <p className="font-mono text-[9.5px] font-semibold tracking-[1.2px] text-[#8C857D] uppercase px-6 pt-4 pb-3.5 border-b border-[#D8D3C9]">
              {tPage('behaves.tipsLabel')}
            </p>
            {tips.map((tip, idx) => (
              <div
                key={idx}
                className="flex gap-3.5 px-6 py-3.5 border-b border-[#E5E2DC] last:border-b-0"
              >
                <span className="font-mono text-[10.5px] font-semibold tracking-[0.6px] text-[#FF6D1F] pt-0.5">
                  {String(idx + 1).padStart(2, '0')}
                </span>
                <p className="flex-1 text-[13.5px] leading-[21px] text-[#1A1A1A]">{tip}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <OtherPlatforms locale={locale} current="pinterest" />

      {/* FAQ */}
      <section className="py-16 px-4 bg-[#FDFCF9]">
        <div className="container mx-auto">
          <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-2">
            {tPage('faqEyebrow')}
          </p>
          <h2 className="font-ibm-plex text-[30px] font-semibold tracking-[-0.6px] text-[#1A1A1A] mb-7">
            {tPage('faqTitle', { platform: name })}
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

      <PlatformPages locale={locale} platforms={['pinterest']} />


      <RelatedTools currentTool="best-time-to-post" />
    </ToolLayout>
  );
}
