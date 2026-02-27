"use client";

import React from 'react';
import Image from 'next/image';
import { Button } from '@/components/ui/button';
import { useRouter } from '@/i18n/routing';
import { useAuth } from '@/components/auth/auth-context';
import { ArrowRight, Sparkles, Target, Zap, Briefcase, Users, TrendingUp, MessageSquare, Calendar, Megaphone } from 'lucide-react';
import AllFeaturesGrid from '@/components/landing/all-features-grid';
import { useTranslations } from 'next-intl';
import { SocialPlatformPreview } from '@/components/socials/social-platform-preview';
import { paletteColors } from '@/lib/colors';

interface SocialBenefit {
  title: string;
  description: string;
}

interface SocialPageProps {
  platformName: string;
  platformIcon: string;
  platformColor: string;
  tagline: string;
  description: string;
  benefits: SocialBenefit[];
  useCases: string[];
  cta: string;
  mockContent: {
    username: string;
    handle: string;
    text: string;
    timestamp: string;
  };
}

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

export function SocialPageTemplate({
  platformName,
  platformIcon,
  platformColor,
  tagline,
  benefits,
  useCases,
  cta,
  mockContent
}: SocialPageProps) {
  const router = useRouter();
  const { user } = useAuth();
  const t = useTranslations('publicSocials.template');

  const handleCTA = () => {
    if (user) {
      router.push('/home');
    } else {
      router.push('/login');
    }
  };

  // Icon options for benefits
  const benefitIcons = [Sparkles, Target, Zap];
  
  // Icon options for use cases
  const useCaseIcons = [Briefcase, Users, TrendingUp, MessageSquare, Calendar, Megaphone];

  return (
    <>
      {/* Hero Section */}
      <section className="min-h-[70vh] flex flex-col items-center justify-center text-center pt-32 md:pt-40 pb-20 bg-palette-dark relative overflow-hidden">
        {/* Scattered Ants Decoration - Hidden on mobile */}
        <div className="hidden md:block absolute inset-0 pointer-events-none overflow-hidden">
          <Image src="/logo.svg" alt="Antwork" width={40} height={40} className="absolute top-[10%] left-[15%] opacity-10 transform -rotate-12 brightness-0 invert" loading="lazy" />
          <Image src="/logo.svg" alt="Antwork" width={30} height={30} className="absolute top-[25%] right-[20%] opacity-8 transform rotate-45 brightness-0 invert" loading="lazy" />
          <Image src="/logo.svg" alt="Antwork" width={35} height={35} className="absolute bottom-[30%] left-[10%] opacity-12 transform rotate-12 brightness-0 invert" loading="lazy" />
          <Image src="/logo.svg" alt="Antwork" width={25} height={25} className="absolute top-[40%] right-[15%] opacity-10 transform -rotate-30 brightness-0 invert" loading="lazy" />
          <Image src="/logo.svg" alt="Antwork" width={45} height={45} className="absolute bottom-[15%] right-[25%] opacity-8 transform rotate-20 brightness-0 invert" loading="lazy" />
          <Image src="/logo.svg" alt="Antwork" width={28} height={28} className="absolute top-[60%] left-[25%] opacity-10 transform -rotate-15 brightness-0 invert" loading="lazy" />
          <Image src="/logo.svg" alt="Antwork" width={32} height={32} className="absolute top-[15%] left-[8%] opacity-8 transform rotate-60 brightness-0 invert" loading="lazy" />
          <Image src="/logo.svg" alt="Antwork" width={38} height={38} className="absolute bottom-[40%] right-[10%] opacity-12 transform -rotate-25 brightness-0 invert" loading="lazy" />
        </div>

        <Container className="relative z-10">
          <div className="flex flex-col items-center gap-8 max-w-4xl mx-auto">
            {/* Platform Icon with animated ring */}
            <div className="relative group">
              <div className="absolute -inset-4 bg-gradient-to-r from-palette-orange/20 via-palette-cream/10 to-palette-orange/20 rounded-full blur-xl group-hover:blur-2xl transition-all duration-500"></div>
              <div className="relative w-24 h-24 md:w-28 md:h-28 flex items-center justify-center bg-palette-dark-lighter rounded-2xl border border-palette-cream/20 group-hover:border-palette-orange/40 transition-all duration-300 group-hover:scale-110 group-hover:rotate-3">
                <Image 
                  src={platformIcon} 
                  alt={`${platformName} Logo`} 
                  width={112} 
                  height={112} 
                  className="object-contain w-16 h-16 md:w-20 md:h-20"
                />
              </div>
            </div>

            <div className="space-y-4">
              <h1 className="text-4xl sm:text-5xl md:text-6xl font-black text-palette-cream leading-tight">
                {tagline}
              </h1>
            </div>

            <div className="flex flex-col sm:flex-row gap-4 mt-4">
              <Button
                onClick={handleCTA}
                size="lg"
                className="group bg-gradient-to-r from-palette-orange to-palette-orange/80 hover:from-palette-orange/90 hover:to-palette-orange/70 text-white font-bold px-8 py-6 text-lg shadow-xl hover:shadow-2xl hover:scale-105 transition-all duration-300 rounded-xl"
              >
                {cta}
                <ArrowRight className="w-5 h-5 ml-2 group-hover:translate-x-1 transition-transform" />
              </Button>
            </div>
          </div>
        </Container>
      </section>

      {/* Wave Divider */}
      <div className="relative h-24 bg-palette-dark">
        <svg className="absolute bottom-0 w-full h-24" viewBox="0 0 1440 120" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M0,64 C360,96 720,32 1080,64 C1260,80 1350,72 1440,64 L1440,120 L0,120 Z" fill={paletteColors.darkLighter} opacity="0.8"/>
          <path d="M0,80 C360,48 720,96 1080,64 C1260,48 1350,56 1440,64 L1440,120 L0,120 Z" fill={paletteColors.darkLighter}/>
        </svg>
      </div>

      {/* Phone Preview Section */}
      <section className="py-24 md:py-32 bg-palette-dark-lighter relative overflow-hidden">
        {/* Background decorations */}
        <div className="absolute inset-0 pointer-events-none opacity-20">
          <div className="absolute top-1/3 -left-40 w-[500px] h-[500px] rounded-full blur-3xl" style={{ background: `radial-gradient(circle, ${platformColor}40, transparent)` }}></div>
          <div className="absolute bottom-1/3 -right-40 w-[500px] h-[500px] bg-gradient-to-tl from-palette-cream/10 to-transparent rounded-full blur-3xl"></div>
        </div>

        <Container className="relative z-10">
          <div className="text-center mb-16 max-w-3xl mx-auto">
            <div className="inline-block mb-6">
              <div className="flex items-center gap-2 rounded-full px-4 py-2 border" style={{ backgroundColor: `${platformColor}10`, borderColor: `${platformColor}20` }}>
                <div className="w-2 h-2 rounded-full animate-pulse" style={{ backgroundColor: platformColor }}></div>
                <span className="text-sm font-semibold text-palette-cream">See It In Action</span>
              </div>
            </div>
            <h2 className="text-3xl sm:text-4xl md:text-5xl font-black text-palette-cream mb-6">
              Optimized for {platformName}
            </h2>
            <p className="text-lg text-palette-cream/70">
              Your content will look perfect on {platformName} with platform-specific optimizations
            </p>
          </div>

          <div className="max-w-md mx-auto">
            <SocialPlatformPreview
              platformName={platformName}
              platformIcon={platformIcon}
              platformColor={platformColor}
              mockContent={mockContent}
            />
          </div>
        </Container>
      </section>

      {/* Wave Divider */}
      <div className="relative h-24 bg-palette-dark-lighter">
        <svg className="absolute bottom-0 w-full h-24" viewBox="0 0 1440 120" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M0,64 C360,96 720,32 1080,64 C1260,80 1350,72 1440,64 L1440,120 L0,120 Z" fill={paletteColors.darkLighter} opacity="0.8"/>
          <path d="M0,80 C360,48 720,96 1080,64 C1260,48 1350,56 1440,64 L1440,120 L0,120 Z" fill={paletteColors.darkLighter}/>
        </svg>
      </div>

      {/* Benefits Section - Clean and Minimal */}
      <section className="py-20 md:py-24 bg-palette-dark-lighter relative">
        <Container className="relative z-10">
          <div className="text-center mb-16 max-w-3xl mx-auto">
            <div className="inline-block mb-6">
              <div className="flex items-center gap-2 bg-palette-orange/10 border border-palette-orange/20 rounded-full px-4 py-2">
                <div className="w-2 h-2 bg-palette-orange rounded-full animate-pulse"></div>
                <span className="text-sm font-semibold text-palette-cream">{t('whyAntworkFor', { platformName })}</span>
              </div>
            </div>
            <h2 className="text-3xl sm:text-4xl md:text-5xl font-black text-palette-cream mb-6">
              {t('streamlinePresence', { platformName })}
            </h2>
          </div>

          <div className="max-w-5xl mx-auto grid grid-cols-1 md:grid-cols-3 gap-6">
            {benefits.map((benefit, index) => {
              const Icon = benefitIcons[index % benefitIcons.length];
              
              return (
                <div 
                  key={index}
                  className="group bg-palette-dark border border-palette-cream/10 hover:border-palette-orange/30 rounded-2xl p-8 transition-all duration-300 hover:scale-105 hover:shadow-lg"
                >
                  <div className="flex flex-col items-center text-center gap-4">
                    <div className="w-14 h-14 bg-palette-orange/10 rounded-xl flex items-center justify-center group-hover:bg-palette-orange/20 transition-colors">
                      <Icon className="w-7 h-7 text-palette-orange" />
                    </div>
                    <h3 className="text-xl font-bold text-palette-cream group-hover:text-palette-orange transition-colors">
                      {benefit.title}
                    </h3>
                    <p className="text-palette-cream/70 leading-relaxed">
                      {benefit.description}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </Container>
      </section>

      {/* Wave Divider */}
      <div className="relative h-24 bg-palette-dark-lighter">
        <svg className="absolute bottom-0 w-full h-24" viewBox="0 0 1440 120" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M0,64 C360,96 720,32 1080,64 C1260,80 1350,72 1440,64 L1440,120 L0,120 Z" fill={paletteColors.dark} opacity="0.8"/>
          <path d="M0,80 C360,48 720,96 1080,64 C1260,48 1350,56 1440,64 L1440,120 L0,120 Z" fill={paletteColors.dark}/>
        </svg>
      </div>

      {/* Use Cases Section - Enhanced with Visual Cards */}
      <section className="py-24 md:py-32 bg-palette-dark relative overflow-hidden">
        {/* Background decorations */}
        <div className="absolute inset-0 pointer-events-none opacity-30">
          <div className="absolute top-1/4 -left-40 w-[600px] h-[600px] bg-gradient-to-br from-palette-orange/20 to-transparent rounded-full blur-3xl"></div>
          <div className="absolute bottom-1/4 -right-40 w-[600px] h-[600px] bg-gradient-to-tl from-palette-blue/20 to-transparent rounded-full blur-3xl"></div>
        </div>

        {/* Scattered platform icons in background */}
        <div className="hidden md:block absolute inset-0 pointer-events-none overflow-hidden opacity-5">
          <Image src={platformIcon} alt={platformName} width={120} height={120} className="absolute top-[15%] left-[8%] transform -rotate-12" loading="lazy" />
          <Image src={platformIcon} alt={platformName} width={100} height={100} className="absolute top-[60%] right-[12%] transform rotate-20" loading="lazy" />
          <Image src={platformIcon} alt={platformName} width={90} height={90} className="absolute bottom-[20%] left-[15%] transform -rotate-6" loading="lazy" />
        </div>

        <Container className="relative z-10">
          <div className="text-center mb-16 max-w-3xl mx-auto">
            <div className="inline-block mb-6">
              <div className="flex items-center gap-2 bg-palette-orange/10 border border-palette-orange/20 rounded-full px-4 py-2">
                <div className="w-2 h-2 bg-palette-orange rounded-full animate-pulse"></div>
                <span className="text-sm font-semibold text-palette-cream">{t('useCases')}</span>
              </div>
            </div>
            <h2 className="text-3xl sm:text-4xl md:text-5xl font-black text-palette-cream mb-6">
              {t('perfectForEveryTeam')}
            </h2>
            <p className="text-lg text-palette-cream/70">
              {t('seeHowProfessionals', { platformName })}
            </p>
          </div>

          <div className="max-w-6xl mx-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {useCases.map((useCase, index) => {
              const Icon = useCaseIcons[index % useCaseIcons.length];
              
              return (
                <div 
                  key={index}
                  className="group relative bg-gradient-to-br from-palette-dark-lighter to-palette-dark border border-palette-cream/10 hover:border-palette-orange/40 rounded-3xl p-8 transition-all duration-500 hover:scale-105 hover:shadow-2xl hover:shadow-palette-orange/10"
                >
                  {/* Gradient overlay on hover */}
                  <div className="absolute inset-0 bg-gradient-to-br from-palette-orange/0 to-palette-orange/0 group-hover:from-palette-orange/5 group-hover:to-transparent rounded-3xl transition-all duration-500"></div>
                  
                  <div className="relative z-10 flex flex-col items-center text-center gap-6">
                    {/* Icon with animated background */}
                    <div className="relative">
                      <div className="absolute inset-0 bg-palette-orange/20 rounded-2xl blur-xl group-hover:blur-2xl transition-all duration-500"></div>
                      <div className="relative w-20 h-20 bg-gradient-to-br from-palette-orange/20 to-palette-orange/5 rounded-2xl flex items-center justify-center group-hover:scale-110 group-hover:rotate-3 transition-all duration-500 border border-palette-orange/20 group-hover:border-palette-orange/40">
                        <Icon className="w-10 h-10 text-palette-orange group-hover:scale-110 transition-transform duration-500" />
                      </div>
                    </div>

                    {/* Platform icon watermark */}
                    <div className="absolute top-4 right-4 opacity-10 group-hover:opacity-20 transition-opacity duration-500">
                      <Image
                        src={platformIcon}
                        alt={platformName}
                        width={32}
                        height={32}
                        className="object-contain transform rotate-12"
                        loading="lazy"
                      />
                    </div>

                    {/* Use case text */}
                    <p className="text-palette-cream/80 group-hover:text-palette-cream font-semibold text-lg leading-relaxed transition-colors duration-300">
                      {useCase}
                    </p>

                    {/* Decorative bottom accent */}
                    <div className="w-12 h-1 bg-gradient-to-r from-transparent via-palette-orange/30 to-transparent group-hover:via-palette-orange/60 transition-all duration-500"></div>
                  </div>
                </div>
              );
            })}
          </div>
        </Container>
      </section>

      {/* Wave Divider */}
      <div className="relative h-24 bg-palette-dark">
        <svg className="absolute bottom-0 w-full h-24" viewBox="0 0 1440 120" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M0,64 C360,96 720,32 1080,64 C1260,80 1350,72 1440,64 L1440,120 L0,120 Z" fill={paletteColors.darkLighter} opacity="0.8"/>
          <path d="M0,80 C360,48 720,96 1080,64 C1260,48 1350,56 1440,64 L1440,120 L0,120 Z" fill={paletteColors.darkLighter}/>
        </svg>
      </div>

      {/* All Features Grid - Reused from homepage */}
      <AllFeaturesGrid />

      {/* Wave Divider */}
      <div className="relative h-24 bg-palette-dark-lighter">
        <svg className="absolute bottom-0 w-full h-24" viewBox="0 0 1440 120" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M0,64 C360,96 720,32 1080,64 C1260,80 1350,72 1440,64 L1440,120 L0,120 Z" fill={paletteColors.dark} opacity="0.8"/>
          <path d="M0,80 C360,48 720,96 1080,64 C1260,48 1350,56 1440,64 L1440,120 L0,120 Z" fill={paletteColors.dark}/>
        </svg>
      </div>

      {/* CTA Section - Organic Design */}
      <section className="py-32 bg-palette-dark relative overflow-hidden">
        {/* Organic background shapes */}
        <div className="absolute inset-0 pointer-events-none opacity-30">
          <div className="absolute top-1/4 -left-20 w-96 h-96 bg-palette-orange/10 rounded-full blur-3xl"></div>
          <div className="absolute bottom-1/4 -right-20 w-96 h-96 bg-palette-blue/10 rounded-full blur-3xl"></div>
        </div>

        <Container>
          <div className="relative max-w-5xl mx-auto">
            <div className="bg-gradient-to-br from-palette-dark-lighter via-palette-dark to-palette-dark-lighter rounded-3xl border border-palette-orange/20 p-12 md:p-16 text-center relative overflow-hidden">
              {/* Decorative corner accents */}
              <div className="absolute top-0 left-0 w-32 h-32 bg-gradient-to-br from-palette-orange/10 to-transparent rounded-br-full"></div>
              <div className="absolute bottom-0 right-0 w-32 h-32 bg-gradient-to-tl from-palette-orange/10 to-transparent rounded-tl-full"></div>
              
              <div className="relative z-10 space-y-8">
                <div className="inline-block">
                  <div className="w-16 h-16 md:w-20 md:h-20 mx-auto bg-palette-orange/10 rounded-2xl flex items-center justify-center mb-6">
                    <Image 
                      src={platformIcon} 
                      alt={platformName} 
                      width={48} 
                      height={48} 
                      className="object-contain w-8 h-8 md:w-12 md:h-12"
                    />
                  </div>
                </div>

                <h2 className="text-3xl sm:text-4xl md:text-5xl font-black text-palette-cream mb-6 leading-tight">
                  {t('readyToStreamline', { platformName })}
                </h2>
                
                <p className="text-lg md:text-xl text-palette-cream/70 max-w-2xl mx-auto leading-relaxed">
                  {t('joinTeams', { platformName })}
                </p>
                
                <div className="pt-4">
                  <Button
                    onClick={handleCTA}
                    size="lg"
                    className="group bg-gradient-to-r from-palette-orange to-palette-orange/80 hover:from-palette-orange/90 hover:to-palette-orange/70 text-white font-bold px-10 py-7 text-lg shadow-2xl hover:shadow-palette-orange/20 hover:scale-105 transition-all duration-300 rounded-xl relative overflow-hidden"
                  >
                    <span className="relative z-10 flex items-center">
                      {cta}
                      <ArrowRight className="w-5 h-5 ml-2 group-hover:translate-x-1 transition-transform" />
                    </span>
                    <div className="absolute inset-0 bg-gradient-to-r from-white/0 via-white/10 to-white/0 translate-x-[-100%] group-hover:translate-x-[100%] transition-transform duration-1000"></div>
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </Container>
      </section>
    </>
  );
}
