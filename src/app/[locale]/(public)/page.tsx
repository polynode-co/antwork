import React from 'react';
import Image from 'next/image';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import { StructuredData } from '@/components/seo/structured-data';
import { organizationStructuredData, softwareApplicationStructuredData, faqStructuredData } from '@/lib/seo';
import WebsiteInputCta from '@/components/landing/website-input-cta';
import { ScrollToDemoButton } from '@/components/landing/scroll-to-demo-button';
import dynamicImport from 'next/dynamic';

// Lazy load below-the-fold components to reduce initial bundle size
const ProductDemoSection = dynamicImport(() => import('@/components/landing/product-demo-section'), {
  loading: () => <div className="min-h-screen" />,
  ssr: true,
});

const BenefitsSection = dynamicImport(() => import('@/components/landing/benefits-section'), {
  loading: () => <div className="min-h-screen" />,
  ssr: true,
});

const ComparisonSection = dynamicImport(() => import('@/components/landing/comparison-section'), {
  loading: () => <div className="min-h-screen" />,
  ssr: true,
});

const PricingSection = dynamicImport(() => import('@/components/landing/pricing-section').then(mod => ({ default: mod.PricingSection })), {
  loading: () => <div className="min-h-screen" />,
  ssr: true,
});

const FounderSection = dynamicImport(() => import('@/components/landing/founder-section'), {
  loading: () => <div className="min-h-screen" />,
  ssr: true,
});

const FAQAccordion = dynamicImport(() => import('@/components/landing/faq-accordion').then(mod => ({ default: mod.FAQAccordion })), {
  loading: () => <div className="min-h-[400px]" />,
  ssr: true,
});

const FeaturesTabs = dynamicImport(() => import('@/components/landing/features-tabs').then(mod => ({ default: mod.FeaturesTabs })), {
  loading: () => <div className="min-h-[600px]" />,
  ssr: true,
});

