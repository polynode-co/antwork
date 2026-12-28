'use client';

import { useAuth } from '@/components/auth/auth-context';
import { useRouter } from '@/i18n/routing';
import { useEffect, useMemo, useRef } from 'react';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { Button } from '@/components/ui/button';
import { useSafePathname } from '@/hooks/use-safe-pathname';
import { useSubscription } from '@/hooks/use-subscription';
import { isExemptFromPaymentGuard, stripLocalePrefix } from '@/lib/auth-utils';
import { FIRST_ACCOUNT_PATH } from '@/lib/connections/first-account-setup';
import { resolveRedirect, withReturnUrl } from '@/lib/auth-redirect';
import { requiresEmailVerification } from '@/lib/email-verification';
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
  | { status: 'not_authenticated' }
  | { status: 'email_not_verified' }
  | { status: 'payment_required' }
  | { status: 'subscription_expired' }
  | { status: 'subscription_past_due' }
  | { status: 'subscription_error' }
  | { status: 'profile_unavailable' }
  | { status: 'authorized' };

/**
 * AuthGuard — only wraps the (app) route group via its layout.
 * Public routes are never wrapped, so no allowlist is needed.
 *
 * Access control:
 * 1. Auth-only routes (/onboarding, /billing, /home) — require auth + email verification
 * 2. Protected routes (/workspace, /settings, etc.) — require auth + email + active subscription
 *
 * Redirect flow:
 * - Not authenticated → /login
 * - Email not verified → /login
 * - No subscription → /onboarding
 * - Subscription expired → /billing
 * - Subscription past due → /billing
 */
export function AuthGuard({ children }: AuthGuardProps) {
  const {
    user,
    userProfile,
    loading: authLoading,
    profileUnavailable,
    retryProfileLoad,
  } = useAuth();
  const {
    subscription,
    loading: subscriptionLoading,
    error: subscriptionError,
    subscriptionStatus,
  } = useSubscription();
  const router = useRouter();
  const pathname = useSafePathname();
  /**
   * The redirect this guard has already issued, so it cannot issue it twice.
   *
   * The effect below lists `router` as a dependency, and next-intl rebuilds its
   * router object whenever the pathname changes
   * (`useMemo(..., [curLocale, nextPathname, router])`). So the push *changed
   * the dependency that triggered it*: navigation started, pathname changed,
   * new router identity, effect re-ran, and `authState.status` was still
   * `not_authenticated` because the guard stays mounted through the
   * transition — so it pushed again. One visit to a protected route sent three
   * consecutive requests to /login, and the nested updates eventually tripped
   * React's "Maximum update depth exceeded", which surfaced in whatever the
   * destination page happened to be rendering (the public route boundary,
   * blaming `<LandingHeader>`).
   *
   * Cleared when the status stops asking for a redirect, so a later genuine
   * one — session expiring mid-session, say — still fires.
   */
  const redirectedToRef = useRef<string | null>(null);
  const t = useTranslations('common');

  // During SSR, render children immediately (allows crawling; guards apply client-side)
  const isServer = typeof window === 'undefined';

  // Auth-only routes require auth + email verification but skip payment checks
  const isPaymentExempt = isExemptFromPaymentGuard(pathname);

  // This page draws itself while the check runs, inert, instead of the loader
  // below (#358). Every other answer (sign in, verify, pay) is as elsewhere.
  const paintsWhileChecking = stripLocalePrefix(pathname) === FIRST_ACCOUNT_PATH;

  // Compute the current authentication state
  const authState = useMemo((): AuthState => {
    // During SSR or before pathname is available, render children
    if (isServer || pathname === null) {
      return { status: 'authorized' };
    }

    // Check auth loading first
    if (authLoading) {
      // Optimistic rendering: if subscription data is cached, allow through
      if (subscription && !subscriptionLoading) {
        return { status: 'authorized' };
      }
      return { status: 'loading' };
    }

    // Not authenticated
    if (!user) {
      return { status: 'not_authenticated' };
    }

    // Signed in, but Firestore could not be reached to read the profile. Ask
    // for a retry; never treat it as signed out.
    if (profileUnavailable) {
      return { status: 'profile_unavailable' };
    }

    // Email not verified — skip for OAuth providers (Google, GitHub) since
    // they authenticate through a trusted third party. Same predicate as the
    // login page, which signs such a user out instead of sending them back.
    if (requiresEmailVerification(user)) {
      return { status: 'email_not_verified' };
    }

    // Auth-only routes (onboarding, billing, home) only need auth + email verification
    if (isPaymentExempt) {
      return { status: 'authorized' };
    }

    // Protected routes also need subscription - check subscription loading
    if (subscriptionLoading) {
      if (subscription) {
        return { status: 'authorized' };
      }
      return { status: 'loading' };
    }

    // Profile not loaded yet — keep loading (profile creation is async)
    if (userProfile === null) {
      return { status: 'loading' };
    }

    // Subscription fetch error - allow graceful degradation
    if (subscriptionError && !subscription) {
      return { status: 'subscription_error' };
    }

    // No subscription = needs to complete onboarding/payment
    if (!subscription) {
      return { status: 'payment_required' };
    }

    // Check subscription status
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
    isPaymentExempt,
    authLoading,
    subscriptionLoading,
    user,
    userProfile,
    profileUnavailable,
    subscription,
    subscriptionError,
    subscriptionStatus.isExpired,
    subscriptionStatus.isPastDue,
  ]);

  // Handle redirects based on auth state. Fires once per decision — see
  // `redirectedToRef` for why re-running is not harmless here.
  useEffect(() => {
    const { redirectTo, remember } = resolveRedirect(
      authState.status,
      redirectedToRef.current
    );
    redirectedToRef.current = remember;

    if (!redirectTo) return;

    // /login gets the page the visitor asked for, so signing in lands there
    // rather than on the default page (see `withReturnUrl`). Appended here,
    // after the decision, so the once-per-decision memo still compares the
    // bare target.
    const href = withReturnUrl(redirectTo, `${window.location.pathname}${window.location.search}`);
    debugLog(`🔒 AuthGuard: ${authState.status}, redirecting to ${href}`);
    router.push(href);
  }, [authState.status, router]);

  // Render based on auth state
  const renderContent = useMemo(() => {
    switch (authState.status) {
      case 'loading':
        if (paintsWhileChecking) return <>{children}</>;
        return <BrandedLoading message={t('verifyingAccess')} size="sm" />;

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

      case 'profile_unavailable':
        return (
          <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-4 text-center">
            <h2 className="text-lg font-semibold">{t('profileUnavailableTitle')}</h2>
            <p className="max-w-sm text-sm text-muted-foreground">
              {t('profileUnavailableBody')}
            </p>
            <Button onClick={() => void retryProfileLoad()}>{t('profileUnavailableRetry')}</Button>
          </div>
        );

      case 'subscription_error':
        // Graceful degradation: allow access but log the error
        debugLog('⚠️ AuthGuard: Subscription fetch failed, allowing access');
        return <>{children}</>;

      default:
        return <>{children}</>;
    }
  }, [authState.status, paintsWhileChecking, children, t, retryProfileLoad]);

  return renderContent;
}
