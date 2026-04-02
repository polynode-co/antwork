"use client";

import React, { useState, useEffect, useCallback } from "react";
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
import Image from 'next/image';

const mcpClients = [
  {
    name: 'Claude Code',
    logo: '/mcp-clients/claude-code-logo.svg',
    title: 'terminal',
    command: `claude mcp add antwork \\
  --transport http \\
  https://api.antwork.io/mcp`,
    render: () => (
      <pre className="font-jetbrains text-[13px] leading-relaxed whitespace-pre">
        <span className="text-[#FAFAFA]">$ claude mcp add antwork \</span>{'\n'}
        <span className="text-[#FAFAFA]">{'  '}--transport http \</span>{'\n'}
        <span className="text-[#FAFAFA]">{'  '}https://api.antwork.io/mcp</span>{'\n\n'}
        <span className="text-[#6B7280]">{'  '}[<span className="text-palette-orange">done</span>] connected to antwork mcp server</span>{'\n'}
        <span className="text-[#6B7280]">{'  '}[<span className="text-[#06B6D4]">info</span>] 19 tools available</span>
      </pre>
    ),
  },
  {
    name: 'Claude Desktop',
    logo: '/mcp-clients/claude-logo.svg',
    title: 'claude desktop',
    command: `name: antwork\nServer URL: https://api.antwork.io/mcp`,
    render: () => (
      <pre className="font-jetbrains text-[13px] leading-relaxed whitespace-pre">
        <span className="text-[#6B7280]">{'// '}Settings → Developer → Add MCP Server</span>{'\n\n'}
        <span className="text-[#FAFAFA]">Name{'       '}</span><span className="text-palette-orange">antwork</span>{'\n'}
        <span className="text-[#FAFAFA]">Server URL{'  '}</span><span className="text-palette-orange">https://api.antwork.io/mcp</span>
      </pre>
    ),
  },
  {
    name: 'ChatGPT',
    logo: '/mcp-clients/chatgpt-logo.png',
    invert: true,
    title: 'chatgpt',
    command: `name: antwork\nmcp server url: https://api.antwork.io/mcp`,
    render: () => (
      <pre className="font-jetbrains text-[13px] leading-relaxed whitespace-pre">
        <span className="text-[#6B7280]">{'// '}Settings → Connected MCP Servers → Add</span>{'\n\n'}
        <span className="text-[#FAFAFA]">Name{'            '}</span><span className="text-palette-orange">antwork</span>{'\n'}
        <span className="text-[#FAFAFA]">MCP Server URL{'  '}</span><span className="text-palette-orange">https://api.antwork.io/mcp</span>{'\n'}
        <span className="text-[#FAFAFA]">Authentication{'  '}</span><span className="text-palette-orange">OAuth</span>
      </pre>
    ),
  },
  {
    name: 'Cursor',
    logo: '/cursor-logo.png',
    title: '.cursor/mcp.json',
    command: `{
  "mcpServers": {
    "antwork": {
      "url": "https://api.antwork.io/mcp"
    }
  }
}`,
    render: () => (
      <pre className="font-jetbrains text-[13px] leading-relaxed whitespace-pre">
        <span className="text-[#6B7280]">{'{'}</span>{'\n'}
        <span className="text-[#FAFAFA]">{'  '}&quot;mcpServers&quot;</span><span className="text-[#6B7280]">: {'{'}</span>{'\n'}
        <span className="text-[#FAFAFA]">{'    '}&quot;antwork&quot;</span><span className="text-[#6B7280]">: {'{'}</span>{'\n'}
        <span className="text-[#FAFAFA]">{'      '}&quot;url&quot;</span><span className="text-[#6B7280]">: </span><span className="text-palette-orange">&quot;https://api.antwork.io/mcp&quot;</span>{'\n'}
        <span className="text-[#6B7280]">{'    }'}</span>{'\n'}
        <span className="text-[#6B7280]">{'  }'}</span>{'\n'}
        <span className="text-[#6B7280]">{'}'}</span>
      </pre>
    ),
  },
  {
    name: 'VS Code',
    logo: '/vscode-logo.png',
    title: '.vscode/mcp.json',
    command: `{
  "servers": {
    "antwork": {
      "type": "http",
      "url": "https://api.antwork.io/mcp"
    }
  }
}`,
    render: () => (
      <pre className="font-jetbrains text-[13px] leading-relaxed whitespace-pre">
        <span className="text-[#6B7280]">{'{'}</span>{'\n'}
        <span className="text-[#FAFAFA]">{'  '}&quot;servers&quot;</span><span className="text-[#6B7280]">: {'{'}</span>{'\n'}
        <span className="text-[#FAFAFA]">{'    '}&quot;antwork&quot;</span><span className="text-[#6B7280]">: {'{'}</span>{'\n'}
        <span className="text-[#FAFAFA]">{'      '}&quot;type&quot;</span><span className="text-[#6B7280]">: </span><span className="text-palette-orange">&quot;http&quot;</span><span className="text-[#6B7280]">,</span>{'\n'}
        <span className="text-[#FAFAFA]">{'      '}&quot;url&quot;</span><span className="text-[#6B7280]">: </span><span className="text-palette-orange">&quot;https://api.antwork.io/mcp&quot;</span>{'\n'}
        <span className="text-[#6B7280]">{'    }'}</span>{'\n'}
        <span className="text-[#6B7280]">{'  }'}</span>{'\n'}
        <span className="text-[#6B7280]">{'}'}</span>
      </pre>
    ),
  },
  {
    name: 'Windsurf',
    logo: '/mcp-clients/windsurf-logo.png',
    title: 'windsurf mcp config',
    command: `{
  "mcpServers": {
    "antwork": {
      "serverUrl": "https://api.antwork.io/mcp"
    }
  }
}`,
    render: () => (
      <pre className="font-jetbrains text-[13px] leading-relaxed whitespace-pre">
        <span className="text-[#6B7280]">{'{'}</span>{'\n'}
        <span className="text-[#FAFAFA]">{'  '}&quot;mcpServers&quot;</span><span className="text-[#6B7280]">: {'{'}</span>{'\n'}
        <span className="text-[#FAFAFA]">{'    '}&quot;antwork&quot;</span><span className="text-[#6B7280]">: {'{'}</span>{'\n'}
        <span className="text-[#FAFAFA]">{'      '}&quot;serverUrl&quot;</span><span className="text-[#6B7280]">: </span><span className="text-palette-orange">&quot;https://api.antwork.io/mcp&quot;</span>{'\n'}
        <span className="text-[#6B7280]">{'    }'}</span>{'\n'}
        <span className="text-[#6B7280]">{'  }'}</span>{'\n'}
        <span className="text-[#6B7280]">{'}'}</span>
      </pre>
    ),
  },
  {
    name: 'Gemini CLI',
    logo: '/mcp-clients/gemini-logo.png',
    title: 'terminal',
    command: `gemini mcp add --transport http antwork https://api.antwork.io/mcp`,
    render: () => (
      <pre className="font-jetbrains text-[13px] leading-relaxed whitespace-pre">
        <span className="text-[#FAFAFA]">$ gemini mcp add \</span>{'\n'}
        <span className="text-[#FAFAFA]">{'  '}--transport http \</span>{'\n'}
        <span className="text-[#FAFAFA]">{'  '}antwork https://api.antwork.io/mcp</span>{'\n\n'}
        <span className="text-[#6B7280]">{'  '}[<span className="text-palette-orange">done</span>] server added</span>
      </pre>
    ),
  },
  {
    name: 'JetBrains',
    logo: '/jetbrains-logo.png',
    title: 'jetbrains ide',
    command: `Server URL: https://api.antwork.io/mcp`,
    render: () => (
      <pre className="font-jetbrains text-[13px] leading-relaxed whitespace-pre">
        <span className="text-[#6B7280]">{'// '}Settings → Tools → AI Assistant → MCP Servers</span>{'\n\n'}
        <span className="text-[#FAFAFA]">Name{'       '}</span><span className="text-palette-orange">antwork</span>{'\n'}
        <span className="text-[#FAFAFA]">Type{'       '}</span><span className="text-palette-orange">HTTP</span>{'\n'}
        <span className="text-[#FAFAFA]">Server URL{'  '}</span><span className="text-palette-orange">https://api.antwork.io/mcp</span>
      </pre>
    ),
  },
  {
    name: 'OpenClaw',
    logo: '/openclaw-logo.png',
    title: 'terminal',
    command: `mcporter config add antwork --url https://api.antwork.io/mcp --auth oauth --scope home`,
    render: () => (
      <pre className="font-jetbrains text-[13px] leading-relaxed whitespace-pre">
        <span className="text-[#FAFAFA]">$ mcporter config add antwork \</span>{'\n'}
        <span className="text-[#FAFAFA]">{'  '}--url https://api.antwork.io/mcp \</span>{'\n'}
        <span className="text-[#FAFAFA]">{'  '}--auth oauth --scope home</span>{'\n\n'}
        <span className="text-[#6B7280]">{'  '}[<span className="text-palette-orange">done</span>] server registered</span>
      </pre>
    ),
  },
];

