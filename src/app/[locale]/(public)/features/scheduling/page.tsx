import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata, featureStructuredData, faqStructuredData, siteConfig } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import { SchedulingFeature } from '@/components/features/pages/scheduling-feature';
import { StructuredData } from '@/components/seo/structured-data';
import { PLAN_COPY_VARS } from '@/lib/billing/plan-copy-vars';

export const revalidate = 3600;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params;
  setRequestLocale(locale);
  
  const messages = getMessages(locale);
  const t = createTranslator(messages, 'features.scheduling');
  
  const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development';
  
  return generatePageMetadata({
    locale,
    title: String(t('meta.title')),
    description: String(t('meta.description')),
    type: 'feature',
    path: '/features/scheduling',
    noIndex: isDev,
  });
}

export default async function SchedulingFeaturePage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  
  const messages = getMessages(locale);
  const t = createTranslator(messages, 'features.scheduling');
  const tFeatures = createTranslator(messages, 'features');

  const howItWorksSteps = (t.raw('howItWorks.steps') as Array<{ title: string; description: string }>).map((step, index) => ({
    number: index + 1,
    icon: (['Wand2', 'Clock', 'Calendar', 'CheckCircle'] as const)[index],
    title: step.title,
    description: step.description,
  }));

  const highlights = (t.raw('highlights.items') as Array<{ title: string; description: string }>).map((item, index) => ({
    icon: (['Share2', 'Clock', 'Calendar', 'RefreshCw', 'Target', 'Globe'] as const)[index],
    title: item.title,
    description: item.description,
  }));


  const relatedFeatures = [
    {
      slug: 'analytics',
      title: String(tFeatures('list.analytics.title')),
      description: String(tFeatures('list.analytics.description')),
      icon: 'BarChart3' as const,
    },
    {
      slug: 'ai-content',
      title: String(tFeatures('aiContent.hero.title')),
      description: String(tFeatures('list.aiContent.description')),
      icon: 'Wand2' as const,
    },
  ];

  // Answers quote the plans through placeholders, so they are formatted, not read raw.
  const faqItems = (t.raw('faq.items') as Array<{ question: string; answer: string }>).map((item, i) => ({
    question: item.question,
    answer: String(t(`faq.items.${i}.answer`, PLAN_COPY_VARS)),
  }));

  const localePath = locale === 'en' ? '' : `/${locale}`;
  const structuredData = [
    featureStructuredData({
      name: String(t('hero.title')),
      description: String(t('meta.description')),
      url: `${siteConfig.url}${localePath}/features/scheduling`,
      locale,
    }),
    faqStructuredData(faqItems),
  ];

  return (
    <>
      <SchedulingFeature
        locale={locale}
        hero={{
          title: String(t('hero.title')),
          subtitle: String(t('hero.subtitle')),
          cta: String(t('hero.cta')),
        }}
        howItWorks={{
          title: String(t('howItWorks.title')),
          steps: howItWorksSteps,
        }}
        highlights={{
          title: String(t('highlights.title')),
          subtitle: String(t('highlights.subtitle')),
          items: highlights,
        }}
        faq={{ title: String(t('faq.title')), items: faqItems }}
        related={{ title: String(t('related.title')), features: relatedFeatures }}
        cta={{
          title: String(t('cta.title')),
          description: String(t('cta.description')),
          button: String(t('cta.button')),
        }}
      />
      <StructuredData data={structuredData} />
    </>
  );
}
