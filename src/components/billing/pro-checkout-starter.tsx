'use client';

import { Suspense, useEffect, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { useAuth } from '@/components/auth/auth-context';
import { useRouter } from '@/i18n/routing';
import { useSubscription } from '@/hooks/use-subscription';
import { PAID_PLAN_NAMES, isPaidPlan } from '@/lib/billing/entitlements';
import { billingHref, readBillingFocus } from '@/lib/billing/billing-link';
import { startProCheckout } from '@/lib/billing/start-pro-checkout';
import { startPlanTrial } from '@/lib/billing/start-plan-trial';
import { ApiResponseError, reportClientFailure } from '@/lib/client-failure';
import { isNewlyCreatedAuthUser } from '@/lib/auth-metadata';
import { PRICING_START_SIGNED_IN_PARAM, pricingStartStep } from '@/lib/billing/pricing-start';

/**
 * `/pricing?start=<plan>[&interval=month|year][&trial=1][&promo=<code>]`, where the pricing
 * cards, the trial emails and the AI's upgrade links land (`start=pro` is
 * Pro). There is no dialog: signed out, it signs in (or up) first and comes
 * back here; signed in (`pricingStartStep`),
 *   - a sign-up that just came back from that sign-in gets the chosen plan's
 *     trial and goes to onboarding (`/home`), never to checkout;
 *   - with `trial=1` (a "start trial" button) and the account's one trial
 *     still open, it starts that plan's trial, or moves the running trial to
 *     it with the same end date, then opens `/billing` on that card. A trial
 *     already used falls through to the next two, as a purchase;
 *   - with an interval (a card's button) and no paid plan yet, it goes
 *     straight to Stripe Checkout, which is the confirm step;
 *   - otherwise (a payer, whose switch is confirmed inside the card, or a
 *     link that never chose a period), it opens `/billing` on that card.
 * It waits for the account record: right after a sign-up `user` is set
 * seconds before the record exists, and the server refuses an account it
 * cannot read (#3098).
 * Renders nothing.
 */
function Starter() {
  const params = useSearchParams();
  const locale = useLocale();
  const t = useTranslations('plans.upgrade');
  const { user, userProfile, loading } = useAuth();
  const { subscription, loading: subscriptionLoading, refreshSubscription } = useSubscription();
  const start = params.get('start');
  const { plan } = readBillingFocus({ get: (name) => (name === 'plan' ? start : null) });
  const interval = params.get('interval');
  const wantsTrial = params.get('trial') === '1';
  // A promotion code from a personal email, applied in Checkout for them.
  const promo = params.get('promo');
  const router = useRouter();
  // The query last acted on, so a second card click (a new query) acts again.
  const went = useRef<string | null>(null);

  useEffect(() => {
    const query = params.toString();
    if (!plan || loading || went.current === query) return;
    const prefix = locale === 'en' ? '' : `/${locale}`;
    if (!user) {
      went.current = query;
      const back = new URLSearchParams(params);
      back.set(PRICING_START_SIGNED_IN_PARAM, '1');
      window.location.assign(`${prefix}/login?returnUrl=${encodeURIComponent(`${prefix}/pricing?${back.toString()}`)}`);
      return;
    }
    // The account record is still being written (a sign-up seconds ago).
    if (!userProfile) return;
    const newAccount = isNewlyCreatedAuthUser(user.metadata);
    const cameFromSignIn = params.get(PRICING_START_SIGNED_IN_PARAM) === '1';
    // A new account's summary may predate its record; its step needs none.
    if (!(cameFromSignIn && newAccount) && subscriptionLoading && !subscription) return;
    went.current = query;
    // Billing off (`billing-off.ts`): no trial or checkout to start.
    if (subscription?.billingOff) {
      router.replace('/home');
      return;
    }
    const tier = subscription?.plans?.tier;
    const paying = isPaidPlan(tier);
    const step = pricingStartStep({
      cameFromSignIn,
      newAccount,
      wantsTrial,
      canTrial: subscription?.plans?.canTrial === true,
      paying,
      interval,
    });
    const trialOn = (trial: { trialPlan: keyof typeof PAID_PLAN_NAMES; trialEndsAt: string }) =>
      toast.success(
        t('trialOn', {
          plan: PAID_PLAN_NAMES[trial.trialPlan],
          date: new Date(trial.trialEndsAt).toLocaleDateString(locale, { day: 'numeric', month: 'long', timeZone: 'UTC' }),
        })
      );
    if (step === 'new_trial') {
      startPlanTrial(user, plan)
        .then(async (trial) => {
          await refreshSubscription();
          trialOn(trial);
        })
        .catch((error) => {
          // Every sign-up has a Pro trial already, so onboarding still opens.
          reportClientFailure(error, 'billing.signup_plan_trial');
        })
        .finally(() => router.replace('/home' as never));
      return;
    }
    const buy = () => {
      if (paying || (interval !== 'month' && interval !== 'year')) {
        const reason = tier === 'trial' ? 'trial' : 'choose';
        const href = billingHref({ plan, reason });
        router.push((interval ? `${href}&interval=${interval}` : href) as never);
        return;
      }
      startProCheckout(user, plan, interval, '/billing', promo).catch((error) => {
        reportClientFailure(error, 'billing.pro_checkout');
        toast.error(t('failed'));
      });
    };
    if (step !== 'trial') {
      buy();
      return;
    }
    startPlanTrial(user, plan)
      .then(async (trial) => {
        await refreshSubscription();
        trialOn(trial);
        router.push(billingHref({ plan: trial.trialPlan }) as never);
      })
      .catch((error) => {
        // Used up since the page loaded (another tab): buy it instead.
        if (error instanceof ApiResponseError && error.code === 'trial_used') {
          buy();
          return;
        }
        reportClientFailure(error, 'billing.start_trial');
        toast.error(t('trialFailed'));
      });
  }, [plan, interval, wantsTrial, promo, loading, user, userProfile, subscription, subscriptionLoading, refreshSubscription, locale, params, t, router]);

  return null;
}

export function ProCheckoutStarter() {
  return (
    <Suspense fallback={null}>
      <Starter />
    </Suspense>
  );
}
