'use client';

export const dynamic = 'force-dynamic';

import { useEffect } from 'react';
import { useAuth } from '@/components/auth/auth-context';
import { useRouter } from 'next/navigation';
import { SidebarProvider, SidebarInset } from '@/components/ui/sidebar';
import { SettingsSidebar } from '@/components/navigation/settings-sidebar';

export default function SettingsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!user) {
      router.push('/auth');
    }
  }, [user, router]);

  if (!user) {
    return null;
  }

  return (
    <SidebarProvider>
      <SettingsSidebar />
      <SidebarInset className="bg-palette-cream">
        {children}
      </SidebarInset>
    </SidebarProvider>
  );
}
