'use client';

import React from 'react';
import { usePathname } from 'next/navigation';
import { AuthProviderLite } from '@/components/auth/auth-context-lite';
import { ErrorBoundary } from '@/components/common/error-boundary';
import { GoogleOneTap } from '@/components/auth/google-one-tap';
import { Toaster } from '@/components/ui/sonner';
import { BlackFridayBar } from '@/components/promo/black-friday';
import { HolidayTopBar, type HolidayServerOffer } from '@/components/promo/holiday';
import { useRouteStyled } from '@/components/layout/critical-styles';

// Flows a visitor is in the middle of (connecting an AI or an account, signing
// in, a client link, redeeming an AppSumo code) never carry the Black Friday bar.
const NO_PROMO = /\/(oauth|client|connect|auth|login|reset-password|verify-email|appsumo)(\/|$)/;

// Lightweight client wrapper for public pages: only the providers a marketing
// page actually needs, avoiding the heavy Firestore/workspace context.
//
// This used to force dark mode — it added `.dark` and `data-theme="dark"` to
// <html> and kept a MutationObserver armed to re-add the class if anything
// removed it. That predates the AI-first redesign. Every marketing page now
// paints its own cream ground on top, so the wrapper was invisible; what it
// still did was make surviving `dark:` classes match, rendering dark chrome on
// a cream page, and force components to carry defensive `dark:` light-locks to
// undo it. Removing it is what lets the app and the marketing site share one
// ground.
export function PublicLayoutClient({
  children,
  holidayOffer = null,
}: {
  children: React.ReactNode;
  /** The holiday sale as the server saw it at render (`holiday-offer.ts`), so the top bar's room is in the HTML. */
  holidayOffer?: HolidayServerOffer | null;
}) {
  // Next's own hook, known on the server too: `useSafePathname` is null until
  // an effect has run, so the promo bar was in the HTML of the pages that never
  // carry it, and its removal moved the whole page up.
  const pathname = usePathname();
  const promo = !NO_PROMO.test(pathname ?? '');
  // Hidden only for the moment after a client-side navigation from an
  // /automate page, whose inline CSS is its own, to a page that needs the
  // full sheet, which is then on its way (critical-styles.tsx).
  const styled = useRouteStyled();
  return (
    <ErrorBoundary>
      <AuthProviderLite>
        {/* One Tap drives itself; self-suppresses when signed in or in a webview */}
        <GoogleOneTap />
        <div className="min-h-screen bg-paper" style={styled ? undefined : { visibility: 'hidden' }}>
          {promo && <BlackFridayBar />}
          {promo && <HolidayTopBar placement="public" serverOffer={holidayOffer} />}
          {children}
        </div>
        <Toaster 
          position="bottom-right" 
          richColors
        />
      </AuthProviderLite>
    </ErrorBoundary>
  );
}
