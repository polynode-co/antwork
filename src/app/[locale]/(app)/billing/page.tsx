'use client'

import React, { Suspense, useEffect, useRef, useState } from 'react';
import { reportHandledError } from '@/lib/error-reporting';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/auth/auth-context';
import { toast } from 'sonner';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { useTranslations } from 'next-intl';
import { hasBillingToManage, hasPlanPage } from '@/lib/billing/billing-portal-access';
import { PlanBillingPage } from '@/components/billing/plan-billing-page';
import type { PlansSummary } from '@/lib/billing/plans-summary';

/**
 * On the Free / Pro / Business plans this is the plan page
 * (`PlanBillingPage`). For everyone else it is a hop: to the Stripe portal for
 * a payer, or to Connections.
 *
 * Where a signed-in user goes when the Stripe portal is not the answer.
 *
 * This was `/pricing`, and that is a public marketing page whose CTA is
 * "Start with 2 free accounts" pointing at `/login` — which, for someone
 * already signed in, bounces to `/home`. So clicking Billing produced
 * billing -> pricing -> login -> home and no way to see a plan. One prd user
 * ran that loop three times in 90 seconds on 2026-09-14 before giving up.
 *
 * `/home?to=connections` lands on `/workspace/<id>/connections` (a bare
 * `/home` opens the workspace Home since 2026-10-09), which is where the account count and the per-account price strip actually live —
 * under usage billing that page IS the billing surface for anyone inside the
 * free allowance, because there is no subscription to manage yet.
 */
const BILLING_FALLBACK = '/home?to=connections';

export default function BillingPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const t = useTranslations('billing');
  const hasRedirected = useRef(false);
  const [plans, setPlans] = useState<PlansSummary | null>(null);

  useEffect(() => {
    // Prevent duplicate calls (React Strict Mode runs effects twice in development)
    if (hasRedirected.current) {
      return;
    }
    // Firebase restores the session after the first render. Deciding before
    // then read every signed-in visit as signed out: a "sign in" toast and a
    // hop through /login that bounced straight back here.
    if (authLoading) {
      return;
    }

    const checkSubscriptionAndRedirect = async () => {
      if (!user) {
        toast.info(t('signInRequired'));
        router.push('/login?returnUrl=/billing');
        return;
      }

      // Mark as redirected to prevent duplicate calls
      hasRedirected.current = true;

      try {
        // Get subscription data via API (since SubscriptionService uses Admin SDK)
        const token = await user.getIdToken();
        const response = await fetch('/api/user/subscription', {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        
        if (!response.ok) {
          throw new Error('Failed to fetch subscription');
        }
        
        const subscription = await response.json();

        if (hasPlanPage(subscription)) {
          setPlans(subscription.plans as PlansSummary);
          return;
        }
        
        // Same test as the menu item, so the link only shows where it leads to
        // the portal.
        if (hasBillingToManage(subscription)) {
          try {
            const { StripeService } = await import('@/services/stripe-service');
            const { url } = await StripeService.createCustomerPortalSession({
              customerId: subscription.stripeCustomerId,
              returnUrl: `${window.location.origin}/home`,
            }, token);

            window.location.href = url;
          } catch (error) {
            // Reported: the user clicked "manage billing" and the portal did
            // not open. Nothing else records why.
            reportHandledError(error, 'billing.open_customer_portal');
            toast.error(t('failedToOpen'));
            router.push(BILLING_FALLBACK);
          }
        } else {
          router.push(BILLING_FALLBACK);
        }
      } catch (error) {
        // Reported: this reads entitlement, and the failure path silently sends
        // a paying customer somewhere that is not their billing.
        reportHandledError(error, 'billing.check_subscription');
        router.push(BILLING_FALLBACK);
      }
    };

    checkSubscriptionAndRedirect();
  }, [user, authLoading, router, t]);

  if (plans) {
    return (
      <Suspense fallback={<BrandedLoading />}>
        <PlanBillingPage initial={plans} />
      </Suspense>
    );
  }
  // Show loading while redirecting
  return <BrandedLoading message={t('redirecting')} />;
}