const CTAButton = dynamicImport(() => import('@/components/landing/cta-button').then(mod => ({ default: mod.CTAButton })), {
  loading: () => <div className="h-20" />,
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

// Enable static generation for better performance
export const dynamic = 'force-static';
export const revalidate = 3600; // Revalidate every hour

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  
  // Set the locale for this request
  setRequestLocale(locale)
  
  const messages = getMessages(locale)
  const t = createTranslator(messages, 'landing')
  
  const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development'
  
  return generatePageMetadata({
    locale,
    title: String(t('hero.title')),
    description: String(t('hero.subtitle')),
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
  
  // Get FAQs from translations
  const faqs = tFAQ.raw('questions') as Array<{
    question: string;
    answer: string;
    popular?: boolean;
  }>;

  return (
    <>
      <div className="relative bg-[#222222]">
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
              
              <h1 className="text-3xl sm:text-4xl md:text-5xl lg:text-6xl font-black text-palette-cream leading-tight animate-fadeIn relative z-10 px-4 max-w-4xl mx-auto">
                {t('hero.title')}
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
            <div className="flex flex-col items-center gap-2 md:gap-3 mb-4 md:mb-6">
              <p className="text-palette-cream/70 font-normal text-xs md:text-sm tracking-wide">{t('hero.platforms')}</p>
              <div className="flex flex-nowrap justify-center items-center gap-2 sm:gap-2.5 md:gap-4 w-full max-w-full overflow-hidden px-2">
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
                    <div key={index} className="group flex flex-col items-center gap-1 flex-shrink-0">
                      <div className="w-8 h-8 sm:w-9 sm:h-9 md:w-12 md:h-12 flex items-center justify-center group-hover:scale-110 transition-all duration-200 relative">
                        {isThreads ? (
                          // Threads: invert colors to make white
                          <Image 
                            src={platform.logo} 
                            alt={platform.name} 
                            width={40} 
                            height={40} 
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
                            width={40} 
                            height={40} 
                            className="object-contain w-full h-full transition-all duration-200 brightness-0 invert opacity-70"
                            style={{ aspectRatio: 'auto' }}
                            loading="eager"
                          />
                        )}
                      </div>
                      <span className="text-[10px] sm:text-xs font-normal text-palette-cream/70 transition-colors duration-200">
                        {platform.name}
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>

            {/* Website Input Section - Primary CTA */}
            <WebsiteInputCta />

            {/* Secondary CTA Section */}
            <ScrollToDemoButton />
          </div>
        </Hero>
      </div>

      {/* Product Demo Section */}
      <ProductDemoSection />

      {/* How It Works Section */}
      <section id="how-it-works" className="py-24 md:py-32 bg-[#222222] relative overflow-hidden">
        {/* Enhanced Background decoration */}
        <div className="absolute inset-0 pointer-events-none">
          <div className="absolute top-20 left-10 w-72 h-72 bg-palette-blue/10 rounded-full blur-3xl animate-pulse"></div>
          <div className="absolute bottom-20 right-10 w-96 h-96 bg-palette-blue/10 rounded-full blur-3xl animate-pulse delay-1000"></div>
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[500px] bg-palette-blue/5 rounded-full blur-3xl"></div>
        </div>

        <Container>
          <div className="text-center mb-16 md:mb-24 max-w-3xl mx-auto relative z-10">
            <div className="inline-block mb-4 animate-fade-in-up">
              <span className="bg-[#ff6d1f]/10 text-palette-cream px-5 py-2.5 rounded-full text-sm font-semibold border border-[#ff6d1f]/20 shadow-sm">
                {t('howItWorks.badge')}
              </span>
            </div>
            <h2 className="text-4xl sm:text-5xl md:text-6xl font-black text-palette-cream mb-6 leading-tight animate-fade-in-up">
              {t('howItWorks.title')}
            </h2>
            <p className="text-lg md:text-xl text-palette-cream/70 animate-fade-in-up">
              {(() => {
                const subtitle = t('howItWorks.subtitle');
                const parts = subtitle.split('three simple steps');
                if (parts.length === 2) {
                  return (
                    <>
                      {parts[0]}
                      <span className="text-[#ff6d1f] font-bold">three simple steps</span>
                      {parts[1]}
                    </>
                  );
                }
                return subtitle;
              })()}
            </p>
          </div>
          
          <div className="max-w-7xl mx-auto relative z-10">
            {/* Steps Container */}
            <div className="relative">
              {/* Enhanced Flowing connector path - desktop only */}
              <div className="hidden lg:block absolute top-1/3 left-0 right-0 h-24 pointer-events-none">
                <svg className="w-full h-full" viewBox="0 0 1200 100" fill="none" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="none">
                  <path 
                    d="M0 50 Q 300 20, 600 50 T 1200 50" 
                    stroke="url(#flowGradient)" 
                    strokeWidth="4" 
                    strokeDasharray="12 8"
                    className="animate-dash"
                    style={{ filter: 'drop-shadow(0 0 8px rgba(212, 175, 55, 0.3))' }}
                  />
                  <defs>
                    <linearGradient id="flowGradient" x1="0%" y1="0%" x2="100%" y2="0%">
                      <stop offset="0%" stopColor="#FF6D1F" stopOpacity="0.4" />
                      <stop offset="50%" stopColor="#F5E7C6" stopOpacity="0.6" />
                      <stop offset="100%" stopColor="#FF6D1F" stopOpacity="0.4" />
                    </linearGradient>
                  </defs>
                </svg>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 lg:gap-6">
                {/* Step 1 */}
                <div className="group relative animate-fade-in-up">
                  <div className="bg-[#2a2a2a] border border-palette-cream/10 rounded-3xl p-8 md:p-10 shadow-xl hover:shadow-2xl transition-all duration-500 transform hover:-translate-y-3 hover:border-palette-cream/20 relative overflow-hidden">
                    <div className="absolute inset-0 bg-gradient-to-br from-palette-blue/0 via-palette-blue/0 to-palette-blue/0 group-hover:from-palette-blue/5 group-hover:via-palette-blue/0 group-hover:to-palette-navy/5 transition-all duration-500 pointer-events-none"></div>
                    
                    <div className="relative mb-6 z-10">
                      <div className="relative w-28 h-28 mx-auto">
                        <div className="absolute inset-0 bg-gradient-to-br from-palette-blue via-palette-blue/90 to-palette-blue rounded-2xl shadow-2xl group-hover:scale-110 transition-transform duration-500 rotate-3 group-hover:rotate-6"></div>
                        <div className="absolute inset-0 bg-gradient-to-br from-palette-blue/80 to-palette-blue rounded-2xl flex items-center justify-center">
                          <svg className="w-14 h-14 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
                          </svg>
                        </div>
                        <div className="absolute -inset-2 border-2 border-palette-blue/30 rounded-2xl group-hover:border-palette-blue/60 group-hover:scale-110 transition-all duration-500 animate-pulse"></div>
                      </div>
                      <div className="absolute -top-2 -right-2 w-12 h-12 bg-gradient-to-br from-palette-blue to-palette-blue/80 rounded-full flex items-center justify-center text-white font-bold text-xl shadow-xl ring-4 ring-white z-20 group-hover:scale-110 transition-transform duration-300">
                        1
                      </div>
                    </div>
                    
                    <h3 className="text-2xl md:text-3xl font-bold text-palette-cream mb-4 text-center z-10 relative">
                      {t('howItWorks.step1.title')}
                    </h3>
                    
                    <p className="text-palette-cream/70 leading-relaxed text-center mb-6 text-base md:text-lg z-10 relative">
                      {t('howItWorks.step1.description')}
                    </p>

                    <div className="space-y-3 z-10 relative">
                      <div className="flex items-center gap-3 text-sm md:text-base text-palette-cream/80 group/item hover:text-palette-cream transition-colors">
                        <div className="w-2 h-2 bg-palette-cream rounded-full group-hover/item:scale-150 transition-transform"></div>
                        <span>{t('howItWorks.step1.feature1')}</span>
                      </div>
                      <div className="flex items-center gap-3 text-sm md:text-base text-palette-cream/80 group/item hover:text-palette-cream transition-colors">
                        <div className="w-2 h-2 bg-palette-cream rounded-full group-hover/item:scale-150 transition-transform"></div>
                        <span>{t('howItWorks.step1.feature2')}</span>
                      </div>
                      <div className="flex items-center gap-3 text-sm md:text-base text-palette-cream/80 group/item hover:text-palette-cream transition-colors">
                        <div className="w-2 h-2 bg-palette-cream rounded-full group-hover/item:scale-150 transition-transform"></div>
                        <span>{t('howItWorks.step1.feature3')}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Step 2 */}
                <div className="group relative lg:mt-12 animate-fade-in-up delay-200" style={{ animationDelay: '0.2s' }}>
                  <div className="bg-[#2a2a2a] border border-palette-cream/10 rounded-3xl p-8 md:p-10 shadow-xl hover:shadow-2xl transition-all duration-500 transform hover:-translate-y-3 hover:border-palette-cream/20 relative overflow-hidden">
                    <div className="absolute inset-0 bg-gradient-to-br from-palette-blue/0 via-palette-blue/0 to-palette-blue/0 group-hover:from-palette-blue/5 group-hover:via-palette-blue/5 group-hover:to-palette-blue/5 transition-all duration-500 pointer-events-none"></div>
                    
                    <div className="relative mb-6 z-10">
                      <div className="relative w-28 h-28 mx-auto">
                        <div className="absolute inset-0 bg-gradient-to-br from-palette-blue via-palette-blue/90 to-palette-blue rounded-2xl shadow-2xl group-hover:scale-110 transition-transform duration-500 -rotate-3 group-hover:-rotate-6"></div>
                        <div className="absolute inset-0 bg-gradient-to-br from-palette-blue/80 to-palette-blue rounded-2xl flex items-center justify-center">
                          <svg className="w-14 h-14 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                          </svg>
                        </div>
                        <div className="absolute -inset-2 border-2 border-palette-blue/30 rounded-2xl group-hover:border-palette-blue/60 group-hover:scale-110 transition-all duration-500 animate-pulse"></div>
                      </div>
                      <div className="absolute -top-2 -right-2 w-12 h-12 bg-gradient-to-br from-palette-blue to-palette-blue/80 rounded-full flex items-center justify-center text-white font-bold text-xl shadow-xl ring-4 ring-white z-20 group-hover:scale-110 transition-transform duration-300">
                        2
                      </div>
                    </div>
                    
                    <h3 className="text-2xl md:text-3xl font-bold text-palette-cream mb-4 text-center z-10 relative">
                      {t('howItWorks.step2.title')}
                    </h3>
                    
                    <p className="text-palette-cream/70 leading-relaxed text-center mb-6 text-base md:text-lg z-10 relative">
                      {t('howItWorks.step2.description')}
                    </p>

                    <div className="space-y-3 z-10 relative">
                      <div className="flex items-center gap-3 text-sm md:text-base text-palette-cream/80 group/item hover:text-palette-cream transition-colors">
                        <div className="w-2 h-2 bg-palette-cream rounded-full group-hover/item:scale-150 transition-transform"></div>
                        <span>{t('howItWorks.step2.feature1')}</span>
                      </div>
                      <div className="flex items-center gap-3 text-sm md:text-base text-palette-cream/80 group/item hover:text-palette-cream transition-colors">
                        <div className="w-2 h-2 bg-palette-cream rounded-full group-hover/item:scale-150 transition-transform"></div>
                        <span>{t('howItWorks.step2.feature2')}</span>
                      </div>
                      <div className="flex items-center gap-3 text-sm md:text-base text-palette-cream/80 group/item hover:text-palette-cream transition-colors">
                        <div className="w-2 h-2 bg-palette-cream rounded-full group-hover/item:scale-150 transition-transform"></div>
                        <span>{t('howItWorks.step2.feature3')}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Step 3 */}
                <div className="group relative animate-fade-in-up delay-400" style={{ animationDelay: '0.4s' }}>
                  <div className="bg-[#2a2a2a] border border-palette-cream/10 rounded-3xl p-8 md:p-10 shadow-xl hover:shadow-2xl transition-all duration-500 transform hover:-translate-y-3 hover:border-palette-cream/20 relative overflow-hidden">
                    <div className="absolute inset-0 bg-gradient-to-br from-palette-navy/0 via-palette-blue/0 to-palette-navy/0 group-hover:from-palette-navy/5 group-hover:via-palette-blue/5 group-hover:to-palette-navy/5 transition-all duration-500 pointer-events-none"></div>
                    
                    <div className="relative mb-6 z-10">
                      <div className="relative w-28 h-28 mx-auto">
                        <div className="absolute inset-0 bg-gradient-to-br from-palette-navy via-palette-navy/90 to-palette-blue rounded-2xl shadow-2xl group-hover:scale-110 transition-transform duration-500 rotate-3 group-hover:rotate-6"></div>
                        <div className="absolute inset-0 bg-gradient-to-br from-palette-navy/80 to-palette-blue rounded-2xl flex items-center justify-center">
                          <svg className="w-14 h-14 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M13 10V3L4 14h7v7l9-11h-7z" />
                          </svg>
                        </div>
                        <div className="absolute -inset-2 border-2 border-palette-navy/30 rounded-2xl group-hover:border-palette-navy/60 group-hover:scale-110 transition-all duration-500 animate-pulse"></div>
                      </div>
                      <div className="absolute -top-2 -right-2 w-12 h-12 bg-gradient-to-br from-palette-navy to-palette-navy/80 rounded-full flex items-center justify-center text-white font-bold text-xl shadow-xl ring-4 ring-white z-20 group-hover:scale-110 transition-transform duration-300">
                        3
                      </div>
                    </div>
                    
                    <h3 className="text-2xl md:text-3xl font-bold text-palette-cream mb-4 text-center z-10 relative">
                      {t('howItWorks.step3.title')}
                    </h3>
                    
                    <p className="text-palette-cream/70 leading-relaxed text-center mb-6 text-base md:text-lg z-10 relative">
                      {t('howItWorks.step3.description')}
                    </p>

                    <div className="space-y-3 z-10 relative">
                      <div className="flex items-center gap-3 text-sm md:text-base text-palette-cream/80 group/item hover:text-palette-cream transition-colors">
                        <div className="w-2 h-2 bg-palette-cream rounded-full group-hover/item:scale-150 transition-transform"></div>
                        <span>{t('howItWorks.step3.feature1')}</span>
                      </div>
                      <div className="flex items-center gap-3 text-sm md:text-base text-palette-cream/80 group/item hover:text-palette-cream transition-colors">
                        <div className="w-2 h-2 bg-palette-cream rounded-full group-hover/item:scale-150 transition-transform"></div>
                        <span>{t('howItWorks.step3.feature2')}</span>
                      </div>
                      <div className="flex items-center gap-3 text-sm md:text-base text-palette-cream/80 group/item hover:text-palette-cream transition-colors">
                        <div className="w-2 h-2 bg-palette-cream rounded-full group-hover/item:scale-150 transition-transform"></div>
                        <span>{t('howItWorks.step3.feature3')}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </Container>
      </section>

      {/* Features Section - Audience Segmented */}
      <section id="features" className="py-24 md:py-32 bg-[#222222] relative overflow-hidden">
        <div className="absolute inset-0 pointer-events-none">
          <div className="absolute top-20 left-10 w-72 h-72 bg-palette-blue/10 rounded-full blur-3xl animate-pulse"></div>
          <div className="absolute bottom-20 right-10 w-96 h-96 bg-palette-blue/10 rounded-full blur-3xl animate-pulse delay-1000"></div>
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[500px] bg-palette-blue/5 rounded-full blur-3xl"></div>
        </div>

        <Container>
          <div className="text-center mb-16 md:mb-20 max-w-3xl mx-auto relative z-10">
            <div className="inline-block mb-4 animate-fade-in-up">
              <span className="bg-[#ff6d1f]/10 text-palette-cream px-5 py-2.5 rounded-full text-sm font-semibold border border-[#ff6d1f]/20 shadow-sm">
                {t('features.badge')}
              </span>
            </div>
            <h2 className="text-4xl sm:text-5xl md:text-6xl font-black text-palette-cream mb-6 leading-tight animate-fade-in-up">
              {t('features.title')}
            </h2>
            <p className="text-lg md:text-xl text-palette-cream/70 animate-fade-in-up">
              {t('features.subtitle')}
            </p>
          </div>

          <div className="max-w-6xl mx-auto relative z-10">
            <FeaturesTabs />

            {/* Outcome Clusters */}
            <div className="mt-16 grid grid-cols-1 md:grid-cols-3 gap-8">
              {/* Consistency Cluster */}
              <div className="bg-[#2a2a2a] rounded-2xl p-8 border border-palette-cream/10 shadow-lg">
                <h3 className="text-2xl font-bold text-palette-cream mb-4 text-center">{t('features.outcomes.consistency.title')}</h3>
                <ul className="space-y-3 text-palette-cream/70">
                  <li className="flex items-center gap-2">
                    <div className="w-2 h-2 bg-palette-orange rounded-full"></div>
                    <span>{t('features.outcomes.consistency.item1')}</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <div className="w-2 h-2 bg-palette-orange rounded-full"></div>
                    <span>{t('features.outcomes.consistency.item2')}</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <div className="w-2 h-2 bg-palette-orange rounded-full"></div>
                    <span>{t('features.outcomes.consistency.item3')}</span>
                  </li>
                </ul>
              </div>

              {/* Speed Cluster */}
              <div className="bg-[#2a2a2a] rounded-2xl p-8 border border-palette-cream/10 shadow-lg">
                <h3 className="text-2xl font-bold text-palette-cream mb-4 text-center">{t('features.outcomes.speed.title')}</h3>
                <ul className="space-y-3 text-palette-cream/70">
                  <li className="flex items-center gap-2">
                    <div className="w-2 h-2 bg-palette-orange rounded-full"></div>
                    <span>{t('features.outcomes.speed.item1')}</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <div className="w-2 h-2 bg-palette-orange rounded-full"></div>
                    <span>{t('features.outcomes.speed.item2')}</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <div className="w-2 h-2 bg-palette-orange rounded-full"></div>
                    <span>{t('features.outcomes.speed.item3')}</span>
                  </li>
                </ul>
              </div>

              {/* Control Cluster */}
              <div className="bg-[#2a2a2a] rounded-2xl p-8 border border-palette-cream/10 shadow-lg">
                <h3 className="text-2xl font-bold text-palette-cream mb-4 text-center">{t('features.outcomes.control.title')}</h3>
                <ul className="space-y-3 text-palette-cream/70">
                  <li className="flex items-center gap-2">
                    <div className="w-2 h-2 bg-palette-orange rounded-full"></div>
                    <span>{t('features.outcomes.control.item1')}</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <div className="w-2 h-2 bg-palette-orange rounded-full"></div>
                    <span>{t('features.outcomes.control.item2')}</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <div className="w-2 h-2 bg-palette-orange rounded-full"></div>
                    <span>{t('features.outcomes.control.item3')}</span>
                  </li>
                </ul>
              </div>
            </div>

            {/* CTA at bottom of features */}
            <CTAButton />
          </div>
        </Container>
      </section>

      {/* Benefits Section */}
      <BenefitsSection />

      {/* Comparison Section */}
      <ComparisonSection />

      {/* Pricing Section */}
      <PricingSection />

      {/* FAQ Section */}
      <section id="faq" className="py-20 bg-[#222222] relative">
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

      {/* Founder Section */}
      <FounderSection />
      
      {/* Structured Data for SEO */}
      <StructuredData data={[
        organizationStructuredData(locale),
        softwareApplicationStructuredData(locale),
        faqStructuredData(faqs)
      ]} />
    </>
  );
}
