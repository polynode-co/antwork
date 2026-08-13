'use client'

import React, { useEffect, useRef } from 'react';
import { reportHandledError } from '@/lib/error-reporting';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/auth/auth-context';
import { toast } from 'sonner';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { useTranslations } from 'next-intl';

export default function BillingPage() {
  const router = useRouter();
  const { user } = useAuth();
  const t = useTranslations('billing');
  const hasRedirected = useRef(false);

  useEffect(() => {
    // Prevent duplicate calls (React Strict Mode runs effects twice in development)
    if (hasRedirected.current) {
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
        
        if (subscription && subscription.subscriptionStatus === 'active') {
          // User has active subscription, redirect to customer portal
          if (subscription.stripeCustomerId) {
            try {
              const { StripeService } = await import('@/services/stripe-service');
              const { url } = await StripeService.createCustomerPortalSession({
                customerId: subscription.stripeCustomerId,
                returnUrl: `${window.location.origin}/home`,
              }, token);

              window.location.href = url;
            } catch (error) {
              // Reported: the user clicked "manage billing" and was bounced to
              // pricing instead. Nothing else records why.
              reportHandledError(error, 'billing.open_customer_portal');
              toast.error(t('failedToOpen'));
              router.push('/pricing');
            }
          } else {
            // No Stripe customer ID, redirect to pricing
            router.push('/pricing');
          }
        } else {
          // No active subscription, redirect to pricing
          router.push('/pricing');
        }
      } catch (error) {
        // Reported: this reads entitlement, and the failure path silently sends
        // a paying customer to the pricing page.
        reportHandledError(error, 'billing.check_subscription');
        // On error, redirect to pricing
        router.push('/pricing');
      }
    };

    checkSubscriptionAndRedirect();
  }, [user, router, t]);

  // Show loading while redirecting
  return <BrandedLoading message={t('redirecting')} />;
}

