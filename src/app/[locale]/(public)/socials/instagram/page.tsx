import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import { SocialPlatformPage } from '@/components/socials/social-platform-page';
import { automationClientsForPlatform, getPlatformFacts } from '@/lib/automation-pages';
import { toolsForPlatform } from '@/lib/cross-links';

export const revalidate = 3600;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params;
  setRequestLocale(locale);

  const messages = getMessages(locale);
  const t = createTranslator(messages, 'publicSocials.instagram');

  const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development';

  return generatePageMetadata({
    locale,
    title: String(t('meta.title')),
    description: String(t('meta.description')),
    path: '/socials/instagram',
    noIndex: isDev,
  });
}

export default async function InstagramSocialPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  return (
    <SocialPlatformPage
      slug="instagram"
      automations={automationClientsForPlatform('instagram')}
      tools={toolsForPlatform('instagram')}
      facts={getPlatformFacts('instagram', locale === 'es' ? 'es' : 'en')}
    />
  );
}
