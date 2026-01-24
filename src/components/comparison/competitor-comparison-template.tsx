"use client";

import React from 'react';
import Image from 'next/image';
import { Button } from '@/components/ui/button';
import { useRouter } from '@/i18n/routing';
import { useAuth } from '@/components/auth/auth-context';
import { Check, X, ArrowRight } from 'lucide-react';

interface ComparisonFeature {
  feature: string;
  antwork: boolean | string;
  competitor: boolean | string;
}

interface DifferentiatorCard {
  title: string;
  description: string;
}

interface CompetitorComparisonProps {
  competitorName: string;
  tagline: string;
  description: string;
  comparisonFeatures: ComparisonFeature[];
  differentiators: DifferentiatorCard[];
  pricingNote: string;
  cta: string;
}

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

export function CompetitorComparisonTemplate({
  competitorName,
  tagline,
  description,
  comparisonFeatures,
  differentiators,
  pricingNote,
  cta
}: CompetitorComparisonProps) {
  const router = useRouter();
  const { user } = useAuth();

  const handleCTA = () => {
    if (user) {
      router.push('/home');
    } else {
      router.push('/login');
    }
  };

  const renderValue = (value: boolean | string) => {
    if (value === true) {
      return (
        <div className="flex items-center justify-center">
          <Check className="w-5 h-5 text-palette-orange" />
        </div>
      );
    }
    if (value === false) {
      return (
        <div className="flex items-center justify-center">
          <X className="w-5 h-5 text-red-500" />
        </div>
      );
    }
    return (
      <div className="text-center text-sm text-palette-cream/70 font-medium">
        {value}
      </div>
    );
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

      {/* Comparison Table */}
      <section className="py-24 bg-palette-dark-lighter">
        <Container>
          <div className="max-w-5xl mx-auto">
            <h2 className="text-3xl sm:text-4xl font-black text-palette-cream mb-12 text-center">
              Feature Comparison
            </h2>

            <div className="bg-palette-dark rounded-3xl shadow-2xl border border-palette-cream/10 overflow-hidden">
              {/* Header */}
              <div className="grid grid-cols-3 gap-4 bg-gradient-to-r from-palette-dark-lighter to-palette-dark-lighter text-palette-cream p-6 font-bold border-b border-palette-cream/10">
                <div className="text-left">Feature</div>
                <div className="text-center">
                  <div className="bg-palette-orange text-white px-4 py-2 rounded-lg inline-block">
                    Antwork
                  </div>
                </div>
                <div className="text-center">{competitorName}</div>
              </div>

              {/* Rows */}
              <div className="divide-y divide-palette-cream/10">
                {comparisonFeatures.map((feature, index) => (
                  <div
                    key={index}
                    className="grid grid-cols-3 gap-4 p-6 hover:bg-palette-dark-lighter/50 transition-colors duration-200"
                  >
                    <div className="text-palette-cream font-medium flex items-center">
                      {feature.feature}
                    </div>
                    <div className="bg-palette-orange/10 rounded-lg p-3">
                      {renderValue(feature.antwork)}
                    </div>
                    <div className="p-3">
                      {renderValue(feature.competitor)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </Container>
      </section>

      {/* Key Differentiators */}
      <section className="py-24 bg-palette-dark">
        <Container>
          <div className="max-w-5xl mx-auto">
            <h2 className="text-3xl sm:text-4xl font-black text-palette-cream mb-12 text-center">
              Why Choose Antwork Over {competitorName}
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {differentiators.map((diff, index) => (
                <div 
                  key={index}
                  className="bg-palette-dark-lighter border border-palette-cream/10 rounded-2xl p-6 shadow-lg text-center hover:border-palette-orange/30 transition-all"
                >
                  <div className="w-12 h-12 bg-palette-orange/10 rounded-full flex items-center justify-center mx-auto mb-4">
                    <Check className="w-6 h-6 text-palette-orange" />
                  </div>
                  <h3 className="text-lg font-bold text-palette-cream mb-2">
                    {diff.title}
                  </h3>
                  <p className="text-sm text-palette-cream/70">
                    {diff.description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </Container>
      </section>

      {/* Pricing Note */}
      {pricingNote && (
        <section className="py-16 bg-palette-dark-lighter">
          <Container>
            <div className="max-w-3xl mx-auto bg-palette-dark border border-palette-cream/10 rounded-2xl p-8 text-center">
              <h3 className="text-xl font-bold text-palette-cream mb-4">
                Transparent Pricing
              </h3>
              <p className="text-palette-cream/70">
                {pricingNote}
              </p>
            </div>
          </Container>
        </section>
      )}

      {/* CTA Section */}
      <section className="py-24 bg-gradient-to-b from-palette-dark to-palette-dark-lighter">
        <Container>
          <div className="max-w-3xl mx-auto text-center">
            <h2 className="text-3xl sm:text-4xl md:text-5xl font-black text-palette-cream mb-6">
              Ready to Make the Switch?
            </h2>
            <p className="text-lg text-palette-cream/70 mb-8">
              Join teams who switched from {competitorName} to Antwork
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
