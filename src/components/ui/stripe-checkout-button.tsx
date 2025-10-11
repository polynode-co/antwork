'use client';

import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ArrowRight, CreditCard, Loader2 } from 'lucide-react';
import { StripeService } from '@/services/stripe-service';
import { loadStripe } from '@stripe/stripe-js';
import { getConfig } from '@/lib/config';
import { useAuth } from '@/components/auth/auth-context';

interface StripeCheckoutButtonProps {
  priceId: string;
  customerId?: string;
  children: React.ReactNode;
  className?: string;
  variant?: 'default' | 'outline' | 'secondary' | 'ghost' | 'link' | 'destructive';
  size?: 'default' | 'sm' | 'lg' | 'icon';
  disabled?: boolean;
  metadata?: Record<string, string>;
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
  onSuccess,
  onError,
}: StripeCheckoutButtonProps) {
  const [isLoading, setIsLoading] = useState(false);
  const { user } = useAuth();
  const config = getConfig();

  const handleCheckout = async () => {
    if (isLoading || disabled) return;

    if (!user?.uid) {
      onError?.('Please sign in to subscribe');
      return;
    }

    setIsLoading(true);

    try {
      // Initialize Stripe
      const stripe = await loadStripe(config.stripe.publishableKey);
      if (!stripe) {
        throw new Error('Failed to load Stripe');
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
        successUrl: `${window.location.origin}/home?success=true`,
        cancelUrl: `${window.location.origin}/#pricing?canceled=true`,
      });

      // Check if the response indicates a duplicate subscription
      if (response.error && response.existingSubscription) {
        const errorMessage = `You already have an active ${response.existingSubscription.plan} subscription. Please manage your existing subscription instead.`;
        onError?.(errorMessage);
        return;
      }

      const { sessionId } = response;

      // Redirect to Stripe checkout
      const { error } = await stripe.redirectToCheckout({ sessionId });
      
      if (error) {
        throw new Error(error.message);
      }

      onSuccess?.();
    } catch (error) {
      console.error('Checkout error:', error);
      const errorMessage = error instanceof Error ? error.message : 'Checkout failed';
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
          Processing...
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