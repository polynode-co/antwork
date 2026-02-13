import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata, featureStructuredData, faqStructuredData, siteConfig } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import { FeaturePageTemplate } from '@/components/features/feature-page-template';
import { StructuredData } from '@/components/seo/structured-data';
import { CampaignWorkflowDemo } from '@/components/features/campaign-workflow-demo';
import { paletteColors } from '@/lib/colors';

export const revalidate = 3600;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params;
  setRequestLocale(locale);

  const messages = getMessages(locale);
  const t = createTranslator(messages, 'features.campaigns');

  const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development';

  return generatePageMetadata({
    locale,
    title: String(t('meta.title')),
    description: String(t('meta.description')),
    path: '/features/campaigns',
    noIndex: isDev,
  });
}

export default async function CampaignsFeaturePage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const messages = getMessages(locale);
  const t = createTranslator(messages, 'features.campaigns');

  const howItWorksSteps = (t.raw('howItWorks.steps') as Array<{ title: string; description: string }>).map((step, index) => ({
    number: index + 1,
    icon: (['Calendar', 'Sparkles', 'Eye', 'Zap'] as const)[index],
    title: step.title,
    description: step.description,
  }));

  const highlights = (t.raw('highlights.items') as Array<{ title: string; description: string }>).map((item, index) => ({
    icon: (['Calendar', 'Globe', 'Zap', 'Shield', 'Clock', 'CheckCircle'] as const)[index],
    title: item.title,
    description: item.description,
    color: [paletteColors.orange, "#3b82f6", "#10b981", "#8b5cf6", "#ec4899", "#f59e0b"][index],
  }));

  const useCases = (t.raw('useCases.cases') as Array<{ title: string; description: string }>).map((useCase, index) => ({
    title: useCase.title,
    description: useCase.description,
    icon: (['Target', 'MessageSquare', 'RefreshCw', 'Sparkles', 'Globe', 'Share2'] as const)[index],
  }));

  const tFeatures = createTranslator(messages, 'features');

  const relatedFeatures = [
    {
      slug: 'ai-content',
      title: String(tFeatures('aiContent.hero.title')),
      description: String(tFeatures('list.aiContent.description')),
      icon: 'Wand2' as const,
    },
    {
      slug: 'brand-dna',
      title: String(tFeatures('brandDna.hero.title')),
      description: String(tFeatures('list.brandDna.description')),
      icon: 'Sparkles' as const,
    },
    {
      slug: 'scheduling',
      title: String(tFeatures('scheduling.hero.title')),
      description: String(tFeatures('list.scheduling.description')),
      icon: 'Calendar' as const,
    },
  ];

  const faqItems = t.raw('faq.items') as Array<{ question: string; answer: string }>;

  const localePath = locale === 'en' ? '' : `/${locale}`;
  const structuredData = featureStructuredData({
    name: String(t('hero.title')),
    description: String(t('meta.description')),
    url: `${siteConfig.url}${localePath}/features/campaigns`,
    locale,
  });

  const faqSchema = faqStructuredData(faqItems);

  return (
    <>
      <FeaturePageTemplate
        heroIcon="Zap"
        heroIconColor={paletteColors.orange}
        heroTitle={String(t('hero.title'))}
        heroSubtitle={String(t('hero.subtitle'))}
        heroCta={String(t('hero.cta'))}
        demoTitle={String(t('demo.title'))}
        demoDescription={String(t('demo.description'))}
        demoComponent={<CampaignWorkflowDemo />}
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
