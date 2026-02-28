import React from 'react';
import Image from 'next/image';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import { StructuredData } from '@/components/seo/structured-data';
import { organizationStructuredData, softwareApplicationStructuredData, faqStructuredData } from '@/lib/seo';
import FounderSection from '@/components/landing/founder-section';
import WebsiteInputCta from '@/components/landing/website-input-cta';
import { FAQAccordion } from '@/components/landing/faq-accordion';
import CrossPostingSection from '@/components/landing/cross-posting-section';
import AgentSection from '@/components/landing/agent-section';
import AllFeaturesGrid from '@/components/landing/all-features-grid';
import BrandedVisualsSection from '@/components/landing/branded-visuals-section';
import AgentFlowSection from '@/components/landing/agent-flow-section';
import { RotatingText } from '@/components/ui/rotating-text';
import { AntHead } from '@/components/ui/ant-head';
import dynamicImport from 'next/dynamic';

// Only lazy load the pricing section (furthest below fold)
const PricingSection = dynamicImport(() => import('@/components/landing/pricing-section').then(mod => ({ default: mod.PricingSection })), {
  loading: () => <div className="min-h-screen" />,
  ssr: true,
});

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

const Hero = ({ title, subtitle, children, className }: { title: React.ReactNode, subtitle?: string, children?: React.ReactNode, className?: string }) => (
  <section className={`min-h-screen flex flex-col items-center justify-start text-center pt-32 md:pt-40 ${className || ''}`}>
    <div className="w-full flex flex-col items-center justify-center px-4">
      <div className="mb-3 md:mb-4">{title}</div>
      {subtitle && <p className="text-lg md:text-xl mt-4">{subtitle}</p>}
      <div className="mt-2 md:mt-4">{children}</div>
    </div>
  </section>
);

