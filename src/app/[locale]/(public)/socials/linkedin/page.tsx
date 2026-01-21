import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import { SocialPageTemplate } from '@/components/socials/social-page-template';

export const revalidate = 3600;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params;
  setRequestLocale(locale);
  
  const messages = getMessages(locale);
  const t = createTranslator(messages, 'publicSocials.linkedin');
  
  const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development';
  
  return generatePageMetadata({
    locale,
    title: String(t('meta.title')),
    description: String(t('meta.description')),
    path: '/socials/linkedin',
    noIndex: isDev,
  });
}

export default async function linkedinCAPSocialPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  
  const messages = getMessages(locale);
  const t = createTranslator(messages, 'publicSocials.linkedin');

  const benefits = [
    {
      title: String(t('benefits.benefit1.title')),
      description: String(t('benefits.benefit1.description'))
    },
    {
      title: String(t('benefits.benefit2.title')),
      description: String(t('benefits.benefit2.description'))
    },
    {
      title: String(t('benefits.benefit3.title')),
      description: String(t('benefits.benefit3.description'))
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

  return (
    <SocialPageTemplate
      platformName="LinkedIn"
      platformIcon="/linkedin-logo.svg"
      platformColor="#0077B5"
      tagline={String(t('tagline'))}
      description={String(t('description'))}
      benefits={benefits}
      useCases={useCases}
      cta={String(t('cta'))}
      mockContent={{
        username: "Antwork",
        handle: "@antwork",
        text: "Excited to share our latest insights on AI-driven content strategy. We've analyzed 10,000+ posts to understand what truly drives professional engagement. Key findings in the comments below. 💡",
        timestamp: "3 hours ago"
      }}
    />
  );
}
