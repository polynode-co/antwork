'use client';

import React, { useState } from 'react';
import { Button, buttonVariants } from '@/components/ui/button';
import Image from 'next/image';
import { useAuth } from '@/components/auth/auth-context';
import { Link, useRouter } from '@/i18n/routing';
import { useTranslations } from 'next-intl';
import { Menu, X } from 'lucide-react';
import { LanguageSwitcher } from '@/components/ui/language-switcher';
import { cn } from '@/lib/utils';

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
  
  const handleAuthClick = async () => {
    if (user) {
      try {
        await logout();
        router.push('/');
      } catch (error) {
        console.error('Logout error:', error);
        router.push('/');
      }
    } else {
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
          {/* Left: Logo - Critical for SEO, always rendered */}
          <Link 
            href="/"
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
          </Link>
          
          {/* Right: Desktop Navigation - Critical links always rendered for SEO */}
          <div className="hidden md:flex items-center gap-4">
            <LanguageSwitcher />
            {/* Always render pricing link for SEO */}
            <Link 
              href="/pricing"
              className={cn(
                buttonVariants({ variant: "ghost" }),
                "hover:bg-palette-cream/10 hover:text-palette-cream text-palette-cream"
              )}
            >
              {t('pricing')}
            </Link>
            {/* Always render dashboard link, but conditionally show based on user state */}
            {user && (
              <Link 
                href="/home"
                className={cn(
                  buttonVariants({ variant: "ghost" }),
                  "hover:bg-palette-cream/10 hover:text-palette-cream text-palette-cream"
                )}
              >
                {t('dashboard')}
              </Link>
            )}
            {/* Auth button - render both links, show appropriate one */}
            {user ? (
              <Button 
                variant="ghost" 
                onClick={handleAuthClick} 
                className="hover:bg-palette-cream/10 hover:text-palette-cream text-palette-cream"
              >
                {t('signOut')}
              </Button>
            ) : (
              <Link 
                href="/login"
                className={cn(
                  buttonVariants({ variant: "ghost" }),
                  "hover:bg-palette-cream/10 hover:text-palette-cream text-palette-cream"
                )}
              >
                {t('signIn')}
              </Link>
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

        {/* Mobile Menu - Always render links for SEO, just hide with CSS */}
        <div className={`md:hidden mt-4 pb-4 border-t border-palette-cream/10 pt-4 space-y-2 ${mobileMenuOpen ? 'block' : 'hidden'}`}>
          <div className="px-2 pb-2">
            <LanguageSwitcher />
          </div>
          {/* Critical SEO links - always in HTML */}
          <Link 
            href="/pricing"
            onClick={() => setMobileMenuOpen(false)} 
            className={cn(
              buttonVariants({ variant: "ghost" }),
              "w-full justify-start hover:bg-palette-cream/10 hover:text-palette-cream text-palette-cream"
            )}
          >
            {t('pricing')}
          </Link>
          {user && (
            <Link 
              href="/home"
              onClick={() => setMobileMenuOpen(false)} 
              className={cn(
                buttonVariants({ variant: "ghost" }),
                "w-full justify-start hover:bg-palette-cream/10 hover:text-palette-cream text-palette-cream"
              )}
            >
              {t('dashboard')}
            </Link>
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
            <Link 
              href="/login"
              onClick={() => setMobileMenuOpen(false)} 
              className={cn(
                buttonVariants({ variant: "ghost" }),
                "w-full justify-start hover:bg-palette-cream/10 hover:text-palette-cream text-palette-cream"
              )}
            >
              {t('signIn')}
            </Link>
          )}
        </div>
      </div>
    </header>
  );
} 
