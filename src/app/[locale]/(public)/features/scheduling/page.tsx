import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata, featureStructuredData, faqStructuredData, siteConfig } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import { FeaturePageTemplate } from '@/components/features/feature-page-template';
import { StructuredData } from '@/components/seo/structured-data';
import { SchedulingDemo } from '@/components/features/scheduling-demo';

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
    color: ["#ff6d1f", "#10b981", "#3b82f6", "#8b5cf6", "#f59e0b", "#ec4899"][index],
  }));

  const useCases = (t.raw('useCases.cases') as Array<{ title: string; description: string }>).map((useCase, index) => ({
    title: useCase.title,
    description: useCase.description,
    icon: (['Users', 'Zap', 'Target', 'Sparkles', 'Globe', 'Calendar'] as const)[index],
  }));

  const relatedFeatures = [
    {
      slug: 'brand-dna',
      title: String(tFeatures('brandDna.hero.title')),
      description: String(tFeatures('list.brandDna.description')),
      icon: 'Sparkles' as const,
    },
    {
      slug: 'ai-content',
      title: String(tFeatures('aiContent.hero.title')),
      description: String(tFeatures('list.aiContent.description')),
      icon: 'Wand2' as const,
    },
  ];

  const faqItems = t.raw('faq.items') as Array<{ question: string; answer: string }>;

  const localePath = locale === 'en' ? '' : `/${locale}`;
  const structuredData = featureStructuredData({
    name: String(t('hero.title')),
    description: String(t('meta.description')),
    url: `${siteConfig.url}${localePath}/features/scheduling`,
    locale,
  });

  const faqSchema = faqStructuredData(faqItems);

  return (
    <>
      <FeaturePageTemplate
        heroIcon="Calendar"
        heroIconColor="#3b82f6"
        heroTitle={String(t('hero.title'))}
        heroSubtitle={String(t('hero.subtitle'))}
        heroCta={String(t('hero.cta'))}
        demoTitle={String(t('demo.title'))}
        demoDescription={String(t('demo.description'))}
        demoComponent={<SchedulingDemo />}
        howItWorksTitle={String(t('howItWorks.title'))}
        howItWorksSteps={howItWorksSteps}
        highlightsTitle={String(t('highlights.title'))}
        highlightsSubtitle={String(t('highlights.subtitle'))}
        highlights={highlights}
        useCasesTitle={String(t('useCases.title'))}
        useCasesSubtitle={String(t('useCases.subtitle'))}
        useCases={useCases}
        faqTitle={String(t('faq.title'))}
        faqItems={faqItems}
        relatedFeaturesTitle={String(t('related.title'))}
        relatedFeatures={relatedFeatures}
        ctaTitle={String(t('cta.title'))}
        ctaDescription={String(t('cta.description'))}
        ctaButton={String(t('cta.button'))}
      />
      <StructuredData data={structuredData} />
      <StructuredData data={faqSchema} />
    </>
  );
}
