"use client";

import React from 'react';
import { useRouter, Link } from '@/i18n/routing';
import { useAuth } from '@/components/auth/auth-context-lite';
import {
  ArrowRight,
  Sparkles, Wand2, Calendar, Users, Globe, Target, Palette, Eye, RefreshCw,
  FolderOpen, Zap, MessageSquare, CheckCircle, Hash, Share2, Clock, Shield,
  Bot, PenTool, BarChart3, Image as ImageIcon, BookOpen, Search, Check,
} from 'lucide-react';
import { LandingHeader } from '@/components/landing/ai-native/landing-header';
import { LandingFooter } from '@/components/landing/ai-native/landing-footer';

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
  heroEyebrow?: string;
  heroTitle: string;
  heroSubtitle: string;
  heroCta: string;
  /** Kept on the API for backwards-compat with older callers; not rendered. */
  demoTitle?: string;
  demoDescription?: string;
  demoComponent?: React.ReactNode;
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
  /** Optional slot rendered as its own section between the hero and "How it works".
   *  Used by the Connect-your-AI page to embed the live install panel. */
  installSlot?: React.ReactNode;
  installEyebrow?: string;
  installTitle?: string;
  installSubtitle?: string;
  ctaTitle: string;
  ctaDescription: string;
  ctaButton: string;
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

