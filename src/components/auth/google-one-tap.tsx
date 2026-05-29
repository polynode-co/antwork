'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/routing';
import { useAuth } from './auth-context';
import { getInAppBrowser } from '@/lib/in-app-browser';
import { BrandedLoading } from '@/components/ui/branded-loading';

// The Web OAuth 2.0 client ID (NOT the Firebase web apiKey). Supplied per
// environment via env var; One Tap stays inert until it's set.
const ONE_TAP_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_ONE_TAP_CLIENT_ID;
const GSI_SRC = 'https://accounts.google.com/gsi/client';

interface CredentialResponse {
  credential?: string;
}

interface GoogleAccountsId {
  initialize: (config: Record<string, unknown>) => void;
  prompt: () => void;
  cancel: () => void;
}

declare global {
  interface Window {
    google?: { accounts?: { id?: GoogleAccountsId } };
  }
}

/**
 * Renders nothing — drives Google's One Tap prompt. Mounted once in the public
 * layout so it shows across all public pages for signed-out visitors. No-ops
 * when already signed in, in an in-app browser, or when the client ID isn't
 * configured. The optional `disabled` prop lets a host suppress it (e.g. once a
 * magic link has been sent).
 */
export function GoogleOneTap({ disabled = false }: { disabled?: boolean }) {
  const { user, loading, signInWithGoogleOneTap } = useAuth();
  const router = useRouter();
  const t = useTranslations('login.magicLink');
  const initialized = useRef(false);
  // Drives a fullscreen loader the instant a credential comes back, so the
  // visitor sees the brand loader while we sign in and route to /home.
  const [redirecting, setRedirecting] = useState(false);

  useEffect(() => {
    if (disabled || loading || user || initialized.current) return;
    if (!ONE_TAP_CLIENT_ID || typeof window === 'undefined') return;
    // One Tap is blocked inside social-app webviews — don't even load GSI there.
    if (getInAppBrowser()) return;

    const init = () => {
      const id = window.google?.accounts?.id;
      if (!id || initialized.current) return;
      initialized.current = true;

      id.initialize({
        client_id: ONE_TAP_CLIENT_ID,
        callback: async (response: CredentialResponse) => {
          if (!response.credential) return;
          setRedirecting(true);
          try {
            await signInWithGoogleOneTap(response.credential);
            window.localStorage.setItem('antwork_last_auth_provider', 'google');
            // Unlike /login, public pages have no redirect effect of their own,
            // so drive it here. Preserve `website` for the onboarding pre-fill.
            const website = new URLSearchParams(window.location.search).get('website');
            router.push(website ? `/home?website=${encodeURIComponent(website)}` : '/home');
          } catch (err) {
            console.error('Google One Tap sign-in failed:', err);
            setRedirecting(false);
          }
        },
        auto_select: false,
        cancel_on_tap_outside: false,
        use_fedcm_for_prompt: true,
      });
      id.prompt();
    };

    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GSI_SRC}"]`);
    if (existing) {
      if (window.google?.accounts?.id) init();
      else existing.addEventListener('load', init, { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = GSI_SRC;
    script.async = true;
    script.defer = true;
    script.onload = init;
    document.head.appendChild(script);

    return () => {
      // Dismiss any open prompt when leaving the page.
      window.google?.accounts?.id?.cancel();
    };
  }, [disabled, loading, user, signInWithGoogleOneTap, router]);

  if (redirecting) {
    return <BrandedLoading variant="overlay" message={t('redirecting')} />;
  }

  return null;
}
