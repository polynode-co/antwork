"use client";

import React, { useState } from "react";
import Link from 'next/link';
import { PLANS } from "@/components/pricing/plan-data";
import { useRouter } from '@/i18n/routing';
import { useAuth } from '@/components/auth/auth-context';
import { useSubscription } from '@/hooks/use-subscription';
import { StripeCheckoutButton } from '@/components/ui/stripe-checkout-button';
import { getMonthlyPriceId } from '@/lib/stripe-price-ids';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import { StripeService } from '@/services/stripe-service';
import { Loader2, CreditCard, ArrowRight, ShieldCheck, Check, Zap } from 'lucide-react';
import { CodeBlock } from '@/components/docs/code-block';

const planOrder: ('starter' | 'pro' | 'business')[] = ['starter', 'pro', 'business'];

const planMeta: Record<string, { tier: string; desc: string; features: string[] }> = {
  starter: {
    tier: 'starter',
    desc: 'for creators and founders.',
    features: [
      '5 social accounts',
      '100 api calls / day',
      '200 ai credits / month',
      'full mcp tool access',
      'brand dna & voice analysis',
      '1 workspace',
    ],
  },
  pro: {
    tier: 'pro',
    desc: 'for growing teams.',
    features: [
      '20 social accounts',
      'unlimited api calls',
      '800 ai credits / month',
      'unlimited workspaces',
      'team members',
      'content calendar',
      'advanced analytics',
    ],
  },
  business: {
    tier: 'scale',
    desc: 'for agencies and organizations.',
    features: [
      '75 social accounts',
      '3,000 ai credits / month',
      'higher rate limits',
      'team collaboration',
      'priority support',
      'dedicated account manager',
    ],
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

  const isSubscriptionActive = subscription?.subscriptionStatus === 'active';
  const hasPlan = user && subscription && subscription.plan && isSubscriptionActive;

  const handleOpenCustomerPortal = async (planId: string) => {
    if (!user?.uid || !subscription?.stripeCustomerId) {
      toast.error('Unable to open billing portal.');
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
      toast.error('Failed to open billing portal. Please try again.');
      setLoadingPortal(null);
    }
  };

  const getPlanStatus = (planId: 'starter' | 'pro' | 'business') => {
    if (loading) return 'choose';
    if (hasPlan && planId === currentPlan) return 'current';
    if (!hasPlan || !currentPlan) return 'choose';
    if (planId === currentPlan) return 'current';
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
          {'// current plan'}
        </button>
      );
    }

    if ((status === 'upgrade' || status === 'downgrade') && user) {
      const isLoading = loadingPortal === planId;
      return (
        <button
          onClick={() => handleOpenCustomerPortal(planId)}
          disabled={isLoading}
          className={baseClass}
        >
          {isLoading ? (
            <><Loader2 className="w-4 h-4 mr-2 animate-spin inline" />{t('buttons.loading')}</>
          ) : (
            <><CreditCard className="w-4 h-4 mr-2 inline" />{status === 'upgrade' ? t('buttons.upgradeNow') : t('buttons.downgrade')}<ArrowRight className="w-4 h-4 ml-2 inline" /></>
          )}
        </button>
      );
    }

    if (user && status === 'choose') {
      return (
        <StripeCheckoutButton
          priceId={getMonthlyPriceId(planId)}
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
        $ {isPopular ? 'choose pro' : `choose ${planMeta[planId].tier}`}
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
                {'// now with mcp + api access'}
              </span>
            </div>
            <h1 className="font-jetbrains text-4xl sm:text-5xl lg:text-[56px] font-bold text-[#FAFAFA] leading-tight">
              build with antwork.
            </h1>
            <p className="font-jetbrains text-base sm:text-lg text-[#6B7280] max-w-2xl mx-auto leading-relaxed">
              social media infrastructure for ai agents and developers.
              <br className="hidden sm:block" />
              pay for what you use. scale without limits.
            </p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-4 pt-4">
              <Link
                href="/login"
                className="font-jetbrains text-sm font-semibold bg-palette-orange text-[#0A0A0A] px-8 py-3.5 hover:bg-palette-orange/90 transition-colors"
              >
                $ get your api key
              </Link>
              <Link
                href="/docs"
                className="font-jetbrains text-sm text-[#9CA3AF] border border-[#2a2a2a] px-8 py-3.5 hover:text-[#FAFAFA] hover:border-[#3a3a3a] transition-colors"
              >
                {'// read the docs'}
              </Link>
            </div>
          </div>
        </section>

        {/* Metrics Bar */}
        <div className="border-y border-[#1a1a1a] bg-[#0F0F0F] py-8 px-4">
          <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-around gap-8">
            {[
              { value: '14', label: 'mcp tools' },
              { value: '6', label: 'platforms' },
              { value: '99.9%', label: 'uptime sla' },
              { value: '<200ms', label: 'avg response' },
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
            <div className="text-center mb-12 space-y-3">
              <span className="font-jetbrains text-[11px] font-semibold text-palette-orange tracking-wider">{'// pricing'}</span>
              <h2 className="font-jetbrains text-2xl sm:text-3xl font-bold text-[#FAFAFA]">
                simple, usage-based pricing
              </h2>
              <p className="font-jetbrains text-sm text-[#6B7280]">
                start free. upgrade when your agents need more power.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-20">
              {/* Free tier — not in subscription system */}
              <div className="flex flex-col bg-[#0F0F0F] border border-[#1a1a1a]">
                <div className="p-6 sm:p-8 space-y-4">
                  <span className="font-jetbrains text-[13px] font-semibold text-[#6B7280] tracking-wider lowercase">
                    free
                  </span>
                  <div className="flex items-end gap-2">
                    <span className="font-jetbrains text-4xl font-bold text-[#FAFAFA]">$0</span>
                    <span className="font-jetbrains text-sm text-[#4B5563] mb-1">/month</span>
                  </div>
                  <p className="font-jetbrains text-xs text-[#6B7280] leading-relaxed">
                    for builders exploring the api.
                  </p>
                  <button
                    onClick={() => router.push('/login')}
                    className="w-full py-3 font-jetbrains text-[13px] font-medium border border-[#2a2a2a] text-[#9CA3AF] hover:text-[#FAFAFA] hover:border-[#3a3a3a] transition-colors"
                  >
                    $ get started free
                  </button>
                </div>
                <div className="h-px bg-[#1a1a1a]" />
                <div className="p-6 sm:p-8 space-y-3 flex-1">
                  <span className="font-jetbrains text-[10px] font-semibold text-[#4B5563] tracking-wider">
                    includes:
                  </span>
                  <div className="space-y-2.5">
                    {[
                      '2 social accounts',
                      '25 api calls / day',
                      '50 ai credits / month',
                      'full mcp tool access',
                      'brand dna & voice',
                      '1 workspace',
                    ].map((f) => (
                      <div key={f} className="flex items-center gap-2.5">
                        <span className="font-jetbrains text-xs text-palette-orange">›</span>
                        <span className="font-jetbrains text-xs text-[#9CA3AF]">{f}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Paid tiers */}
              {planOrder.map((planId) => {
                const plan = PLANS[planId];
                const meta = planMeta[planId];
                const isPopular = plan.isPopular;

                return (
                  <div
                    key={planId}
                    className={`relative flex flex-col bg-[#0F0F0F] border ${isPopular ? 'border-palette-orange' : 'border-[#1a1a1a]'}`}
                  >
                    {/* Popular badge */}
                    {isPopular && (
                      <div className="absolute -top-4 left-1/2 -translate-x-1/2 bg-palette-orange px-4 py-1">
                        <span className="font-jetbrains text-[10px] font-bold text-[#0A0A0A] tracking-wider uppercase whitespace-nowrap">
                          {'// most popular'}
                        </span>
                      </div>
                    )}

                    {/* Card top */}
                    <div className="p-6 sm:p-8 space-y-4">
                      <span className="font-jetbrains text-[13px] font-semibold text-[#6B7280] tracking-wider lowercase">
                        {meta.tier}
                      </span>
                      <div className="flex items-end gap-2">
                        <span className="font-jetbrains text-4xl font-bold text-[#FAFAFA]">{plan.price}</span>
                        <span className="font-jetbrains text-sm text-[#4B5563] mb-1">/month</span>
                      </div>
                      <p className="font-jetbrains text-xs text-[#6B7280] leading-relaxed">
                        {meta.desc}
                      </p>
                      {renderPlanButton(planId)}
                    </div>

                    {/* Divider */}
                    <div className="h-px bg-[#1a1a1a]" />

                    {/* Features */}
                    <div className="p-6 sm:p-8 space-y-3 flex-1">
                      <span className="font-jetbrains text-[10px] font-semibold text-[#4B5563] tracking-wider">
                        {planId === 'starter' ? 'everything in free, plus:' : planId === 'pro' ? 'everything in starter, plus:' : 'everything in pro, plus:'}
                      </span>
                      <div className="space-y-2.5">
                        {meta.features.map((f) => (
                          <div key={f} className="flex items-center gap-2.5">
                            <span className="font-jetbrains text-xs text-palette-orange">›</span>
                            <span className={`font-jetbrains text-xs ${
                              f.includes('unlimited') || f.includes('higher rate')
                                ? 'text-[#FAFAFA] font-semibold'
                                : 'text-[#9CA3AF]'
                            }`}>
                              {f}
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
            <span className="font-jetbrains text-[11px] font-semibold text-palette-orange tracking-wider">{'// how it works'}</span>
            <h2 className="font-jetbrains text-2xl sm:text-3xl font-bold text-[#FAFAFA]">
              one command. full access.
            </h2>
            <p className="font-jetbrains text-sm text-[#6B7280] max-w-xl mx-auto">
              connect antwork to any mcp client and start managing social media with ai agents.
            </p>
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
            <h2 className="font-jetbrains text-3xl sm:text-4xl font-bold text-[#FAFAFA]">
              ready to build?
            </h2>
            <p className="font-jetbrains text-[15px] text-[#6B7280]">
              get your api key in 30 seconds. no credit card required.
            </p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-4 pt-2">
              <Link
                href="/login"
                className="font-jetbrains text-[15px] font-semibold bg-palette-orange text-[#0A0A0A] px-10 py-4 hover:bg-palette-orange/90 transition-colors"
              >
                $ get started free
              </Link>
              <Link
                href="/contact"
                className="font-jetbrains text-[15px] text-[#9CA3AF] border border-[#2a2a2a] px-10 py-4 hover:text-[#FAFAFA] hover:border-[#3a3a3a] transition-colors"
              >
                {'// talk to sales'}
              </Link>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
