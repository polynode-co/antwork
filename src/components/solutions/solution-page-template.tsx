"use client";

import React from 'react';
import { useRouter, Link } from '@/i18n/routing';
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

interface UseCase {
  tag: string;
  prompt: string;
  outcome: string;
}

interface Faq {
  question: string;
  answer: string;
}

interface TemplateLabels {
  challengesEyebrow: string;
  challengesHeadline: string;
  theProblem: string;
  ourSolution: string;
  useCasesEyebrow: string;
  useCasesHeadline: string;
  useCasesIntro: string;
  featuresEyebrow: string;
  featuresHeadline: string;
  benefitsEyebrow: string;
  benefitsHeadline: string;
  faqEyebrow: string;
  faqHeadline: string;
  finalEyebrow: string;
  finalHeadline: string;
  finalSubtitle: string;
  pricingCta: string;
}

interface SolutionPageProps {
  audience: string;
  eyebrow: string;
  tagline: string;
  description: string;
  challenges: Challenge[];
  useCases: UseCase[];
  features: Feature[];
  benefits: Benefit[];
  faqs: Faq[];
  cta: string;
  labels: TemplateLabels;
}

function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="w-6 h-px bg-[#FF6D1F]" />
      <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#FF6D1F] uppercase">
        {children}
      </span>
    </div>
  );
}

