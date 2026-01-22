'use client';

import { useAuth } from '@/components/auth/auth-context';
import { useRouter } from '@/i18n/routing';
import { useEffect } from 'react';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { useSafePathname } from '@/hooks/use-safe-pathname';

interface OnboardingGuardProps {
  children: React.ReactNode;
}

/**
 * OnboardingGuard ensures users complete onboarding before accessing protected routes
 * Redirects to /onboarding if user is authenticated but hasn't completed onboarding
 */
export function OnboardingGuard({ children }: OnboardingGuardProps) {
  const { user, userProfile, loading } = useAuth();
  const router = useRouter();
  const pathname = useSafePathname();

  // During SSR (server-side), pathname will be null and we should render immediately
  // to allow search engines to crawl public pages. Guards only apply on client-side.
  const isServer = typeof window === 'undefined';

  // Strip locale prefix from pathname (e.g., /en/login -> /login)
  // Locale prefixes are always 2 characters: /en, /es, etc.
  const pathnameWithoutLocale = pathname?.replace(/^\/[a-z]{2}(\/|$)/, '/') || null;

  // Allow access to public routes
  // NOTE: /onboarding is NOT public - only verified users can access it
  const publicRoutes = ['/', '/login', '/pricing', '/blog', '/privacy', '/terms', '/data-deletion-request', '/data-deletion-status', '/home', '/about', '/contact', '/alternatives', '/features', '/help'];
  // Allow any route starting with /blog, /platforms, /solutions, /docs, /features
  // Brand-setup is part of the onboarding flow (after payment) and should not trigger guard redirect
  // /home is a redirect-only page with its own logic - don't interfere with it
  // /workspace routes are PROTECTED - require paymentMethodCollected to access
  // /onboarding routes are PROTECTED - require email verification to access
  const isPublicRoute = (pathnameWithoutLocale && publicRoutes.includes(pathnameWithoutLocale)) || 
                       pathnameWithoutLocale?.startsWith('/brand-setup') ||
                       pathnameWithoutLocale?.startsWith('/blog') ||
                       pathnameWithoutLocale?.startsWith('/platforms') ||
                       pathnameWithoutLocale?.startsWith('/solutions') ||
                       pathnameWithoutLocale?.startsWith('/features') ||
                       pathnameWithoutLocale?.startsWith('/docs') ||
                       pathnameWithoutLocale?.startsWith('/api/');

  useEffect(() => {
    // Don't redirect while loading or before pathname is available
    if (loading || pathname === null) return;

    // Skip guard logic for public routes
    if (isPublicRoute) return;

    // Redirect to /login if not authenticated
    if (!user) {
      router.push('/login');
      return;
    }


    // If user exists but userProfile is null, email is not verified
    // Auth-context sets userProfile to null for unverified users
    // Redirect to login page which will show verification notice
    if (user && userProfile === null) {
      router.push('/login');
      return;
    }
    
    // Redirect to /onboarding if authenticated but payment method not collected
    // Onboarding is considered complete once payment is set up
    if (user && userProfile && !userProfile.paymentMethodCollected) {
      // Only redirect if not already on an onboarding-related page
      if (!pathnameWithoutLocale?.startsWith('/onboarding')) {
        router.push('/onboarding');
      }
    }
  }, [user, userProfile, loading, pathname, pathnameWithoutLocale, isPublicRoute, router]);

  // During SSR, always render children immediately (guards only work client-side)
  if (isServer) {
    return <>{children}</>;
  }

  // During initial client render (before pathname is available), render children
  // to match SSR output and prevent hydration errors
  if (pathname === null) {
    return <>{children}</>;
  }

  // For public routes on client, render immediately without waiting for auth to load
  if (isPublicRoute) {
    return <>{children}</>;
  }

  // Show loading state while checking authentication for protected routes
  if (loading) {
    return <BrandedLoading message="Loading..." size="sm" />;
  }

  return <>{children}</>;
}

