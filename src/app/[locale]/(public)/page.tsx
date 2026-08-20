import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import { StructuredData } from '@/components/seo/structured-data';
import { organizationStructuredData, softwareApplicationStructuredData, webSiteStructuredData } from '@/lib/seo';
import { LandingHeader } from '@/components/landing/ai-native/landing-header';
import { Hero } from '@/components/landing/ai-native/hero';
import { VideoShowcase } from '@/components/landing/ai-native/video-showcase';
import { HowItWorks } from '@/components/landing/ai-native/how-it-works';
import { FeatureGrid } from '@/components/landing/ai-native/feature-grid';
import { SolutionsGrid } from '@/components/landing/ai-native/solutions-grid';
import { HashScroll } from '@/components/landing/ai-native/hash-scroll';
import { WallOfLove } from '@/components/landing/ai-native/wall-of-love';
import { Pricing } from '@/components/landing/ai-native/pricing';
import { Faq } from '@/components/landing/ai-native/faq';
import { LandingFooter } from '@/components/landing/ai-native/landing-footer';

export const revalidate = 3600;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)

  const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development'

  return generatePageMetadata({
    locale,
    path: '',
    noIndex: isDev,
  })
}

export default async function LandingPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale);

  return (
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen">
      <HashScroll />
      <LandingHeader />
      <main>
        <Hero />
        <VideoShowcase />
        <HowItWorks />
        <SolutionsGrid />
        <FeatureGrid />
        <WallOfLove />
        <Pricing />
        <Faq />
      </main>
      <LandingFooter />

      <StructuredData data={[
        organizationStructuredData(locale),
        softwareApplicationStructuredData(locale),
        webSiteStructuredData(locale),
      ]} />
    </div>
  );
}
