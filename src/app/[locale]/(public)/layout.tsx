import React from 'react';
import { Header } from '@/components/layout/header';
import { Footer } from '@/components/layout/footer';
import { PublicLayoutClient } from '@/components/layout/public-layout-client';

export default function PublicLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <PublicLayoutClient>
      <Header />
      {children}
      <Footer />
    </PublicLayoutClient>
  );
}
