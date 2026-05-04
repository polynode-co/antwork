'use client';

import React from 'react';
import { Header } from '@/components/layout/header';
import { Footer } from '@/components/layout/footer';
import { usePathname } from '@/i18n/routing';

export function PublicLayoutWrapper({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  // AI-native pages render their own LandingHeader/LandingFooter to control
  // their cream theme — skip the global dark Header/Footer there.
  const usesLandingChrome =
    pathname === '/' ||
    pathname === '/pricing' ||
    pathname === '/blog' ||
    pathname.startsWith('/blog/') ||
    pathname === '/privacy' ||
    pathname === '/terms' ||
    pathname === '/login' ||
    pathname === '/connect' ||
    pathname.startsWith('/features') ||
    pathname.startsWith('/compare') ||
    pathname.startsWith('/oauth/') ||
    pathname === '/contact' ||
    pathname.startsWith('/solutions') ||
    pathname.startsWith('/socials') ||
    pathname.startsWith('/tools') ||
    pathname === '/reset-password' ||
    pathname === '/verify-email' ||
    pathname.startsWith('/data-deletion') ||
    pathname.startsWith('/docs/mcp');

  return (
    <>
      {!usesLandingChrome && <Header />}
      {children}
      {!usesLandingChrome && <Footer />}
    </>
  );
}
