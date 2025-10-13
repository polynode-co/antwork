'use client';

import { useRouter } from 'next/navigation';
import Image from 'next/image';
import { Sidebar, SidebarContent, SidebarFooter, SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';
import { User, Shield, Bell, ArrowLeft, CreditCard } from 'lucide-react';
import { NavUser } from './nav-user';

export function SettingsSidebar() {
  const router = useRouter();

  const menuItems = [
    {
      title: 'Account',
      url: '/settings/profile',
      icon: User,
    },
    {
      title: 'Privacy & Data',
      url: '/settings/privacy',
      icon: Shield,
    },
    {
      title: 'Billing',
      url: '/settings/billing',
      icon: CreditCard,
    },
    {
      title: 'Notifications',
      url: '/settings/notifications',
      icon: Bell,
    },
  ];

  return (
    <Sidebar>
      <SidebarContent className="p-4">
        {/* Logo and Branding */}
        <div className="mb-3">
          <button 
            onClick={() => router.push('/')}
            className="flex items-center gap-3 w-full p-2 rounded-lg hover:bg-black/5 transition-all"
          >
            <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0">
              <Image 
                src="/logo.png" 
                alt="AntWork Logo" 
                width={32} 
                height={32}
                className="object-contain"
              />
            </div>
            <span className="text-lg font-bold text-sidebar-foreground">
              AntWork
            </span>
          </button>
        </div>

        {/* Back to Dashboard */}
        <div className="mb-4">
          <button
            onClick={() => router.push('/home')}
            className="flex items-center gap-2 w-full p-2 rounded-lg hover:bg-black/5 transition-all text-sidebar-foreground"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="text-sm font-medium">Back to Dashboard</span>
          </button>
        </div>

        {/* Settings Navigation */}
        <div className="space-y-1">
          <div className="px-2 py-1.5 text-xs font-semibold text-sidebar-foreground/60 uppercase tracking-wider">
            Settings
          </div>
          <SidebarMenu>
            {menuItems.map((item) => (
              <SidebarMenuItem key={item.title}>
                <SidebarMenuButton
                  onClick={() => router.push(item.url)}
                  className="w-full justify-start gap-2 hover:bg-black/5"
                >
                  <item.icon className="w-4 h-4" />
                  <span>{item.title}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </div>
      </SidebarContent>

      <SidebarFooter className="p-4 pt-0">
        {/* Horizontal separator */}
        <div className="border-t border-gray-400 mb-4" style={{ borderTopWidth: '0.5px' }}></div>
        
        <NavUser />
      </SidebarFooter>
    </Sidebar>
  );
}
