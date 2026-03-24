"use client";

import React, { useState } from 'react';
import Image from 'next/image';
import { useRouter } from '@/i18n/routing';
import { useAuth } from '@/components/auth/auth-context-lite';
import { ArrowRight, ChevronDown, ChevronUp, Sparkles, Wand2, Calendar, Users, Globe, Target, Palette, Eye, RefreshCw, FolderOpen, Zap, MessageSquare, CheckCircle, Hash, Share2, Clock, Shield, Bot, PenTool, BarChart3, Image as ImageIcon, BookOpen, Search, Check } from 'lucide-react';

// Icon mapping for string-based icon names
const iconMap = {
  Sparkles, Wand2, Calendar, Users, Globe, Target, Palette, Eye, RefreshCw, FolderOpen,
  Zap, MessageSquare, CheckCircle, Hash, Share2, Clock, Shield, Bot, PenTool, BarChart3,
  Image: ImageIcon, BookOpen, Search, Check,
};

type IconName = keyof typeof iconMap;

export interface HowItWorksStep {
  number: number;
  icon: IconName;
  title: string;
  description: string;
  visualElement?: React.ReactNode;
}

export interface FeatureHighlight {
  icon: IconName;
  title: string;
  description: string;
  color?: string;
}

export interface UseCase {
  title: string;
  description?: string;
  icon?: IconName;
  beforeAfter?: { before: string; after: string };
}

export interface RelatedFeature {
  slug: string;
  title: string;
  description: string;
  icon: IconName;
}

export interface FeaturePageProps {
  heroIcon: IconName | string;
  heroIconColor?: string;
  heroTitle: string;
  heroSubtitle: string;
  heroCta: string;
  demoTitle?: string;
  demoDescription?: string;
  demoComponent: React.ReactNode;
  howItWorksTitle: string;
  howItWorksSteps: HowItWorksStep[];
  highlightsTitle: string;
  highlightsSubtitle?: string;
  highlights: FeatureHighlight[];
  useCasesTitle?: string;
  useCasesSubtitle?: string;
  useCases?: UseCase[];
  relatedFeaturesTitle: string;
  relatedFeatures: RelatedFeature[];
  faqTitle?: string;
  faqItems?: { question: string; answer: string }[];
  ctaTitle: string;
  ctaDescription: string;
  ctaButton: string;
}

function FaqItem({ question, answer }: { question: string; answer: string }) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <div className="border-b border-[#1a1a1a]">
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="w-full flex items-center justify-between py-4 text-left"
      >
        <h3 className={`text-sm font-medium pr-4 ${isOpen ? 'text-palette-orange' : 'text-white'}`}>{question}</h3>
        {isOpen ? (
          <ChevronUp className="w-4 h-4 text-palette-orange shrink-0" />
        ) : (
          <ChevronDown className="w-4 h-4 text-[#555555] shrink-0" />
        )}
      </button>
      {isOpen && (
        <p className="pb-4 text-[13px] text-[#777777] leading-relaxed">{answer}</p>
      )}
    </div>
  );
}

