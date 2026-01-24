'use client';

import React from 'react';
import { usePathname } from 'next/navigation';
import { Header } from '@/components/layout/header';
import { Footer } from '@/components/layout/footer';

export function PublicLayoutWrapper({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  
  // Check if we're on a docs page
  const isDocsPage = pathname?.includes('/docs');
  
  return (
    <>
      {!isDocsPage && <Header />}
      {children}
      {!isDocsPage && <Footer />}
    </>
  );
}
