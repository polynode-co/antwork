"use client";

import React, { useState } from "react";
import Link from 'next/link';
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
import { CodeBlock } from '@/components/docs/code-block';

const planOrder: ('free' | 'starter' | 'pro' | 'business')[] = ['free', 'starter', 'pro', 'business'];
const paidPlanOrder: ('starter' | 'pro' | 'business')[] = ['starter', 'pro', 'business'];

const featureKeys: Record<string, string[]> = {
  starter: ['socialAccounts', 'posts', 'brandDna', 'mcpAccess'],
  pro: ['socialAccounts', 'unlimitedPosts', 'brandDna', 'mcpAccess'],
  business: ['socialAccounts', 'unlimitedPosts', 'brandDna', 'mcpAccess', 'support'],
};

const freeFeatureKeys = ['socialAccounts', 'posts', 'brandDna', 'mcpAccess'];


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

  const getPlanStatus = (planId: 'starter' | 'pro' | 'business') => {
    if (loading) return 'choose';
    if (!currentPlan || currentPlan === 'free') return 'choose';
    if (hasPlan && planId === currentPlan) return 'current';
    if (!hasPlan) return 'choose';
    const currentIndex = planOrder.indexOf(currentPlan);
    const planIndex = planOrder.indexOf(planId);
    return planIndex > currentIndex ? 'upgrade' : 'downgrade';
  };

  const renderPlanButton = (planId: 'starter' | 'pro' | 'business') => {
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

  const mcpCommand = `claude mcp add antwork \\
  --transport http \\
  --header "X-API-Key: ak_your_key_here" \\
  https://api.antwork.io/mcp`;

  return (
    <div className="bg-[#0A0A0A] min-h-screen">
      <div className="pt-[65px]">
        {/* Hero */}
        <section className="py-16 sm:py-20 lg:py-24 px-4 sm:px-8">
          <div className="max-w-4xl mx-auto text-center space-y-6">
            <div className="inline-block">
              <span className="font-jetbrains text-[11px] font-semibold text-palette-orange bg-[#1A1A1A] border border-[#2a2a2a] px-4 py-1.5 inline-block">
                {t('hero.badge')}
              </span>
            </div>
            <h1 className="font-jetbrains text-4xl sm:text-5xl lg:text-[56px] font-bold text-[#FAFAFA] leading-tight">
              {t('hero.title')}
            </h1>
            <p className="font-jetbrains text-base sm:text-lg text-[#6B7280] max-w-2xl mx-auto leading-relaxed whitespace-pre-line">
              {t('hero.subtitle')}
            </p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-4 pt-4">
              <Link href="/login" className="font-jetbrains text-sm font-semibold bg-palette-orange text-[#0A0A0A] px-8 py-3.5 hover:bg-palette-orange/90 transition-colors">
                {t('hero.ctaPrimary')}
              </Link>
              <Link href="/docs" className="font-jetbrains text-sm text-[#9CA3AF] border border-[#2a2a2a] px-8 py-3.5 hover:text-[#FAFAFA] hover:border-[#3a3a3a] transition-colors">
                {t('hero.ctaSecondary')}
              </Link>
            </div>
          </div>
        </section>

        {/* Metrics Bar */}
        <div className="border-y border-[#1a1a1a] bg-[#0F0F0F] py-8 px-4">
          <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-around gap-8">
            {[
              { value: '16', label: t('metrics.mcpTools') },
              { value: '8', label: t('metrics.platforms') },
              { value: '99.9%', label: t('metrics.uptimeSla') },
              { value: '<200ms', label: t('metrics.avgResponse') },
            ].map((m) => (
              <div key={m.label} className="flex flex-col items-center gap-1">
                <span className="font-jetbrains text-2xl sm:text-3xl font-bold text-palette-orange">{m.value}</span>
                <span className="font-jetbrains text-[11px] text-[#6B7280]">{m.label}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Pricing Cards */}
        <section className="py-16 sm:py-20 lg:py-24 px-4 sm:px-8">
          <div className="max-w-7xl mx-auto">
            <div className="text-center mb-12 space-y-5">
              <div className="space-y-3">
                <span className="font-jetbrains text-[11px] font-semibold text-palette-orange tracking-wider">{t('section.label')}</span>
                <h2 className="font-jetbrains text-2xl sm:text-3xl font-bold text-[#FAFAFA]">{t('section.title')}</h2>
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
                  <button onClick={() => router.push('/login')} className="w-full py-3 font-jetbrains text-[13px] font-medium border border-[#2a2a2a] text-[#9CA3AF] hover:text-[#FAFAFA] hover:border-[#3a3a3a] transition-colors">
                    {t('freeTier.cta')}
                  </button>
                </div>
                <div className="h-px bg-[#1a1a1a]" />
                <div className="p-6 sm:p-8 space-y-3 flex-1">
                  <span className="font-jetbrains text-[10px] font-semibold text-[#4B5563] tracking-wider">{t('freeTier.includes')}</span>
                  <div className="space-y-2.5">
                    {freeFeatureKeys.map((key) => (
                      <div key={key} className="flex items-center gap-2.5">
                        <span className="font-jetbrains text-xs text-palette-orange">›</span>
                        <span className="font-jetbrains text-xs text-[#9CA3AF]">{t(`freeTier.features.${key}`)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Paid tiers */}
              {paidPlanOrder.map((planId) => {
                const plan = PLANS[planId];
                const isPopular = plan.isPopular;
                const tierKey = planId === 'business' ? 'agency' : planId;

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
                            <span className="font-jetbrains text-4xl font-bold text-[#FAFAFA]">${Math.round(plan.yearlyPrice / 12)}</span>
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
                        <p className="font-jetbrains text-[11px] text-palette-orange">${plan.yearlyPrice}{t('billing.billedYearly')}</p>
                      )}
                      <p className="font-jetbrains text-xs text-[#6B7280] leading-relaxed">{t(`planDescriptions.${planId}`)}</p>
                      {renderPlanButton(planId)}
                    </div>
                    <div className="h-px bg-[#1a1a1a]" />
                    <div className="p-6 sm:p-8 space-y-3 flex-1">
                      <span className="font-jetbrains text-[10px] font-semibold text-[#4B5563] tracking-wider">{t('cardLabels.includes')}</span>
                      <div className="space-y-2.5">
                        {featureKeys[planId].map((key) => (
                          <div key={key} className="flex items-center gap-2.5">
                            <span className="font-jetbrains text-xs text-palette-orange">›</span>
                            <span className="font-jetbrains text-xs text-[#9CA3AF]">
                              {t(`planFeatures.${planId}.${key}`)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Code Demo Section */}
        <section className="bg-[#0F0F0F] py-16 sm:py-20 lg:py-24 px-4 sm:px-8">
          <div className="max-w-3xl mx-auto text-center space-y-6">
            <span className="font-jetbrains text-[11px] font-semibold text-palette-orange tracking-wider">{t('codeDemo.label')}</span>
            <h2 className="font-jetbrains text-2xl sm:text-3xl font-bold text-[#FAFAFA]">{t('codeDemo.title')}</h2>
            <p className="font-jetbrains text-sm text-[#6B7280] max-w-xl mx-auto">{t('codeDemo.subtitle')}</p>
            <div className="text-left max-w-2xl mx-auto">
              <CodeBlock title="terminal" code={mcpCommand}>
                <pre className="font-jetbrains text-[13px] leading-relaxed whitespace-pre">
                  <span className="text-[#FAFAFA]">$ claude mcp add antwork \</span>{'\n'}
                  <span className="text-[#FAFAFA]">{'  '}--transport http \</span>{'\n'}
                  <span className="text-palette-orange">{'  '}--header &quot;X-API-Key: ak_your_key_here&quot; \</span>{'\n'}
                  <span className="text-[#FAFAFA]">{'  '}https://api.antwork.io/mcp</span>{'\n\n'}
                  <span className="text-[#6B7280]">{'  '}[<span className="text-palette-orange">done</span>] connected to antwork mcp server</span>{'\n'}
                  <span className="text-[#6B7280]">{'  '}[<span className="text-[#06B6D4]">info</span>] 14 tools available</span>
                </pre>
              </CodeBlock>
            </div>
          </div>
        </section>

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

        {/* Final CTA */}
        <section className="py-20 sm:py-28 px-4 sm:px-8">
          <div className="max-w-3xl mx-auto text-center space-y-6">
            <h2 className="font-jetbrains text-3xl sm:text-4xl font-bold text-[#FAFAFA]">{t('finalCta.title')}</h2>
            <p className="font-jetbrains text-[15px] text-[#6B7280]">{t('finalCta.subtitle')}</p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-4 pt-2">
              <Link href="/login" className="font-jetbrains text-[15px] font-semibold bg-palette-orange text-[#0A0A0A] px-10 py-4 hover:bg-palette-orange/90 transition-colors">
                {t('finalCta.primary')}
              </Link>
              <Link href="/contact" className="font-jetbrains text-[15px] text-[#9CA3AF] border border-[#2a2a2a] px-10 py-4 hover:text-[#FAFAFA] hover:border-[#3a3a3a] transition-colors">
                {t('finalCta.secondary')}
              </Link>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
