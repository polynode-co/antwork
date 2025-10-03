'use client'

import React, { useState, useEffect } from 'react';
import { useAuth } from '@/components/auth/auth-context';
import { AppSidebar } from '@/components/navigation/app-sidebar';
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar';
import { BarChart3 } from 'lucide-react';

export default function Home() {
  const [mounted, setMounted] = useState(false);
  const { user, loading } = useAuth();

  // Prevent hydration issues
  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted || loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center space-y-4">
          <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin mx-auto"></div>
          <p>Loading...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center space-y-4">
          <p>Please sign in to access the dashboard.</p>
        </div>
      </div>
    );
  }

  return (
    <SidebarProvider>
      <AppSidebar variant="inset" />
      <SidebarInset>
        <div className="h-full bg-white rounded-tl-3xl overflow-hidden">
          <header className="flex h-16 shrink-0 items-center gap-2 transition-[width,height] ease-linear group-has-[[data-collapsible=icon]]/sidebar-wrapper:h-12 bg-white border-b border-gray-200 mb-6">
            <div className="flex items-center gap-2 px-4">
              <SidebarTrigger className="-ml-1 border-0 shadow-none hover:bg-transparent" />
              <div className="w-px h-6 bg-gray-300" />
              <div className="flex items-center gap-2 text-lg font-semibold text-gray-900">
                <BarChart3 className="w-5 h-5" />
                Dashboard
              </div>
            </div>
          </header>
        
          <div className="flex flex-1 flex-col gap-6 p-4 pt-0 bg-white">
            <div className="container mx-auto">
              {/* Blank content area - customize as needed */}
              <div className="flex items-center justify-center h-96">
                <div className="text-center space-y-4">
                  <BarChart3 className="w-16 h-16 text-gray-400 mx-auto" />
                  <h2 className="text-2xl font-semibold text-gray-600">Welcome to Launchpad</h2>
                  <p className="text-gray-500 max-w-md">
                    This is a blank template. Customize this area to build your specific SaaS application features.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}