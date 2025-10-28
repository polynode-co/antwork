'use client';

import { useState } from 'react';
import { useStripe, useElements, PaymentElement } from '@stripe/react-stripe-js';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { useAuth } from '@/components/auth/auth-context';

interface StripePaymentFormProps {
  selectedPlan: string;
  onSuccess: () => void;
  onCancel: () => void;
}

export function StripePaymentForm({ selectedPlan, onSuccess }: StripePaymentFormProps) {
  const stripe = useStripe();
  const elements = useElements();
  const { user } = useAuth();
  const [isProcessing, setIsProcessing] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!stripe || !elements || !user) {
      return;
    }

    setIsProcessing(true);

    try {
      // Confirm the SetupIntent
      const { error, setupIntent } = await stripe.confirmSetup({
        elements,
        redirect: 'if_required',
        confirmParams: {
          return_url: `${window.location.origin}/onboarding`,
        },
      });

      if (error) {
        console.error('Payment setup error:', error);
        toast.error(error.message || 'Failed to set up payment method');
        setIsProcessing(false);
        return;
      }

      if (setupIntent && setupIntent.status === 'succeeded') {
        // Call backend to confirm payment method and start trial
        const token = await user.getIdToken();
        
        const response = await fetch('/api/stripe/confirm-payment-method', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
          },
          body: JSON.stringify({
            setupIntentId: setupIntent.id,
            plan: selectedPlan,
          }),
        });

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error || 'Failed to confirm payment');
        }

        toast.success('Payment method added successfully!');
        onSuccess();
      }
    } catch (error) {
      console.error('Error processing payment:', error);
      toast.error('Failed to process payment');
      setIsProcessing(false);
    }
  };

  return (
    <form onSubmit={handleSubmit}>
      <div className="mb-6">
        <PaymentElement 
          options={{
            layout: {
              type: 'tabs',
              defaultCollapsed: false,
            }
          }}
        />
      </div>
      
      <Button
        type="submit"
        disabled={!stripe || isProcessing}
        className="w-full bg-palette-blue text-white hover:bg-palette-blue/90 h-12 text-lg font-semibold"
      >
        {isProcessing ? 'Processing...' : 'Start trial'}
      </Button>
      
      <p className="text-center text-sm text-gray-500 mt-4">
        Cancel anytime
      </p>
    </form>
  );
}

