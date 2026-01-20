import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import { PlatformPageTemplate } from '@/components/platforms/platform-page-template';

export const revalidate = 3600;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params;
  setRequestLocale(locale);
  
  const messages = getMessages(locale);
  const t = createTranslator(messages, 'platforms.linkedin');
  
  const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development';
  
  return generatePageMetadata({
    locale,
    title: String(t('meta.title')),
    description: String(t('meta.description')),
    path: '/platforms/linkedin',
    noIndex: isDev,
  });
}

export default async function LinkedInPlatformPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  
  const messages = getMessages(locale);
  const t = createTranslator(messages, 'platforms.linkedin');

  const features = [
    {
      title: String(t('features.feature1.title')),
      description: String(t('features.feature1.description'))
    },
    {
      title: String(t('features.feature2.title')),
      description: String(t('features.feature2.description'))
    },
    {
      title: String(t('features.feature3.title')),
      description: String(t('features.feature3.description'))
    },
    {
      title: String(t('features.feature4.title')),
      description: String(t('features.feature4.description'))
    },
    {
      title: String(t('features.feature5.title')),
      description: String(t('features.feature5.description'))
    },
    {
      title: String(t('features.feature6.title')),
      description: String(t('features.feature6.description'))
    }
  ];

  const useCases = [
    String(t('useCases.case1')),
    String(t('useCases.case2')),
    String(t('useCases.case3')),
    String(t('useCases.case4')),
    String(t('useCases.case5')),
    String(t('useCases.case6'))
  ];

  const postTypes = [
    String(t('postTypes.type1')),
    String(t('postTypes.type2')),
    String(t('postTypes.type3')),
    String(t('postTypes.type4')),
    String(t('postTypes.type5'))
  ];

  return (
    <PlatformPageTemplate
      platformName="LinkedIn"
      platformIcon="/linkedin-logo.svg"
      tagline={String(t('tagline'))}
      description={String(t('description'))}
      features={features}
      useCases={useCases}
      characterLimit={String(t('characterLimit'))}
      postTypes={postTypes}
      cta={String(t('cta'))}
    />
  );
}
