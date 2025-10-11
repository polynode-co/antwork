'use client';

import React from 'react';
import { Button } from '@/components/ui/button';
import Image from 'next/image';
import { useAuth } from '@/components/auth/auth-context';
import { useRouter } from 'next/navigation';

interface HeaderProps {
  onSignIn?: () => void;
}

export function Header({ 
  onSignIn
}: HeaderProps) {
  const { user, logout } = useAuth();
  const router = useRouter();
  
  const handleLogoClick = () => {
    router.push('/');
  };

  const handleHomeClick = () => {
    if (user) {
      router.push('/home');
    }
  };

  const handleAuthClick = async () => {
    if (user) {
      try {
        await logout();
        router.push('/');
      } catch (error) {
        console.error('Logout error:', error);
        // Even if logout fails, redirect to home
        router.push('/');
      }
    } else if (onSignIn) {
      onSignIn();
    }
  };

  return (
    <header className="fixed top-0 left-0 right-0 z-50 shadow-sm backdrop-blur-sm bg-palette-cream/95">
      <div className="absolute bottom-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-palette-gold/30 to-transparent blur-[0.5px]"></div>
      <div className="container mx-auto px-6 py-4">
        <div className="grid grid-cols-3 items-center">
          {/* Left: Logo */}
          <div className="flex items-center gap-3">
            <div 
              className="w-10 h-10 bg-palette-gold rounded-lg flex items-center justify-center shadow-sm cursor-pointer hover:shadow-md transition-shadow duration-200"
              onClick={handleLogoClick}
            >
              <Image 
                src="/logo.png" 
                alt={`${process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'} Logo`} 
                width={24} 
                height={24}
                className="object-contain"
                onError={(e) => {
                  console.log('Logo failed to load, using fallback');
                  e.currentTarget.style.display = 'none';
                  // Show fallback text
                  const fallback = e.currentTarget.parentElement?.querySelector('.logo-fallback');
                  if (fallback) {
                    (fallback as HTMLElement).style.display = 'block';
                  }
                }}
              />
              <span className="logo-fallback hidden text-palette-navy font-bold text-sm">A</span>
            </div>
            <span 
              className="text-2xl font-bold text-palette-navy cursor-pointer hover:opacity-80 transition-opacity duration-200"
              onClick={handleLogoClick}
            >
              {process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'}
            </span>
          </div>
          
          {/* Center: Private Beta Badge */}
          <div className="flex justify-center">
            <div className="relative group">
              {/* Left pulsing ball animation */}
              <div className="absolute -left-3 top-1/2 -translate-y-1/2">
                <div className="relative">
                  <div className="w-2 h-2 bg-palette-gold rounded-full animate-pulse"></div>
                  <div className="absolute inset-0 w-2 h-2 bg-palette-gold rounded-full animate-ping opacity-75"></div>
                </div>
              </div>
              
              {/* Right pulsing ball animation */}
              <div className="absolute -right-3 top-1/2 -translate-y-1/2">
                <div className="relative">
                  <div className="w-2 h-2 bg-palette-gold rounded-full animate-pulse"></div>
                  <div className="absolute inset-0 w-2 h-2 bg-palette-gold rounded-full animate-ping opacity-75"></div>
                </div>
              </div>
              
              {/* Badge */}
              <div className="bg-gradient-to-r from-palette-gold to-palette-gold/80 text-palette-navy px-4 py-1.5 rounded-full text-xs font-semibold shadow-lg hover:shadow-xl transition-all duration-300 hover:scale-105 cursor-default">
                <span className="relative z-10">Private Beta</span>
                {/* Shine effect */}
                <div className="absolute inset-0 rounded-full bg-gradient-to-r from-transparent via-white/20 to-transparent transform -skew-x-12 group-hover:translate-x-full transition-transform duration-700"></div>
              </div>
              
              {/* Shadow effect underneath */}
              <div className="absolute -bottom-2 left-1/2 -translate-x-1/2 w-3/4 h-1 bg-palette-gold/20 blur-sm rounded-full"></div>
            </div>
          </div>
          
          {/* Right: Navigation */}
          <div className="flex items-center gap-4 justify-end">
            <Button 
              variant="ghost" 
              onClick={() => router.push('/pricing')} 
              className="hover:bg-black/5 text-palette-navy"
            >
              Pricing
            </Button>
            {user && (
              <Button variant="ghost" onClick={handleHomeClick} className="hover:bg-black/5 text-palette-navy">
                Dashboard
              </Button>
            )}
            {onSignIn && (
              <Button variant="ghost" onClick={handleAuthClick} className="hover:bg-black/5 text-palette-navy">
                {user ? 'Sign Out' : 'Sign In'}
              </Button>
            )}
          </div>
        </div>
      </div>
    </header>
  );
} 