export function SolutionPageTemplate({
  eyebrow,
  tagline,
  description,
  challenges,
  useCases,
  features,
  benefits,
  faqs,
  cta,
  labels,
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
      <section className="px-6 md:px-12 lg:px-[72px] pt-16 md:pt-24 pb-16 md:pb-20">
        <div className="max-w-4xl mx-auto flex flex-col gap-6 items-start">
          <Eyebrow>{eyebrow}</Eyebrow>
          <h1 className="font-playfair text-[40px] sm:text-[52px] md:text-[64px] font-semibold text-[#1A1A1A] tracking-[-0.025em] leading-[1.05] max-w-3xl">
            {tagline}
          </h1>
          <p className="font-sans text-[16px] md:text-[17px] text-[#555555] leading-[1.65] max-w-2xl">
            {description}
          </p>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-3">
            <button
              onClick={handleCTA}
              className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-[#1A1A1A] text-[#FDFCF9] font-sans text-[14px] font-semibold hover:bg-[#FF6D1F] transition-colors"
            >
              {cta}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <Link
              href="/pricing"
              className="inline-flex items-center justify-center gap-2 px-6 py-3 border border-[#E5E2DC] bg-[#FDFCF9] text-[#1A1A1A] font-sans text-[14px] font-medium hover:bg-[#FAF7F1] transition-colors"
            >
              {labels.pricingCta}
            </Link>
          </div>
        </div>
      </section>

      {/* Pain → Promise */}
      {challenges.length > 0 && (
        <section className="px-6 md:px-12 lg:px-[72px] py-16 md:py-20 bg-[#FAF7F1] border-y border-[#E5E2DC]">
          <div className="max-w-5xl mx-auto flex flex-col gap-10">
            <div className="flex flex-col gap-4 max-w-2xl">
              <Eyebrow>{labels.challengesEyebrow}</Eyebrow>
              <h2 className="font-playfair text-[28px] md:text-[36px] font-semibold text-[#1A1A1A] tracking-[-0.02em] leading-[1.15]">
                {labels.challengesHeadline}
              </h2>
            </div>
            <div className="flex flex-col gap-4">
              {challenges.map((c, i) => (
                <article
                  key={i}
                  className="grid grid-cols-1 md:grid-cols-2 bg-[#FDFCF9] border border-[#E5E2DC]"
                >
                  <div className="flex flex-col gap-2 p-6 md:p-8 border-b md:border-b-0 md:border-r border-[#E5E2DC]">
                    <span className="font-sans text-[10px] font-bold tracking-[0.22em] text-[#999999] uppercase">
                      {labels.theProblem}
                    </span>
                    <p className="font-sans text-[14px] md:text-[15px] text-[#777777] leading-[1.6]">
                      {c.problem}
                    </p>
                  </div>
                  <div className="flex flex-col gap-2 p-6 md:p-8">
                    <span className="font-sans text-[10px] font-bold tracking-[0.22em] text-[#FF6D1F] uppercase">
                      {labels.ourSolution}
                    </span>
                    <p className="font-sans text-[14px] md:text-[15px] text-[#1A1A1A] leading-[1.6]">
                      {c.solution}
                    </p>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* AI prompts you can ship */}
      {useCases.length > 0 && (
        <section className="px-6 md:px-12 lg:px-[72px] py-16 md:py-24">
          <div className="max-w-5xl mx-auto flex flex-col gap-10">
            <div className="flex flex-col gap-4 max-w-2xl">
              <Eyebrow>{labels.useCasesEyebrow}</Eyebrow>
              <h2 className="font-playfair text-[28px] md:text-[36px] font-semibold text-[#1A1A1A] tracking-[-0.02em] leading-[1.15]">
                {labels.useCasesHeadline}
              </h2>
              <p className="font-sans text-[15px] text-[#555555] leading-[1.65]">
                {labels.useCasesIntro}
              </p>
            </div>

            <div className="flex flex-col gap-5">
              {useCases.map((uc, i) => (
                <article
                  key={i}
                  className="grid grid-cols-1 md:grid-cols-[200px_1fr] gap-6 md:gap-10 p-6 md:p-8 bg-[#FAF7F1] border border-[#E5E2DC]"
                >
                  <div className="flex flex-col gap-2">
                    <span className="font-sans text-[10px] font-bold tracking-[0.22em] text-[#777777] uppercase">
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    <span className="font-playfair italic text-[18px] text-[#1A1A1A]">
                      {uc.tag}
                    </span>
                  </div>
                  <div className="flex flex-col gap-4">
                    <p className="font-playfair italic text-[18px] md:text-[20px] text-[#1A1A1A] leading-[1.4]">
                      {uc.prompt}
                    </p>
                    <div className="flex items-start gap-2.5">
                      <span className="mt-1.5 w-4 h-px bg-[#FF6D1F] shrink-0" />
                      <p className="font-sans text-[14px] text-[#555555] leading-[1.6]">
                        {uc.outcome}
                      </p>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Features */}
      {features.length > 0 && (
        <section className="px-6 md:px-12 lg:px-[72px] py-16 md:py-20 bg-[#FAF7F1] border-y border-[#E5E2DC]">
          <div className="max-w-6xl mx-auto flex flex-col gap-10">
            <div className="flex flex-col gap-4 max-w-2xl">
              <Eyebrow>{labels.featuresEyebrow}</Eyebrow>
              <h2 className="font-playfair text-[28px] md:text-[36px] font-semibold text-[#1A1A1A] tracking-[-0.02em] leading-[1.15]">
                {labels.featuresHeadline}
              </h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {features.map((f, i) => (
                <article
                  key={i}
                  className="flex flex-col gap-3 p-6 bg-[#FDFCF9] border border-[#E5E2DC] hover:border-[#FF6D1F] transition-colors"
                >
                  <span className="font-sans text-[10px] font-bold tracking-[0.22em] text-[#FF6D1F] uppercase">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <h3 className="font-playfair text-[20px] font-semibold text-[#1A1A1A] tracking-[-0.015em] leading-[1.2]">
                    {f.title}
                  </h3>
                  <p className="font-sans text-[14px] text-[#555555] leading-[1.6]">
                    {f.description}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Benefits */}
      {benefits.length > 0 && (
        <section className="px-6 md:px-12 lg:px-[72px] py-16 md:py-20">
          <div className="max-w-5xl mx-auto flex flex-col gap-10">
            <div className="flex flex-col gap-4 max-w-2xl">
              <Eyebrow>{labels.benefitsEyebrow}</Eyebrow>
              <h2 className="font-playfair text-[28px] md:text-[36px] font-semibold text-[#1A1A1A] tracking-[-0.02em] leading-[1.15]">
                {labels.benefitsHeadline}
              </h2>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {benefits.map((b, i) => (
                <article
                  key={i}
                  className="flex flex-col gap-2 p-6 bg-[#FAF7F1] border border-[#E5E2DC]"
                >
                  <h3 className="font-playfair text-[19px] font-semibold text-[#1A1A1A] tracking-[-0.015em]">
                    {b.title}
                  </h3>
                  <p className="font-sans text-[14px] text-[#555555] leading-[1.6]">
                    {b.description}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* FAQ */}
      {faqs.length > 0 && (
        <section className="px-6 md:px-12 lg:px-[72px] py-16 md:py-20 bg-[#FAF7F1] border-y border-[#E5E2DC]">
          <div className="max-w-3xl mx-auto flex flex-col gap-10">
            <div className="flex flex-col gap-4">
              <Eyebrow>{labels.faqEyebrow}</Eyebrow>
              <h2 className="font-playfair text-[28px] md:text-[36px] font-semibold text-[#1A1A1A] tracking-[-0.02em] leading-[1.15]">
                {labels.faqHeadline}
              </h2>
            </div>
            <div className="flex flex-col">
              {faqs.map((f, i) => (
                <details
                  key={i}
                  className="group border-b border-[#E5E2DC] last:border-b-0"
                >
                  <summary className="flex items-start justify-between gap-4 py-5 cursor-pointer list-none">
                    <span className="font-playfair text-[18px] md:text-[20px] font-semibold text-[#1A1A1A] tracking-[-0.015em]">
                      {f.question}
                    </span>
                    <span
                      aria-hidden="true"
                      className="shrink-0 mt-1 font-sans text-[20px] leading-none text-[#FF6D1F] transition-transform group-open:rotate-45"
                    >
                      +
                    </span>
                  </summary>
                  <p className="font-sans text-[15px] text-[#555555] leading-[1.65] pb-5 max-w-[60ch]">
                    {f.answer}
                  </p>
                </details>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Final CTA */}
      <section className="px-6 md:px-12 lg:px-[72px] py-20 md:py-24">
        <div className="max-w-3xl mx-auto flex flex-col gap-5 items-center text-center">
          <Eyebrow>{labels.finalEyebrow}</Eyebrow>
          <h2 className="font-playfair text-[32px] md:text-[44px] font-semibold text-[#1A1A1A] tracking-[-0.02em] leading-[1.1]">
            {labels.finalHeadline}
          </h2>
          <p className="font-sans text-[15px] md:text-[16px] text-[#555555] leading-[1.6] max-w-xl">
            {labels.finalSubtitle}
          </p>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-3">
            <button
              onClick={handleCTA}
              className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-[#1A1A1A] text-[#FDFCF9] font-sans text-[14px] font-semibold hover:bg-[#FF6D1F] transition-colors"
            >
              {cta}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <Link
              href="/pricing"
              className="inline-flex items-center justify-center gap-2 px-6 py-3 border border-[#E5E2DC] bg-[#FDFCF9] text-[#1A1A1A] font-sans text-[14px] font-medium hover:bg-[#FAF7F1] transition-colors"
            >
              {labels.pricingCta}
            </Link>
          </div>
        </div>
      </section>

      <LandingFooter />
    </div>
  );
}
