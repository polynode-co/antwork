"use client";

import React, { useState } from "react";
import Image from 'next/image';
import { PlanComparisonTable } from "@/components/pricing/plan-comparison-table";
import { PlanCard } from "@/components/pricing/plan-card";
import { PLANS } from "@/components/pricing/plan-data";
import { useRouter } from '@/i18n/routing';
import { useAuth } from '@/components/auth/auth-context';
import { useSubscription } from '@/hooks/use-subscription';
import { StripeCheckoutButton } from '@/components/ui/stripe-checkout-button';
import { getMonthlyPriceId } from '@/lib/stripe-price-ids';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { StripeService } from '@/services/stripe-service';
import { Loader2, CreditCard, ArrowRight } from 'lucide-react';

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

const planOrder: ('starter' | 'pro' | 'business')[] = ['starter', 'pro', 'business'];

export default function PricingPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const { getCurrentPlan, subscription, loading: subLoading } = useSubscription();
  const loading = authLoading || subLoading;
  const currentPlan = user ? getCurrentPlan() : null;
  const t = useTranslations('landing.pricing');
  const tStarter = useTranslations('landing.pricing.plans.starter');
  const tPro = useTranslations('landing.pricing.plans.pro');
  const tBusiness = useTranslations('landing.pricing.plans.business');
  // Only show current plan when subscription is actually active (paid)
  // Trialing users should be able to subscribe to any plan including their current one
  // Canceled/expired users should be able to re-subscribe to any plan including their previous one
  const isSubscriptionActive = subscription?.subscriptionStatus === 'active';
  const hasPlan = user && subscription && subscription.plan && isSubscriptionActive;
  const [loadingPortal, setLoadingPortal] = useState<string | null>(null);

  const handleOpenCustomerPortal = async (planId: string) => {
    if (!user?.uid || !subscription?.stripeCustomerId) {
      toast.error('Unable to open billing portal. Please ensure you have an active subscription.');
      return;
    }

    setLoadingPortal(planId);
    try {
      const token = await user.getIdToken();
      const response = await StripeService.createCustomerPortalSession({
        customerId: subscription.stripeCustomerId, // Use Stripe customer ID, not Firebase UID
        returnUrl: window.location.href,
      }, token);

      if (response.url) {
        window.location.href = response.url;
      } else {
        throw new Error('No portal URL received');
      }
    } catch (error) {
      console.error('Error opening customer portal:', error);
      toast.error('Failed to open billing portal. Please try again.');
      setLoadingPortal(null);
    }
  };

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
      price: PLANS[planId].price,
      features,
      isPopular: PLANS[planId].isPopular,
    };
  };

  const getPlanStatus = (planId: 'starter' | 'pro' | 'business') => {
    // Don't show status while loading
    if (loading) return 'choose';
    // If user has a plan set (even without active subscription), show it as current
    if (hasPlan && planId === currentPlan) return 'current';
    if (!hasPlan || !currentPlan) return 'choose';
    if (planId === currentPlan) return 'current';
    const currentIndex = planOrder.indexOf(currentPlan);
    const planIndex = planOrder.indexOf(planId);
    return planIndex > currentIndex ? 'upgrade' : 'downgrade';
  };

  const getButtonForPlan = (planId: 'starter' | 'pro' | 'business') => {
    const status = getPlanStatus(planId);
    const planData = getTranslatedPlanData(planId);

    // While auth/subscription is loading, show disabled placeholder to avoid flicker
    if (loading) {
      return (
        <PlanCard
          planId={planId}
          name={planData.name}
          description={planData.description}
          price={planData.price}
          features={planData.features}
          isPopular={planData.isPopular}
          customButton={
            <Button
              disabled={true}
              className={`w-full ${planData.isPopular
                ? "bg-palette-dark text-[#f3e7d0] font-semibold"
                : "bg-palette-orange text-white"}`}
            >
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              {t('buttons.loading')}
            </Button>
          }
        />
      );
    }

    // Current plan - show as disabled with badge
    if (status === 'current') {
      return (
        <PlanCard
          planId={planId}
          name={planData.name}
          description={planData.description}
          price={planData.price}
          features={planData.features}
          isPopular={planData.isPopular}
          isCurrentPlan={true}
          buttonText={t('buttons.currentPlan')}
          buttonOnClick={() => {}}
          disabled={true}
        />
      );
    }

    // Upgrade - redirect to customer portal
    if (status === 'upgrade' && user) {
      const isLoading = loadingPortal === planId;
      return (
        <PlanCard
          planId={planId}
          name={planData.name}
          description={planData.description}
          price={planData.price}
          features={planData.features}
          isPopular={planData.isPopular}
          customButton={
            <Button
              onClick={() => handleOpenCustomerPortal(planId)}
              disabled={isLoading}
              className={`w-full ${planData.isPopular
                ? "bg-palette-dark text-[#f3e7d0] hover:bg-palette-dark/90 font-semibold"
                : "bg-palette-orange text-white hover:bg-palette-orange/90"}`}
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  {t('buttons.loading')}
                </>
              ) : (
                <>
                  <CreditCard className="w-4 h-4 mr-2" />
                  {t('buttons.upgradeNow')}
                  <ArrowRight className="w-4 h-4 ml-2" />
                </>
              )}
            </Button>
          }
        />
      );
    }

    // New user or user without subscription - show Stripe checkout
    if (user && status === 'choose') {
      return (
        <PlanCard
          planId={planId}
          name={planData.name}
          description={planData.description}
          price={planData.price}
          features={planData.features}
          isPopular={planData.isPopular}
          customButton={
            <StripeCheckoutButton
              priceId={getMonthlyPriceId(planId)}
              className={planData.isPopular 
                ? "w-full bg-palette-dark text-[#f3e7d0] hover:bg-palette-dark/90 font-semibold"
                : "w-full bg-palette-orange text-white hover:bg-palette-orange/90"}
              isBusiness={planData.isPopular}
              onError={(error) => toast.error(error)}
            >
              {t('buttons.choosePlan')}
            </StripeCheckoutButton>
          }
        />
      );
    }

    // Downgrade - redirect to customer portal
    if (status === 'downgrade' && user) {
      const isLoading = loadingPortal === planId;
      return (
        <PlanCard
          planId={planId}
          name={planData.name}
          description={planData.description}
          price={planData.price}
          features={planData.features}
          isPopular={planData.isPopular}
          customButton={
            <Button
              onClick={() => handleOpenCustomerPortal(planId)}
              disabled={isLoading}
              className={`w-full ${planData.isPopular
                ? "bg-palette-dark text-[#f3e7d0] hover:bg-palette-dark/90 font-semibold"
                : "bg-palette-orange text-white hover:bg-palette-orange/90"}`}
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  {t('buttons.loading')}
                </>
              ) : (
                <>
                  <CreditCard className="w-4 h-4 mr-2" />
                  {t('buttons.downgrade')}
                  <ArrowRight className="w-4 h-4 ml-2" />
                </>
              )}
            </Button>
          }
        />
      );
    }

    // Not logged in - redirect to login
    return (
      <PlanCard
        planId={planId}
        name={planData.name}
        description={planData.description}
        price={planData.price}
        features={planData.features}
        isPopular={planData.isPopular}
        buttonText={t('buttons.choosePlanLower')}
        buttonOnClick={() => router.push('/login')}
      />
    );
  };
  
  return (
    <div className="bg-palette-dark min-h-screen">
      {/* Add padding for fixed header */}
      <div className="pt-20">
        {/* Pricing Section */}
        <section className="py-20 lg:py-28 relative z-20">
          {/* Scattered Ants Decoration - Hidden on mobile */}
          <div className="hidden md:block absolute inset-0 pointer-events-none overflow-hidden">
            <Image src="/logo.svg" alt="" width={40} height={40} className="absolute top-[15%] left-[12%] opacity-10 transform -rotate-12 brightness-0 invert" />
            <Image src="/logo.svg" alt="" width={30} height={30} className="absolute top-[30%] right-[18%] opacity-8 transform rotate-45 brightness-0 invert" />
            <Image src="/logo.svg" alt="" width={35} height={35} className="absolute top-[50%] left-[8%] opacity-12 transform rotate-12 brightness-0 invert" />
            <Image src="/logo.svg" alt="" width={25} height={25} className="absolute top-[25%] right-[12%] opacity-10 transform -rotate-30 brightness-0 invert" />
            <Image src="/logo.svg" alt="" width={45} height={45} className="absolute top-[70%] right-[22%] opacity-8 transform rotate-20 brightness-0 invert" />
            <Image src="/logo.svg" alt="" width={28} height={28} className="absolute top-[65%] left-[20%] opacity-10 transform -rotate-15 brightness-0 invert" />
            <Image src="/logo.svg" alt="" width={32} height={32} className="absolute top-[20%] left-[6%] opacity-8 transform rotate-60 brightness-0 invert" />
            <Image src="/logo.svg" alt="" width={38} height={38} className="absolute top-[45%] right-[8%] opacity-12 transform -rotate-25 brightness-0 invert" />
            <Image src="/logo.svg" alt="" width={26} height={26} className="absolute top-[80%] left-[15%] opacity-10 transform rotate-35 brightness-0 invert" />
            <Image src="/logo.svg" alt="" width={34} height={34} className="absolute top-[40%] right-[25%] opacity-10 transform -rotate-40 brightness-0 invert" />
          </div>

          <Container className="relative z-10">
            <div className="text-center mb-16">
              <div className="inline-block mb-4">
                <span className="bg-palette-orange/10 text-palette-cream px-4 py-2 rounded-full text-sm font-semibold border border-palette-orange/20">
                  {t('badge')}
                </span>
              </div>
              <h1 className="text-4xl lg:text-5xl mb-6 font-black text-palette-cream">
                {t('title')}
              </h1>
              <p className="text-xl text-palette-cream/70 max-w-3xl mx-auto">
                {t('subtitle')}
              </p>
            </div>

            {/* Pricing Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-5xl mx-auto mb-20 ">
              {getButtonForPlan('starter')}
              {getButtonForPlan('pro')}
              {getButtonForPlan('business')}
            </div>

            {/* Plan Comparison Table */}
            <div className="mb-20">
              <PlanComparisonTable />
            </div>

            {/* Trust Indicators */}
            <div className="text-center">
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
      </div>
    </div>
  );
}
