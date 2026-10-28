'use client';

import { Suspense, useEffect, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { useAuth } from '@/components/auth/auth-context';
import { useRouter } from '@/i18n/routing';
import { useSubscription } from '@/hooks/use-subscription';
import { isPaidPlan } from '@/lib/billing/entitlements';
import { billingHref, readBillingFocus } from '@/lib/billing/billing-link';
import { startProCheckout } from '@/lib/billing/start-pro-checkout';
import { reportClientFailure } from '@/lib/client-failure';

/**
 * `/pricing?start=<plan>[&interval=month|year]`, where the pricing cards, the
 * trial emails and the AI's upgrade links land (`start=pro` is Pro). There is
 * no dialog: signed out, it signs in first and comes back here; signed in,
 *   - with an interval (a card's button) and no paid plan yet, it goes
 *     straight to Stripe Checkout, which is the confirm step;
 *   - otherwise (a payer, whose switch is confirmed inside the card, or a
 *     link that never chose a period), it opens `/billing` on that card.
 * Renders nothing.
 */
function Starter() {
  const params = useSearchParams();
  const locale = useLocale();
  const t = useTranslations('plans.upgrade');
  const { user, loading } = useAuth();
  const { subscription, loading: subscriptionLoading } = useSubscription();
  const start = params.get('start');
  const { plan } = readBillingFocus({ get: (name) => (name === 'plan' ? start : null) });
  const interval = params.get('interval');
  const router = useRouter();
  // The query last acted on, so a second card click (a new query) acts again.
  const went = useRef<string | null>(null);

  useEffect(() => {
    const query = params.toString();
    if (!plan || loading || went.current === query) return;
    const prefix = locale === 'en' ? '' : `/${locale}`;
    if (!user) {
      went.current = query;
      const back = `${prefix}/pricing?${params.toString()}`;
      window.location.assign(`${prefix}/login?returnUrl=${encodeURIComponent(back)}`);
      return;
    }
    if (subscriptionLoading && !subscription) return;
    went.current = query;
    const tier = subscription?.plans?.tier;
    const paying = isPaidPlan(tier);
    if (paying || (interval !== 'month' && interval !== 'year')) {
      const reason = tier === 'trial' ? 'trial' : 'choose';
      const href = billingHref({ plan, reason });
      router.push((interval ? `${href}&interval=${interval}` : href) as never);
      return;
    }
    startProCheckout(user, plan, interval, '/billing').catch((error) => {
      reportClientFailure(error, 'billing.pro_checkout');
      toast.error(t('failed'));
    });
  }, [plan, interval, loading, user, subscription, subscriptionLoading, locale, params, t, router]);

  return null;
}

export function ProCheckoutStarter() {
  return (
    <Suspense fallback={null}>
      <Starter />
    </Suspense>
  );
}
