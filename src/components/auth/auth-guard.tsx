'use client';

import { useAuth } from '@/components/auth/auth-context';
import { useRouter } from '@/i18n/routing';
import { useEffect, useMemo, useRef } from 'react';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { useSafePathname } from '@/hooks/use-safe-pathname';
import { useSubscription } from '@/hooks/use-subscription';
import { isExemptFromPaymentGuard } from '@/lib/auth-utils';
import { useTranslations } from 'next-intl';

const DEBUG = process.env.NODE_ENV === 'development';

function debugLog(message: string) {
  if (DEBUG) {
    console.log(message);
  }
}

interface AuthGuardProps {
  children: React.ReactNode;
}

/**
 * Authentication state representing the current user's access status
 */
type AuthState =
  | { status: 'loading' }
  | { status: 'exempt' }
  | { status: 'not_authenticated' }
  | { status: 'email_not_verified' }
  | { status: 'payment_required' }
  | { status: 'subscription_expired' }
  | { status: 'subscription_past_due' }
  | { status: 'subscription_error' }
  | { status: 'authorized' };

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
 * - Subscription past due → /billing (with grace period consideration)
 */
export function AuthGuard({ children }: AuthGuardProps) {
  const { user, userProfile, loading: authLoading } = useAuth();
  const {
    subscription,
    loading: subscriptionLoading,
    error: subscriptionError,
    subscriptionStatus,
  } = useSubscription();
  const router = useRouter();
  const pathname = useSafePathname();
  const isMountedRef = useRef(true);
  const t = useTranslations('common');

  // During SSR (server-side), pathname will be null and we should render immediately
  // to allow search engines to crawl public pages. Guards only apply on-client-side.
  const isServer = typeof window === 'undefined';

  // Check if current route is exempt from auth guards
  const isExempt = isExemptFromPaymentGuard(pathname);

  // Compute the current authentication state
  const authState = useMemo((): AuthState => {
    // During SSR or before pathname is available, render children
    if (isServer || pathname === null) {
      return { status: 'exempt' };
    }

    // Exempt routes bypass all checks
    if (isExempt) {
      return { status: 'exempt' };
    }

    // Still loading auth or subscription data
    if (authLoading || subscriptionLoading) {
      // If subscription is already available (from sessionStorage cache),
      // optimistically render children instead of showing a loading screen.
      // Auth resolves in ~50ms for cached sessions; if it fails, the redirect
      // kicks in on the next render.
      if (subscription && !subscriptionLoading) {
        return { status: 'authorized' };
      }
      return { status: 'loading' };
    }

    // Not authenticated
    if (!user) {
      return { status: 'not_authenticated' };
    }

    // Email not verified (userProfile is null for unverified users)
    if (user && userProfile === null) {
      return { status: 'email_not_verified' };
    }

    // Subscription fetch error - allow graceful degradation
    if (subscriptionError && !subscription) {
      return { status: 'subscription_error' };
    }

    // No subscription = needs to complete onboarding/payment
    // This is the single source of truth - no separate flags needed
    if (!subscription) {
      return { status: 'payment_required' };
    }

    // Check subscription status using memoized values
    if (subscriptionStatus.isExpired) {
      return { status: 'subscription_expired' };
    }
    if (subscriptionStatus.isPastDue) {
      return { status: 'subscription_past_due' };
    }

    return { status: 'authorized' };
  }, [
    isServer,
    pathname,
    isExempt,
    authLoading,
    subscriptionLoading,
    user,
    userProfile,
    subscription,
    subscriptionError,
    subscriptionStatus.isExpired,
    subscriptionStatus.isPastDue,
  ]);

  // Handle redirects based on auth state
  useEffect(() => {
    isMountedRef.current = true;

    // Only redirect for specific states
    const redirectMap: Partial<Record<AuthState['status'], string>> = {
      not_authenticated: '/login',
      email_not_verified: '/login',
      payment_required: '/onboarding',
      subscription_expired: '/billing',
      subscription_past_due: '/billing',
    };

    const redirectPath = redirectMap[authState.status];

    if (redirectPath && isMountedRef.current) {
      debugLog(`🔒 AuthGuard: ${authState.status}, redirecting to ${redirectPath}`);
      router.push(redirectPath);
    }

    return () => {
      isMountedRef.current = false;
    };
  }, [authState.status, router]);

  // Render based on auth state
  const renderContent = useMemo(() => {
    switch (authState.status) {
      case 'loading':
        return <BrandedLoading message={t('verifyingAccess')} size="sm" />;

      case 'exempt':
      case 'authorized':
        return <>{children}</>;

      case 'not_authenticated':
        return <BrandedLoading message={t('redirectingToLogin')} size="sm" />;

      case 'email_not_verified':
        return <BrandedLoading message={t('emailVerificationRequired')} size="sm" />;

      case 'payment_required':
        return <BrandedLoading message={t('redirectingToOnboarding')} size="sm" />;

      case 'subscription_expired':
        return <BrandedLoading message={t('subscriptionExpired')} size="sm" />;

      case 'subscription_past_due':
        return <BrandedLoading message={t('paymentIssueDetected')} size="sm" />;

      case 'subscription_error':
        // Graceful degradation: allow access but log the error
        debugLog('⚠️ AuthGuard: Subscription fetch failed, allowing access');
        return <>{children}</>;

      default:
        return <>{children}</>;
    }
  }, [authState.status, children, t]);

  return renderContent;
}
