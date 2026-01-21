import { useEffect, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/auth/auth-context';
import { useSubscription } from '@/hooks/use-subscription';


export function useSubscriptionGuard() {
  const [mounted, setMounted] = useState(false);
  const { user, userProfile } = useAuth();
  const { subscription, isExpired } = useSubscription();
  const router = useRouter();

  useEffect(() => {
    setMounted(true);
  }, []);

  // Fallback navigation function for error recovery
  const safePush = useCallback((path: string) => {
    try {
      router.push(path);
    } catch (error) {
      console.error('Router error, using window.location:', error);
      window.location.href = path;
    }
  }, [router]);

  useEffect(() => {
    if (!mounted) return;
    
    if (!user) {
      safePush('/login');
    } else if (!userProfile?.paymentMethodCollected) {
      // Onboarding is considered complete when paymentMethodCollected is true
      // (This is consistent with OnboardingGuard, PaymentGuard, and login page)
      safePush('/onboarding');
    } else if (subscription && isExpired()) {
      // PRODUCTION MODE: Check subscription status
      // If subscription is expired (canceled, unpaid, or incomplete_expired), redirect to billing
      console.log('⚠️ Subscription is expired, redirecting to billing page');
      safePush('/billing');
    }
  }, [mounted, user, userProfile, subscription, isExpired, safePush]);

  return { user, userProfile };
} 