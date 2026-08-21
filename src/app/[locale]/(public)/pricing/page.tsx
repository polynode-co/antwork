"use client";

import React, { useState } from "react";
import { reportHandledError } from '@/lib/error-reporting';
import { PLANS } from "@/components/pricing/plan-data";
import { useRouter } from '@/i18n/routing';
import { useAuth } from '@/components/auth/auth-context';
import { useSubscription } from '@/hooks/use-subscription';
import { StripeCheckoutButton } from '@/components/ui/stripe-checkout-button';
import { getMonthlyPriceId, getYearlyPriceId } from '@/lib/stripe-price-ids';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import { StripeService } from '@/services/stripe-service';
import { Loader2, CreditCard, ArrowRight, ShieldCheck, Check } from 'lucide-react';
import { LandingHeader } from '@/components/landing/ai-native/landing-header';
import { LandingFooter } from '@/components/landing/ai-native/landing-footer';
import { raisedClass, raisedCardClass } from '@/components/ui/raised-button';
import { Faq as HouseFaq, Eyebrow } from '@/components/marketing/page-sections';

const paidPlanOrder: ('pro')[] = ['pro'];

const FEATURE_ROWS = [
  'socialAccounts',
  'posts',
  'workspaces',
] as const;

type FeatureRow = (typeof FEATURE_ROWS)[number];
type PlanId = 'free' | 'pro';

const FEATURE_I18N_MAP: Record<PlanId, Record<FeatureRow, string | null>> = {
  free: {
    socialAccounts: 'freeTier.features.socialAccounts',
    posts: 'freeTier.features.posts',
    workspaces: 'freeTier.features.workspaces',
  },
  pro: {
    socialAccounts: 'planFeatures.pro.socialAccounts',
    posts: 'planFeatures.pro.posts',
    workspaces: 'planFeatures.pro.workspaces',
  },
};

