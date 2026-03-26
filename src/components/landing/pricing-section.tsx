"use client";

import React from 'react';
import Image from 'next/image';
import { useRouter } from '@/i18n/routing';
import { useTranslations } from 'next-intl';
import { PlanCard } from '@/components/pricing/plan-card';
import { PLANS } from '@/components/pricing/plan-data';

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

export function PricingSection() {
  const router = useRouter();
  const t = useTranslations('landing.pricing');
  const tStarter = useTranslations('landing.pricing.plans.starter');
  const tPro = useTranslations('landing.pricing.plans.pro');
  const tBusiness = useTranslations('landing.pricing.plans.business');

  const tTooltips = useTranslations('landing.pricing.planCard.featureTooltips');

  const getTranslatedPlanData = (planId: 'starter' | 'pro' | 'business') => {
    const tPlan = planId === 'starter' ? tStarter : planId === 'pro' ? tPro : tBusiness;
    const featuresRaw = tPlan.raw('features') as Record<string, string>;
    const features = Object.entries(featuresRaw).map(([key, label]) => ({
      label,
      tooltip: tTooltips.has(key) ? tTooltips(key) : undefined,
    }));
    return {
      name: tPlan('name'),
      description: tPlan('description'),
      price: `$${PLANS[planId].monthlyPrice}`,
      features,
      isPopular: PLANS[planId].isPopular,
    };
  };

  const handleViewPricing = () => {
    router.push('/pricing');
  };

  return (
    <section id="pricing" className="py-24 md:py-32 bg-palette-dark relative overflow-hidden">
      {/* Background decoration */}
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute top-20 left-10 w-72 h-72 bg-palette-blue/10 rounded-full blur-3xl animate-pulse"></div>
        <div className="absolute bottom-20 right-10 w-96 h-96 bg-palette-blue/10 rounded-full blur-3xl animate-pulse delay-1000"></div>
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[500px] bg-palette-blue/5 rounded-full blur-3xl"></div>
      </div>

      {/* Scattered Ants Decoration - Hidden on mobile */}
      <div className="hidden md:block absolute inset-0 pointer-events-none overflow-hidden">
        <Image src="/logo.svg" alt="Antwork" width={40} height={40} className="absolute top-[15%] left-[12%] opacity-10 transform -rotate-12 brightness-0 invert" />
        <Image src="/logo.svg" alt="Antwork" width={30} height={30} className="absolute top-[30%] right-[18%] opacity-8 transform rotate-45 brightness-0 invert" />
        <Image src="/logo.svg" alt="Antwork" width={35} height={35} className="absolute top-[50%] left-[8%] opacity-12 transform rotate-12 brightness-0 invert" />
        <Image src="/logo.svg" alt="Antwork" width={25} height={25} className="absolute top-[25%] right-[12%] opacity-10 transform -rotate-30 brightness-0 invert" />
        <Image src="/logo.svg" alt="Antwork" width={45} height={45} className="absolute top-[70%] right-[22%] opacity-8 transform rotate-20 brightness-0 invert" />
        <Image src="/logo.svg" alt="Antwork" width={28} height={28} className="absolute top-[65%] left-[20%] opacity-10 transform -rotate-15 brightness-0 invert" />
      </div>

      <Container className="relative z-10">
        <div className="text-center mb-16 md:mb-20 max-w-3xl mx-auto relative z-10">
          <h2 className="text-4xl sm:text-5xl md:text-6xl font-black text-palette-cream mb-6 leading-tight animate-fade-in-up">
            {t('title')}
          </h2>
          <p className="text-lg md:text-xl text-palette-cream/70 animate-fade-in-up">
            {t('subtitle')}
          </p>
        </div>

        {/* Pricing Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-5xl mx-auto mb-6 relative z-10 ">
          {(['starter', 'pro', 'business'] as const).map((planId) => {
            const planData = getTranslatedPlanData(planId);
            return (
              <PlanCard
                key={planId}
                planId={planId}
                name={planData.name}
                description={planData.description}
                price={planData.price}
                features={planData.features}
                isPopular={planData.isPopular}
                buttonText={t('buttons.choosePlanLower')}
                buttonOnClick={handleViewPricing}
              />
            );
          })}
        </div>

        {/* Simple pricing note */}
        <div className="text-center mb-8 relative z-10">
          <p className="text-sm text-palette-cream/60">
            {t('creditNote')}
          </p>
        </div>

        {/* CTA to view full pricing */}
        <div className="text-center relative z-10">
          <button
            onClick={handleViewPricing}
            className="inline-flex items-center gap-2 text-palette-cream/80 hover:text-palette-cream transition-colors font-medium"
          >
            <span>{t('viewDetailedComparison')}</span>
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
            </svg>
          </button>
        </div>

        {/* Trust Indicators */}
        <div className="text-center mt-12 relative z-10">
          <div className="flex flex-wrap items-center justify-center gap-8 text-palette-cream/70">
            <div className="flex items-center gap-2">
              <svg className="w-5 h-5 text-palette-orange" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
              </svg>
              <span className="font-medium">{t('trustIndicators.secureAndPrivate')}</span>
            </div>
            <div className="flex items-center gap-2">
              <svg className="w-5 h-5 text-palette-orange" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
              <span className="font-medium">{t('trustIndicators.noSetupFees')}</span>
            </div>
            <div className="flex items-center gap-2">
              <svg className="w-5 h-5 text-palette-orange" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
              </svg>
              <span className="font-medium">{t('trustIndicators.noCreditCard')}</span>
            </div>
            <div className="flex items-center gap-2">
              <svg className="w-5 h-5 text-palette-orange" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
              </svg>
              <span className="font-medium">{t('trustIndicators.cancelAnytime')}</span>
            </div>
          </div>
        </div>
      </Container>
    </section>
  );
}
