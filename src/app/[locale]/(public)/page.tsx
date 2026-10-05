import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import { StructuredData } from '@/components/seo/structured-data';
import { organizationStructuredData, personStructuredData, softwareApplicationStructuredData, webSiteStructuredData } from '@/lib/seo';
import { LandingHeader } from '@/components/landing/ai-native/landing-header';
import { Hero } from '@/components/landing/ai-native/hero';
import { VideoShowcase } from '@/components/landing/ai-native/video-showcase';
import { DEMO_VIDEO_SRC } from '@/components/landing/ai-native/demo-video';
import { HowItWorks } from '@/components/landing/ai-native/how-it-works';
import { FeatureGrid } from '@/components/landing/ai-native/feature-grid';
import { SolutionsGrid } from '@/components/landing/ai-native/solutions-grid';
import { HashScroll } from '@/components/landing/ai-native/hash-scroll';
import { WallOfLove } from '@/components/landing/ai-native/wall-of-love';
import { Pricing } from '@/components/landing/ai-native/pricing';
import { Faq } from '@/components/landing/ai-native/faq';
import { LandingFooter } from '@/components/landing/ai-native/landing-footer';

// Rendered per request, deliberately, while every other public page is
// prerendered (#796). `WallOfLove` reads Firestore during render. A build-time
// render runs inside the Docker build, which is given no Google credentials,
// and `getWallTestimonials` turns that failure into an empty wall. ISR would
// then serve the empty copy on the first hit to every cold Cloud Run instance
// (min instances is 0). Move the wall off the server render before turning
// this back into `revalidate`.
export const dynamic = 'force-dynamic';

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
    // The product video, so a share of the landing page can play it in the
    // post rather than showing a still. 1920x1080 is the render size, fixed
    // by the storyboard.
    video: { url: DEMO_VIDEO_SRC, width: 1920, height: 1080 },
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
        // Resolves the `founder` @id the Organization above points at. Without
        // it that reference dangles on this page — see personStructuredData.
        personStructuredData({ locale }),
        softwareApplicationStructuredData(locale),
        webSiteStructuredData(locale),
      ]} />
    </div>
  );
}
