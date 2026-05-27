'use client';

import React, { useEffect } from 'react';
import { AuthProviderLite } from '@/components/auth/auth-context-lite';
import { ErrorBoundary } from '@/components/common/error-boundary';
import { GoogleOneTap } from '@/components/auth/google-one-tap';
import { Toaster } from '@/components/ui/sonner';

// Lightweight client wrapper for public pages
// Only includes essential providers, avoiding heavy Firestore/workspace context
// Enforces dark mode for all public pages - public pages should always use dark mode
export function PublicLayoutClient({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    // Force dark mode for public pages - ensure it's always applied
    const root = document.documentElement;
    root.classList.add('dark');
    root.setAttribute('data-theme', 'dark');
    
    // Use MutationObserver to ensure dark class stays applied
    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        if (mutation.type === 'attributes' && mutation.attributeName === 'class') {
          const target = mutation.target as HTMLElement;
          if (!target.classList.contains('dark')) {
            target.classList.add('dark');
          }
        }
      });
    });
    
    observer.observe(root, {
      attributes: true,
      attributeFilter: ['class'],
    });
    
    return () => {
      observer.disconnect();
    };
  }, []);

  return (
    <ErrorBoundary>
      <AuthProviderLite>
        {/* One Tap drives itself; self-suppresses when signed in or in a webview */}
        <GoogleOneTap />
        <div className="dark min-h-screen bg-palette-dark">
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
