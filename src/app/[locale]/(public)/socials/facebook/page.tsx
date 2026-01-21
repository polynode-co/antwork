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
  const t = createTranslator(messages, 'publicSocials.facebook');
  
  const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development';
  
  return generatePageMetadata({
    locale,
    title: String(t('meta.title')),
    description: String(t('meta.description')),
    path: '/socials/facebook',
    noIndex: isDev,
  });
}

export default async function facebookCAPSocialPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  
  const messages = getMessages(locale);
  const t = createTranslator(messages, 'publicSocials.facebook');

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
      platformName="Facebook"
      platformIcon="/facebook-logo.svg"
      platformColor="#1877F2"
      tagline={String(t('tagline'))}
      description={String(t('description'))}
      benefits={benefits}
      useCases={useCases}
      cta={String(t('cta'))}
      mockContent={{
        username: "Antwork",
        handle: "antwork",
        text: "We're thrilled to announce that Antwork now supports even more automation features! Manage your community, schedule posts, and engage with your audience—all from one powerful dashboard. 🎉",
        timestamp: "4 hours ago"
      }}
    />
  );
}
