'use client';

import { useAuth } from '@/components/auth/auth-context';
import { useRouter } from '@/i18n/routing';
import { useEffect } from 'react';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { useSafePathname } from '@/hooks/use-safe-pathname';
import { useSubscription } from '@/hooks/use-subscription';
import { isExemptFromPaymentGuard } from '@/lib/auth-utils';

interface AuthGuardProps {
  children: React.ReactNode;
}

/**
 * Unified AuthGuard component that handles all authentication and authorization checks
 * Replaces the previous OnboardingGuard and PaymentGuard components
 * 
 * This guard enforces the following access control rules:
 * 1. Public routes (from (public) directory) - accessible to everyone
 * 2. Auth-only routes (/onboarding, /billing, /home) - require authentication only
 * 3. Protected routes (/workspace, /settings, etc.) - require authentication + payment + active subscription
 * 
 * Redirect flow:
 * - Not authenticated → /login
 * - Email not verified → /login
 * - No payment method → /onboarding
 * - Subscription expired → /billing
 */
export function AuthGuard({ children }: AuthGuardProps) {
  const { user, userProfile, loading: authLoading } = useAuth();
  const { subscription, loading: subscriptionLoading, isExpired } = useSubscription();
  const router = useRouter();
  const pathname = useSafePathname();

  // During SSR (server-side), pathname will be null and we should render immediately
  // to allow search engines to crawl public pages. Guards only apply on client-side.
  const isServer = typeof window === 'undefined';

  // Check if current route is exempt from auth guards
  const isExempt = isExemptFromPaymentGuard(pathname);

  // Combined loading state
  const loading = authLoading || subscriptionLoading;

  useEffect(() => {
    // Wait for auth and subscription to load and pathname to be available
    if (authLoading || subscriptionLoading || pathname === null) return;

    // Skip guard logic for exempt routes (public, auth-only, onboarding flow)
    if (isExempt) return;

    // RULE 1: Not authenticated → redirect to login
    if (!user) {
      console.log('🔒 AuthGuard: User not authenticated, redirecting to login');
      router.push('/login');
      return;
    }

    // RULE 2: Email not verified → redirect to login
    // Auth-context sets userProfile to null for unverified users
    if (user && userProfile === null) {
      console.log('🔒 AuthGuard: Email not verified, redirecting to login');
      router.push('/login');
      return;
    }

    // RULE 3: Payment method not collected → redirect to onboarding
    // Onboarding is considered complete once payment is set up
    if (userProfile && !userProfile.paymentMethodCollected) {
      console.log('🔒 AuthGuard: Payment method not collected, redirecting to onboarding');
      router.push('/onboarding');
      return;
    }

    // RULE 4: Subscription expired → redirect to billing
    // Check if subscription is expired (canceled, unpaid, or incomplete_expired)
    if (subscription && isExpired()) {
      console.log('⚠️ AuthGuard: Subscription expired, redirecting to billing');
      router.push('/billing');
      return;
    }
  }, [
    user,
    userProfile,
    subscription,
    authLoading,
    subscriptionLoading,
    isExpired,
    router,
    pathname,
    isExempt,
  ]);

  // During SSR, always render children immediately (guards only work client-side)
  if (isServer) {
    return <>{children}</>;
  }

  // During initial client render (before pathname is available), render children
  // to match SSR output and prevent hydration errors
  if (pathname === null) {
    return <>{children}</>;
  }

  // For exempt routes (public, auth-only, onboarding flow) on client, render immediately
  if (isExempt) {
    return <>{children}</>;
  }

  // Show loading state while checking authentication for protected routes
  if (loading) {
    return <BrandedLoading message="Verifying access..." size="sm" />;
  }

  // If no user, don't render children (will redirect)
  if (!user) {
    return <BrandedLoading message="Redirecting to login..." size="sm" />;
  }

  // If email not verified, don't render children (will redirect)
  if (user && userProfile === null) {
    return <BrandedLoading message="Email verification required..." size="sm" />;
  }

  // If payment method not collected, don't render children (will redirect)
  if (userProfile && !userProfile.paymentMethodCollected) {
    return <BrandedLoading message="Redirecting to onboarding..." size="sm" />;
  }

  // If subscription is expired, don't render children (will redirect)
  if (subscription && isExpired()) {
    return <BrandedLoading message="Subscription expired. Redirecting to billing..." size="sm" />;
  }

  // All checks passed - render protected content
  return <>{children}</>;
}
