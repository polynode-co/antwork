'use client';

import React, { useState } from 'react';
import { reportHandledError } from '@/lib/error-reporting';
import { cn } from '@/lib/utils';
import { ArrowRight, CreditCard, Loader2 } from 'lucide-react';
import { StripeService } from '@/services/stripe-service';
import { loadStripe } from '@stripe/stripe-js';
import { getConfig } from '@/lib/config';
import { useAuth } from '@/components/auth/auth-context';
import { useTranslations } from 'next-intl';

interface StripeCheckoutButtonProps {
  priceId: string;
  customerId?: string;
  children: React.ReactNode;
  className?: string;
  variant?: 'default' | 'outline' | 'secondary' | 'ghost' | 'link' | 'destructive';
  size?: 'default' | 'sm' | 'lg' | 'icon';
  disabled?: boolean;
  metadata?: Record<string, string>;
  isBusiness?: boolean; // Whether the customer is a business
  onSuccess?: () => void;
  onError?: (error: string) => void;
}

export function StripeCheckoutButton({
  priceId,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  customerId: _customerId,
  children,
  className,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  variant: _variant = 'default',
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  size: _size = 'default',
  disabled = false,
  metadata = {},
  isBusiness = false,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onSuccess: _onSuccess,
  onError,
}: StripeCheckoutButtonProps) {
  const [isLoading, setIsLoading] = useState(false);
  const { user } = useAuth();
  const config = getConfig();
  const t = useTranslations('payment.checkout');

  const handleCheckout = async () => {
    if (isLoading || disabled) return;

    if (!user?.uid) {
      onError?.(t('mustSignIn'));
      return;
    }

    setIsLoading(true);

    try {
      // Initialize Stripe
      const stripe = await loadStripe(config.stripe.publishableKey);
      if (!stripe) {
        throw new Error(t('failedLoadStripe'));
      }

      // Get auth token
      const token = await user.getIdToken();

      // Create checkout session - use Firebase UID for customer identification
      const response = await StripeService.createCheckoutSession({
        priceId,
        customerId: user.uid, // Always use Firebase UID for customer identification
        userEmail: user.email || '',
        userName: user.displayName || '',
        metadata: {
          firebase_uid: user.uid, // Ensure Firebase UID is in metadata
          ...metadata,
        },
        isBusiness: isBusiness, // Pass business status to checkout
        successUrl: `${window.location.origin}/home?success=subscription_created`,
        cancelUrl: `${window.location.origin}/#pricing?canceled=true`,
      }, token);

      // Check if the response indicates a duplicate subscription
      if (response.error && response.existingSubscription) {
        const errorMessage = t('duplicateSubscription', { plan: response.existingSubscription.plan });
        onError?.(errorMessage);
        return;
      }

      // Check if the response indicates redirect to portal
      if (response.error && response.redirectToPortal) {
        onError?.(response.error);
        return;
      }

      // Mark that payment is in progress so the trial banner can poll after return
      localStorage.setItem('antwork_payment_completed', 'true');

      const { sessionId, url } = response;

      // Redirect to Stripe checkout
      if (url) {
        window.location.href = url;
        return;
      } else if (sessionId) {
        window.location.href = `https://checkout.stripe.com/c/pay/${sessionId}`;
        return;
      } else {
        throw new Error('No checkout session URL or ID received');
      }
    } catch (error) {
      // Reported: the last step before a user can pay us.
      reportHandledError(error, 'stripe_checkout_button.start_checkout');
      const errorMessage = error instanceof Error ? error.message : t('checkoutFailed');
      onError?.(errorMessage);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <button
      onClick={handleCheckout}
      disabled={disabled || isLoading}
      className={cn("inline-flex items-center justify-center gap-2 disabled:pointer-events-none disabled:opacity-50", className)}
    >
      {isLoading ? (
        <>
          <Loader2 className="w-4 h-4 mr-2 animate-spin" />
          {t('processing')}
        </>
      ) : (
        <>
          <CreditCard className="w-4 h-4 mr-2" />
          {children}
          <ArrowRight className="w-4 h-4 ml-2" />
        </>
      )}
    </button>
  );
} 