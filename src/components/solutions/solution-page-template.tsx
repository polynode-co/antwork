"use client";

import React from 'react';
import { useRouter } from '@/i18n/routing';
import { useAuth } from '@/components/auth/auth-context';
import { ArrowRight } from 'lucide-react';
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
    router.push(user ? '/home' : '/login');
  };

  return (
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen">
      <LandingHeader />

      {/* Hero */}
      <section className="py-16 sm:py-20 px-4 sm:px-8 text-center">
        <div className="max-w-3xl mx-auto space-y-4">
          <span className="font-sans text-[11px] font-semibold text-palette-orange bg-[#FAF7F1] border border-[#E5E2DC] px-4 py-1.5 inline-block">
            {`// ${audience.toLowerCase()}`}
          </span>
          <h1 className="font-sans text-3xl sm:text-4xl font-bold text-[#1A1A1A]">
            {tagline.toLowerCase()}
          </h1>
          <p className="font-sans text-sm text-[#777777]">
            {description.toLowerCase()}
          </p>
          <div className="pt-2">
            <button
              onClick={handleCTA}
              className="inline-flex items-center gap-2 px-7 py-3 bg-palette-orange text-[#0A0A0A] font-sans text-[13px] font-semibold hover:bg-palette-orange/90 transition-colors"
            >
              {`$ ${cta.toLowerCase()}`}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </section>

      <div className="h-px bg-[#E5E2DC]" />

      {/* Challenges */}
      <section className="py-12 sm:py-16 px-4 sm:px-8">
        <div className="max-w-5xl mx-auto">
          <div className="flex items-center justify-center gap-2 mb-10">
            <span className="font-sans text-palette-orange text-sm font-bold">{'>'}</span>
            <span className="font-sans text-[15px] font-bold text-[#1A1A1A]">
              {labels.challengesTitle.toLowerCase()}
            </span>
          </div>
          <div className="space-y-3">
            {challenges.map((challenge, index) => (
              <div
                key={index}
                className="grid grid-cols-1 md:grid-cols-2 bg-[#FAF7F1] border border-[#E5E2DC]"
              >
                <div className="p-5 sm:p-6 space-y-2 border-b md:border-b-0 md:border-r border-[#E5E2DC]">
                  <p className="font-sans text-[10px] font-bold text-red-500 uppercase tracking-wider">
                    {`// ${labels.theProblem.toLowerCase()}`}
                  </p>
                  <p className="font-sans text-xs text-[#777777] leading-relaxed">
                    {challenge.problem.toLowerCase()}
                  </p>
                </div>
                <div className="p-5 sm:p-6 space-y-2 bg-[#FDFCF9]">
                  <p className="font-sans text-[10px] font-bold text-emerald-600 uppercase tracking-wider">
                    {`// ${labels.ourSolution.toLowerCase()}`}
                  </p>
                  <p className="font-sans text-xs text-[#1A1A1A] leading-relaxed">
                    {challenge.solution.toLowerCase()}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <div className="h-px bg-[#E5E2DC]" />

      {/* Features */}
      <section className="py-12 sm:py-16 px-4 sm:px-8">
        <div className="max-w-6xl mx-auto">
          <div className="flex items-center justify-center gap-2 mb-10">
            <span className="font-sans text-palette-orange text-sm font-bold">{'>'}</span>
            <span className="font-sans text-[15px] font-bold text-[#1A1A1A]">
              {labels.featuresTitle.toLowerCase()}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {features.map((feature, index) => (
              <div
                key={index}
                className="flex flex-col gap-2.5 p-6 bg-[#FAF7F1] border border-[#E5E2DC] hover:border-palette-orange/30 transition-colors"
              >
                <span className="font-sans text-xs font-bold text-palette-orange">
                  {`0${index + 1}`}
                </span>
                <h3 className="font-sans text-[13px] font-bold text-[#1A1A1A]">
                  {feature.title.toLowerCase()}
                </h3>
                <p className="font-sans text-xs text-[#777777] leading-relaxed">
                  {feature.description.toLowerCase()}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <div className="h-px bg-[#E5E2DC]" />

      {/* Benefits */}
      <section className="py-12 sm:py-16 px-4 sm:px-8">
        <div className="max-w-5xl mx-auto">
          <div className="flex items-center justify-center gap-2 mb-10">
            <span className="font-sans text-palette-orange text-sm font-bold">{'>'}</span>
            <span className="font-sans text-[15px] font-bold text-[#1A1A1A]">
              {labels.benefitsTitle.toLowerCase()}
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {benefits.map((benefit, index) => (
              <div
                key={index}
                className="flex gap-3 p-5 bg-[#FAF7F1] border border-[#E5E2DC] hover:border-palette-orange/30 transition-colors"
              >
                <span className="font-sans text-xs font-bold text-palette-orange flex-shrink-0 mt-0.5">
                  {'›'}
                </span>
                <div className="space-y-1.5">
                  <h3 className="font-sans text-[13px] font-bold text-[#1A1A1A]">
                    {benefit.title.toLowerCase()}
                  </h3>
                  <p className="font-sans text-xs text-[#777777] leading-relaxed">
                    {benefit.description.toLowerCase()}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <div className="h-px bg-[#E5E2DC]" />

      {/* CTA */}
      <section className="py-16 sm:py-20 px-4 sm:px-8">
        <div className="max-w-3xl mx-auto text-center space-y-4">
          <span className="font-sans text-[11px] font-semibold text-palette-orange bg-[#FAF7F1] border border-[#E5E2DC] px-4 py-1.5 inline-block">
            {'// ready'}
          </span>
          <h2 className="font-sans text-2xl sm:text-3xl font-bold text-[#1A1A1A]">
            {labels.ctaTitle.toLowerCase()}
          </h2>
          <p className="font-sans text-sm text-[#777777]">
            {labels.ctaSubtitle.toLowerCase()}
          </p>
          <div className="pt-2">
            <button
              onClick={handleCTA}
              className="inline-flex items-center gap-2 px-7 py-3 bg-palette-orange text-[#0A0A0A] font-sans text-[13px] font-semibold hover:bg-palette-orange/90 transition-colors"
            >
              {`$ ${cta.toLowerCase()}`}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </section>

      <LandingFooter />
    </div>
  );
}