export function FeaturePageTemplate({
  heroIcon,
  heroTitle,
  heroSubtitle,
  heroCta,
  demoComponent,
  howItWorksTitle,
  howItWorksSteps,
  highlightsTitle,
  highlightsSubtitle,
  highlights,
  useCasesTitle,
  useCasesSubtitle,
  useCases,
  relatedFeaturesTitle,
  relatedFeatures,
  ctaTitle,
  ctaDescription,
  ctaButton,
  faqTitle,
  faqItems,
}: FeaturePageProps) {
  const router = useRouter();
  const { user } = useAuth();

  const handleCTA = () => {
    router.push(user ? '/home' : '/login');
  };

  const HeroIcon = heroIcon in iconMap ? iconMap[heroIcon as IconName] : null;
  const isImagePath = typeof heroIcon === 'string' && !HeroIcon;

  return (
    <>
      {/* Hero */}
      <section className="min-h-[70vh] flex flex-col items-center justify-center text-center pt-32 md:pt-40 pb-20 bg-[#0A0A0A]">
        <div className="max-w-4xl mx-auto px-4 flex flex-col items-center gap-5">
          <div className="w-14 h-14 rounded-[14px] bg-palette-orange/10 flex items-center justify-center">
            {HeroIcon ? (
              <HeroIcon className="w-7 h-7 text-palette-orange" />
            ) : isImagePath ? (
              <Image src={heroIcon as string} alt="" width={28} height={28} className="object-contain" />
            ) : null}
          </div>
          <h1 className="text-4xl sm:text-5xl md:text-[48px] font-extrabold text-white leading-[1.15]">
            {heroTitle}
          </h1>
          <p className="text-base text-[#777777] max-w-xl leading-relaxed">
            {heroSubtitle}
          </p>
          <button
            onClick={handleCTA}
            className="inline-flex items-center gap-2 bg-palette-orange text-[#0A0A0A] px-7 py-3.5 rounded-lg font-semibold text-sm hover:bg-palette-orange/90 transition-colors mt-2"
          >
            {heroCta}
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </section>

      {/* Demo */}
      {demoComponent && (
        <section className="pb-16 bg-[#0A0A0A]">
          <div className="max-w-5xl mx-auto px-4">
            {demoComponent}
          </div>
        </section>
      )}

      {/* How It Works */}
      <section className="py-16 md:py-24 bg-[#0A0A0A]">
        <div className="max-w-6xl mx-auto px-4">
          <div className="text-center mb-10">
            <span className="font-jetbrains text-xs font-semibold text-palette-orange tracking-[3px]">
              {'// HOW IT WORKS'}
            </span>
            <h2 className="text-2xl md:text-[32px] font-bold text-white mt-4">{howItWorksTitle}</h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {howItWorksSteps.map((step, index) => {
              const StepIcon = iconMap[step.icon];
              return (
                <div key={step.number} className="flex flex-col gap-4 p-5 md:p-6 rounded-xl bg-[#141414] border border-[#222222]">
                  <div className="flex items-center gap-3">
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center ${
                      index === 0 ? 'bg-palette-orange' : 'border border-[#222222]'
                    }`}>
                      <span className={`font-jetbrains text-sm font-bold ${index === 0 ? 'text-[#0A0A0A]' : 'text-[#555555]'}`}>
                        {step.number}
                      </span>
                    </div>
                    <h3 className="text-[15px] font-semibold text-white">{step.title}</h3>
                  </div>
                  <p className="text-[13px] text-[#777777] leading-relaxed">{step.description}</p>
                  {step.visualElement && <div className="mt-2">{step.visualElement}</div>}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Feature Highlights */}
      <section className="py-16 md:py-24 bg-[#0A0A0A]">
        <div className="max-w-6xl mx-auto px-4">
          <div className="text-center mb-10">
            <span className="font-jetbrains text-xs font-semibold text-palette-orange tracking-[3px]">
              {'// FEATURE HIGHLIGHTS'}
            </span>
            <h2 className="text-2xl md:text-[32px] font-bold text-white mt-4">{highlightsTitle}</h2>
            {highlightsSubtitle && <p className="text-sm text-[#777777] mt-3 max-w-lg mx-auto">{highlightsSubtitle}</p>}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {highlights.map((hl, index) => {
              const HlIcon = iconMap[hl.icon];
              return (
                <div key={index} className="flex flex-col gap-3 p-5 rounded-xl bg-[#141414] border border-[#222222] hover:border-[#333333] transition-colors">
                  <div className="w-9 h-9 rounded-lg bg-palette-orange/10 flex items-center justify-center">
                    <HlIcon className="w-[18px] h-[18px] text-palette-orange" />
                  </div>
                  <h3 className="text-sm font-semibold text-white">{hl.title}</h3>
                  <p className="text-xs text-[#777777] leading-relaxed">{hl.description}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Use Cases */}
      {useCases && useCases.length > 0 && (
        <section className="py-16 md:py-24 bg-[#0A0A0A]">
          <div className="max-w-6xl mx-auto px-4">
            <div className="text-center mb-10">
              {useCasesTitle && (
                <>
                  <span className="font-jetbrains text-xs font-semibold text-palette-orange tracking-[3px]">
                    {'// USE CASES'}
                  </span>
                  <h2 className="text-2xl md:text-[32px] font-bold text-white mt-4">{useCasesTitle}</h2>
                </>
              )}
              {useCasesSubtitle && <p className="text-sm text-[#777777] mt-3 max-w-lg mx-auto">{useCasesSubtitle}</p>}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {useCases.map((uc, index) => {
                const UcIcon = uc.icon ? iconMap[uc.icon] : null;
                return (
                  <div key={index} className="flex flex-col gap-3 p-5 rounded-xl bg-[#141414] border border-[#222222] hover:border-[#333333] transition-colors">
                    {UcIcon && (
                      <div className="w-9 h-9 rounded-lg bg-palette-orange/10 flex items-center justify-center">
                        <UcIcon className="w-[18px] h-[18px] text-palette-orange" />
                      </div>
                    )}
                    <h3 className="text-sm font-semibold text-white">{uc.title}</h3>
                    {uc.description && <p className="text-xs text-[#777777] leading-relaxed">{uc.description}</p>}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* Related Features */}
      <section className="pb-16 md:pb-24 bg-[#0A0A0A]">
        <div className="max-w-5xl mx-auto px-4">
          <span className="font-jetbrains text-xs font-semibold text-palette-orange tracking-[3px]">
            {'// RELATED FEATURES'}
          </span>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-6">
            {relatedFeatures.map((feature) => {
              const FeatureIcon = iconMap[feature.icon];
              return (
                <button
                  key={feature.slug}
                  onClick={() => router.push(`/features/${feature.slug}`)}
                  className="flex items-center gap-3 p-4 md:p-5 rounded-xl border border-[#222222] hover:border-[#333333] transition-colors text-left group"
                >
                  <div className="w-9 h-9 rounded-lg bg-palette-orange/10 flex items-center justify-center shrink-0">
                    <FeatureIcon className="w-[18px] h-[18px] text-palette-orange" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="text-sm font-semibold text-white group-hover:text-palette-orange transition-colors">{feature.title}</h3>
                    <p className="text-xs text-[#555555]">{feature.description}</p>
                  </div>
                  <ArrowRight className="w-4 h-4 text-[#333333] group-hover:text-palette-orange shrink-0 transition-colors" />
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* FAQ */}
      {faqItems && faqItems.length > 0 && (
        <section className="pb-16 md:pb-24 bg-[#0A0A0A]">
          <div className="max-w-2xl mx-auto px-4">
            <span className="font-jetbrains text-xs font-semibold text-palette-orange tracking-[3px]">
              {'// FAQ'}
            </span>
            {faqTitle && <h2 className="text-xl font-bold text-white mt-4 mb-6">{faqTitle}</h2>}
            <div>
              {faqItems.map((item, index) => (
                <FaqItem key={index} question={item.question} answer={item.answer} />
              ))}
            </div>
          </div>
        </section>
      )}

      {/* CTA */}
      <section className="bg-[#0A0A0A] border-t border-[#1a1a1a]">
        <div className="max-w-3xl mx-auto text-center py-16 md:py-24 px-4">
          <h2 className="text-2xl md:text-[28px] font-bold text-white mb-4">{ctaTitle}</h2>
          <p className="text-sm text-[#555555] mb-8 max-w-md mx-auto">{ctaDescription}</p>
          <button
            onClick={handleCTA}
            className="inline-flex items-center gap-2 bg-palette-orange text-[#0A0A0A] px-7 py-3.5 rounded-lg font-semibold text-sm hover:bg-palette-orange/90 transition-colors"
          >
            {ctaButton}
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </section>
    </>
  );
}
