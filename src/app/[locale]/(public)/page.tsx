import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import { StructuredData } from '@/components/seo/structured-data';
import { organizationStructuredData, softwareApplicationStructuredData } from '@/lib/seo';
import TerminalHero from '@/components/landing/terminal/terminal-hero';
import HowItWorks from '@/components/landing/terminal/how-it-works';
import McpToolsGrid from '@/components/landing/terminal/mcp-tools-grid';
import IntegrationsSection from '@/components/landing/terminal/integrations-section';
import FinalCta from '@/components/landing/terminal/final-cta';
import McpConnectSection from '@/components/landing/terminal/mcp-connect-section';

// Enable ISR for caching benefits without build-time rendering issues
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
    <div className="bg-[#0A0A0A] min-h-screen">
      <TerminalHero />
      <McpConnectSection />
      <HowItWorks />
      <IntegrationsSection />
      <McpToolsGrid />
      <FinalCta />

      <StructuredData data={[
        organizationStructuredData(locale),
        softwareApplicationStructuredData(locale),
      ]} />
    </div>
  );
}
