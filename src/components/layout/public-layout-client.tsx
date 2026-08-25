'use client';

import React from 'react';
import { AuthProviderLite } from '@/components/auth/auth-context-lite';
import { ErrorBoundary } from '@/components/common/error-boundary';
import { GoogleOneTap } from '@/components/auth/google-one-tap';
import { Toaster } from '@/components/ui/sonner';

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
export function PublicLayoutClient({ children }: { children: React.ReactNode }) {
  return (
    <ErrorBoundary>
      <AuthProviderLite>
        {/* One Tap drives itself; self-suppresses when signed in or in a webview */}
        <GoogleOneTap />
        <div className="min-h-screen bg-paper">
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
