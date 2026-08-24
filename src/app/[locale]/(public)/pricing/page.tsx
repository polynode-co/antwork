"use client";

import React, { useState } from "react";
import { reportHandledError } from '@/lib/error-reporting';
import { PLANS } from "@/components/pricing/plan-data";
import { PLAN_LIMITS } from '@/lib/plan-limits';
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

/**
 * The three limits, in the order they appear in both cards.
 *
 * `limitKey` points at `PLAN_LIMITS` rather than at a translated sentence, so
 * the numbers on this page are the same constants the server enforces in
 * `quota-helpers.ts`. The old page hardcoded "2 social accounts" as a
 * translated string in two locales, which could drift from enforcement
 * silently and in only one language.
 */
const METER_ROWS = [
  { id: 'socialAccounts', limitKey: 'socialAccounts' },
  { id: 'posts', limitKey: 'postsPerCycle' },
  { id: 'workspaces', limitKey: 'workspaces' },
] as const;

const EVERY_PLAN_ITEMS = ['platforms', 'voice', 'tools'] as const;

/**
 * How far the free bar fills its track.
 *
 * Deliberately the SAME fraction for all three rows. Filling them
 * proportionally to 2 / 20 / 1 would imply a shared scale that does not exist
 * and invites "2 out of what?". The point being made is that every free limit
 * stops early at a wall, not that the three limits differ in size.
 */
const FREE_FILL = '22%';

