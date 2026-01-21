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
  const t = createTranslator(messages, 'publicSocials.x');
  
  const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development';
  
  return generatePageMetadata({
    locale,
    title: String(t('meta.title')),
    description: String(t('meta.description')),
    path: '/socials/x',
    noIndex: isDev,
  });
}

export default async function xCAPSocialPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  
  const messages = getMessages(locale);
  const t = createTranslator(messages, 'publicSocials.x');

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
      platformName="X"
      platformIcon="/x-logo.svg"
      platformColor="#000000"
      tagline={String(t('tagline'))}
      description={String(t('description'))}
      benefits={benefits}
      useCases={useCases}
      cta={String(t('cta'))}
      mockContent={{
        username: "Antwork",
        handle: "@antwork_ai",
        text: "Just shipped a new feature that saves our team 10+ hours per week on content scheduling. AI-powered cross-platform posting is a game changer. 🚀",
        timestamp: "2 hours ago"
      }}
    />
  );
}