export default function PricingPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const { getCurrentPlan, subscription, loading: subLoading } = useSubscription();
  const loading = authLoading || (user ? subLoading : false);
  const currentPlan = user ? getCurrentPlan() : null;
  const t = useTranslations('landing.pricing');
  const tNew = useTranslations('aiNative.pricingPage');
  const [loadingPortal, setLoadingPortal] = useState<string | null>(null);
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>('monthly');

  const isSubscriptionActive = subscription?.subscriptionStatus === 'active';
  const hasPlan = user && subscription && subscription.plan && isSubscriptionActive;

  const handleOpenCustomerPortal = async (planId: string) => {
    if (!user?.uid || !subscription?.stripeCustomerId) {
      toast.error(t('errors.portalUnable'));
      return;
    }
    setLoadingPortal(planId);
    try {
      const token = await user.getIdToken();
      const response = await StripeService.createCustomerPortalSession({
        customerId: subscription.stripeCustomerId,
        returnUrl: window.location.href,
      }, token);
      if (response.url) {
        window.location.href = response.url;
      } else {
        throw new Error('No portal URL received');
      }
    } catch (error) {
      // Reported: a billing entry point that failed with only a generic toast.
      reportHandledError(error, 'pricing.open_portal');
      toast.error(t('errors.portalFailed'));
      setLoadingPortal(null);
    }
  };

  const getPlanStatus = (planId: 'pro') => {
    if (loading) return 'choose';
    if (!currentPlan || currentPlan === 'free') return 'choose';
    if (hasPlan && planId === currentPlan) return 'current';
    return 'choose';
  };

  const renderPlanButton = (planId: 'pro') => {
    const status = getPlanStatus(planId);
    const baseClass = raisedClass('primary', 'justify-center gap-2 w-full py-3.5 font-sans text-[14px] font-semibold');

    if (status === 'current') {
      return (
        <button
          onClick={() => handleOpenCustomerPortal(planId)}
          disabled={loadingPortal === planId}
          className={baseClass}
        >
          {loadingPortal === planId ? (
            <><Loader2 className="w-4 h-4 animate-spin" />{t('buttons.loading')}</>
          ) : (
            <><CreditCard className="w-4 h-4" />{t('cardLabels.currentPlan')}</>
          )}
        </button>
      );
    }

    if (user && status === 'choose') {
      const priceId = billingCycle === 'yearly' ? getYearlyPriceId(planId) : getMonthlyPriceId(planId);
      return (
        <StripeCheckoutButton
          priceId={priceId}
          className={baseClass}
          onError={(error) => toast.error(error)}
        >
          {t('buttons.choosePlan')}
        </StripeCheckoutButton>
      );
    }

    return (
      <button onClick={() => router.push('/login')} className={baseClass}>
        {t('buttons.choosePlan')}
      </button>
    );
  };

  const FAQS = (['q1', 'q2', 'q3', 'q4'] as const).map((key) => ({
    q: tNew(`faq.${key}.q`),
    a: tNew(`faq.${key}.a`),
  }));
  const headlineLines = tNew('headline').split('\n');
  const descriptionLines = tNew('description').split('\n');
  const faqHeadlineLines = tNew('faqHeadline').split('\n');

  return (
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen">
      <LandingHeader />

      <main>
        {/* Hero */}
        <section className="px-6 md:px-12 lg:px-[72px] flex flex-col items-center gap-6 pt-20 md:pt-24 pb-16 md:pb-20">
          <Eyebrow>{tNew('eyebrow')}</Eyebrow>
          <h1 className="font-semibold text-[#1A1A1A] text-center text-[40px] sm:text-[56px] md:text-[68px] lg:text-[80px] leading-[1.04] tracking-[-0.025em] max-w-[1100px]">
            {headlineLines.map((line, i) => (
              <React.Fragment key={i}>
                {line}
                {i < headlineLines.length - 1 && <br className="hidden sm:block" />}
              </React.Fragment>
            ))}
          </h1>
          <p className="font-sans text-[#555555] text-center text-[15px] md:text-[17px] leading-[1.6] max-w-[680px]">
            {descriptionLines.map((line, i) => (
              <React.Fragment key={i}>
                {line}
                {i < descriptionLines.length - 1 && ' '}
              </React.Fragment>
            ))}
          </p>
          <div className="flex items-center gap-2.5 pt-1">
            <ShieldCheck className="w-3.5 h-3.5 text-[#FF6D1F]" />
            <span className="font-sans text-[13px] font-medium text-[#777777]">
              {tNew('trust')}
            </span>
          </div>
        </section>

        {/* Pricing tiers */}
        <section className="px-6 md:px-12 lg:px-[72px] pb-24 md:pb-28 border-t border-[#E5E2DC]">
          <div className="max-w-[1280px] mx-auto pt-16 md:pt-20 flex flex-col items-center gap-12">
            {/* Billing cycle toggle */}
            <div className="inline-flex items-center bg-[#FAF7F1] border-[1.5px] border-[#1A1A1A] p-1">
              <button
                onClick={() => setBillingCycle('monthly')}
                className={`font-sans text-[13px] px-5 py-2 transition-colors ${
                  billingCycle === 'monthly'
                    ? 'bg-[#1A1A1A] text-[#FDFCF9] font-semibold'
                    : 'text-[#777777] hover:text-[#1A1A1A]'
                }`}
              >
                {t('billing.monthly')}
              </button>
              <button
                onClick={() => setBillingCycle('yearly')}
                className={`font-sans text-[13px] px-5 py-2 transition-colors flex items-center gap-2 ${
                  billingCycle === 'yearly'
                    ? 'bg-[#1A1A1A] text-[#FDFCF9] font-semibold'
                    : 'text-[#777777] hover:text-[#1A1A1A]'
                }`}
              >
                {t('billing.yearly')}
                <span className="font-sans text-[10px] font-bold text-[#FF6D1F] tracking-wider">
                  {t('billing.save20')}
                </span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 w-full max-w-[820px]">
              {/* Free tier */}
              <div className={raisedCardClass('flex flex-col gap-6 p-7 md:p-8')}>
                <div className="flex flex-col gap-5">
                  <span className="flex items-center gap-3">
                    <span className="w-4 h-px bg-[#FF6D1F]" />
                    <span className="font-sans text-[11px] font-bold tracking-[0.25em] uppercase text-[#FF6D1F]">
                      {t('freeTier.name')}
                    </span>
                  </span>
                  <div className="flex items-end gap-1.5">
                    <span className="text-[56px] font-semibold leading-none tracking-[-0.04em] text-[#1A1A1A]">
                      {t('freeTier.price')}
                    </span>
                    <span className="font-sans text-[13px] text-[#777777] mb-1.5">
                      {t('cardLabels.perMonth')}
                    </span>
                  </div>
                  <p className="font-sans text-[14px] text-[#555555] leading-[1.6]">
                    {t('freeTier.desc')}
                  </p>
                  {currentPlan === 'free' ? (
                    <button disabled className={raisedClass('neutral', 'justify-center w-full py-3.5 font-sans text-[14px] font-semibold')}>
                      {t('cardLabels.currentPlan')}
                    </button>
                  ) : hasPlan ? (
                    <button
                      onClick={() => handleOpenCustomerPortal('free')}
                      disabled={loadingPortal === 'free'}
                      className={raisedClass('neutral', 'justify-center gap-2 w-full py-3.5 font-sans text-[14px] font-semibold')}
                    >
                      {loadingPortal === 'free' ? (
                        <><Loader2 className="w-4 h-4 animate-spin" />{t('buttons.loading')}</>
                      ) : (
                        <><CreditCard className="w-4 h-4" />{t('buttons.downgrade')}<ArrowRight className="w-4 h-4" /></>
                      )}
                    </button>
                  ) : (
                    <button
                      onClick={() => router.push('/login')}
                      className={raisedClass('neutral', 'justify-center w-full py-3.5 font-sans text-[14px] font-semibold')}
                    >
                      {t('freeTier.cta')}
                    </button>
                  )}
                </div>
                <div className="h-px bg-[#E5E2DC]" />
                <div className="flex flex-col gap-3">
                  <span className="font-sans text-[10px] font-bold tracking-[0.22em] text-[#777777]">
                    {t('freeTier.includes').toUpperCase()}
                  </span>
                  <ul className="flex flex-col gap-2.5">
                    {FEATURE_ROWS.map((row) => {
                      const i18nKey = FEATURE_I18N_MAP.free[row];
                      if (!i18nKey) return null;
                      return (
                        <li key={row} className="flex items-start gap-2.5">
                          <Check className="w-4 h-4 text-[#FF6D1F] shrink-0 mt-0.5" strokeWidth={2.5} />
                          <span className="font-sans text-[13.5px] text-[#1A1A1A]">{t(i18nKey)}</span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </div>

              {/* Paid tiers */}
              {paidPlanOrder.map((planId) => {
                const plan = PLANS[planId];
                const tierKey = planId;

                return (
                  <div
                    key={planId}
                    className={raisedCardClass('relative flex flex-col gap-6 p-7 md:p-8')}
                  >
                    <span className="absolute -top-3 right-6 bg-[#FF6D1F] text-white font-sans text-[10px] font-bold tracking-[0.22em] px-3 py-1.5 border-[1.5px] border-[#1A1A1A]">
                      {tNew('popular')}
                    </span>
                    <div className="flex flex-col gap-5">
                      <span className="flex items-center gap-3">
                        <span className="w-4 h-px bg-[#FF6D1F]" />
                        <span className="font-sans text-[11px] font-bold tracking-[0.25em] uppercase text-[#FF6D1F]">
                          {t(`tierLabels.${tierKey}`)}
                        </span>
                      </span>
                      <div className="flex items-end gap-1.5">
                        {billingCycle === 'yearly' ? (
                          <>
                            <span className="text-[56px] font-semibold leading-none tracking-[-0.04em] text-[#1A1A1A]">
                              ${Math.floor(plan.yearlyPrice / 12)}
                            </span>
                            <span className="font-sans text-[13px] text-[#777777] mb-1.5">
                              {t('cardLabels.perMonth')}
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="text-[56px] font-semibold leading-none tracking-[-0.04em] text-[#1A1A1A]">
                              ${plan.monthlyPrice}
                            </span>
                            <span className="font-sans text-[13px] text-[#777777] mb-1.5">
                              {t('cardLabels.perMonth')}
                            </span>
                          </>
                        )}
                      </div>
                      {billingCycle === 'yearly' && (
                        <p className="font-sans text-[12px] text-[#FF6D1F] font-semibold">
                          ${Math.floor(plan.yearlyPrice)}{t('billing.billedYearly')}
                        </p>
                      )}
                      <p className="font-sans text-[14px] text-[#555555] leading-[1.6]">
                        {t(`planDescriptions.${planId}`)}
                      </p>
                      {renderPlanButton(planId)}
                    </div>
                    <div className="h-px bg-[#E5E2DC]" />
                    <div className="flex flex-col gap-3">
                      <span className="font-sans text-[10px] font-bold tracking-[0.22em] text-[#777777]">
                        {t('cardLabels.includes').toUpperCase()}
                      </span>
                      <ul className="flex flex-col gap-2.5">
                        {FEATURE_ROWS.map((row) => {
                          const i18nKey = FEATURE_I18N_MAP[planId][row];
                          if (!i18nKey) return null;
                          return (
                            <li key={row} className="flex items-start gap-2.5">
                              <Check className="w-4 h-4 text-[#FF6D1F] shrink-0 mt-0.5" strokeWidth={2.5} />
                              <span className="font-sans text-[13.5px] text-[#1A1A1A]">{t(i18nKey)}</span>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* FAQ — the site-wide <details> accordion, same device as the feature
            and solution pages. This was a bespoke always-open list. */}
        <section className="bg-[#FAF7F1] border-t border-[#E5E2DC] px-6 md:px-12 lg:px-[72px] py-24 md:py-28">
          <HouseFaq
            title={faqHeadlineLines.join(' ')}
            items={FAQS.map((faq) => ({ question: faq.q, answer: faq.a }))}
          />
        </section>
      </main>

      <LandingFooter />
    </div>
  );
}
