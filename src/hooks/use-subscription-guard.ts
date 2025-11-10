import { useEffect, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/auth/auth-context';


export function useSubscriptionGuard() {
  const [mounted, setMounted] = useState(false);
  const { user, userProfile } = useAuth();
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
    }
    // DEVELOPMENT MODE: Skip subscription checks
  }, [mounted, user, userProfile, safePush]);

  return { user, userProfile };
} 