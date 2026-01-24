'use client';

import React from 'react';
import { DocsSidebar } from '@/components/docs/app-sidebar';
import {
  SidebarInset,
  SidebarProvider,
} from '@/components/ui/sidebar';

export default function DocsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <SidebarProvider>
      <DocsSidebar />
      <SidebarInset className="flex flex-col min-h-screen bg-palette-dark">
        {children}
      </SidebarInset>
    </SidebarProvider>
  );
}
