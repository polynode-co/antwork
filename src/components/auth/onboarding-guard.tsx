'use client';

import { useAuth } from '@/components/auth/auth-context';
import { useRouter, usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { BrandedLoading } from '@/components/ui/branded-loading';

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
  const pathname = usePathname();

  useEffect(() => {
    // Don't redirect while loading
    if (loading) return;

    // Allow access to public routes
    const publicRoutes = ['/', '/login', '/onboarding', '/pricing', '/privacy', '/terms', '/data-deletion-status'];
    // Allow any route starting with /onboarding (includes /onboarding/complete, etc.)
    const isPublicRoute = publicRoutes.includes(pathname) || 
                         pathname?.startsWith('/onboarding') || 
                         pathname?.startsWith('/api/');
    
    if (isPublicRoute) return;

    // Redirect to /login if not authenticated
    if (!user) {
      router.push('/login');
      return;
    }

    // Always allow access to brand-profile page (users may be completing onboarding flow)
    const isBrandProfilePage = pathname?.match(/^\/workspace\/[^/]+\/brand-profile$/);
    if (isBrandProfilePage && userProfile?.paymentMethodCollected) {
      return; // Always allow access to brand profile page if payment is collected
    }
    
    // Redirect to /onboarding if authenticated but onboarding not completed
    // However, allow access to brand-profile page during onboarding flow (even if onboardingCompleted is already true)
    // since onboardingCompleted may be set during payment setup, but users still need to save their brand profile
    if (user && userProfile && !userProfile.onboardingCompleted) {
      // Only redirect if not already on an onboarding-related page
      if (!pathname?.startsWith('/onboarding')) {
        router.push('/onboarding');
      }
    }
  }, [user, userProfile, loading, pathname, router]);

  // Show loading state while checking authentication
  if (loading) {
    return <BrandedLoading message="Loading..." size="sm" />;
  }

  return <>{children}</>;
}

