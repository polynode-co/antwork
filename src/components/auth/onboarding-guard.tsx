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

  useEffect(() => {
    // Don't redirect while loading or before pathname is available
    if (loading || pathname === null) return;

    // Strip locale prefix from pathname (e.g., /en/login -> /login)
    // Locale prefixes are always 2 characters: /en, /es, etc.
    const pathnameWithoutLocale = pathname.replace(/^\/[a-z]{2}(\/|$)/, '/');

    // Allow access to public routes
    const publicRoutes = ['/', '/login', '/onboarding', '/pricing', '/blog', '/privacy', '/terms', '/data-deletion-request', '/data-deletion-status'];
    // Allow any route starting with /onboarding or /blog (includes /blog/[slug], /onboarding/complete, etc.)
    const isPublicRoute = (pathnameWithoutLocale && publicRoutes.includes(pathnameWithoutLocale)) || 
                         pathnameWithoutLocale?.startsWith('/onboarding') || 
                         pathnameWithoutLocale?.startsWith('/blog') ||
                         pathnameWithoutLocale?.startsWith('/api/');
    
    if (isPublicRoute) return;

    // Redirect to /login if not authenticated
    if (!user) {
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
  }, [user, userProfile, loading, pathname, router]);

  // Show loading state while checking authentication or pathname
  if (loading || pathname === null) {
    return <BrandedLoading message="Loading..." size="sm" />;
  }

  return <>{children}</>;
}