/** A limit that has a ceiling: filled bar, hard tick where it stops. */
function FreeMeter({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-sans text-[13.5px] text-[#1A1A1A]">{label}</span>
        <span className="font-mono text-[13.5px] text-[#1A1A1A]">{value}</span>
      </div>
      <div className="relative h-[6px] w-full bg-[#E5E2DC]">
        <div className="absolute inset-y-0 left-0 bg-[#1A1A1A]" style={{ width: FREE_FILL }} />
        {/* The wall. Sits at the end of the fill, full-height so it reads as a
            stop rather than as more bar. */}
        <div className="absolute -inset-y-[3px] w-[1.5px] bg-[#1A1A1A]" style={{ left: FREE_FILL }} />
      </div>
    </div>
  );
}

/**
 * The same limit without its ceiling: the free portion greyed back, the accent
 * running past the old tick to an infinity glyph.
 *
 * The grey segment is the same `FREE_FILL` width as `FreeMeter`, so the two
 * cards line up horizontally and the eye reads one bar continuing rather than
 * two unrelated charts.
 */
function ProMeter({ label, freeValue, unlimitedLabel, stopsAtLabel }: {
  label: string;
  freeValue: number;
  unlimitedLabel: string;
  stopsAtLabel: string;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-sans text-[13.5px] text-[#1A1A1A]">{label}</span>
        <span className="font-mono text-[13.5px] text-[#FF6D1F]">{unlimitedLabel}</span>
      </div>
      <div className="relative flex h-[6px] w-full items-stretch">
        <div className="shrink-0 bg-[#D8D3C9]" style={{ width: FREE_FILL }} />
        <div className="flex-1 bg-[#FF6D1F]" />
        <span
          aria-hidden
          className="absolute -right-4 top-1/2 -translate-y-1/2 font-mono text-[13px] leading-none text-[#1A1A1A]"
        >
          &infin;
        </span>
      </div>
      <span className="font-mono text-[11px] text-[#8C857D]">{stopsAtLabel}</span>
      <span className="sr-only">{`${label}: ${unlimitedLabel}. ${stopsAtLabel}. (${freeValue})`}</span>
    </div>
  );
}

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
          {tNew('cta.pro')}
        </StripeCheckoutButton>
      );
    }

    return (
      <button onClick={() => router.push('/login')} className={baseClass}>
        {tNew('cta.pro')}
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
                {/* Second line steps back to muted so the sentence reads as a
                    correction — "not for seats" is the argument, not a shout. */}
                <span className={i > 0 ? 'text-[#8C857D]' : undefined}>{line}</span>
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
        </section>

        {/* Plans */}
        <section className="px-6 md:px-12 lg:px-[72px] pb-24 md:pb-28 border-t border-[#E5E2DC]">
          <div className="max-w-[1280px] mx-auto pt-16 md:pt-20 flex flex-col items-center gap-12">
            {/* Billing cycle toggle */}
            <div className="flex flex-wrap items-center justify-center gap-3">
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
                  className={`font-sans text-[13px] px-5 py-2 transition-colors ${
                    billingCycle === 'yearly'
                      ? 'bg-[#1A1A1A] text-[#FDFCF9] font-semibold'
                      : 'text-[#777777] hover:text-[#1A1A1A]'
                  }`}
                >
                  {t('billing.yearly')}
                </button>
              </div>
              <span className={raisedCardClass('flex items-center gap-2 px-3 py-1.5')}>
                <span className="w-1.5 h-1.5 rounded-full bg-[#FF6D1F]" />
                <span className="font-mono text-[10px] font-bold tracking-[0.18em] text-[#1A1A1A]">
                  {t('billing.save20')}
                </span>
              </span>
            </div>

            {/*
              Asymmetric on purpose. Two equal columns read as a comparison, and
              the only thing to compare here is "has a ceiling" against "does
              not" — the feature lists are identical. The narrow card states the
              ceiling; the wide one removes it.
            */}
            <div className="grid grid-cols-1 md:grid-cols-[minmax(0,4fr)_minmax(0,7fr)] gap-6 w-full max-w-[1180px] items-stretch">
              {/* Free */}
              <div className={raisedCardClass('flex flex-col gap-6 p-7 md:p-8')}>
                <div className="flex flex-col gap-4">
                  <span className="font-mono text-[10px] font-bold tracking-[0.22em] uppercase text-[#777777]">
                    {t('freeTier.name')}
                  </span>
                  <div className="flex flex-col gap-1">
                    <h2 className="font-semibold text-[26px] leading-none tracking-[-0.02em] text-[#1A1A1A] capitalize">
                      {t('freeTier.name')}
                    </h2>
                    <p className="font-sans text-[14px] text-[#555555] leading-[1.6] first-letter:uppercase">
                      {t('freeTier.desc')}
                    </p>
                  </div>
                  <div className="flex items-end gap-1.5 pt-1">
                    <span className="font-mono text-[52px] font-semibold leading-none tracking-[-0.04em] text-[#1A1A1A]">
                      {t('freeTier.price')}
                    </span>
                    <span className="font-mono text-[13px] text-[#777777] mb-1.5">
                      {t('cardLabels.perMonth')}
                    </span>
                  </div>
                </div>

                <div className="h-px bg-[#E5E2DC]" />

                <div className="flex flex-col gap-4">
                  <span className="font-mono text-[10px] font-bold tracking-[0.18em] text-[#777777]">
                    {tNew('meters.freeLabel')}
                  </span>
                  <div className="flex flex-col gap-4">
                    {METER_ROWS.map((row) => (
                      <FreeMeter
                        key={row.id}
                        label={tNew(`meters.rows.${row.id}`)}
                        value={PLAN_LIMITS.free[row.limitKey] ?? 0}
                      />
                    ))}
                  </div>
                </div>

                <div className="mt-auto pt-2">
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
                      {tNew('cta.free')}
                    </button>
                  )}
                </div>
              </div>

              {/* Pro */}
              {paidPlanOrder.map((planId) => {
                const plan = PLANS[planId];

                return (
                  <div
                    key={planId}
                    className={raisedCardClass('relative flex flex-col gap-6 p-7 md:p-8 !bg-[#FFF1E8]')}
                  >
                    <span className="absolute top-7 right-7 md:top-8 md:right-8 bg-[#FF6D1F] text-white font-mono text-[10px] font-bold tracking-[0.18em] px-3 py-1.5 border-[1.5px] border-[#1A1A1A]">
                      {tNew('meters.ceilingRemoved')}
                    </span>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 lg:gap-10 flex-1">
                      {/* Left: identity, price, what everyone gets, CTA */}
                      <div className="flex flex-col gap-4">
                        <span className="font-mono text-[10px] font-bold tracking-[0.22em] uppercase text-[#FF6D1F]">
                          {t(`tierLabels.${planId}`)}
                        </span>
                        <div className="flex flex-col gap-1">
                          <h2 className="font-semibold text-[26px] leading-none tracking-[-0.02em] text-[#1A1A1A] capitalize">
                            {t(`tierLabels.${planId}`)}
                          </h2>
                          <p className="font-sans text-[14px] text-[#555555] leading-[1.6] first-letter:uppercase">
                            {t(`planDescriptions.${planId}`)}
                          </p>
                        </div>
                        <div className="flex items-end gap-1.5 pt-1">
                          <span className="font-mono text-[52px] font-semibold leading-none tracking-[-0.04em] text-[#1A1A1A]">
                            ${billingCycle === 'yearly' ? Math.floor(plan.yearlyPrice / 12) : plan.monthlyPrice}
                          </span>
                          <span className="font-mono text-[13px] text-[#777777] mb-1.5">
                            {t('cardLabels.perMonth')}
                          </span>
                        </div>
                        {billingCycle === 'yearly' && (
                          <p className="font-mono text-[12px] text-[#8C857D]">
                            ${Math.floor(plan.yearlyPrice)}{t('billing.billedYearly')}
                          </p>
                        )}

                        {/*
                          Quiet footnote to the price, not a second feature grid.
                          It says EVERY PLAN rather than "also in Pro" because
                          all three are true on Free too — the tiers differ only
                          in ceiling, and claiming otherwise here would be a
                          feature-gate that does not exist in `plan-limits.ts`.
                        */}
                        <div className="flex flex-col gap-2.5 pt-2">
                          <span className="font-mono text-[10px] font-bold tracking-[0.18em] text-[#777777]">
                            {tNew('everyPlan.label')}
                          </span>
                          {EVERY_PLAN_ITEMS.map((item) => (
                            <span key={item} className="flex items-start gap-2">
                              <Check className="w-[13px] h-[13px] text-[#FF6D1F] shrink-0 mt-[3px]" strokeWidth={2.5} />
                              <span className="font-sans text-[13px] text-[#1A1A1A]">
                                {tNew(`everyPlan.items.${item}`)}
                              </span>
                            </span>
                          ))}
                        </div>

                        <div className="mt-auto pt-4">
                          {renderPlanButton(planId)}
                        </div>
                      </div>

                      {/* Right: the same three limits, ceiling removed */}
                      <div className="flex flex-col gap-4 lg:pt-9">
                        <span className="font-mono text-[10px] font-bold tracking-[0.18em] text-[#777777]">
                          {tNew('meters.proLabel')}
                        </span>
                        <div className="flex flex-col gap-5 pr-5">
                          {METER_ROWS.map((row) => (
                            <ProMeter
                              key={row.id}
                              label={tNew(`meters.rows.${row.id}`)}
                              freeValue={PLAN_LIMITS.free[row.limitKey] ?? 0}
                              unlimitedLabel={tNew('meters.unlimited')}
                              stopsAtLabel={tNew('meters.freeStopsAt', {
                                limit: PLAN_LIMITS.free[row.limitKey] ?? 0,
                              })}
                            />
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#FF6D1F]" />
              <span className="font-sans text-[13px] font-medium text-[#777777]">
                {tNew('trust')}
              </span>
            </div>
          </div>
        </section>

        {/* FAQ — the site-wide <details> accordion, same device as the feature
            and solution pages. */}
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