const planOrder: ('free' | 'solo' | 'grow' | 'scale')[] = ['free', 'solo', 'grow', 'scale'];
const paidPlanOrder: ('solo' | 'grow' | 'scale')[] = ['solo', 'grow', 'scale'];

const featureKeys: Record<string, string[]> = {
  solo: ['socialAccounts', 'posts', 'brandDna', 'mcpAccess'],
  grow: ['socialAccounts', 'unlimitedPosts', 'brandDna', 'mcpAccess'],
  scale: ['socialAccounts', 'unlimitedPosts', 'brandDna', 'mcpAccess', 'support'],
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

  const [activeClient, setActiveClient] = useState(0);
  const [isPaused, setIsPaused] = useState(false);

  const nextClient = useCallback(() => {
    setActiveClient((prev) => (prev + 1) % mcpClients.length);
  }, []);

  useEffect(() => {
    if (isPaused) return;
    const interval = setInterval(nextClient, 4000);
    return () => clearInterval(interval);
  }, [isPaused, nextClient]);

  return (
    <div className="bg-[#0A0A0A] min-h-screen">
      <div className="pt-[65px]">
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

            {/* Client selector tabs */}
            <div className="flex items-center justify-center flex-wrap gap-2 sm:gap-3 max-w-2xl mx-auto">
              {mcpClients.map((client, i) => (
                <button
                  key={client.name}
                  onClick={() => { setActiveClient(i); setIsPaused(true); }}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 transition-all duration-300 border ${
                    i === activeClient
                      ? 'border-[#2a2a2a] bg-[#141414]'
                      : 'border-transparent opacity-40 hover:opacity-70'
                  }`}
                >
                  <Image
                    src={client.logo}
                    alt={client.name}
                    width={18}
                    height={18}
                    className={`w-[18px] h-[18px] object-contain ${client.invert ? 'brightness-0 invert' : ''}`}
                  />
                  <span className="font-jetbrains text-[10px] text-[#FAFAFA] hidden sm:inline">{client.name}</span>
                </button>
              ))}
            </div>

            {/* Code block */}
            <div
              className="text-left max-w-2xl mx-auto"
              onMouseEnter={() => setIsPaused(true)}
              onMouseLeave={() => setIsPaused(false)}
            >
              <CodeBlock title={mcpClients[activeClient].title} code={mcpClients[activeClient].command}>
                {mcpClients[activeClient].render()}
              </CodeBlock>
            </div>

            {/* Progress dots */}
            <div className="flex items-center justify-center gap-2">
              {mcpClients.map((_, i) => (
                <button
                  key={i}
                  onClick={() => { setActiveClient(i); setIsPaused(true); }}
                  className={`h-1 transition-all duration-300 ${
                    i === activeClient ? 'w-6 bg-palette-orange' : 'w-2 bg-[#2a2a2a] hover:bg-[#3a3a3a]'
                  }`}
                />
              ))}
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

      </div>
    </div>
  );
}
