'use client';

import React from 'react';
import { AuthProviderLite } from '@/components/auth/auth-context-lite';
import { ErrorBoundary } from '@/components/common/error-boundary';
import { Toaster } from '@/components/ui/sonner';

// Lightweight client wrapper for public pages
// Only includes essential providers, avoiding heavy Firestore/workspace context
export function PublicLayoutClient({ children }: { children: React.ReactNode }) {
  return (
    <ErrorBoundary>
      <AuthProviderLite>
        {children}
        <Toaster 
          position="bottom-right" 
          richColors
        />
      </AuthProviderLite>
    </ErrorBoundary>
  );
}
