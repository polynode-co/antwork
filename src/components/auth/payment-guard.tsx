'use client';

import { useAuth } from './auth-context';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { useSafePathname } from '@/hooks/use-safe-pathname';

interface PaymentGuardProps {
  children: React.ReactNode;
}

// Routes that don't require payment method
// Note: Routes starting with these paths are also exempt
const exemptRoutes = [
  '/login',
  '/onboarding',
  '/pricing',
  '/privacy',
  '/terms',
  '/data-deletion-request', // Required for GDPR/CCPA compliance and platform requirements
  '/data-deletion-status',
];

export function PaymentGuard({ children }: PaymentGuardProps) {
  const { user, userProfile, loading, logout } = useAuth();
  const router = useRouter();
  const pathname = useSafePathname();
  const [emailChecked, setEmailChecked] = useState(false);

  // Check email whitelist as safety net
  useEffect(() => {
    if (!user?.email || loading) {
      setEmailChecked(false);
      return;
    }

    const checkEmail = async () => {
      try {
        const response = await fetch('/api/public/auth/check-email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: user.email }),
        });
        const data = await response.json();
        
        if (!data.allowed) {
          // Not whitelisted - sign them out and redirect
          console.warn('⚠️ User email not in whitelist, signing out:', user.email);
          await logout();
          router.push('/login?error=not-authorized');
        } else {
          setEmailChecked(true);
        }
      } catch (error) {
        console.error('Error checking email:', error);
        // On error, allow through (fail open for availability)
        // In production, you might want to fail closed instead
        setEmailChecked(true);
      }
    };

    checkEmail();
  }, [user?.email, loading, logout, router]);

  useEffect(() => {
    // Wait for auth to load and pathname to be available
    if (loading || pathname === null) return;

    // Check if current route is exempt
    const isExempt = exemptRoutes.some(route => pathname?.startsWith(route)) || pathname === '/';
    if (isExempt) return;

    // If no user, redirect to auth
    if (!user) {
      router.push('/login');
      return;
    }

    // If payment method not collected, redirect to onboarding
    // Onboarding is considered complete once payment is set up
    if (!userProfile?.paymentMethodCollected) {
      router.push('/onboarding');
      return;
    }

    // Always allow access to brand-dna page (users may be completing onboarding flow)
    const isBrandProfilePage = pathname?.match(/^\/workspace\/[^/]+\/brand-dna$/);
    if (isBrandProfilePage) {
      // Always allow access to brand profile page if payment is collected
      return;
    }

    // DEVELOPMENT MODE: Skip trial expiration check
    // In production, you would check subscription status here
  }, [user, userProfile, loading, router, pathname]);

  // Show loading state while checking auth, email whitelist, or pathname
  if (loading || pathname === null || (user && !emailChecked)) {
    return <BrandedLoading message="Verifying access..." size="sm" />;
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

  // If payment method not collected, don't render children (will redirect)
  if (!userProfile?.paymentMethodCollected) {
    return <BrandedLoading message="Redirecting to onboarding..." size="sm" />;
  }

  // Always allow access to brand-dna page (users may be completing onboarding flow)
  const isBrandProfilePage = pathname?.match(/^\/workspace\/[^/]+\/brand-dna$/);
  if (isBrandProfilePage) {
    // Always allow access to brand profile page if payment is collected
    return <>{children}</>;
  }

  // DEVELOPMENT MODE: Skip trial expiration check
  // In production, you would check subscription status here

  return <>{children}</>;
}

