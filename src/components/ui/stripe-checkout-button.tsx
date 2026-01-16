'use client';

import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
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
  variant = 'default',
  size = 'default',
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

      // Create checkout session - use Firebase UID or passed customerId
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
        successUrl: `${window.location.origin}/home?success=subscription_upgraded`,
        cancelUrl: `${window.location.origin}/#pricing?canceled=true`,
      });

      // Check if the response indicates a duplicate subscription
      if (response.error && response.existingSubscription) {
        const errorMessage = t('duplicateSubscription', { plan: response.existingSubscription.plan });
        onError?.(errorMessage);
        return;
      }

      // Check if this was an upgrade/downgrade (subscription update) instead of a new checkout
      if (response.success && response.redirectUrl) {
        // Subscription was updated successfully (upgrade/downgrade)
        console.log('Subscription updated:', response.message);
        
        // Redirect to success page
        window.location.href = response.redirectUrl;
        return;
      }

      const { sessionId, url } = response;

      // Redirect to Stripe checkout (for new subscriptions)
      if (url) {
        // Use the checkout URL directly
        window.location.href = url;
        return;
      } else if (sessionId) {
        // Fallback: if we only have sessionId, construct URL manually
        window.location.href = `https://checkout.stripe.com/c/pay/${sessionId}`;
        return;
      } else {
        throw new Error('No checkout session URL or ID received');
      }

      // Note: onSuccess is not called here because we redirect immediately
      // The success will be handled by the success_url parameter
    } catch (error) {
      console.error('Checkout error:', error);
      const errorMessage = error instanceof Error ? error.message : t('checkoutFailed');
      onError?.(errorMessage);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Button
      onClick={handleCheckout}
      disabled={disabled || isLoading}
      className={className}
      variant={variant}
      size={size}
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
    </Button>
  );
} 