"use client";

import React from 'react';
import Image from 'next/image';
import { Button } from '@/components/ui/button';
import { useRouter } from '@/i18n/routing';
import { useAuth } from '@/components/auth/auth-context';
import { Check, ArrowRight } from 'lucide-react';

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

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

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
    <>
      {/* Hero Section */}
      <section className="min-h-[70vh] flex flex-col items-center justify-center text-center pt-32 md:pt-40 pb-20 bg-palette-dark relative overflow-hidden">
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
          <div className="flex flex-col items-center gap-6 max-w-4xl mx-auto">
            <h1 className="text-4xl sm:text-5xl md:text-6xl font-black text-palette-cream leading-tight">
              {tagline}
            </h1>
            
            <p className="text-lg md:text-xl text-palette-cream/70 max-w-2xl">
              {description}
            </p>

            <Button
              onClick={handleCTA}
              size="lg"
              className="bg-gradient-to-r from-palette-orange to-palette-orange/80 hover:from-palette-orange/90 hover:to-palette-orange/70 text-white font-bold px-8 py-6 text-lg shadow-xl hover:shadow-2xl hover:scale-105 transition-all duration-300 rounded-xl mt-4"
            >
              {cta}
              <ArrowRight className="w-5 h-5 ml-2" />
            </Button>
          </div>
        </Container>
      </section>

      {/* Challenges Section */}
      <section className="py-24 bg-palette-dark-lighter">
        <Container>
          <div className="max-w-5xl mx-auto">
            <h2 className="text-3xl sm:text-4xl font-black text-palette-cream mb-12 text-center">
              {labels.challengesTitle}
            </h2>

            <div className="space-y-6">
              {challenges.map((challenge, index) => (
                <div 
                  key={index}
                  className="bg-palette-dark border border-palette-cream/10 rounded-2xl p-8 hover:border-palette-cream/20 transition-all"
                >
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div>
                      <p className="text-sm font-semibold text-red-400 mb-2">❌ {labels.theProblem}</p>
                      <p className="text-palette-cream/70">{challenge.problem}</p>
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-green-400 mb-2">✓ {labels.ourSolution}</p>
                      <p className="text-palette-cream/70">{challenge.solution}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </Container>
      </section>

      {/* Features Section */}
      <section className="py-24 bg-palette-dark">
        <Container>
          <div className="max-w-6xl mx-auto">
            <h2 className="text-3xl sm:text-4xl font-black text-palette-cream mb-12 text-center">
              {labels.featuresTitle}
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
              {features.map((feature, index) => (
                <div 
                  key={index}
                  className="bg-palette-dark-lighter border border-palette-cream/10 rounded-2xl p-8 hover:border-palette-cream/20 transition-all hover:shadow-xl"
                >
                  <div className="w-12 h-12 bg-palette-orange/10 rounded-full flex items-center justify-center mb-4">
                    <Check className="w-6 h-6 text-palette-orange" />
                  </div>
                  <h3 className="text-xl font-bold text-palette-cream mb-3">
                    {feature.title}
                  </h3>
                  <p className="text-palette-cream/70">
                    {feature.description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </Container>
      </section>

      {/* Benefits Section */}
      <section className="py-24 bg-palette-dark-lighter">
        <Container>
          <div className="max-w-5xl mx-auto">
            <h2 className="text-3xl sm:text-4xl font-black text-palette-cream mb-12 text-center">
              {labels.benefitsTitle}
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {benefits.map((benefit, index) => (
                <div 
                  key={index}
                  className="bg-palette-dark border border-palette-cream/10 rounded-xl p-6 hover:border-palette-orange/30 transition-all"
                >
                  <div className="flex items-start gap-3">
                    <Check className="w-5 h-5 text-palette-orange flex-shrink-0 mt-1" />
                    <div>
                      <h3 className="text-lg font-bold text-palette-cream mb-2">
                        {benefit.title}
                      </h3>
                      <p className="text-palette-cream/70">
                        {benefit.description}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </Container>
      </section>

      {/* CTA Section */}
      <section className="py-24 bg-gradient-to-b from-palette-dark to-palette-dark-lighter">
        <Container>
          <div className="max-w-3xl mx-auto text-center">
            <h2 className="text-3xl sm:text-4xl md:text-5xl font-black text-palette-cream mb-6">
              {labels.ctaTitle}
            </h2>
            <p className="text-lg text-palette-cream/70 mb-8">
              {labels.ctaSubtitle}
            </p>
            <Button
              onClick={handleCTA}
              size="lg"
              className="bg-gradient-to-r from-palette-orange to-palette-orange/80 hover:from-palette-orange/90 hover:to-palette-orange/70 text-white font-bold px-8 py-6 text-lg shadow-xl hover:shadow-2xl hover:scale-105 transition-all duration-300 rounded-xl"
            >
              {cta}
              <ArrowRight className="w-5 h-5 ml-2" />
            </Button>
          </div>
        </Container>
      </section>
    </>
  );
}
