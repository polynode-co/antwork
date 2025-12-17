'use client';

import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import Image from 'next/image';
import { useAuth } from '@/components/auth/auth-context';
import { useRouter } from '@/i18n/routing';
import { useTranslations } from 'next-intl';
import { Menu, X } from 'lucide-react';
import { LanguageSwitcher } from '@/components/ui/language-switcher';

interface HeaderProps {
  onSignIn?: () => void;
}

export function Header({ 
  onSignIn
}: HeaderProps) {
  const { user, logout } = useAuth();
  const router = useRouter();
  const t = useTranslations('navigation');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  
  const handleLogoClick = () => {
    router.push('/');
    setMobileMenuOpen(false);
  };

  const handleHomeClick = () => {
    if (user) {
      router.push('/home');
    }
    setMobileMenuOpen(false);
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
    } else {
      // Always navigate to login if not logged in
      if (onSignIn) {
        onSignIn();
      } else {
        router.push('/login');
      }
    }
    setMobileMenuOpen(false);
  };

  return (
    <header className="fixed top-0 left-0 right-0 z-50 shadow-sm backdrop-blur-sm bg-palette-cream/95">
      <div className="absolute bottom-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-palette-gold/30 to-transparent blur-[0.5px]"></div>
      <div className="container mx-auto px-4 md:px-6 py-4">
        <div className="flex items-center justify-between">
          {/* Left: Logo */}
          <div className="flex items-center gap-2 md:gap-3">
            <div 
              className="w-10 h-10 bg-palette-gold rounded-lg flex items-center justify-center shadow-sm cursor-pointer hover:shadow-md transition-shadow duration-200 flex-shrink-0"
              onClick={handleLogoClick}
            >
              <Image 
                src="/logo.svg" 
                alt={`${process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'} Logo`} 
                width={28} 
                height={28}
                className="object-contain w-7 h-7"
                priority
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
              className="text-xl md:text-2xl font-bold text-palette-navy cursor-pointer hover:opacity-80 transition-opacity duration-200"
              onClick={handleLogoClick}
            >
              {process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'}
            </span>
          </div>
          
          {/* Right: Desktop Navigation */}
          <div className="hidden md:flex items-center gap-4">
            <LanguageSwitcher />
            <Button 
              variant="ghost" 
              onClick={() => router.push('/pricing')} 
              className="hover:bg-black/5 text-palette-navy"
            >
              {t('pricing')}
            </Button>
            {user && (
              <Button variant="ghost" onClick={handleHomeClick} className="hover:bg-black/5 text-palette-navy">
                {t('dashboard')}
              </Button>
            )}
            <Button variant="ghost" onClick={handleAuthClick} className="hover:bg-black/5 text-palette-navy">
              {user ? t('signOut') : t('signIn')}
            </Button>
          </div>

          {/* Right: Mobile Hamburger */}
          <button
            className="md:hidden p-2 hover:bg-black/5 rounded-lg transition-colors"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            aria-label="Toggle menu"
          >
            {mobileMenuOpen ? (
              <X className="w-6 h-6 text-palette-navy" />
            ) : (
              <Menu className="w-6 h-6 text-palette-navy" />
            )}
          </button>
        </div>

        {/* Mobile Menu */}
        {mobileMenuOpen && (
          <div className="md:hidden mt-4 pb-4 border-t border-palette-gold/20 pt-4 space-y-2">
            <div className="px-2 pb-2">
              <LanguageSwitcher />
            </div>
            <Button 
              variant="ghost" 
              onClick={() => {
                router.push('/pricing');
                setMobileMenuOpen(false);
              }} 
              className="w-full justify-start hover:bg-black/5 text-palette-navy"
            >
              {t('pricing')}
            </Button>
            {user && (
              <Button 
                variant="ghost" 
                onClick={handleHomeClick} 
                className="w-full justify-start hover:bg-black/5 text-palette-navy"
              >
                {t('dashboard')}
              </Button>
            )}
            <Button 
              variant="ghost" 
              onClick={handleAuthClick} 
              className="w-full justify-start hover:bg-black/5 text-palette-navy"
            >
              {user ? t('signOut') : t('signIn')}
            </Button>
          </div>
        )}
      </div>
    </header>
  );
} 