export function FeaturePageTemplate({
  heroIcon,
  heroEyebrow = 'Feature',
  heroTitle,
  heroSubtitle,
  heroCta,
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
  faqTitle,
  faqItems,
  installSlot,
  installEyebrow,
  installTitle,
  installSubtitle,
  ctaTitle,
  ctaDescription,
  ctaButton,
}: FeaturePageProps) {
  const router = useRouter();
  const { user } = useAuth();
  const HeroIcon = iconMap[heroIcon as IconName] ?? Sparkles;

  const handleCTA = () => {
    router.push(user ? '/home' : '/login');
  };

  return (
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen flex flex-col">
      <LandingHeader />

      <main className="flex-1">
        {/* Hero */}
        <section className="px-6 md:px-12 lg:px-[72px] pt-16 md:pt-24 pb-16 md:pb-20">
          <div className="max-w-4xl mx-auto flex flex-col gap-6 items-start">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 bg-[#FAF7F1] border border-[#E5E2DC] flex items-center justify-center">
                <HeroIcon className="w-6 h-6 text-[#FF6D1F]" />
              </div>
              <Eyebrow>{heroEyebrow}</Eyebrow>
            </div>
            <h1 className="font-playfair text-[40px] sm:text-[52px] md:text-[64px] font-semibold text-[#1A1A1A] tracking-[-0.025em] leading-[1.05] max-w-3xl">
              {heroTitle}
            </h1>
            <p className="font-sans text-[16px] md:text-[17px] text-[#555555] leading-[1.65] max-w-2xl">
              {heroSubtitle}
            </p>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-3">
              <button
                onClick={handleCTA}
                className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-[#1A1A1A] text-[#FDFCF9] font-sans text-[14px] font-semibold hover:bg-[#FF6D1F] transition-colors"
              >
                {heroCta}
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <Link
                href="/pricing"
                className="inline-flex items-center justify-center gap-2 px-6 py-3 border border-[#E5E2DC] bg-[#FDFCF9] text-[#1A1A1A] font-sans text-[14px] font-medium hover:bg-[#FAF7F1] transition-colors"
              >
                See pricing
              </Link>
            </div>
          </div>
        </section>

        {/* Install slot — live MCP client picker (Connect-your-AI page) */}
        {installSlot && (
          <section className="px-6 md:px-12 lg:px-[72px] pb-16 md:pb-20">
            <div className="max-w-5xl mx-auto flex flex-col gap-8">
              {(installEyebrow || installTitle || installSubtitle) && (
                <div className="flex flex-col gap-4 max-w-2xl">
                  {installEyebrow && <Eyebrow>{installEyebrow}</Eyebrow>}
                  {installTitle && (
                    <h2 className="font-playfair text-[28px] md:text-[36px] font-semibold text-[#1A1A1A] tracking-[-0.02em] leading-[1.15]">
                      {installTitle}
                    </h2>
                  )}
                  {installSubtitle && (
                    <p className="font-sans text-[15px] text-[#555555] leading-[1.65]">
                      {installSubtitle}
                    </p>
                  )}
                </div>
              )}
              {installSlot}
            </div>
          </section>
        )}

        {/* How it works */}
        {howItWorksSteps.length > 0 && (
          <section className="px-6 md:px-12 lg:px-[72px] py-16 md:py-20 bg-[#FAF7F1] border-y border-[#E5E2DC]">
            <div className="max-w-5xl mx-auto flex flex-col gap-10">
              <div className="flex flex-col gap-4 max-w-2xl">
                <Eyebrow>How it works</Eyebrow>
                <h2 className="font-playfair text-[28px] md:text-[36px] font-semibold text-[#1A1A1A] tracking-[-0.02em] leading-[1.15]">
                  {howItWorksTitle}
                </h2>
              </div>
              <ol className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {howItWorksSteps.map((step) => {
                  const Icon = iconMap[step.icon] ?? Sparkles;
                  return (
                    <li
                      key={step.number}
                      className="flex flex-col gap-3 p-6 bg-[#FDFCF9] border border-[#E5E2DC]"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-sans text-[10px] font-bold tracking-[0.22em] text-[#FF6D1F] uppercase">
                          Step {String(step.number).padStart(2, '0')}
                        </span>
                        <Icon className="w-5 h-5 text-[#FF6D1F]" />
                      </div>
                      <h3 className="font-playfair text-[20px] font-semibold text-[#1A1A1A] tracking-[-0.015em] leading-[1.2]">
                        {step.title}
                      </h3>
                      <p className="font-sans text-[14px] text-[#555555] leading-[1.6]">
                        {step.description}
                      </p>
                    </li>
                  );
                })}
              </ol>
            </div>
          </section>
        )}

        {/* Highlights */}
        {highlights.length > 0 && (
          <section className="px-6 md:px-12 lg:px-[72px] py-16 md:py-24">
            <div className="max-w-6xl mx-auto flex flex-col gap-10">
              <div className="flex flex-col gap-4 max-w-2xl">
                <Eyebrow>What you get</Eyebrow>
                <h2 className="font-playfair text-[28px] md:text-[36px] font-semibold text-[#1A1A1A] tracking-[-0.02em] leading-[1.15]">
                  {highlightsTitle}
                </h2>
                {highlightsSubtitle && (
                  <p className="font-sans text-[15px] text-[#555555] leading-[1.65]">
                    {highlightsSubtitle}
                  </p>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {highlights.map((h, i) => {
                  const Icon = iconMap[h.icon] ?? Sparkles;
                  return (
                    <article
                      key={i}
                      className="flex flex-col gap-3 p-6 bg-[#FAF7F1] border border-[#E5E2DC] hover:border-[#FF6D1F] transition-colors"
                    >
                      <Icon className="w-5 h-5 text-[#FF6D1F]" />
                      <h3 className="font-playfair text-[19px] font-semibold text-[#1A1A1A] tracking-[-0.015em]">
                        {h.title}
                      </h3>
                      <p className="font-sans text-[14px] text-[#555555] leading-[1.6]">
                        {h.description}
                      </p>
                    </article>
                  );
                })}
              </div>
            </div>
          </section>
        )}

        {/* Use cases */}
        {useCases && useCases.length > 0 && (
          <section className="px-6 md:px-12 lg:px-[72px] py-16 md:py-20 bg-[#FAF7F1] border-y border-[#E5E2DC]">
            <div className="max-w-5xl mx-auto flex flex-col gap-10">
              <div className="flex flex-col gap-4 max-w-2xl">
                <Eyebrow>Real workflows</Eyebrow>
                {useCasesTitle && (
                  <h2 className="font-playfair text-[28px] md:text-[36px] font-semibold text-[#1A1A1A] tracking-[-0.02em] leading-[1.15]">
                    {useCasesTitle}
                  </h2>
                )}
                {useCasesSubtitle && (
                  <p className="font-sans text-[15px] text-[#555555] leading-[1.65]">
                    {useCasesSubtitle}
                  </p>
                )}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {useCases.map((uc, i) => {
                  const Icon = uc.icon ? iconMap[uc.icon] ?? Sparkles : Sparkles;
                  return (
                    <article
                      key={i}
                      className="flex flex-col gap-3 p-6 bg-[#FDFCF9] border border-[#E5E2DC]"
                    >
                      <Icon className="w-5 h-5 text-[#FF6D1F]" />
                      <h3 className="font-playfair text-[19px] font-semibold text-[#1A1A1A] tracking-[-0.015em]">
                        {uc.title}
                      </h3>
                      {uc.description && (
                        <p className="font-sans text-[14px] text-[#555555] leading-[1.6]">
                          {uc.description}
                        </p>
                      )}
                      {uc.beforeAfter && (
                        <div className="grid grid-cols-2 gap-3 mt-2">
                          <div className="p-3 bg-[#FAF7F1] border border-[#E5E2DC]">
                            <span className="font-sans text-[10px] font-bold tracking-[0.22em] text-[#999999] uppercase block mb-1.5">
                              Before
                            </span>
                            <p className="font-sans text-[13px] text-[#777777]">{uc.beforeAfter.before}</p>
                          </div>
                          <div className="p-3 bg-[#FFF3EB] border border-[#F7D6C1]">
                            <span className="font-sans text-[10px] font-bold tracking-[0.22em] text-[#FF6D1F] uppercase block mb-1.5">
                              After
                            </span>
                            <p className="font-sans text-[13px] text-[#1A1A1A]">{uc.beforeAfter.after}</p>
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </div>
          </section>
        )}

        {/* FAQ */}
        {faqItems && faqItems.length > 0 && (
          <section className="px-6 md:px-12 lg:px-[72px] py-16 md:py-20">
            <div className="max-w-3xl mx-auto flex flex-col gap-10">
              <div className="flex flex-col gap-3">
                <Eyebrow>FAQ</Eyebrow>
                {faqTitle && (
                  <h2 className="font-playfair text-[28px] md:text-[36px] font-semibold text-[#1A1A1A] tracking-[-0.02em] leading-[1.15]">
                    {faqTitle}
                  </h2>
                )}
              </div>
              <div className="flex flex-col">
                {faqItems.map((f, i) => (
                  <details key={i} className="group border-b border-[#E5E2DC] last:border-b-0">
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

        {/* Related features */}
        {relatedFeatures.length > 0 && (
          <section className="px-6 md:px-12 lg:px-[72px] py-16 md:py-20 bg-[#FAF7F1] border-y border-[#E5E2DC]">
            <div className="max-w-5xl mx-auto flex flex-col gap-8">
              <div className="flex flex-col gap-3">
                <Eyebrow>More features</Eyebrow>
                <h2 className="font-playfair text-[24px] md:text-[28px] font-semibold text-[#1A1A1A] tracking-[-0.02em]">
                  {relatedFeaturesTitle}
                </h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {relatedFeatures.map((rf) => {
                  const Icon = iconMap[rf.icon] ?? Sparkles;
                  return (
                    <Link
                      key={rf.slug}
                      href={`/features/${rf.slug}` as never}
                      className="group flex flex-col gap-3 p-6 bg-[#FDFCF9] border border-[#E5E2DC] hover:border-[#FF6D1F] transition-colors"
                    >
                      <Icon className="w-5 h-5 text-[#FF6D1F]" />
                      <h3 className="font-playfair text-[20px] font-semibold text-[#1A1A1A] tracking-[-0.015em] group-hover:text-[#FF6D1F] transition-colors">
                        {rf.title}
                      </h3>
                      <p className="font-sans text-[13px] text-[#555555] leading-[1.6]">
                        {rf.description}
                      </p>
                      <span className="inline-flex items-center gap-1.5 font-sans text-[12px] font-semibold text-[#FF6D1F] mt-auto">
                        Learn more
                        <ArrowRight className="w-3 h-3 transition-transform group-hover:translate-x-0.5" />
                      </span>
                    </Link>
                  );
                })}
              </div>
            </div>
          </section>
        )}

        {/* Final CTA */}
        <section className="px-6 md:px-12 lg:px-[72px] py-20 md:py-24">
          <div className="max-w-3xl mx-auto flex flex-col gap-5 items-center text-center">
            <Eyebrow>Ready</Eyebrow>
            <h2 className="font-playfair text-[32px] md:text-[44px] font-semibold text-[#1A1A1A] tracking-[-0.02em] leading-[1.1]">
              {ctaTitle}
            </h2>
            <p className="font-sans text-[15px] md:text-[16px] text-[#555555] leading-[1.6] max-w-xl">
              {ctaDescription}
            </p>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-3">
              <button
                onClick={handleCTA}
                className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-[#1A1A1A] text-[#FDFCF9] font-sans text-[14px] font-semibold hover:bg-[#FF6D1F] transition-colors"
              >
                {ctaButton}
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <Link
                href="/pricing"
                className="inline-flex items-center justify-center gap-2 px-6 py-3 border border-[#E5E2DC] bg-[#FDFCF9] text-[#1A1A1A] font-sans text-[14px] font-medium hover:bg-[#FAF7F1] transition-colors"
              >
                See pricing
              </Link>
            </div>
          </div>
        </section>
      </main>

      <LandingFooter />
    </div>
  );
}
