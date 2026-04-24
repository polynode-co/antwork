import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import { StructuredData } from '@/components/seo/structured-data';
import { organizationStructuredData, softwareApplicationStructuredData } from '@/lib/seo';
import { LandingHeader } from '@/components/landing/ai-native/landing-header';
import { Hero } from '@/components/landing/ai-native/hero';
import { Demo } from '@/components/landing/ai-native/demo';
import { Pain } from '@/components/landing/ai-native/pain';
import { AhaMoment } from '@/components/landing/ai-native/aha-moment';
import { HowItWorks } from '@/components/landing/ai-native/how-it-works';
import { Integrations } from '@/components/landing/ai-native/integrations';
import { PromptExamples } from '@/components/landing/ai-native/prompt-examples';
import { Testimonials } from '@/components/landing/ai-native/testimonials';
import { Stats } from '@/components/landing/ai-native/stats';
import { FinalCta } from '@/components/landing/ai-native/final-cta';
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
      <LandingHeader />
      <main>
        <Hero />
        <Demo />
        <Pain />
        <AhaMoment />
        <HowItWorks />
        <Integrations />
        <PromptExamples />
        <Testimonials />
        <Stats />
        <FinalCta />
      </main>
      <LandingFooter />

      <StructuredData data={[
        organizationStructuredData(locale),
        softwareApplicationStructuredData(locale),
      ]} />
    </div>
  );
}
