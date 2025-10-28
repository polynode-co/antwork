'use client';

import { useAuth } from './auth-context';
import { useRouter, usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { BrandedLoading } from '@/components/ui/branded-loading';

interface PaymentGuardProps {
  children: React.ReactNode;
}

// Routes that don't require payment method
const exemptRoutes = [
  '/login',
  '/onboarding',
  '/pricing',
  '/privacy',
  '/terms',
  '/data-deletion-status',
];

export function PaymentGuard({ children }: PaymentGuardProps) {
  const { user, userProfile, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    // Wait for auth to load
    if (loading) return;

    // Check if current route is exempt
    const isExempt = exemptRoutes.some(route => pathname?.startsWith(route)) || pathname === '/';
    if (isExempt) return;

    // If no user, redirect to auth
    if (!user) {
      router.push('/login');
      return;
    }

    // If onboarding not completed, redirect to onboarding
    if (!userProfile?.onboardingCompleted) {
      router.push('/onboarding');
      return;
    }

    // If payment method not collected, redirect to onboarding
    // (This shouldn't happen as payment is required to complete onboarding)
    if (!userProfile?.paymentMethodCollected) {
      router.push('/onboarding');
      return;
    }

    // DEVELOPMENT MODE: Skip trial expiration check
    // In production, you would check subscription status here
  }, [user, userProfile, loading, router, pathname]);

  // Show loading state while checking auth
  if (loading) {
    return <BrandedLoading message="Loading..." size="sm" />;
  }

  // Check if current route is exempt
  const isExempt = exemptRoutes.some(route => pathname?.startsWith(route)) || pathname === '/';
  if (isExempt) {
    return <>{children}</>;
  }

  // If no user, don't render children (will redirect)
  if (!user) {
    return <BrandedLoading message="Redirecting to login..." size="sm" />;
  }

  // If onboarding not completed, don't render children (will redirect)
  if (!userProfile?.onboardingCompleted) {
    return <BrandedLoading message="Redirecting to onboarding..." size="sm" />;
  }

  // If payment method not collected, don't render children (will redirect)
  if (!userProfile?.paymentMethodCollected) {
    return <BrandedLoading message="Redirecting to onboarding..." size="sm" />;
  }

  // DEVELOPMENT MODE: Skip trial expiration check
  // In production, you would check subscription status here

  return <>{children}</>;
}

