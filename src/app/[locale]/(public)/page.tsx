import React from 'react';
import Image from 'next/image';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import { Header } from '@/components/layout/header';
import { Footer } from '@/components/layout/footer';
import { StructuredData } from '@/components/seo/structured-data';
import { organizationStructuredData, softwareApplicationStructuredData, faqStructuredData } from '@/lib/seo';
import FounderSection from '@/components/landing/founder-section';
import ProductDemoSection from '@/components/landing/product-demo-section';
import BenefitsSection from '@/components/landing/benefits-section';
import ComparisonSection from '@/components/landing/comparison-section';
import WebsiteInputCta from '@/components/landing/website-input-cta';
import { FAQAccordion } from '@/components/landing/faq-accordion';
import { ScrollToDemoButton } from '@/components/landing/scroll-to-demo-button';
import { CTAButton } from '@/components/landing/cta-button';
import { FeaturesTabs } from '@/components/landing/features-tabs';
import { PricingSection } from '@/components/landing/pricing-section';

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
    <main>
      <div className="relative bg-[#222222]">
        <Header />
        
        <Hero
          title={
            <div className="flex flex-col space-y-4 md:space-y-6" id="hero">
              {/* Scattered Ants Decoration - Hidden on mobile */}
              <div className="hidden md:block absolute inset-0 pointer-events-none overflow-hidden">
                <Image src="/logo.svg" alt="" width={40} height={40} className="absolute top-[10%] left-[15%] opacity-10 transform -rotate-12 brightness-0 invert" />
                <Image src="/logo.svg" alt="" width={30} height={30} className="absolute top-[25%] right-[20%] opacity-8 transform rotate-45 brightness-0 invert" />
                <Image src="/logo.svg" alt="" width={35} height={35} className="absolute bottom-[30%] left-[10%] opacity-12 transform rotate-12 brightness-0 invert" />
                <Image src="/logo.svg" alt="" width={25} height={25} className="absolute top-[40%] right-[15%] opacity-10 transform -rotate-30 brightness-0 invert" />
                <Image src="/logo.svg" alt="" width={45} height={45} className="absolute bottom-[15%] right-[25%] opacity-8 transform rotate-20 brightness-0 invert" />
                <Image src="/logo.svg" alt="" width={28} height={28} className="absolute top-[60%] left-[25%] opacity-10 transform -rotate-15 brightness-0 invert" />
                <Image src="/logo.svg" alt="" width={32} height={32} className="absolute top-[15%] left-[8%] opacity-8 transform rotate-60 brightness-0 invert" />
                <Image src="/logo.svg" alt="" width={38} height={38} className="absolute bottom-[40%] right-[10%] opacity-12 transform -rotate-25 brightness-0 invert" />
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
      <section id="how-it-works" className="py-24 md:py-32 bg-gradient-to-b from-[#1a1a1a] via-[#222222] to-[#1a1a1a] relative overflow-hidden">
        {/* Enhanced Background decoration with animated gradients */}
        <div className="absolute inset-0 pointer-events-none">
          <div className="absolute top-20 left-10 w-96 h-96 bg-[#ff6d1f]/10 rounded-full blur-3xl animate-pulse"></div>
          <div className="absolute bottom-20 right-10 w-[500px] h-[500px] bg-palette-blue/10 rounded-full blur-3xl animate-pulse" style={{ animationDelay: '1s' }}></div>
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-palette-orange/5 rounded-full blur-3xl"></div>
          {/* Animated grid pattern */}
          <div className="absolute inset-0 opacity-[0.02]" style={{ backgroundImage: 'radial-gradient(circle, #F5E7C6 1px, transparent 1px)', backgroundSize: '50px 50px' }}></div>
        </div>

        <Container>
          <div className="text-center mb-16 md:mb-24 max-w-3xl mx-auto relative z-10">
            <div className="inline-block mb-6 animate-fade-in-up">
              <span className="bg-gradient-to-r from-[#ff6d1f]/20 to-[#ff6d1f]/10 text-palette-cream px-6 py-3 rounded-full text-sm font-bold border border-[#ff6d1f]/30 shadow-lg backdrop-blur-sm">
                {t('howItWorks.badge')}
              </span>
            </div>
            <h2 className="text-4xl sm:text-5xl md:text-6xl font-black text-palette-cream mb-6 leading-tight animate-fade-in-up bg-gradient-to-r from-palette-cream via-white to-palette-cream bg-clip-text">
              {t('howItWorks.title')}
            </h2>
            <p className="text-lg md:text-xl text-palette-cream/80 animate-fade-in-up">
              {(() => {
                const subtitle = t('howItWorks.subtitle');
                const parts = subtitle.split('three simple steps');
                if (parts.length === 2) {
                  return (
                    <>
                      {parts[0]}
                      <span className="text-[#ff6d1f] font-extrabold">three simple steps</span>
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
              {/* Enhanced Flowing connector path with animated dots - desktop only */}
              <div className="hidden lg:block absolute top-[40%] left-0 right-0 h-24 pointer-events-none z-0">
                <svg className="w-full h-full" viewBox="0 0 1200 100" fill="none" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="none">
                  {/* Main flowing path */}
                  <path 
                    d="M100 50 Q 400 30, 600 50 T 1100 50" 
                    stroke="url(#flowGradient)" 
                    strokeWidth="3" 
                    strokeDasharray="15 10"
                    className="animate-dash"
                    style={{ filter: 'drop-shadow(0 0 10px rgba(255, 109, 31, 0.4))' }}
                  />
                  {/* Animated dots along the path */}
                  <circle cx="100" cy="50" r="4" fill="#FF6D1F" opacity="0.8">
                    <animate attributeName="cx" values="100;400;600;900;1100" dur="5s" repeatCount="indefinite" />
                    <animate attributeName="cy" values="50;30;50;30;50" dur="5s" repeatCount="indefinite" />
                  </circle>
                  <circle cx="100" cy="50" r="4" fill="#F5E7C6" opacity="0.6">
                    <animate attributeName="cx" values="100;400;600;900;1100" dur="5s" repeatCount="indefinite" begin="2.5s" />
                    <animate attributeName="cy" values="50;30;50;30;50" dur="5s" repeatCount="indefinite" begin="2.5s" />
                  </circle>
                  <defs>
                    <linearGradient id="flowGradient" x1="0%" y1="0%" x2="100%" y2="0%">
                      <stop offset="0%" stopColor="#FF6D1F" stopOpacity="0.6" />
                      <stop offset="50%" stopColor="#F5E7C6" stopOpacity="0.8" />
                      <stop offset="100%" stopColor="#FF6D1F" stopOpacity="0.6" />
                    </linearGradient>
                  </defs>
                </svg>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-10 lg:gap-8">
                {/* Step 1 */}
                <div className="group relative animate-fade-in-up">
                  {/* Glow effect on hover */}
                  <div className="absolute -inset-1 bg-gradient-to-r from-[#ff6d1f]/20 via-palette-orange/20 to-[#ff6d1f]/20 rounded-3xl opacity-0 group-hover:opacity-100 blur-xl transition-opacity duration-500"></div>
                  
                  <div className="relative bg-gradient-to-br from-[#2a2a2a] to-[#252525] border border-palette-cream/10 rounded-3xl p-8 md:p-10 shadow-2xl hover:shadow-[0_20px_60px_-15px_rgba(255,109,31,0.3)] transition-all duration-500 transform hover:-translate-y-4 hover:border-[#ff6d1f]/30 overflow-hidden">
                    {/* Animated background gradient */}
                    <div className="absolute inset-0 bg-gradient-to-br from-[#ff6d1f]/0 via-transparent to-transparent group-hover:from-[#ff6d1f]/5 group-hover:via-[#ff6d1f]/5 transition-all duration-700 pointer-events-none"></div>
                    
                    {/* Icon container with enhanced styling */}
                    <div className="relative mb-8 z-10">
                      <div className="relative w-32 h-32 mx-auto">
                        {/* Outer glow ring */}
                        <div className="absolute -inset-3 bg-gradient-to-br from-[#ff6d1f]/30 to-palette-orange/30 rounded-3xl blur-lg group-hover:blur-xl opacity-50 group-hover:opacity-100 transition-all duration-500"></div>
                        {/* Main icon background */}
                        <div className="absolute inset-0 bg-gradient-to-br from-[#ff6d1f] via-[#ff8547] to-palette-orange rounded-2xl shadow-2xl group-hover:scale-110 group-hover:rotate-6 transition-all duration-500"></div>
                        {/* Icon */}
                        <div className="absolute inset-0 flex items-center justify-center">
                          <svg className="w-16 h-16 text-white drop-shadow-lg" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
                          </svg>
                        </div>
                        {/* Step number badge */}
                        <div className="absolute -top-3 -right-3 w-14 h-14 bg-gradient-to-br from-white to-palette-cream rounded-full flex items-center justify-center text-[#ff6d1f] font-black text-2xl shadow-xl ring-4 ring-[#2a2a2a] z-20 group-hover:scale-110 transition-transform duration-300">
                          1
                        </div>
                      </div>
                    </div>
                    
                    <h3 className="text-2xl md:text-3xl font-black text-palette-cream mb-4 text-center z-10 relative group-hover:text-white transition-colors">
                      {t('howItWorks.step1.title')}
                    </h3>
                    
                    <p className="text-palette-cream/70 leading-relaxed text-center mb-8 text-base md:text-lg z-10 relative group-hover:text-palette-cream/80 transition-colors">
                      {t('howItWorks.step1.description')}
                    </p>

                    <div className="space-y-4 z-10 relative">
                      <div className="flex items-start gap-3 text-sm md:text-base text-palette-cream/80 group/item hover:text-palette-cream transition-colors">
                        <div className="w-2 h-2 mt-1.5 bg-[#ff6d1f] rounded-full group-hover/item:scale-150 group-hover/item:shadow-[0_0_8px_rgba(255,109,31,0.6)] transition-all"></div>
                        <span className="flex-1">{t('howItWorks.step1.feature1')}</span>
                      </div>
                      <div className="flex items-start gap-3 text-sm md:text-base text-palette-cream/80 group/item hover:text-palette-cream transition-colors">
                        <div className="w-2 h-2 mt-1.5 bg-[#ff6d1f] rounded-full group-hover/item:scale-150 group-hover/item:shadow-[0_0_8px_rgba(255,109,31,0.6)] transition-all"></div>
                        <span className="flex-1">{t('howItWorks.step1.feature2')}</span>
                      </div>
                      <div className="flex items-start gap-3 text-sm md:text-base text-palette-cream/80 group/item hover:text-palette-cream transition-colors">
                        <div className="w-2 h-2 mt-1.5 bg-[#ff6d1f] rounded-full group-hover/item:scale-150 group-hover/item:shadow-[0_0_8px_rgba(255,109,31,0.6)] transition-all"></div>
                        <span className="flex-1">{t('howItWorks.step1.feature3')}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Step 2 */}
                <div className="group relative lg:mt-12 animate-fade-in-up delay-200" style={{ animationDelay: '0.2s' }}>
                  {/* Glow effect on hover */}
                  <div className="absolute -inset-1 bg-gradient-to-r from-palette-blue/20 via-palette-blue/30 to-palette-blue/20 rounded-3xl opacity-0 group-hover:opacity-100 blur-xl transition-opacity duration-500"></div>
                  
                  <div className="relative bg-gradient-to-br from-[#2a2a2a] to-[#252525] border border-palette-cream/10 rounded-3xl p-8 md:p-10 shadow-2xl hover:shadow-[0_20px_60px_-15px_rgba(74,144,226,0.3)] transition-all duration-500 transform hover:-translate-y-4 hover:border-palette-blue/30 overflow-hidden">
                    {/* Animated background gradient */}
                    <div className="absolute inset-0 bg-gradient-to-br from-palette-blue/0 via-transparent to-transparent group-hover:from-palette-blue/5 group-hover:via-palette-blue/5 transition-all duration-700 pointer-events-none"></div>
                    
                    {/* Icon container with enhanced styling */}
                    <div className="relative mb-8 z-10">
                      <div className="relative w-32 h-32 mx-auto">
                        {/* Outer glow ring */}
                        <div className="absolute -inset-3 bg-gradient-to-br from-palette-blue/30 to-palette-blue/40 rounded-3xl blur-lg group-hover:blur-xl opacity-50 group-hover:opacity-100 transition-all duration-500"></div>
                        {/* Main icon background */}
                        <div className="absolute inset-0 bg-gradient-to-br from-palette-blue via-[#5a9dd8] to-palette-blue rounded-2xl shadow-2xl group-hover:scale-110 group-hover:-rotate-6 transition-all duration-500"></div>
                        {/* Icon */}
                        <div className="absolute inset-0 flex items-center justify-center">
                          <svg className="w-16 h-16 text-white drop-shadow-lg" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                          </svg>
                        </div>
                        {/* Step number badge */}
                        <div className="absolute -top-3 -right-3 w-14 h-14 bg-gradient-to-br from-white to-palette-cream rounded-full flex items-center justify-center text-palette-blue font-black text-2xl shadow-xl ring-4 ring-[#2a2a2a] z-20 group-hover:scale-110 transition-transform duration-300">
                          2
                        </div>
                      </div>
                    </div>
                    
                    <h3 className="text-2xl md:text-3xl font-black text-palette-cream mb-4 text-center z-10 relative group-hover:text-white transition-colors">
                      {t('howItWorks.step2.title')}
                    </h3>
                    
                    <p className="text-palette-cream/70 leading-relaxed text-center mb-8 text-base md:text-lg z-10 relative group-hover:text-palette-cream/80 transition-colors">
                      {t('howItWorks.step2.description')}
                    </p>

                    <div className="space-y-4 z-10 relative">
                      <div className="flex items-start gap-3 text-sm md:text-base text-palette-cream/80 group/item hover:text-palette-cream transition-colors">
                        <div className="w-2 h-2 mt-1.5 bg-palette-blue rounded-full group-hover/item:scale-150 group-hover/item:shadow-[0_0_8px_rgba(74,144,226,0.6)] transition-all"></div>
                        <span className="flex-1">{t('howItWorks.step2.feature1')}</span>
                      </div>
                      <div className="flex items-start gap-3 text-sm md:text-base text-palette-cream/80 group/item hover:text-palette-cream transition-colors">
                        <div className="w-2 h-2 mt-1.5 bg-palette-blue rounded-full group-hover/item:scale-150 group-hover/item:shadow-[0_0_8px_rgba(74,144,226,0.6)] transition-all"></div>
                        <span className="flex-1">{t('howItWorks.step2.feature2')}</span>
                      </div>
                      <div className="flex items-start gap-3 text-sm md:text-base text-palette-cream/80 group/item hover:text-palette-cream transition-colors">
                        <div className="w-2 h-2 mt-1.5 bg-palette-blue rounded-full group-hover/item:scale-150 group-hover/item:shadow-[0_0_8px_rgba(74,144,226,0.6)] transition-all"></div>
                        <span className="flex-1">{t('howItWorks.step2.feature3')}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Step 3 */}
                <div className="group relative animate-fade-in-up delay-400" style={{ animationDelay: '0.4s' }}>
                  {/* Glow effect on hover */}
                  <div className="absolute -inset-1 bg-gradient-to-r from-palette-navy/20 via-palette-navy/30 to-palette-navy/20 rounded-3xl opacity-0 group-hover:opacity-100 blur-xl transition-opacity duration-500"></div>
                  
                  <div className="relative bg-gradient-to-br from-[#2a2a2a] to-[#252525] border border-palette-cream/10 rounded-3xl p-8 md:p-10 shadow-2xl hover:shadow-[0_20px_60px_-15px_rgba(28,52,84,0.4)] transition-all duration-500 transform hover:-translate-y-4 hover:border-palette-navy/30 overflow-hidden">
                    {/* Animated background gradient */}
                    <div className="absolute inset-0 bg-gradient-to-br from-palette-navy/0 via-transparent to-transparent group-hover:from-palette-navy/5 group-hover:via-palette-navy/5 transition-all duration-700 pointer-events-none"></div>
                    
                    {/* Icon container with enhanced styling */}
                    <div className="relative mb-8 z-10">
                      <div className="relative w-32 h-32 mx-auto">
                        {/* Outer glow ring */}
                        <div className="absolute -inset-3 bg-gradient-to-br from-palette-navy/30 to-palette-blue/30 rounded-3xl blur-lg group-hover:blur-xl opacity-50 group-hover:opacity-100 transition-all duration-500"></div>
                        {/* Main icon background */}
                        <div className="absolute inset-0 bg-gradient-to-br from-palette-navy via-[#2d5a8f] to-palette-blue rounded-2xl shadow-2xl group-hover:scale-110 group-hover:rotate-6 transition-all duration-500"></div>
                        {/* Icon */}
                        <div className="absolute inset-0 flex items-center justify-center">
                          <svg className="w-16 h-16 text-white drop-shadow-lg" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                          </svg>
                        </div>
                        {/* Step number badge */}
                        <div className="absolute -top-3 -right-3 w-14 h-14 bg-gradient-to-br from-white to-palette-cream rounded-full flex items-center justify-center text-palette-navy font-black text-2xl shadow-xl ring-4 ring-[#2a2a2a] z-20 group-hover:scale-110 transition-transform duration-300">
                          3
                        </div>
                      </div>
                    </div>
                    
                    <h3 className="text-2xl md:text-3xl font-black text-palette-cream mb-4 text-center z-10 relative group-hover:text-white transition-colors">
                      {t('howItWorks.step3.title')}
                    </h3>
                    
                    <p className="text-palette-cream/70 leading-relaxed text-center mb-8 text-base md:text-lg z-10 relative group-hover:text-palette-cream/80 transition-colors">
                      {t('howItWorks.step3.description')}
                    </p>

                    <div className="space-y-4 z-10 relative">
                      <div className="flex items-start gap-3 text-sm md:text-base text-palette-cream/80 group/item hover:text-palette-cream transition-colors">
                        <div className="w-2 h-2 mt-1.5 bg-palette-navy rounded-full group-hover/item:scale-150 group-hover/item:shadow-[0_0_8px_rgba(28,52,84,0.6)] transition-all"></div>
                        <span className="flex-1">{t('howItWorks.step3.feature1')}</span>
                      </div>
                      <div className="flex items-start gap-3 text-sm md:text-base text-palette-cream/80 group/item hover:text-palette-cream transition-colors">
                        <div className="w-2 h-2 mt-1.5 bg-palette-navy rounded-full group-hover/item:scale-150 group-hover/item:shadow-[0_0_8px_rgba(28,52,84,0.6)] transition-all"></div>
                        <span className="flex-1">{t('howItWorks.step3.feature2')}</span>
                      </div>
                      <div className="flex items-start gap-3 text-sm md:text-base text-palette-cream/80 group/item hover:text-palette-cream transition-colors">
                        <div className="w-2 h-2 mt-1.5 bg-palette-navy rounded-full group-hover/item:scale-150 group-hover/item:shadow-[0_0_8px_rgba(28,52,84,0.6)] transition-all"></div>
                        <span className="flex-1">{t('howItWorks.step3.feature3')}</span>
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

      <Footer />
      
      {/* Structured Data for SEO */}
      <StructuredData data={[
        organizationStructuredData(locale),
        softwareApplicationStructuredData(locale),
        faqStructuredData(faqs)
      ]} />
    </main>
  );
}