// Use dynamic rendering to ensure locale headers are available
// Enable ISR for caching benefits without build-time rendering issues
export const revalidate = 3600; // Cache for 1 hour with on-demand revalidation

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  
  // Set the locale for this request
  setRequestLocale(locale)
  
  const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development'
  
  return generatePageMetadata({
    locale,
    // Use seo.ts defaults for both title and description (keyword-optimized)
    // H1 (hero.title) and visible subtitle (hero.subtitle) stay user-friendly
    path: '', // Root path - generatePageMetadata will add locale prefix automatically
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
  
  const messages = getMessages(locale);
  const t = createTranslator(messages, 'landing');
  const tFAQ = createTranslator(messages, 'landing.faq');
  
  // Get hero audiences for rotating text
  const heroAudiences = t.raw('hero.titleAudiences') as string[];

  // Get FAQs from translations
  const faqs = tFAQ.raw('questions') as Array<{
    question: string;
    answer: string;
    popular?: boolean;
  }>;

  return (
    <>
      <div className="relative bg-palette-dark overflow-hidden">
        <Hero
          title={
            <div className="flex flex-col space-y-4 md:space-y-6" id="hero">
              {/* Scattered Ants Decoration - Hidden on mobile, lazy loaded */}
              <div className="hidden md:block absolute inset-0 pointer-events-none overflow-hidden">
                <Image src="/logo.svg" alt="" width={40} height={40} className="absolute top-[10%] left-[15%] opacity-10 transform -rotate-12 brightness-0 invert" loading="lazy" />
                <Image src="/logo.svg" alt="" width={30} height={30} className="absolute top-[25%] right-[20%] opacity-8 transform rotate-45 brightness-0 invert" loading="lazy" />
                <Image src="/logo.svg" alt="" width={35} height={35} className="absolute bottom-[30%] left-[10%] opacity-12 transform rotate-12 brightness-0 invert" loading="lazy" />
                <Image src="/logo.svg" alt="" width={25} height={25} className="absolute top-[40%] right-[15%] opacity-10 transform -rotate-30 brightness-0 invert" loading="lazy" />
                <Image src="/logo.svg" alt="" width={45} height={45} className="absolute bottom-[15%] right-[25%] opacity-8 transform rotate-20 brightness-0 invert" loading="lazy" />
                <Image src="/logo.svg" alt="" width={28} height={28} className="absolute top-[60%] left-[25%] opacity-10 transform -rotate-15 brightness-0 invert" loading="lazy" />
                <Image src="/logo.svg" alt="" width={32} height={32} className="absolute top-[15%] left-[8%] opacity-8 transform rotate-60 brightness-0 invert" loading="lazy" />
                <Image src="/logo.svg" alt="" width={38} height={38} className="absolute bottom-[40%] right-[10%] opacity-12 transform -rotate-25 brightness-0 invert" loading="lazy" />
              </div>
              
              {/* Agent identity — AntHead */}
              <div className="flex justify-center mb-2 md:mb-4 relative z-10 animate-fadeIn">
                <div className="relative">
                  <div className="absolute inset-0 bg-palette-orange/15 rounded-full blur-2xl scale-150" />
                  <AntHead size="xl" animate className="w-16 h-16 sm:w-20 sm:h-20 md:w-24 md:h-24 text-palette-orange relative z-10" />
                </div>
              </div>
              <h1 className="text-3xl sm:text-4xl md:text-5xl lg:text-6xl font-black text-palette-cream leading-tight animate-fadeIn relative z-10 px-4 max-w-4xl mx-auto">
                {t('hero.title')}
                <RotatingText words={heroAudiences} className="text-palette-orange" />
              </h1>
              <p className="text-base sm:text-lg md:text-2xl text-palette-cream/70 max-w-2xl mx-auto leading-relaxed font-medium relative z-10 px-4 mt-3 md:mt-4">
                {t('hero.subtitle')}
              </p>
            </div>
          }
          subtitle=""
          className="relative z-20 bg-transparent"
        >
          <div className="flex flex-col items-center gap-2 md:gap-3 mt-1 md:mt-2">
            {/* Social Media Platform Icons - De-emphasized */}
            <div className="flex flex-col items-center gap-3 md:gap-4 mb-4 md:mb-6 w-full">
              <p className="text-palette-cream/70 font-normal text-xs md:text-sm tracking-wide">{t('hero.platforms')}</p>
              <div className="w-full max-w-5xl mx-auto flex items-center justify-center">
                <div className="flex flex-wrap justify-center items-center gap-2 sm:gap-5 md:gap-6 lg:gap-8">
                  {[
                    { name: "LinkedIn", logo: "/linkedin-logo.svg" },
                    { name: "X", logo: "/x-logo.svg" },
                    { name: "YouTube", logo: "/youtube-logo.svg" },
                    { name: "Facebook", logo: "/facebook-logo.svg" },
                    { name: "Threads", logo: "/threads-logo.webp" },
                    { name: "Instagram", logo: "/instagram-logo.svg" },
                    { name: "TikTok", logo: "/tiktok-logo.svg" },
                    { name: "Pinterest", logo: "/pinterest-logo.svg" },
                  ].map((platform, index) => {
                    // Threads uses WebP which needs special handling for filters
                    const isThreads = platform.name === "Threads"
                    
                    return (
                      <div key={index} className="group flex flex-col items-center gap-1 sm:gap-1.5">
                        <div className="w-8 h-8 sm:w-10 sm:h-10 md:w-12 md:h-12 flex items-center justify-center group-hover:scale-110 transition-all duration-200 relative">
                          {isThreads ? (
                            // Threads: invert colors to make white
                            <Image
                              src={platform.logo}
                              alt={platform.name}
                              width={48}
                              height={48}
                              className="object-contain w-full h-full transition-all duration-200"
                              style={{
                                aspectRatio: 'auto',
                                filter: 'invert(1) opacity(0.7)'
                              }}
                              loading="eager"
                              unoptimized
                            />
                          ) : (
                            <Image
                              src={platform.logo}
                              alt={platform.name}
                              width={48}
                              height={48}
                              className="object-contain w-full h-full transition-all duration-200 brightness-0 invert opacity-70"
                              style={{ aspectRatio: 'auto' }}
                              loading="eager"
                            />
                          )}
                        </div>
                        <span className="hidden sm:block text-xs md:text-sm font-normal text-palette-cream/70 transition-colors duration-200 whitespace-nowrap">
                          {platform.name}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>
            </div>

            {/* Website Input Section - Primary CTA */}
            <WebsiteInputCta />

            {/* Secondary CTA Section - hidden until demo video is recorded */}
            {/* <ScrollToDemoButton /> */}
          </div>
        </Hero>
      </div>

      {/* AI Agent Flow Diagram */}
      <AgentFlowSection />

      {/* Cross-Posting Section */}
      <CrossPostingSection />

      {/* AI Agent Section */}
      <AgentSection />

      {/* Branded Visuals Showcase */}
      <BrandedVisualsSection />

      {/* All Features Grid */}
      <AllFeaturesGrid />

      {/* Pricing Section */}
      <PricingSection />

      {/* Founder Section */}
      <FounderSection />

      {/* FAQ Section */}
      <section id="faq" className="py-20 bg-palette-dark relative">
        <Container>
          <div className="text-center mb-16 max-w-3xl mx-auto">
            <h2 className="text-4xl md:text-5xl font-extrabold text-palette-cream mb-4">
              {tFAQ('title')}
            </h2>
            <p className="mt-4 text-lg text-palette-cream/70">
              {tFAQ('subtitle')}
            </p>
          </div>

          <div className="max-w-4xl mx-auto">
            <FAQAccordion faqs={faqs} />
          </div>
        </Container>
      </section>
      
      {/* Structured Data for SEO */}
      <StructuredData data={[
        organizationStructuredData(locale),
        softwareApplicationStructuredData(locale),
        faqStructuredData(faqs)
      ]} />
    </>
  );
}
