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
    const publicRoutes = ['/', '/login', '/onboarding', '/payment-setup', '/pricing', '/privacy', '/terms', '/data-deletion-status'];
    const isPublicRoute = publicRoutes.includes(pathname) || pathname.startsWith('/api/');
    
    if (isPublicRoute) return;

    // Redirect to /login if not authenticated
    if (!user) {
      router.push('/login');
      return;
    }

    // Redirect to /onboarding if authenticated but onboarding not completed
    if (user && userProfile && !userProfile.onboardingCompleted) {
      // Only redirect if not already on onboarding page
      if (pathname !== '/onboarding') {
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

