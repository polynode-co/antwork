"use client";

import React from 'react';
import Image from 'next/image';
import { Button } from '@/components/ui/button';
import { useRouter } from '@/i18n/routing';
import { useAuth } from '@/components/auth/auth-context';
import { Check, ArrowRight } from 'lucide-react';

interface PlatformFeature {
  title: string;
  description: string;
}

interface PlatformPageProps {
  platformName: string;
  platformIcon: string;
  tagline: string;
  description: string;
  heroImage?: string;
  features: PlatformFeature[];
  useCases: string[];
  characterLimit?: string;
  postTypes?: string[];
  cta: string;
}

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

export function PlatformPageTemplate({
  platformName,
  platformIcon,
  tagline,
  description,
  features,
  useCases,
  characterLimit,
  postTypes,
  cta
}: PlatformPageProps) {
  const router = useRouter();
  const { user } = useAuth();

  const handleCTA = () => {
    if (user) {
      router.push('/home');
    } else {
      router.push('/login');
    }
  };

  return (
    <>
      {/* Hero Section */}
      <section className="min-h-[70vh] flex flex-col items-center justify-center text-center pt-32 md:pt-40 pb-20 bg-[#222222] relative overflow-hidden">
        {/* Scattered Ants Decoration - Hidden on mobile */}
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

        <Container className="relative z-10">
          <div className="flex flex-col items-center gap-8 max-w-4xl mx-auto">
            {/* Platform Icon with animated ring */}
            <div className="relative group">
              <div className="absolute -inset-4 bg-gradient-to-r from-[#ff6d1f]/20 via-palette-cream/10 to-[#ff6d1f]/20 rounded-full blur-xl group-hover:blur-2xl transition-all duration-500"></div>
              <div className="relative w-24 h-24 md:w-28 md:h-28 flex items-center justify-center bg-[#2a2a2a] rounded-2xl border border-palette-cream/20 group-hover:border-[#ff6d1f]/40 transition-all duration-300 group-hover:scale-110 group-hover:rotate-3">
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
              
              <p className="text-lg md:text-xl text-palette-cream/70 max-w-2xl leading-relaxed">
                {description}
              </p>
            </div>

            <div className="flex flex-col sm:flex-row gap-4 mt-4">
              <Button
                onClick={handleCTA}
                size="lg"
                className="group bg-gradient-to-r from-[#ff6d1f] to-[#ff6d1f]/80 hover:from-[#ff6d1f]/90 hover:to-[#ff6d1f]/70 text-white font-bold px-8 py-6 text-lg shadow-xl hover:shadow-2xl hover:scale-105 transition-all duration-300 rounded-xl"
              >
                {cta}
                <ArrowRight className="w-5 h-5 ml-2 group-hover:translate-x-1 transition-transform" />
              </Button>
            </div>
          </div>
        </Container>
      </section>

      {/* Wave Divider */}
      <div className="relative h-24 bg-[#222222]">
        <svg className="absolute bottom-0 w-full h-24" viewBox="0 0 1440 120" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M0,64 C360,96 720,32 1080,64 C1260,80 1350,72 1440,64 L1440,120 L0,120 Z" fill="#2a2a2a" opacity="0.8"/>
          <path d="M0,80 C360,48 720,96 1080,64 C1260,48 1350,56 1440,64 L1440,120 L0,120 Z" fill="#2a2a2a"/>
        </svg>
      </div>

      {/* Features Section - Asymmetric Layout */}
      <section className="py-24 md:py-32 bg-[#2a2a2a] relative">
        {/* Subtle background pattern */}
        <div className="absolute inset-0 opacity-5">
          <div className="absolute inset-0" style={{backgroundImage: 'radial-gradient(circle at 2px 2px, rgba(243, 231, 208, 0.3) 1px, transparent 0)', backgroundSize: '40px 40px'}}></div>
        </div>

        <Container className="relative z-10">
          <div className="text-center mb-20 max-w-3xl mx-auto">
            <div className="inline-block mb-6">
              <div className="flex items-center gap-2 bg-[#ff6d1f]/10 border border-[#ff6d1f]/20 rounded-full px-4 py-2">
                <div className="w-2 h-2 bg-[#ff6d1f] rounded-full animate-pulse"></div>
                <span className="text-sm font-semibold text-palette-cream">Features</span>
              </div>
            </div>
            <h2 className="text-3xl sm:text-4xl md:text-5xl font-black text-palette-cream mb-6">
              Powerful {platformName} Features
            </h2>
            <p className="text-lg text-palette-cream/70">
              Everything you need to manage your {platformName} content efficiently
            </p>
          </div>

          <div className="max-w-7xl mx-auto space-y-8">
            {features.map((feature, index) => {
              const isEven = index % 2 === 0;
              const isFirst = index === 0;
              
              return (
                <div 
                  key={index}
                  className={`group relative ${
                    isFirst 
                      ? 'bg-gradient-to-br from-[#ff6d1f]/5 via-[#222222] to-[#222222] border-2 border-[#ff6d1f]/20' 
                      : 'bg-[#222222] border border-palette-cream/10'
                  } rounded-3xl overflow-hidden hover:border-[#ff6d1f]/30 transition-all duration-300`}
                >
                  {/* Feature Content */}
                  <div className={`flex flex-col ${isEven ? 'md:flex-row' : 'md:flex-row-reverse'} items-center gap-8 p-8 md:p-12`}>
                    {/* Icon Side */}
                    <div className="flex-shrink-0">
                      <div className={`relative ${isFirst ? 'w-20 h-20' : 'w-16 h-16'}`}>
                        <div className={`absolute inset-0 bg-[#ff6d1f]/10 rounded-2xl ${isFirst ? 'animate-pulse' : ''}`}></div>
                        <div className="absolute inset-0 flex items-center justify-center">
                          <Check className={`${isFirst ? 'w-10 h-10' : 'w-8 h-8'} text-[#ff6d1f]`} />
                        </div>
                        {isFirst && (
                          <div className="absolute -inset-2 border-2 border-[#ff6d1f]/20 rounded-2xl"></div>
                        )}
                      </div>
                    </div>

                    {/* Text Content */}
                    <div className="flex-1 text-center md:text-left">
                      <h3 className={`${isFirst ? 'text-2xl md:text-3xl' : 'text-xl md:text-2xl'} font-bold text-palette-cream mb-3 group-hover:text-[#ff6d1f] transition-colors duration-300`}>
                        {feature.title}
                      </h3>
                      <p className={`${isFirst ? 'text-lg' : 'text-base'} text-palette-cream/70 leading-relaxed`}>
                        {feature.description}
                      </p>
                    </div>
                  </div>

                  {/* Decorative gradient overlay */}
                  <div className="absolute inset-0 bg-gradient-to-r from-transparent via-[#ff6d1f]/0 to-transparent group-hover:via-[#ff6d1f]/5 transition-all duration-300 pointer-events-none"></div>
                </div>
              );
            })}
          </div>
        </Container>
      </section>

      {/* Platform Specifications - Side by Side */}
      {(characterLimit || postTypes) && (
        <>
          {/* Angled Divider */}
          <div className="relative h-20 bg-[#2a2a2a]">
            <div className="absolute inset-0 bg-[#222222] transform -skew-y-1 origin-top-right"></div>
          </div>

          <section className="py-24 bg-[#222222] relative">
            {/* Glow effect */}
            <div className="absolute inset-0 bg-gradient-to-b from-[#ff6d1f]/5 via-transparent to-[#ff6d1f]/5 pointer-events-none"></div>

            <Container className="relative z-10">
              <div className="max-w-5xl mx-auto">
                <div className="text-center mb-16">
                  <div className="inline-block mb-6">
                    <div className="flex items-center gap-2 bg-[#ff6d1f]/10 border border-[#ff6d1f]/20 rounded-full px-4 py-2">
                      <div className="w-2 h-2 bg-[#ff6d1f] rounded-full animate-pulse"></div>
                      <span className="text-sm font-semibold text-palette-cream">Specifications</span>
                    </div>
                  </div>
                  <h2 className="text-3xl sm:text-4xl font-black text-palette-cream">
                    {platformName} Specifications
                  </h2>
                </div>
              
              <div className="bg-gradient-to-br from-[#222222] via-[#2a2a2a] to-[#222222] border border-[#ff6d1f]/20 rounded-3xl p-8 md:p-12 shadow-2xl">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-12 md:gap-16">
                  {characterLimit && (
                    <div className="space-y-4">
                      <div className="flex items-center gap-3 mb-6">
                        <div className="w-10 h-10 bg-[#ff6d1f]/10 rounded-lg flex items-center justify-center">
                          <span className="text-2xl">📝</span>
                        </div>
                        <h3 className="text-xl md:text-2xl font-bold text-palette-cream">Character Limits</h3>
                      </div>
                      <p className="text-base md:text-lg text-palette-cream/80 leading-relaxed pl-13">
                        {characterLimit}
                      </p>
                    </div>
                  )}
                  
                  {postTypes && postTypes.length > 0 && (
                    <div className="space-y-4">
                      <div className="flex items-center gap-3 mb-6">
                        <div className="w-10 h-10 bg-[#ff6d1f]/10 rounded-lg flex items-center justify-center">
                          <span className="text-2xl">📱</span>
                        </div>
                        <h3 className="text-xl md:text-2xl font-bold text-palette-cream">Post Types</h3>
                      </div>
                      <ul className="space-y-3 pl-13">
                        {postTypes.map((type, index) => (
                          <li key={index} className="flex items-center gap-3 text-palette-cream/80">
                            <div className="w-1.5 h-1.5 bg-[#ff6d1f] rounded-full"></div>
                            <span className="text-base md:text-lg">{type}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </Container>
        </section>
        </>
      )}

      {/* Wave Divider */}
      <div className="relative h-24 bg-[#222222]">
        <svg className="absolute top-0 w-full h-24" viewBox="0 0 1440 120" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M0,56 C360,88 720,24 1080,56 C1260,72 1350,64 1440,56 L1440,0 L0,0 Z" fill="#2a2a2a" opacity="0.8"/>
          <path d="M0,72 C360,40 720,88 1080,56 C1260,40 1350,48 1440,56 L1440,0 L0,0 Z" fill="#2a2a2a"/>
        </svg>
      </div>

      {/* Use Cases Section - Flowing List */}
      <section className="py-24 md:py-32 bg-[#2a2a2a] relative overflow-hidden">
        {/* Organic background shapes */}
        <div className="absolute top-1/3 left-0 w-96 h-96 bg-[#ff6d1f]/5 rounded-full blur-3xl"></div>
        <div className="absolute bottom-1/3 right-0 w-96 h-96 bg-palette-blue/5 rounded-full blur-3xl"></div>

        <Container className="relative z-10">
          <div className="text-center mb-16 max-w-3xl mx-auto">
            <div className="inline-block mb-6">
              <div className="flex items-center gap-2 bg-[#ff6d1f]/10 border border-[#ff6d1f]/20 rounded-full px-4 py-2">
                <div className="w-2 h-2 bg-[#ff6d1f] rounded-full animate-pulse"></div>
                <span className="text-sm font-semibold text-palette-cream">Use Cases</span>
              </div>
            </div>
            <h2 className="text-3xl sm:text-4xl md:text-5xl font-black text-palette-cream mb-6">
              Perfect For
            </h2>
            <p className="text-lg text-palette-cream/70">
              See how different teams use Antwork for {platformName}
            </p>
          </div>

          <div className="max-w-4xl mx-auto">
            <div className="flex flex-wrap gap-4 justify-center">
              {useCases.map((useCase, index) => (
                <div 
                  key={index}
                  className="group relative bg-[#2a2a2a] hover:bg-[#ff6d1f]/5 border border-palette-cream/10 hover:border-[#ff6d1f]/30 rounded-2xl px-6 py-4 transition-all duration-300 hover:scale-105 hover:shadow-lg"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-2 h-2 bg-[#ff6d1f] rounded-full group-hover:scale-150 transition-transform duration-300"></div>
                    <p className="text-palette-cream/80 group-hover:text-palette-cream font-medium transition-colors">
                      {useCase}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </Container>
      </section>

      {/* Wave Divider */}
      <div className="relative h-24 bg-[#2a2a2a]">
        <svg className="absolute bottom-0 w-full h-24" viewBox="0 0 1440 120" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M0,64 C360,96 720,32 1080,64 C1260,80 1350,72 1440,64 L1440,120 L0,120 Z" fill="#222222" opacity="0.8"/>
          <path d="M0,80 C360,48 720,96 1080,64 C1260,48 1350,56 1440,64 L1440,120 L0,120 Z" fill="#222222"/>
        </svg>
      </div>

      {/* CTA Section - Organic Design */}
      <section className="py-32 bg-[#222222] relative overflow-hidden">
        {/* Organic background shapes */}
        <div className="absolute inset-0 pointer-events-none opacity-30">
          <div className="absolute top-1/4 -left-20 w-96 h-96 bg-[#ff6d1f]/10 rounded-full blur-3xl"></div>
          <div className="absolute bottom-1/4 -right-20 w-96 h-96 bg-palette-blue/10 rounded-full blur-3xl"></div>
        </div>

        <Container>
          <div className="relative max-w-5xl mx-auto">
            <div className="bg-gradient-to-br from-[#2a2a2a] via-[#222222] to-[#2a2a2a] rounded-3xl border border-[#ff6d1f]/20 p-12 md:p-16 text-center relative overflow-hidden">
              {/* Decorative corner accents */}
              <div className="absolute top-0 left-0 w-32 h-32 bg-gradient-to-br from-[#ff6d1f]/10 to-transparent rounded-br-full"></div>
              <div className="absolute bottom-0 right-0 w-32 h-32 bg-gradient-to-tl from-[#ff6d1f]/10 to-transparent rounded-tl-full"></div>
              
              <div className="relative z-10 space-y-8">
                <div className="inline-block">
                  <div className="w-16 h-16 md:w-20 md:h-20 mx-auto bg-[#ff6d1f]/10 rounded-2xl flex items-center justify-center mb-6">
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
                  Ready to Streamline Your<br className="hidden sm:block" /> {platformName} Content?
                </h2>
                
                <p className="text-lg md:text-xl text-palette-cream/70 max-w-2xl mx-auto leading-relaxed">
                  Join teams who are already using Antwork to manage their {platformName} presence
                </p>
                
                <div className="pt-4">
                  <Button
                    onClick={handleCTA}
                    size="lg"
                    className="group bg-gradient-to-r from-[#ff6d1f] to-[#ff6d1f]/80 hover:from-[#ff6d1f]/90 hover:to-[#ff6d1f]/70 text-white font-bold px-10 py-7 text-lg shadow-2xl hover:shadow-[#ff6d1f]/20 hover:scale-105 transition-all duration-300 rounded-xl relative overflow-hidden"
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
