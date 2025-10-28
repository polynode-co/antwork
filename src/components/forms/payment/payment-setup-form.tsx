'use client'

import { useState } from 'react';
import { useStripe, useElements, PaymentElement } from '@stripe/react-stripe-js';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';

interface PaymentSetupFormProps {
  onSuccess: (setupIntentId: string) => void;
}

export default function PaymentSetupForm({ onSuccess }: PaymentSetupFormProps) {
  const stripe = useStripe();
  const elements = useElements();
  const [isProcessing, setIsProcessing] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!stripe || !elements) {
      return;
    }

    setIsProcessing(true);

    try {
      const { error, setupIntent } = await stripe.confirmSetup({
        elements,
        confirmParams: {
          return_url: `${window.location.origin}/payment-setup/success`,
        },
        redirect: 'if_required',
      });

      if (error) {
        toast.error(error.message || 'Failed to add payment method');
        setIsProcessing(false);
      } else if (setupIntent) {
        // Payment method successfully added and setup completed
        console.log('✅ Setup Intent completed:', setupIntent.id, 'Status:', setupIntent.status);
        if (setupIntent.status === 'succeeded') {
          await onSuccess(setupIntent.id);
        } else {
          console.error('Setup Intent not succeeded:', setupIntent.status);
          toast.error(`Payment setup status: ${setupIntent.status}. Please try again.`);
          setIsProcessing(false);
        }
      } else {
        toast.error('Payment setup incomplete. Please try again.');
        setIsProcessing(false);
      }
    } catch (err) {
      console.error('Error confirming setup:', err);
      toast.error('An unexpected error occurred');
      setIsProcessing(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <PaymentElement />
      
      <Button
        type="submit"
        disabled={!stripe || isProcessing}
        className="w-full"
      >
        {isProcessing ? 'Setting up your trial...' : 'Start 7-Day Trial'}
      </Button>

      <p className="text-xs text-gray-500 text-center">
        By continuing, you agree to be charged after your trial ends. 
        You can cancel anytime before the trial period expires.
      </p>
    </form>
  );
}

