"use client";

import React from 'react';
import { useRouter } from '@/i18n/routing';
import { useAuth } from '@/components/auth/auth-context';
import { Check, ArrowRight } from 'lucide-react';
import { LandingHeader } from '@/components/landing/ai-native/landing-header';
import { LandingFooter } from '@/components/landing/ai-native/landing-footer';

interface Feature {
  title: string;
  description: string;
}

interface Challenge {
  problem: string;
  solution: string;
}

interface Benefit {
  title: string;
  description: string;
}

interface TemplateLabels {
  challengesTitle: string;
  theProblem: string;
  ourSolution: string;
  featuresTitle: string;
  benefitsTitle: string;
  ctaTitle: string;
  ctaSubtitle: string;
}

interface SolutionPageProps {
  audience: string;
  tagline: string;
  description: string;
  challenges: Challenge[];
  features: Feature[];
  benefits: Benefit[];
  cta: string;
  labels: TemplateLabels;
}

export function SolutionPageTemplate({
  audience,
  tagline,
  description,
  challenges,
  features,
  benefits,
  cta,
  labels
}: SolutionPageProps) {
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
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen">
      <LandingHeader />
      {/* Hero */}
      <section className="min-h-[70vh] flex flex-col items-center justify-center text-center pt-32 md:pt-40 pb-20 bg-[#FDFCF9]">
        <div className="max-w-4xl mx-auto px-4 flex flex-col items-center gap-5">
          <span className="font-sans text-xs font-semibold text-palette-orange tracking-[3px]">
            {`// ${audience.toUpperCase()}`}
          </span>
          <h1 className="text-4xl sm:text-5xl md:text-[48px] font-extrabold text-[#1A1A1A] leading-[1.15]">
            {tagline}
          </h1>
          <p className="text-base md:text-[16px] text-[#555555] max-w-xl leading-relaxed">
            {description}
          </p>
          <button
            onClick={handleCTA}
            className="inline-flex items-center gap-2 bg-palette-orange text-[#1A1A1A] px-7 py-3.5 rounded-lg font-semibold text-sm hover:bg-palette-orange/90 transition-colors mt-2"
          >
            {cta}
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </section>

      {/* Challenges */}
      <section className="py-16 md:py-24 bg-[#FDFCF9]">
        <div className="max-w-5xl mx-auto px-4">
          <h2 className="font-sans text-xs font-semibold text-palette-orange tracking-[3px] text-center mb-10">
            {`// ${labels.challengesTitle.toUpperCase()}`}
          </h2>
          <div className="space-y-3">
            {challenges.map((challenge, index) => (
              <div
                key={index}
                className="flex flex-col md:flex-row rounded-xl bg-[#FAF7F1] border border-[#E5E2DC] overflow-hidden"
              >
                <div className="flex-1 p-5 md:p-6 space-y-1.5">
                  <p className="font-sans text-[9px] font-semibold text-red-500 tracking-[2px] uppercase">{labels.theProblem}</p>
                  <p className="text-sm text-[#555555] leading-relaxed">{challenge.problem}</p>
                </div>
                <div className="flex-1 p-5 md:p-6 space-y-1.5 bg-[#FFF7F2]">
                  <p className="font-sans text-[9px] font-semibold text-emerald-500 tracking-[2px] uppercase">{labels.ourSolution}</p>
                  <p className="text-sm text-[#1A1A1A] leading-relaxed">{challenge.solution}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Features */}
      <section className="py-16 md:py-24 bg-[#FDFCF9]">
        <div className="max-w-6xl mx-auto px-4">
          <h2 className="font-sans text-xs font-semibold text-palette-orange tracking-[3px] text-center mb-10">
            {`// ${labels.featuresTitle.toUpperCase()}`}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {features.map((feature, index) => (
              <div
                key={index}
                className="flex flex-col gap-3 p-5 rounded-xl bg-[#FAF7F1] border border-[#E5E2DC] hover:border-[#FF6D1F] transition-colors"
              >
                <div className="w-10 h-10 rounded-lg bg-palette-orange/10 flex items-center justify-center">
                  <Check className="w-5 h-5 text-palette-orange" />
                </div>
                <h3 className="text-[15px] font-semibold text-[#1A1A1A]">{feature.title}</h3>
                <p className="text-[13px] text-[#555555] leading-relaxed">{feature.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Benefits */}
      <section className="pb-16 md:pb-24 bg-[#FDFCF9]">
        <div className="max-w-5xl mx-auto px-4">
          <h2 className="font-sans text-xs font-semibold text-palette-orange tracking-[3px] text-center mb-10">
            {`// ${labels.benefitsTitle.toUpperCase()}`}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {benefits.map((benefit, index) => (
              <div
                key={index}
                className="flex gap-3 p-4 md:p-5 rounded-xl border border-[#E5E2DC] hover:border-[#FF6D1F] transition-colors"
              >
                <Check className="w-4 h-4 text-palette-orange flex-shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold text-[#1A1A1A]">{benefit.title}</h3>
                  <p className="text-xs text-[#555555] leading-relaxed">{benefit.description}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="bg-[#FDFCF9] border-t border-[#E5E2DC]">
        <div className="max-w-3xl mx-auto text-center py-16 md:py-24 px-4">
          <h2 className="font-playfair text-3xl md:text-[36px] font-semibold text-[#1A1A1A] tracking-[-0.02em] mb-4">
            {labels.ctaTitle}
          </h2>
          <p className="font-sans text-[15px] text-[#555555] mb-8 max-w-md mx-auto leading-[1.65]">
            {labels.ctaSubtitle}
          </p>
          <button
            onClick={handleCTA}
            className="inline-flex items-center gap-2 bg-[#FF6D1F] text-[#1A1A1A] px-7 py-3.5 font-sans font-semibold text-sm hover:bg-[#FF6D1F]/90 transition-colors"
          >
            {cta}
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </section>

      <LandingFooter />
    </div>
  );
}
