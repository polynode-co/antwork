'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/routing';
import { useAuth } from './auth-context';
import { toast } from 'sonner';
import { authAnalytics } from '@/lib/analytics';
import { reportHandledError } from '@/lib/error-reporting';
import { classifyAuthFailure } from '@/lib/auth-error';
import { getInAppBrowser } from '@/lib/in-app-browser';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { isTouchDevice } from '@/lib/touch-device';
import { afterLoadIdle } from '@/lib/after-first-paint';

// The Web OAuth 2.0 client ID (NOT the Firebase web apiKey). Supplied per
// environment via env var; One Tap stays inert until it's set.
const ONE_TAP_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_ONE_TAP_CLIENT_ID;
const GSI_SRC = 'https://accounts.google.com/gsi/client';

/**
 * Public routes that render their own signed-in state and must NOT be
 * navigated away from after a One Tap sign-in.
 *
 * `/oauth/consent` is the case that exposed this. A user arriving from a Claude
 * connector signed up through One Tap and was thrown to `/home`, losing the
 * `code` and `client_id` in the URL — so the authorization they came to grant
 * silently died and they had to restart the whole flow from the connector.
 *
 * The page already handles this correctly for its inline magic-link sign-in,
 * whose continue URL is the consent page itself. One Tap was the odd one out:
 * it hardcoded a destination written when every public page really did need
 * one.
 *
 * Locale-prefixed forms (`/es/oauth/consent`) match too.
 */
const SELF_HANDLING_ROUTES = ['/oauth/consent', '/auth/finish'];
const LOCALES = ['en', 'es'];

function handlesSignedInStateItself(pathname: string): boolean {
  const segments = pathname.split('/').filter(Boolean);
  if (segments.length > 0 && LOCALES.includes(segments[0])) {
    segments.shift();
  }
  const normalised = `/${segments.join('/')}`;
  return SELF_HANDLING_ROUTES.some(
    (route) => normalised === route || normalised.startsWith(`${route}/`)
  );
}

function isConsentRoute(pathname: string): boolean {
  const segments = pathname.split('/').filter(Boolean);
  if (segments.length > 0 && LOCALES.includes(segments[0])) segments.shift();
  return `/${segments.join('/')}` === '/oauth/consent';
}

/**
 * A client's private link (`/client/<token>`, Agency): the reader has no
 * Antwork account and is not meant to make one there, so no sign-in prompt.
 */
function isClientLinkRoute(pathname: string): boolean {
  const segments = pathname.split('/').filter(Boolean);
  if (segments.length > 0 && LOCALES.includes(segments[0])) segments.shift();
  return segments[0] === 'client';
}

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
    // On a phone it is a sheet over the whole consent page, shown before the
    // page has been read, and the page leads with its own Google button anyway.
    if (isConsentRoute(window.location.pathname) && isTouchDevice()) return;
    if (isClientLinkRoute(window.location.pathname)) return;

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
            authAnalytics.completed('google');
            window.localStorage.setItem('antwork_last_auth_provider', 'google');

            // Most public pages have no redirect effect of their own, so drive
            // it here. The exception is a page that renders its own signed-in
            // state — navigating away from one of those destroys the very
            // context the user came for. See SELF_HANDLING_ROUTES.
            if (handlesSignedInStateItself(window.location.pathname)) {
              setRedirecting(false);
              return;
            }

            // Preserve `website` for the onboarding pre-fill.
            const website = new URLSearchParams(window.location.search).get('website');
            router.push(website ? `/home?website=${encodeURIComponent(website)}` : '/home');
          } catch (err) {
            console.error('Google One Tap sign-in failed:', err);
            setRedirecting(false);

            // Previously this was `console.error` and nothing else, so a One
            // Tap failure was invisible three ways over: the prompt vanished,
            // the page did not change, and PostHog recorded nothing, so there
            // was no way to tell from the data whether the credential,
            // Firebase, or the allowlist had refused.
            //
            // Shares the sign-in funnel's classifier so a One Tap failure lands
            // under the same `sign_in_failed` event and reason vocabulary as the
            // page's own "Continue with Google" button. `allowlist_rejected` is
            // the commonest real cause in dev: `isAllowedUser` rejects any
            // account outside `config.allowedUsers` and signs it straight back
            // out, which looks identical to nothing happening.
            const { reason, report } = classifyAuthFailure(err);
            toast.error(reason === 'allowlist_rejected' ? t('oneTapRestricted') : t('oneTapFailed'));
            authAnalytics.failed('google', reason);
            if (report) {
              reportHandledError(err, 'auth.sign_in.google_one_tap', { reason });
            }
          }
        },
        auto_select: false,
        cancel_on_tap_outside: false,
        use_fedcm_for_prompt: true,
      });
      id.prompt();
    };

    const load = () => {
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
      // Deliberately NOT `script.crossOrigin = 'anonymous'`, tempting as it is:
      // it would de-anonymise GSI's "Script error.", but this endpoint does not
      // support CORS. Verified 2026-08-02, with
      // Origin and Sec-Fetch-Mode: cors set:
      //
      //   GET https://accounts.google.com/gsi/client
      //   cross-origin-resource-policy: cross-origin   <- present
      //   access-control-allow-origin:                 <- ABSENT
      //
      // CORP permits embedding; it does not satisfy a CORS request. Setting
      // crossOrigin puts the browser in CORS mode, and with no
      // Access-Control-Allow-Origin the script is blocked outright — `init`
      // never runs, `prompt()` never fires, and One Tap vanishes from every
      // public page with nothing in the console but a load failure.
      script.onload = init;
      document.head.appendChild(script);
    };

    // Not at hydration: Google's script (~100 KB) and its prompt iframe then
    // ran among the page's own first tasks, on every public page, for a
    // prompt that can wait a second. After `load` and an idle moment instead,
    // and never started by a tap, which would put it inside that tap (#3746).
    const cancelLoad = afterLoadIdle(load);

    return () => {
      cancelLoad();
      // Dismiss any open prompt when leaving the page.
      window.google?.accounts?.id?.cancel();
    };
  }, [disabled, loading, user, signInWithGoogleOneTap, router, t]);

  if (redirecting) {
    return <BrandedLoading variant="overlay" message={t('redirecting')} />;
  }

  return null;
}
