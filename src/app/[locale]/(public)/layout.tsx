import React from 'react';
import { PublicLayoutClient } from '@/components/layout/public-layout-client';
import { PublicLayoutWrapper } from '@/components/layout/public-layout-wrapper';

export default function PublicLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <PublicLayoutClient>
      <PublicLayoutWrapper>
        {children}
      </PublicLayoutWrapper>
    </PublicLayoutClient>
  );
}
