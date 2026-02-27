'use client';

import { useEffect } from 'react';
import { useAuth } from '@/components/auth/auth-context';
import { useRouter } from '@/i18n/routing';

/**
 * Redirects authenticated users to /home (which resolves to their last workspace).
 * Renders nothing — intended to be placed on public pages like the landing page.
 */
export function AuthRedirect() {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && user && user.emailVerified) {
      router.replace('/home');
    }
  }, [user, loading, router]);

  return null;
}
