'use client'

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/auth/auth-context';
import { SubscriptionService } from '@/services/subscription-service';
import { toast } from 'sonner';

export default function BillingPage() {
  const router = useRouter();
  const { user } = useAuth();

  useEffect(() => {
    const checkSubscriptionAndRedirect = async () => {
      if (!user) {
        toast.info("Please sign in to view billing information.");
        router.push('/login?returnUrl=/billing');
        return;
      }

      try {
        const subscription = await SubscriptionService.getUserSubscription(user.uid);
        
        if (subscription && ['active', 'trialing'].includes(subscription.subscriptionStatus)) {
          // User has active subscription, redirect to customer portal
          if (subscription.stripeCustomerId) {
            try {
              const { StripeService } = await import('@/services/stripe-service');
              const { url } = await StripeService.createCustomerPortalSession({
                customerId: subscription.stripeCustomerId,
                returnUrl: `${window.location.origin}/home`,
              });
              
              window.location.href = url;
            } catch (error) {
              console.error('Error opening customer portal:', error);
              toast.error('Failed to open billing portal');
              router.push('/#pricing');
            }
          } else {
            // No Stripe customer ID, redirect to pricing
            router.push('/#pricing');
          }
        } else {
          // No active subscription, redirect to pricing
          router.push('/#pricing');
        }
      } catch (error) {
        console.error('Error checking subscription:', error);
        // On error, redirect to pricing
        router.push('/#pricing');
      }
    };

    checkSubscriptionAndRedirect();
  }, [user, router]);

  // Show loading while redirecting
  return (
    <div className="min-h-screen bg-palette-cream flex items-center justify-center">
      <div className="text-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-palette-gold mx-auto mb-4"></div>
        <p className="text-palette-navy">Redirecting...</p>
      </div>
    </div>
  );
}

