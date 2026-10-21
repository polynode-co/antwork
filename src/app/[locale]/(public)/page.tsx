import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import { StructuredData } from '@/components/seo/structured-data';
import { organizationStructuredData, personStructuredData, softwareApplicationStructuredData, webSiteStructuredData } from '@/lib/seo';
import { LandingHeader } from '@/components/landing/ai-native/landing-header';
import { DEMO_VIDEO_SRC } from '@/components/landing/ai-native/demo-video';
import { HashScroll } from '@/components/landing/ai-native/hash-scroll';
import { LandingFooter } from '@/components/landing/ai-native/landing-footer';
import { LandingAnnouncement, LandingV5, landingFooterCta } from '@/components/landing/v5/landing-v5';
import { IntlScope } from '@/i18n/intl-scope';

// Prerendered like the other public pages. It was rendered per request while
// it carried the Firestore-backed wall of testimonials, which this page no
// longer has.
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
    <IntlScope scope="home" locale={locale}>
      <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen">
        <HashScroll />
        <LandingAnnouncement locale={locale} />
        <LandingHeader />
        <main>
          <LandingV5 locale={locale} />
        </main>
        <LandingFooter variant="grid" cta={landingFooterCta(locale)} />

        <StructuredData data={[
          organizationStructuredData(locale),
          // Resolves the `founder` @id the Organization above points at. Without
          // it that reference dangles on this page — see personStructuredData.
          personStructuredData({ locale }),
          softwareApplicationStructuredData(locale),
          webSiteStructuredData(locale),
        ]} />
      </div>
    </IntlScope>
  );
}
