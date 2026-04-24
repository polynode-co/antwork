"use client";

import React, { useState } from "react";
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

const planOrder: ('free' | 'solo' | 'grow' | 'scale')[] = ['free', 'solo', 'grow', 'scale'];
// Workspace ('scale') tier hidden — multi-workspace UX is dropped pre-launch.
// We're not selling agency support until we validate that anyone wants it.
const paidPlanOrder: ('solo' | 'grow')[] = ['solo', 'grow'];

const FEATURE_ROWS = [
  'socialAccounts',
  'posts',
  'aiImages',
  'aiVideos',
  'brandDna',
  'mcpAccess',
  'support',
] as const;

type FeatureRow = (typeof FEATURE_ROWS)[number];
type PlanId = 'free' | 'solo' | 'grow' | 'scale';

const FEATURE_I18N_MAP: Record<PlanId, Record<FeatureRow, string | null>> = {
  free: {
    socialAccounts: 'freeTier.features.socialAccounts',
    posts: 'freeTier.features.posts',
    aiImages: 'freeTier.features.aiImages',
    aiVideos: null,
    brandDna: 'freeTier.features.brandDna',
    mcpAccess: 'freeTier.features.mcpAccess',
    support: null,
  },
  solo: {
    socialAccounts: 'planFeatures.solo.socialAccounts',
    posts: 'planFeatures.solo.posts',
    aiImages: 'planFeatures.solo.aiImages',
    aiVideos: 'planFeatures.solo.aiVideos',
    brandDna: 'planFeatures.solo.brandDna',
    mcpAccess: 'planFeatures.solo.mcpAccess',
    support: null,
  },
  grow: {
    socialAccounts: 'planFeatures.grow.socialAccounts',
    posts: 'planFeatures.grow.unlimitedPosts',
    aiImages: 'planFeatures.grow.aiImages',
    aiVideos: 'planFeatures.grow.aiVideos',
    brandDna: 'planFeatures.grow.brandDna',
    mcpAccess: 'planFeatures.grow.mcpAccess',
    support: null,
  },
  scale: {
    socialAccounts: 'planFeatures.scale.socialAccounts',
    posts: 'planFeatures.scale.unlimitedPosts',
    aiImages: 'planFeatures.scale.aiImages',
    aiVideos: 'planFeatures.scale.aiVideos',
    brandDna: 'planFeatures.scale.brandDna',
    mcpAccess: 'planFeatures.scale.mcpAccess',
    support: 'planFeatures.scale.support',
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
    } catch {
      toast.error(t('errors.portalFailed'));
      setLoadingPortal(null);
    }
  };

  const getPlanStatus = (planId: 'solo' | 'grow' | 'scale') => {
    if (loading) return 'choose';
    if (!currentPlan || currentPlan === 'free') return 'choose';
    if (hasPlan && planId === currentPlan) return 'current';
    if (!hasPlan) return 'choose';
    const currentIndex = planOrder.indexOf(currentPlan);
    const planIndex = planOrder.indexOf(planId);
    return planIndex > currentIndex ? 'upgrade' : 'downgrade';
  };

  const renderPlanButton = (planId: 'solo' | 'grow' | 'scale') => {
    const status = getPlanStatus(planId);
    const isPopular = PLANS[planId].isPopular;
    const baseClass = isPopular
      ? 'inline-flex items-center justify-center gap-2 w-full py-3.5 font-sans text-[14px] font-semibold bg-[#FF6D1F] text-[#1A1A1A] hover:bg-[#FF6D1F]/90 transition-colors'
      : 'inline-flex items-center justify-center gap-2 w-full py-3.5 font-sans text-[14px] font-semibold border border-[#1A1A1A] text-[#1A1A1A] hover:bg-[#1A1A1A] hover:text-[#FDFCF9] transition-colors';

    if (status === 'current') {
      return (
        <button disabled className={`${baseClass} opacity-50 cursor-not-allowed`}>
          {t('cardLabels.currentPlan')}
        </button>
      );
    }

    if ((status === 'upgrade' || status === 'downgrade') && user) {
      const isLoading = loadingPortal === planId;
      return (
        <button onClick={() => handleOpenCustomerPortal(planId)} disabled={isLoading} className={baseClass}>
          {isLoading ? (
            <><Loader2 className="w-4 h-4 animate-spin" />{t('buttons.loading')}</>
          ) : (
            <><CreditCard className="w-4 h-4" />{status === 'upgrade' ? t('buttons.upgradeNow') : t('buttons.downgrade')}<ArrowRight className="w-4 h-4" /></>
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
          isBusiness={isPopular}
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
          <div className="flex items-center gap-2.5">
            <span className="w-7 h-px bg-[#FF6D1F]" />
            <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#FF6D1F]">
              {tNew('eyebrow')}
            </span>
            <span className="w-7 h-px bg-[#FF6D1F]" />
          </div>
          <h1 className="font-playfair font-semibold text-[#1A1A1A] text-center text-[40px] sm:text-[56px] md:text-[68px] lg:text-[80px] leading-[1.04] tracking-[-0.025em] max-w-[1100px]">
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
            <ShieldCheck className="w-3.5 h-3.5 text-[#16A34A]" />
            <span className="font-sans text-[13px] font-medium text-[#777777]">
              {tNew('trust')}
            </span>
          </div>
        </section>

        {/* Pricing tiers */}
        <section className="px-6 md:px-12 lg:px-[72px] pb-24 md:pb-28 border-t border-[#E5E2DC]">
          <div className="max-w-[1280px] mx-auto pt-16 md:pt-20 flex flex-col items-center gap-12">
            {/* Billing cycle toggle */}
            <div className="inline-flex items-center bg-[#FAF7F1] border border-[#E5E2DC] p-1">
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

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 w-full max-w-[1080px]">
              {/* Free tier */}
              <div className="flex flex-col gap-6 p-8 bg-[#FDFCF9] border border-[#E5E2DC]">
                <div className="flex flex-col gap-5">
                  <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#777777]">
                    {t('freeTier.name').toUpperCase()}
                  </span>
                  <div className="flex items-end gap-1.5">
                    <span className="font-playfair text-[56px] font-semibold leading-none tracking-[-0.04em] text-[#1A1A1A]">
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
                    <button disabled className="inline-flex items-center justify-center w-full py-3.5 font-sans text-[14px] font-semibold border border-[#E5E2DC] text-[#777777] opacity-60 cursor-not-allowed">
                      {t('cardLabels.currentPlan')}
                    </button>
                  ) : hasPlan ? (
                    <button
                      onClick={() => handleOpenCustomerPortal('free')}
                      disabled={loadingPortal === 'free'}
                      className="inline-flex items-center justify-center gap-2 w-full py-3.5 font-sans text-[14px] font-semibold border border-[#1A1A1A] text-[#1A1A1A] hover:bg-[#1A1A1A] hover:text-[#FDFCF9] transition-colors"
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
                      className="inline-flex items-center justify-center w-full py-3.5 font-sans text-[14px] font-semibold border border-[#1A1A1A] text-[#1A1A1A] hover:bg-[#1A1A1A] hover:text-[#FDFCF9] transition-colors"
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
                          {row === 'brandDna' ? (
                            <span
                              className="font-sans text-[13.5px] text-[#1A1A1A] underline decoration-dotted decoration-[#CCCCCC] underline-offset-4 cursor-help"
                              title={t('tooltips.brandDna')}
                            >
                              {t(i18nKey)}
                            </span>
                          ) : (
                            <span className="font-sans text-[13.5px] text-[#1A1A1A]">{t(i18nKey)}</span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </div>

              {/* Paid tiers */}
              {paidPlanOrder.map((planId) => {
                const plan = PLANS[planId];
                const isPopular = plan.isPopular;
                const tierKey = planId;

                return (
                  <div
                    key={planId}
                    className={`relative flex flex-col gap-6 p-8 ${
                      isPopular
                        ? 'bg-[#FDFCF9] border-2 border-[#FF6D1F] shadow-[0_18px_40px_-12px_rgba(255,109,31,0.25)]'
                        : 'bg-[#FAF7F1] border border-[#E5E2DC]'
                    }`}
                  >
                    {isPopular && (
                      <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-[#FF6D1F] px-3 py-1">
                        <span className="font-sans text-[10px] font-bold text-[#1A1A1A] tracking-[0.2em] whitespace-nowrap">
                          {t('cardLabels.mostPopular')}
                        </span>
                      </div>
                    )}
                    <div className="flex flex-col gap-5">
                      <span className={`font-sans text-[11px] font-bold tracking-[0.25em] ${isPopular ? 'text-[#FF6D1F]' : 'text-[#777777]'}`}>
                        {t(`tierLabels.${tierKey}`).toUpperCase()}
                      </span>
                      <div className="flex items-end gap-1.5">
                        {billingCycle === 'yearly' ? (
                          <>
                            <span className="font-playfair text-[56px] font-semibold leading-none tracking-[-0.04em] text-[#1A1A1A]">
                              ${Math.floor(plan.yearlyPrice / 12)}
                            </span>
                            <span className="font-sans text-[13px] text-[#777777] mb-1.5">
                              {t('cardLabels.perMonth')}
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="font-playfair text-[56px] font-semibold leading-none tracking-[-0.04em] text-[#1A1A1A]">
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
                              {row === 'brandDna' ? (
                                <span
                                  className="font-sans text-[13.5px] text-[#1A1A1A] underline decoration-dotted decoration-[#CCCCCC] underline-offset-4 cursor-help"
                                  title={t('tooltips.brandDna')}
                                >
                                  {t(i18nKey)}
                                </span>
                              ) : (
                                <span className="font-sans text-[13.5px] text-[#1A1A1A]">{t(i18nKey)}</span>
                              )}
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

        {/* FAQ */}
        <section className="bg-[#FAF7F1] px-6 md:px-12 lg:px-[72px] py-24 md:py-28">
          <div className="max-w-[860px] mx-auto flex flex-col gap-14">
            <div className="flex flex-col items-center gap-5 text-center">
              <div className="flex items-center gap-2.5">
                <span className="w-7 h-px bg-[#FF6D1F]" />
                <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#FF6D1F]">
                  {tNew('faqEyebrow')}
                </span>
                <span className="w-7 h-px bg-[#FF6D1F]" />
              </div>
              <h2 className="font-playfair font-semibold text-[#1A1A1A] text-[36px] md:text-[48px] lg:text-[54px] leading-[1.05] tracking-[-0.02em]">
                {faqHeadlineLines.map((line, i) => (
                  <React.Fragment key={i}>
                    {line}
                    {i < faqHeadlineLines.length - 1 && <br className="hidden sm:block" />}
                  </React.Fragment>
                ))}
              </h2>
            </div>
            <div className="flex flex-col">
              {FAQS.map((faq, i) => (
                <div
                  key={faq.q}
                  className={`flex flex-col gap-3.5 py-7 border-t border-[#E5E2DC] ${
                    i === FAQS.length - 1 ? 'border-b' : ''
                  }`}
                >
                  <h3 className="font-playfair font-semibold text-[20px] md:text-[22px] tracking-[-0.012em] text-[#1A1A1A]">
                    {faq.q}
                  </h3>
                  <p className="font-sans text-[15px] text-[#555555] leading-[1.65]">
                    {faq.a}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <LandingFooter />
    </div>
  );
}
