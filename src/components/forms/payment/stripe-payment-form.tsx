'use client';

import { useState, useEffect } from 'react';
import { useStripe, useElements, PaymentElement } from '@stripe/react-stripe-js';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { useAuth } from '@/components/auth/auth-context';
import { useTranslations } from 'next-intl';

interface StripePaymentFormProps {
  selectedPlan: string;
  onSuccess: () => void;
  onCancel: () => void;
}

export function StripePaymentForm({ selectedPlan, onSuccess }: StripePaymentFormProps) {
  const stripe = useStripe();
  const elements = useElements();
  const { user } = useAuth();
  const t = useTranslations('payment');
  const [isProcessing, setIsProcessing] = useState(false);
  const [paymentElementError, setPaymentElementError] = useState<string | null>(null);

  // Debug logging
  useEffect(() => {
    console.log('[StripePaymentForm] Component mounted:', {
      hasStripe: !!stripe,
      hasElements: !!elements,
      hasUser: !!user,
      selectedPlan,
    });
    
    if (!stripe) {
      console.warn('[StripePaymentForm] Stripe instance not available');
      setPaymentElementError('Stripe is not loaded. Please refresh the page.');
    }
    if (!elements) {
      console.warn('[StripePaymentForm] Elements instance not available');
      setPaymentElementError('Payment form is not ready. Please wait...');
    }
  }, [stripe, elements, user, selectedPlan]);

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
        toast.error(error.message || t('errors.failedSetup'));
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

        // Trigger Vertex AI Search datastore creation in background (only if website was provided)
        if (data.workspaceId) {
          // Check if brand_dna has a website before triggering setup
          fetch(`/api/workspace/${data.workspaceId}/brand-dna`, {
            headers: {
              'Authorization': `Bearer ${token}`,
            },
          }).then(async (brandDnaResponse) => {
            if (brandDnaResponse.ok) {
              const brandDnaData = await brandDnaResponse.json();
              const hasWebsite = brandDnaData?.brandIdentity?.website;
              
              if (hasWebsite) {
                console.log('[Payment] Website provided, triggering Vertex AI Search setup for workspace:', data.workspaceId);
                fetch(`/api/workspace/${data.workspaceId}/search/setup-from-onboarding`, {
                  method: 'POST',
                  headers: {
                    'Authorization': `Bearer ${token}`,
                    'Content-Type': 'application/json',
                  },
                }).then(async (setupResponse) => {
                  if (setupResponse.ok) {
                    console.log('[Payment] ✅ Vertex AI Search setup initiated successfully');
                  } else {
                    const error = await setupResponse.json().catch(() => ({}));
                    console.warn('[Payment] ⚠️ Vertex AI Search setup failed:', error);
                  }
                }).catch((error) => {
                  console.warn('[Payment] ⚠️ Error triggering Vertex AI Search setup:', error);
                });
              } else {
                console.log('[Payment] No website provided, skipping Vertex AI Search setup');
              }
            }
          }).catch((error) => {
            console.warn('[Payment] Error checking brand DNA for website:', error);
          });
        }

        toast.success(t('success.paymentMethodAdded'));
        onSuccess();
      }
    } catch (error) {
      console.error('Error processing payment:', error);
        toast.error(t('errors.failedProcess'));
      setIsProcessing(false);
    }
  };

  if (!stripe || !elements) {
    return (
      <div className="space-y-4">
        <div className="p-4 bg-yellow-50 border border-yellow-200 rounded-lg">
          <p className="text-sm text-yellow-800">
            {paymentElementError || t('form.loading')}
          </p>
        </div>
        {!stripe && (
          <p className="text-xs text-gray-500">
            {t('form.stripeNotLoadedError')}
          </p>
        )}
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <div>
        <PaymentElement 
          options={{
            layout: {
              type: 'tabs',
              defaultCollapsed: false,
            },
            wallets: {
              applePay: 'never',
              googlePay: 'never',
            },
            // Disable Link autofill
            defaultValues: {
              billingDetails: {
                email: user?.email || '',
              },
            },
          }}
          onReady={() => {
            console.log('[StripePaymentForm] PaymentElement is ready');
            setPaymentElementError(null);
          }}
        />
      </div>

      <div className="flex items-center gap-2 pt-2">
        <div className="flex items-center gap-2 px-3 py-2 bg-gray-800 rounded-md">
          <span className="text-white text-xs font-medium">Powered by</span>
          <svg className="h-4" viewBox="0 0 60 25" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M59.64 14.28h-8.06c.19 1.93 1.6 2.55 3.2 2.55 1.64 0 2.96-.37 4.05-.95v3.32a8.33 8.33 0 01-4.56 1.1c-4.01 0-6.83-2.5-6.83-7.48 0-4.19 2.39-7.52 6.3-7.52 3.92 0 5.96 3.28 5.96 7.5 0 .4-.04 1.26-.06 1.48zm-5.92-5.62c-1.03 0-2.17.73-2.17 2.58h4.25c0-1.85-1.07-2.58-2.08-2.58zM40.95 20.3c-1.44 0-2.32-.6-2.9-1.04l-.02 4.63-4.12.87V5.57h3.76l.08 1.02a4.7 4.7 0 013.23-1.29c2.9 0 5.62 2.6 5.62 7.4 0 5.23-2.7 7.6-5.65 7.6zM40 8.95c-.95 0-1.54.34-1.97.81l.02 6.12c.4.44.98.78 1.95.78 1.52 0 2.54-1.65 2.54-3.87 0-2.15-1.04-3.84-2.54-3.84zM28.24 5.57h4.13v14.44h-4.13V5.57zm0-4.7L32.37 0v3.36l-4.13.88V.88zm-4.32 9.35v9.79H19.8V5.57h3.7l.12 1.22c1-1.77 3.07-1.41 3.62-1.22v3.79c-.52-.17-2.29-.43-3.32.86zm-8.55 4.72c0 2.43 2.6 1.68 3.12 1.46v3.36c-.55.3-1.54.54-2.89.54a4.15 4.15 0 01-4.27-4.24l.01-13.17 4.02-.86v3.54h3.14V9.1h-3.13v5.85zm-4.91.7c0 2.97-2.31 4.66-5.73 4.66a11.2 11.2 0 01-4.46-.93v-3.93c1.38.75 3.1 1.31 4.46 1.31.92 0 1.53-.24 1.53-1C6.26 13.77 0 14.51 0 9.95 0 7.04 2.28 5.3 5.62 5.3c1.36 0 2.72.2 4.09.75v3.88a9.23 9.23 0 00-4.1-1.06c-.86 0-1.44.25-1.44.93 0 1.85 6.29.97 6.29 5.88z" fill="white"/>
          </svg>
        </div>
      </div>
      
      <Button
        type="submit"
        disabled={!stripe || isProcessing}
        className="w-full bg-green-500 text-white hover:bg-green-600 h-12 text-base font-semibold rounded-lg disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {isProcessing ? t('form.processing') : t('form.startTrial')}
      </Button>
    </form>
  );
}

