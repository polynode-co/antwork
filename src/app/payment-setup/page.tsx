'use client'

import { useAuth } from '@/components/auth/auth-context';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { loadStripe } from '@stripe/stripe-js';
import { Elements } from '@stripe/react-stripe-js';
import PaymentSetupForm from '@/components/forms/payment/payment-setup-form';

// Load Stripe outside of component render to avoid recreating the object
const stripePromise = loadStripe(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY!);

export default function PaymentSetupPage() {
  const { user, userProfile, refreshUserProfile } = useAuth();
  const router = useRouter();
  const [clientSecret, setClientSecret] = useState<string>('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) {
      // Redirect unauthenticated users to auth
      router.push('/login');
      return;
    }

    // If payment method already collected, redirect to home
    if (userProfile?.paymentMethodCollected) {
      router.push('/home');
      return;
    }

    // If onboarding not completed, redirect to onboarding
    if (!userProfile?.onboardingCompleted) {
      router.push('/onboarding');
      return;
    }

    // Create setup intent
    const createSetupIntent = async () => {
      try {
        const idToken = await user.getIdToken();
        const response = await fetch('/api/stripe/setup-intent', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${idToken}`,
          },
        });

        if (!response.ok) {
          const error = await response.json();
          throw new Error(error.error || 'Failed to create setup intent');
        }

        const data = await response.json();
        setClientSecret(data.clientSecret);
      } catch (error) {
        console.error('Error creating setup intent:', error);
        toast.error('Failed to initialize payment setup. Please try again.');
      } finally {
        setLoading(false);
      }
    };

    createSetupIntent();
  }, [user, userProfile, router]);

  const handlePaymentSuccess = async (setupIntentId: string) => {
    try {
      if (!user) return;

      console.log('🔍 Confirming payment with SetupIntent:', setupIntentId);

      const idToken = await user.getIdToken();
      const response = await fetch('/api/stripe/confirm-payment-method', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${idToken}`,
        },
        body: JSON.stringify({ setupIntentId }),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to confirm payment method');
      }

      await response.json();
      
      // Refresh user profile to get updated payment status
      await refreshUserProfile();
      
      toast.success('Payment method added! Your 7-day trial has started.');
      
      // Redirect to home
      router.push('/home');
    } catch (error) {
      console.error('Error confirming payment method:', error);
      toast.error('Failed to confirm payment method. Please try again.');
    }
  };

  if (!user || loading) {
    return <BrandedLoading message="Setting up payment..." size="sm" />;
  }

  if (userProfile?.paymentMethodCollected) {
    return <BrandedLoading message="Redirecting..." size="sm" />;
  }

  if (!userProfile?.onboardingCompleted) {
    return <BrandedLoading message="Redirecting..." size="sm" />;
  }

  if (!clientSecret) {
    return <BrandedLoading message="Loading payment form..." size="sm" />;
  }

  const appearance = {
    theme: 'stripe' as const,
    variables: {
      colorPrimary: '#2E3A4D',
      colorBackground: '#ffffff',
      colorText: '#2E3A4D',
      colorDanger: '#df1b41',
      fontFamily: 'system-ui, sans-serif',
      spacingUnit: '4px',
      borderRadius: '8px',
    },
  };

  const options = {
    clientSecret,
    appearance,
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-palette-cream">
      <div className="w-full max-w-md bg-white rounded-lg shadow-lg border border-gray-200 p-8">
        <div className="mb-6 text-center">
          <h1 className="text-2xl font-bold text-gray-900 mb-2">
            Start Your 7-Day Trial
          </h1>
          <p className="text-gray-600 text-sm">
            Add your payment details to begin. You won&apos;t be charged during the trial period.
          </p>
        </div>

        {clientSecret && (
          <Elements options={options} stripe={stripePromise}>
            <PaymentSetupForm onSuccess={handlePaymentSuccess} />
          </Elements>
        )}

        <div className="mt-6 text-center text-xs text-gray-500">
          <p>🔒 Your payment information is secure and encrypted.</p>
          <p className="mt-1">Cancel anytime during your trial period.</p>
        </div>
      </div>
    </div>
  );
}

