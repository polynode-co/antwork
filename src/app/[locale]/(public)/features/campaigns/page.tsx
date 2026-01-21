import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata, siteConfig } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import { StructuredData } from '@/components/seo/structured-data';
import { CampaignsPageContent } from '@/components/features/campaigns-page-content';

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

  const localePath = locale === 'en' ? '' : `/${locale}`;
  
  // Structured data for SEO
  const structuredData = {
    "@context": "https://schema.org",
    "@type": "SoftwareFeature",
    "name": String(t('hero.title')),
    "description": String(t('meta.description')),
    "featureList": [
      "AI-powered content generation for campaigns",
      "Multi-platform post scheduling",
      "Automatic date calculation based on frequency",
      "Draft review and approval workflow",
      "Brand DNA integration for consistent voice",
      "Flexible posting frequencies (daily, weekly, bi-weekly, monthly)",
      "Bulk post generation and scheduling",
      "Platform-optimized content"
    ],
    "url": `${siteConfig.url}${localePath}/features/campaigns`,
    "applicationCategory": "BusinessApplication",
    "applicationSubCategory": "Social Media Management",
    "operatingSystem": "Web",
    "offers": {
      "@type": "Offer",
      "category": "Premium Feature",
      "availability": "https://schema.org/InStock"
    }
  };

  return (
    <>
      <CampaignsPageContent />
      <StructuredData data={structuredData} />
    </>
  );
}
