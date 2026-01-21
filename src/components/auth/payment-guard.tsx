'use client';

import { useAuth } from './auth-context';
import { useRouter } from '@/i18n/routing';
import { useEffect } from 'react';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { useSafePathname } from '@/hooks/use-safe-pathname';

interface PaymentGuardProps {
  children: React.ReactNode;
}

// Routes that don't require payment method
// Note: Routes starting with these paths are also exempt
// /workspace routes are PROTECTED - require paymentMethodCollected to access
const exemptRoutes = [
  '/login',
  '/onboarding',
  '/brand-setup', // Part of onboarding flow - payment just completed, flag is set immediately
  '/home', // Redirect-only page with its own logic - don't interfere
  '/pricing',
  '/blog',
  '/privacy',
  '/terms',
  '/data-deletion-request', // Required for GDPR/CCPA compliance and platform requirements
  '/data-deletion-status',
  '/about',
  '/contact',
  '/alternatives',
  '/features', // All feature pages are public
  '/help',
  '/platforms',
  '/socials', // Social platform pages
  '/solutions',
  '/docs',
  '/tools', // Free tools pages
];

export function PaymentGuard({ children }: PaymentGuardProps) {
  const { user, userProfile, loading } = useAuth();
  const router = useRouter();
  const pathname = useSafePathname();

  // During SSR (server-side), pathname will be null and we should render immediately
  // to allow search engines to crawl public pages. Guards only apply on client-side.
  const isServer = typeof window === 'undefined';

  // Strip locale prefix from pathname (e.g., /en/login -> /login)
  // Locale prefixes are always 2 characters: /en, /es, etc.
  const pathnameWithoutLocale = pathname?.replace(/^\/[a-z]{2}(\/|$)/, '/') || null;

  // Check if current route is exempt (using startsWith to catch sub-routes like /features/brand-dna)
  const isExempt = (pathnameWithoutLocale && exemptRoutes.some(route => pathnameWithoutLocale.startsWith(route))) || pathnameWithoutLocale === '/';

  useEffect(() => {
    // Wait for auth to load and pathname to be available
    if (loading || pathname === null) return;

    // Skip guard logic for exempt routes
    if (isExempt) return;

    // If no user, redirect to auth
    if (!user) {
      router.push('/login');
      return;
    }

    // If payment method not collected, redirect to onboarding
    // Onboarding is considered complete once payment is set up
    // Only redirect if userProfile has loaded (not null/undefined)
    if (userProfile && !userProfile.paymentMethodCollected) {
      router.push('/onboarding');
      return;
    }


    // DEVELOPMENT MODE: Skip trial expiration check
    // In production, you would check subscription status here
  }, [user, userProfile, loading, router, pathname, pathnameWithoutLocale, isExempt]);

  // During SSR, always render children immediately (guards only work client-side)
  if (isServer) {
    return <>{children}</>;
  }

  // During initial client render (before pathname is available), render children
  // to match SSR output and prevent hydration errors
  if (pathname === null) {
    return <>{children}</>;
  }

  // For exempt routes (public pages) on client, render immediately without waiting for auth
  if (isExempt) {
    return <>{children}</>;
  }

  // Show loading state while checking auth for protected routes
  if (loading) {
    return <BrandedLoading message="Verifying access..." size="sm" />;
  }

  // If no user, don't render children (will redirect)
  if (!user) {
    return <BrandedLoading message="Redirecting to login..." size="sm" />;
  }

  // If payment method not collected, don't render children (will redirect)
  // Only show loading if userProfile has loaded and paymentMethodCollected is false
  if (userProfile && !userProfile.paymentMethodCollected) {
    return <BrandedLoading message="Redirecting to onboarding..." size="sm" />;
  }


  // DEVELOPMENT MODE: Skip trial expiration check
  // In production, you would check subscription status here

  return <>{children}</>;
}

