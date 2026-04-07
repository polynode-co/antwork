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
import { Loader2, CreditCard, ArrowRight, ShieldCheck, Check, Zap } from 'lucide-react';
import McpConnectSection from '@/components/landing/terminal/mcp-connect-section';

const planOrder: ('free' | 'solo' | 'grow' | 'scale')[] = ['free', 'solo', 'grow', 'scale'];
const paidPlanOrder: ('solo' | 'grow' | 'scale')[] = ['solo', 'grow', 'scale'];

// Master row order shared by every plan card so the "includes" lists are
// horizontally aligned across columns. Plans that don't include a row render
// a dim em-dash placeholder in the same vertical slot.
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

// Maps each (plan, row) to the i18n key path it should render. `null` means
// "this row doesn't exist for this plan" and the card renders a placeholder.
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
      ? 'w-full py-3 font-jetbrains text-[13px] font-semibold bg-palette-orange !text-[#0A0A0A] hover:bg-palette-orange/90 transition-colors'
      : 'w-full py-3 font-jetbrains text-[13px] font-medium border border-[#2a2a2a] !text-[#9CA3AF] hover:!text-[#FAFAFA] hover:border-[#3a3a3a] transition-colors';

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
            <><Loader2 className="w-4 h-4 mr-2 animate-spin inline" />{t('buttons.loading')}</>
          ) : (
            <><CreditCard className="w-4 h-4 mr-2 inline" />{status === 'upgrade' ? t('buttons.upgradeNow') : t('buttons.downgrade')}<ArrowRight className="w-4 h-4 ml-2 inline" /></>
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
          $ {t('buttons.choosePlan').toLowerCase()}
        </StripeCheckoutButton>
      );
    }

    return (
      <button onClick={() => router.push('/login')} className={baseClass}>
        $ {t('buttons.choosePlan').toLowerCase()}
      </button>
    );
  };

  return (
    <div className="bg-[#0A0A0A] min-h-screen">
      <div className="pt-[65px]">
        {/* Pricing Cards */}
        <section className="py-16 sm:py-20 lg:py-24 px-4 sm:px-8">
          <div className="max-w-7xl mx-auto">
            <div className="text-center mb-12 space-y-5">
              <div className="space-y-3">
                <span className="font-jetbrains text-[11px] font-semibold text-palette-orange tracking-wider">{t('section.label')}</span>
                <h1 className="font-jetbrains text-2xl sm:text-3xl font-bold text-[#FAFAFA]">{t('section.title')}</h1>
                <p className="font-jetbrains text-sm text-[#6B7280]">{t('section.subtitle')}</p>
              </div>

              {/* Billing cycle toggle */}
              <div className="inline-flex items-center bg-[#0F0F0F] border border-[#1a1a1a] p-1">
                <button
                  onClick={() => setBillingCycle('monthly')}
                  className={`font-jetbrains text-xs px-5 py-2 transition-colors ${
                    billingCycle === 'monthly'
                      ? 'bg-[#1a1a1a] text-[#FAFAFA] font-medium'
                      : 'text-[#6B7280] hover:text-[#9CA3AF]'
                  }`}
                >
                  {t('billing.monthly')}
                </button>
                <button
                  onClick={() => setBillingCycle('yearly')}
                  className={`font-jetbrains text-xs px-5 py-2 transition-colors flex items-center gap-2 ${
                    billingCycle === 'yearly'
                      ? 'bg-[#1a1a1a] text-[#FAFAFA] font-medium'
                      : 'text-[#6B7280] hover:text-[#9CA3AF]'
                  }`}
                >
                  {t('billing.yearly')}
                  <span className="font-jetbrains text-[10px] text-palette-orange font-semibold">{t('billing.save20')}</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-20">
              {/* Free tier */}
              <div className="flex flex-col bg-[#0F0F0F] border border-[#1a1a1a]">
                <div className="p-6 sm:p-8 space-y-4">
                  <span className="font-jetbrains text-[13px] font-semibold text-[#6B7280] tracking-wider lowercase">{t('freeTier.name')}</span>
                  <div className="flex items-end gap-2">
                    <span className="font-jetbrains text-4xl font-bold text-[#FAFAFA]">{t('freeTier.price')}</span>
                    <span className="font-jetbrains text-sm text-[#4B5563] mb-1">{t('cardLabels.perMonth')}</span>
                  </div>
                  {billingCycle === 'yearly' && (
                    <p className="font-jetbrains text-[11px] text-palette-orange">{t('freeTier.stillFree')}</p>
                  )}
                  <p className="font-jetbrains text-xs text-[#6B7280] leading-relaxed">{t('freeTier.desc')}</p>
                  {currentPlan === 'free' ? (
                    <button disabled className="w-full py-3 font-jetbrains text-[13px] font-medium border border-[#2a2a2a] text-[#4B5563] opacity-50 cursor-not-allowed">
                      {t('cardLabels.currentPlan')}
                    </button>
                  ) : hasPlan ? (
                    <button onClick={() => handleOpenCustomerPortal('free')} disabled={loadingPortal === 'free'} className="w-full py-3 font-jetbrains text-[13px] font-medium border border-[#2a2a2a] text-[#9CA3AF] hover:text-[#FAFAFA] hover:border-[#3a3a3a] transition-colors">
                      {loadingPortal === 'free' ? (
                        <><Loader2 className="w-4 h-4 mr-2 animate-spin inline" />{t('buttons.loading')}</>
                      ) : (
                        <><CreditCard className="w-4 h-4 mr-2 inline" />{t('buttons.downgrade')}<ArrowRight className="w-4 h-4 ml-2 inline" /></>
                      )}
                    </button>
                  ) : (
                    <button onClick={() => router.push('/login')} className="w-full py-3 font-jetbrains text-[13px] font-medium border border-[#2a2a2a] text-[#9CA3AF] hover:text-[#FAFAFA] hover:border-[#3a3a3a] transition-colors">
                      {t('freeTier.cta')}
                    </button>
                  )}
                </div>
                <div className="h-px bg-[#1a1a1a]" />
                <div className="p-6 sm:p-8 space-y-3 flex-1">
                  <span className="font-jetbrains text-[10px] font-semibold text-[#4B5563] tracking-wider">{t('freeTier.includes')}</span>
                  <div className="space-y-2.5">
                    {FEATURE_ROWS.map((row) => {
                      const i18nKey = FEATURE_I18N_MAP.free[row];
                      if (!i18nKey) return null;
                      return (
                        <div key={row} className="flex items-center gap-2.5">
                          <span className="font-jetbrains text-xs text-palette-orange">›</span>
                          {row === 'brandDna' ? (
                            <span
                              className="font-jetbrains text-xs text-[#9CA3AF] underline decoration-dotted decoration-[#4B5563] underline-offset-4 cursor-help"
                              title={t('tooltips.brandDna')}
                            >
                              {t(i18nKey)}
                            </span>
                          ) : (
                            <span className="font-jetbrains text-xs text-[#9CA3AF]">{t(i18nKey)}</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Paid tiers */}
              {paidPlanOrder.map((planId) => {
                const plan = PLANS[planId];
                const isPopular = plan.isPopular;
                const tierKey = planId === 'scale' ? 'agency' : planId;

                return (
                  <div key={planId} className={`relative flex flex-col bg-[#0F0F0F] border ${isPopular ? 'border-palette-orange' : 'border-[#1a1a1a]'}`}>
                    {isPopular && (
                      <div className="absolute -top-4 left-1/2 -translate-x-1/2 bg-palette-orange px-4 py-1">
                        <span className="font-jetbrains text-[10px] font-bold text-[#0A0A0A] tracking-wider uppercase whitespace-nowrap">{t('cardLabels.mostPopular')}</span>
                      </div>
                    )}
                    <div className="p-6 sm:p-8 space-y-4">
                      <span className="font-jetbrains text-[13px] font-semibold text-[#6B7280] tracking-wider lowercase">{t(`tierLabels.${tierKey}`)}</span>
                      <div className="flex items-end gap-2">
                        {billingCycle === 'yearly' ? (
                          <>
                            <span className="font-jetbrains text-4xl font-bold text-[#FAFAFA]">${Math.floor(plan.yearlyPrice / 12)}</span>
                            <span className="font-jetbrains text-sm text-[#4B5563] mb-1">{t('cardLabels.perMonth')}</span>
                          </>
                        ) : (
                          <>
                            <span className="font-jetbrains text-4xl font-bold text-[#FAFAFA]">${plan.monthlyPrice}</span>
                            <span className="font-jetbrains text-sm text-[#4B5563] mb-1">{t('cardLabels.perMonth')}</span>
                          </>
                        )}
                      </div>
                      {billingCycle === 'yearly' && (
                        <p className="font-jetbrains text-[11px] text-palette-orange">${Math.floor(plan.yearlyPrice)}{t('billing.billedYearly')}</p>
                      )}
                      <p className="font-jetbrains text-xs text-[#6B7280] leading-relaxed">{t(`planDescriptions.${planId}`)}</p>
                      {renderPlanButton(planId)}
                    </div>
                    <div className="h-px bg-[#1a1a1a]" />
                    <div className="p-6 sm:p-8 space-y-3 flex-1">
                      <span className="font-jetbrains text-[10px] font-semibold text-[#4B5563] tracking-wider">{t('cardLabels.includes')}</span>
                      <div className="space-y-2.5">
                        {FEATURE_ROWS.map((row) => {
                          const i18nKey = FEATURE_I18N_MAP[planId][row];
                          if (!i18nKey) return null;
                          return (
                            <div key={row} className="flex items-center gap-2.5">
                              <span className="font-jetbrains text-xs text-palette-orange">›</span>
                              {row === 'brandDna' ? (
                                <span
                                  className="font-jetbrains text-xs text-[#9CA3AF] underline decoration-dotted decoration-[#4B5563] underline-offset-4 cursor-help"
                                  title={t('tooltips.brandDna')}
                                >
                                  {t(i18nKey)}
                                </span>
                              ) : (
                                <span className="font-jetbrains text-xs text-[#9CA3AF]">{t(i18nKey)}</span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <McpConnectSection />

        {/* Trust Indicators */}
        <div className="border-y border-[#1a1a1a] py-6 px-4">
          <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-around gap-6">
            {[
              { icon: ShieldCheck, text: t('trustIndicators.secureAndPrivate') },
              { icon: Check, text: t('trustIndicators.noSetupFees') },
              { icon: CreditCard, text: t('trustIndicators.noCreditCard') },
              { icon: Zap, text: t('trustIndicators.cancelAnytime') },
            ].map((item) => (
              <div key={item.text} className="flex items-center gap-2">
                <item.icon className="w-4 h-4 text-palette-orange" />
                <span className="font-jetbrains text-[11px] text-[#6B7280]">{item.text}</span>
              </div>
            ))}
          </div>
        </div>

      </div>
    </div>
  );
}
