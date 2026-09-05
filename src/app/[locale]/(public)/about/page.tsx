import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata, personStructuredData } from '@/lib/seo';
import { StructuredData } from '@/components/seo/structured-data';
import { getMessages, createTranslator } from '@/lib/translations';
import { FounderAbout } from '@/components/about/founder-about';
import { LandingHeader } from '@/components/landing/ai-native/landing-header';
import { LandingFooter } from '@/components/landing/ai-native/landing-footer';

export const revalidate = 3600;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params;
  setRequestLocale(locale);

  const messages = getMessages(locale);
  const t = createTranslator(messages, 'about');

  const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development';

  return generatePageMetadata({
    locale,
    title: String(t('meta.title')),
    description: String(t('meta.description')),
    path: '/about',
    noIndex: isDev,
  });
}

/**
 * Who is behind Antwork.
 *
 * This page exists for identity before it exists for persuasion. Other
 * companies trade as Antwork, and the assistants people ask for recommendations answer from whatever they can tie
 * to a real entity. A named person, a photo, and a `sameAs` set pointing at
 * profiles that already exist elsewhere is the cheapest way to be that entity.
 *
 * The persuasion argument is the same one the contact page makes, one page
 * earlier in the funnel: there is one person here, and he answers.
 */
export default async function AboutPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  // The Person `description` is the page's own opening line rather than a
  // second summary written for crawlers, which is how the two drift apart.
  const messages = getMessages(locale);
  const t = createTranslator(messages, 'about');

  return (
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen">
      <LandingHeader />
      <main>
        <FounderAbout />
      </main>
      <LandingFooter />

      <StructuredData data={[
        personStructuredData({ locale, description: String(t('meta.description')) }),
      ]} />
    </div>
  );
}
