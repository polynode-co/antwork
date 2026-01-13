'use client';

import React, { useState } from 'react';
import { Button, buttonVariants } from '@/components/ui/button';
import Image from 'next/image';
import { useAuth } from '@/components/auth/auth-context';
import { useRouter } from '@/i18n/routing';
import { useTranslations, useLocale } from 'next-intl';
import { Menu, X } from 'lucide-react';
import { LanguageSwitcher } from '@/components/ui/language-switcher';
import { cn } from '@/lib/utils';

interface HeaderProps {
  onSignIn?: () => void;
  locale?: string; // Accept locale as prop for SSR reliability
}

export function Header({ 
  onSignIn,
  locale: localeProp
}: HeaderProps) {
  const { user, logout } = useAuth();
  const router = useRouter();
  const t = useTranslations('navigation');
  const localeFromHook = useLocale();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  
  // Use prop if provided, otherwise fallback to hook (prop is more reliable for SSR)
  const locale = localeProp || localeFromHook;
  
  // Helper to get locale-prefixed path
  const getLocalePath = (path: string) => {
    return locale === 'en' ? path : `/${locale}${path}`;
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
    <header className="fixed top-0 left-0 right-0 z-50 shadow-sm backdrop-blur-sm bg-[#222222]/95">
      <div className="absolute bottom-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-[#ff6d1f]/30 to-transparent blur-[0.5px]"></div>
      <div className="container mx-auto px-4 md:px-6 py-4">
        <div className="flex items-center justify-between">
          {/* Left: Logo */}
          <a 
            href={getLocalePath('/')}
            className="flex items-center gap-2 md:gap-3 hover:opacity-80 transition-opacity duration-200"
            onClick={() => setMobileMenuOpen(false)}
          >
            <div className="flex items-center justify-center flex-shrink-0">
              <Image 
                src="/logo.svg" 
                alt={`${process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'} Logo`} 
                width={40} 
                height={40}
                className="object-contain w-10 h-10"
                style={{
                  filter: 'brightness(0) saturate(100%) invert(95%) sepia(5%) saturate(2000%) hue-rotate(330deg) brightness(105%) contrast(92%)'
                }}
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
              <span className="logo-fallback hidden text-[#f3e7d0] font-bold text-sm">A</span>
            </div>
            <span className="text-xl md:text-2xl font-bold text-palette-cream">
              {process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'}
            </span>
          </a>
          
          {/* Right: Desktop Navigation */}
          <div className="hidden md:flex items-center gap-4">
            <LanguageSwitcher />
            <a 
              href={getLocalePath('/pricing')}
              className={cn(
                buttonVariants({ variant: "ghost" }),
                "hover:bg-palette-cream/10 hover:text-palette-cream text-palette-cream"
              )}
            >
              {t('pricing')}
            </a>
            {user && (
              <a 
                href={getLocalePath('/home')}
                className={cn(
                  buttonVariants({ variant: "ghost" }),
                  "hover:bg-palette-cream/10 hover:text-palette-cream text-palette-cream"
                )}
              >
                {t('dashboard')}
              </a>
            )}
            {user ? (
              <Button 
                variant="ghost" 
                onClick={handleAuthClick} 
                className="hover:bg-palette-cream/10 hover:text-palette-cream text-palette-cream"
              >
                {t('signOut')}
              </Button>
            ) : (
              <a 
                href={getLocalePath('/login')}
                className={cn(
                  buttonVariants({ variant: "ghost" }),
                  "hover:bg-palette-cream/10 hover:text-palette-cream text-palette-cream"
                )}
              >
                {t('signIn')}
              </a>
            )}
          </div>

          {/* Right: Mobile Hamburger */}
          <button
            className="md:hidden p-2 hover:bg-palette-cream/10 rounded-lg transition-colors"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            aria-label="Toggle menu"
          >
            {mobileMenuOpen ? (
              <X className="w-6 h-6 text-palette-cream" />
            ) : (
              <Menu className="w-6 h-6 text-palette-cream" />
            )}
          </button>
        </div>

        {/* Mobile Menu */}
        <div className={`md:hidden mt-4 pb-4 border-t border-palette-cream/10 pt-4 space-y-2 ${mobileMenuOpen ? 'block' : 'hidden'}`}>
          <div className="px-2 pb-2">
            <LanguageSwitcher />
          </div>
          <a 
            href={getLocalePath('/pricing')}
            onClick={() => setMobileMenuOpen(false)} 
            className={cn(
              buttonVariants({ variant: "ghost" }),
              "w-full justify-start hover:bg-palette-cream/10 hover:text-palette-cream text-palette-cream"
            )}
          >
            {t('pricing')}
          </a>
          {user && (
            <a 
              href={getLocalePath('/home')}
              onClick={() => setMobileMenuOpen(false)} 
              className={cn(
                buttonVariants({ variant: "ghost" }),
                "w-full justify-start hover:bg-palette-cream/10 hover:text-palette-cream text-palette-cream"
              )}
            >
              {t('dashboard')}
            </a>
          )}
          {user ? (
            <Button 
              variant="ghost" 
              onClick={handleAuthClick} 
              className="w-full justify-start hover:bg-palette-cream/10 hover:text-palette-cream text-palette-cream"
            >
              {t('signOut')}
            </Button>
          ) : (
            <a 
              href={getLocalePath('/login')}
              onClick={() => setMobileMenuOpen(false)} 
              className={cn(
                buttonVariants({ variant: "ghost" }),
                "w-full justify-start hover:bg-palette-cream/10 hover:text-palette-cream text-palette-cream"
              )}
            >
              {t('signIn')}
            </a>
          )}
        </div>
      </div>
    </header>
  );
} 
