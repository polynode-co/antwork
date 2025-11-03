"use client";

import React from "react";
import Image from 'next/image';
import { Header } from "@/components/layout/header";
import { Footer } from "@/components/layout/footer";
import { PlanComparisonTable } from "@/components/pricing/plan-comparison-table";
import { PlanCard } from "@/components/pricing/plan-card";
import { PLANS } from "@/components/pricing/plan-data";
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/auth/auth-context';
import { useSubscription } from '@/hooks/use-subscription';
import { StripeCheckoutButton } from '@/components/ui/stripe-checkout-button';
import { getMonthlyPriceId } from '@/lib/stripe-price-ids';
import { toast } from 'sonner';

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

const planOrder: ('starter' | 'growth' | 'business' | 'agency')[] = ['starter', 'growth', 'business', 'agency'];

export default function PricingPage() {
  const router = useRouter();
  const { user } = useAuth();
  const { getCurrentPlan, subscription, loading } = useSubscription();
  const currentPlan = user ? getCurrentPlan() : null;
  // Show current plan if user has a plan set, even if subscription isn't active
  const hasPlan = user && subscription && subscription.plan;

  const getPlanStatus = (planId: 'starter' | 'growth' | 'business' | 'agency') => {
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

  const getButtonForPlan = (planId: 'starter' | 'growth' | 'business' | 'agency') => {
    const status = getPlanStatus(planId);
    
    // Current plan - show as disabled with badge
    if (status === 'current') {
      return (
        <PlanCard
          planId={planId}
          name={PLANS[planId].name}
          description={PLANS[planId].description}
          price={PLANS[planId].price}
          features={PLANS[planId].features}
          isPopular={PLANS[planId].isPopular}
          isCurrentPlan={true}
          buttonText="Current Plan"
          buttonOnClick={() => {}}
          disabled={true}
        />
      );
    }

    // Upgrade - show Stripe checkout button
    if (status === 'upgrade' && user) {
      return (
        <PlanCard
          planId={planId}
          name={PLANS[planId].name}
          description={PLANS[planId].description}
          price={PLANS[planId].price}
          features={PLANS[planId].features}
          isPopular={PLANS[planId].isPopular}
          customButton={
            <StripeCheckoutButton
              priceId={getMonthlyPriceId(planId)}
              className="w-full bg-palette-navy text-white hover:bg-palette-navy/90"
              isBusiness={planId === 'business'}
              onError={(error) => toast.error(error)}
            >
              Upgrade Now
            </StripeCheckoutButton>
          }
        />
      );
    }

    // New user or user without subscription - show Stripe checkout
    if (user && status === 'choose') {
      return (
        <PlanCard
          planId={planId}
          name={PLANS[planId].name}
          description={PLANS[planId].description}
          price={PLANS[planId].price}
          features={PLANS[planId].features}
          isPopular={PLANS[planId].isPopular}
          customButton={
            <StripeCheckoutButton
              priceId={getMonthlyPriceId(planId)}
              className="w-full bg-palette-navy text-white hover:bg-palette-navy/90"
              isBusiness={planId === 'business'}
              onError={(error) => toast.error(error)}
            >
              Choose Plan
            </StripeCheckoutButton>
          }
        />
      );
    }

    // Downgrade - redirect to dashboard
    if (status === 'downgrade' && user) {
      return (
        <PlanCard
          planId={planId}
          name={PLANS[planId].name}
          description={PLANS[planId].description}
          price={PLANS[planId].price}
          features={PLANS[planId].features}
          isPopular={PLANS[planId].isPopular}
          buttonText="Downgrade"
          buttonOnClick={() => router.push('/home')}
        />
      );
    }

    // Not logged in - redirect to login
    return (
      <PlanCard
        planId={planId}
        name={PLANS[planId].name}
        description={PLANS[planId].description}
        price={PLANS[planId].price}
        features={PLANS[planId].features}
        isPopular={PLANS[planId].isPopular}
        buttonText="Choose plan"
        buttonOnClick={() => router.push('/login')}
      />
    );
  };
  
  return (
    <main className="bg-palette-cream min-h-screen">
      <Header onSignIn={() => router.push('/login')} />
      
      {/* Add padding for fixed header */}
      <div className="pt-20">
        {/* Pricing Section */}
        <section className="py-20 lg:py-28 relative z-20">
          {/* Scattered Ants Decoration - Hidden on mobile */}
          <div className="hidden md:block absolute inset-0 pointer-events-none overflow-hidden">
            <Image src="/logo.svg" alt="" width={40} height={40} className="absolute top-[15%] left-[12%] opacity-20 transform -rotate-12" />
            <Image src="/logo.svg" alt="" width={30} height={30} className="absolute top-[30%] right-[18%] opacity-15 transform rotate-45" />
            <Image src="/logo.svg" alt="" width={35} height={35} className="absolute top-[50%] left-[8%] opacity-25 transform rotate-12" />
            <Image src="/logo.svg" alt="" width={25} height={25} className="absolute top-[25%] right-[12%] opacity-20 transform -rotate-30" />
            <Image src="/logo.svg" alt="" width={45} height={45} className="absolute top-[70%] right-[22%] opacity-15 transform rotate-20" />
            <Image src="/logo.svg" alt="" width={28} height={28} className="absolute top-[65%] left-[20%] opacity-20 transform -rotate-15" />
            <Image src="/logo.svg" alt="" width={32} height={32} className="absolute top-[20%] left-[6%] opacity-15 transform rotate-60" />
            <Image src="/logo.svg" alt="" width={38} height={38} className="absolute top-[45%] right-[8%] opacity-25 transform -rotate-25" />
            <Image src="/logo.svg" alt="" width={26} height={26} className="absolute top-[80%] left-[15%] opacity-20 transform rotate-35" />
            <Image src="/logo.svg" alt="" width={34} height={34} className="absolute top-[40%] right-[25%] opacity-20 transform -rotate-40" />
          </div>

          <Container className="relative z-10">
            <div className="text-center mb-16">
              <div className="inline-block mb-4">
                <span className="bg-palette-gold/20 text-palette-navy px-4 py-2 rounded-full text-sm font-semibold">
                  Simple & Transparent
                </span>
              </div>
              <h1 className="text-4xl lg:text-5xl mb-6 font-black text-black">
                Choose Your Plan
              </h1>
              <p className="text-xl text-palette-navy/70 max-w-3xl mx-auto">
                Start your 7-day free trial - you can cancel anytime!
              </p>
            </div>

            {/* Pricing Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 max-w-7xl mx-auto mb-20">
              {getButtonForPlan('starter')}
              {getButtonForPlan('growth')}
              {getButtonForPlan('business')}
              {getButtonForPlan('agency')}
            </div>

            {/* Plan Comparison Table */}
            <div className="mb-20">
              <PlanComparisonTable />
            </div>

            {/* Trust Indicators */}
            <div className="text-center">
              <div className="flex flex-wrap items-center justify-center gap-8 text-palette-navy/70">
                <div className="flex items-center gap-2">
                  <svg className="w-5 h-5 text-palette-gold" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                  </svg>
                  <span className="font-medium">Secure & Private</span>
                </div>
                <div className="flex items-center gap-2">
                  <svg className="w-5 h-5 text-palette-gold" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                  </svg>
                  <span className="font-medium">No setup fees</span>
                </div>
                <div className="flex items-center gap-2">
                  <svg className="w-5 h-5 text-palette-gold" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                  </svg>
                  <span className="font-medium">Cancel anytime</span>
                </div>
              </div>
            </div>
          </Container>
        </section>
      </div>

      <Footer />
    </main>
  );
}

