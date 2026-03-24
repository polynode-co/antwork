'use client';

import React, { useState, useEffect } from 'react';
import { useAuth } from '@/components/auth/auth-context';
import { Link, useRouter } from '@/i18n/routing';
import { useTranslations } from 'next-intl';
import { useLocale } from 'next-intl';
import { Menu, X, Globe } from 'lucide-react';
import { usePathname } from '@/i18n/routing';
import { cn } from '@/lib/utils';

const navLinks = [
  { href: '/docs' as const, label: '// docs' },
  { href: '/pricing' as const, label: '// pricing' },
  { href: '/blog' as const, label: '// blog' },
];

interface HeaderProps {
  onSignIn?: () => void;
}

export function Header({
  onSignIn
}: HeaderProps) {
  const { user, logout, updateUserProfile } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const locale = useLocale();
  const t = useTranslations('navigation');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    if (mobileMenuOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [mobileMenuOpen]);

  const closeMobileMenu = () => {
    setMobileMenuOpen(false);
  };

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
    closeMobileMenu();
  };

  const switchLocale = async () => {
    const newLocale = locale === 'en' ? 'es' : 'en';
    if (user && newLocale !== locale) {
      try {
        await updateUserProfile({ preferredLocale: newLocale });
      } catch (error) {
        console.error('Error updating language preference:', error);
      }
    }
    const blogPostMatch = pathname.match(/^\/blog\/([^/]+)$/);
    if (blogPostMatch) {
      router.replace('/blog', { locale: newLocale });
      return;
    }
    router.replace(pathname, { locale: newLocale });
  };

  return (
    <>
      <header className="fixed top-0 left-0 right-0 z-50 bg-[#0A0A0A]/95 backdrop-blur-sm border-b border-[#1a1a1a]">
        <div className="flex items-center justify-between px-6 md:px-12 py-4">
          {/* Left: Logo */}
          <Link
            href="/"
            className="flex items-center gap-2 hover:opacity-80 transition-opacity"
            onClick={() => mobileMenuOpen && closeMobileMenu()}
          >
            <span className="font-jetbrains text-xl font-bold text-palette-orange">&gt;</span>
            <span className="font-jetbrains text-lg font-medium text-[#FAFAFA]">antwork</span>
          </Link>

          {/* Right: Desktop Nav + Actions (all grouped) */}
          <div className="hidden md:flex items-center gap-8">
            {/* Nav Links */}
            <nav className="flex items-center gap-8">
              {navLinks.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  className="font-jetbrains text-[13px] text-[#6B7280] hover:text-[#FAFAFA] transition-colors lowercase"
                >
                  {link.label}
                </Link>
              ))}
            </nav>

            {/* Separator */}
            <div className="w-px h-4 bg-[#2a2a2a]" />

            {/* Actions */}
            <div className="flex items-center gap-4">
              {/* Language toggle — compact text button */}
              <button
                onClick={switchLocale}
                className="flex items-center gap-1.5 font-jetbrains text-[12px] text-[#6B7280] hover:text-[#FAFAFA] transition-colors uppercase"
                aria-label={`Switch to ${locale === 'en' ? 'Spanish' : 'English'}`}
              >
                <Globe className="w-3.5 h-3.5" />
                {locale === 'en' ? 'ES' : 'EN'}
              </button>

              {user ? (
                <>
                  <Link
                    href="/home"
                    className="font-jetbrains text-[13px] text-[#FAFAFA] hover:text-palette-orange transition-colors lowercase"
                  >
                    $ dashboard
                  </Link>
                  <button
                    onClick={handleAuthClick}
                    className="font-jetbrains text-[13px] text-[#6B7280] hover:text-[#FAFAFA] transition-colors lowercase"
                  >
                    {t('signOut')}
                  </button>
                </>
              ) : (
                <>
                  <Link
                    href="/login"
                    className="font-jetbrains text-[13px] text-[#FAFAFA] hover:text-palette-orange transition-colors lowercase"
                  >
                    $ login
                  </Link>
                  <Link
                    href="/login"
                    className="font-jetbrains text-[13px] font-medium text-[#0A0A0A] bg-palette-orange hover:bg-palette-orange/90 px-5 py-2 transition-colors lowercase"
                  >
                    get started
                  </Link>
                </>
              )}
            </div>
          </div>

          {/* Right: Mobile Hamburger */}
          <button
            className="md:hidden p-2 hover:bg-[#1a1a1a] transition-colors relative z-50"
            onClick={() => mobileMenuOpen ? closeMobileMenu() : setMobileMenuOpen(true)}
            aria-label="Toggle menu"
          >
            <div className="relative w-6 h-6">
              <Menu
                className={cn(
                  "w-6 h-6 text-[#FAFAFA] absolute inset-0 transition-all duration-300",
                  mobileMenuOpen ? "opacity-0 rotate-90 scale-75" : "opacity-100 rotate-0 scale-100"
                )}
              />
              <X
                className={cn(
                  "w-6 h-6 text-[#FAFAFA] absolute inset-0 transition-all duration-300",
                  mobileMenuOpen ? "opacity-100 rotate-0 scale-100" : "opacity-0 -rotate-90 scale-75"
                )}
              />
            </div>
          </button>
        </div>
      </header>

      {/* Mobile Menu */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 md:hidden pt-[65px] bg-[#0A0A0A]">
          <div className="h-full overflow-y-auto px-6 pt-8 pb-8 flex flex-col">
            {/* Nav links */}
            <div className="space-y-1 mb-8">
              {navLinks.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  onClick={closeMobileMenu}
                  className="block font-jetbrains text-base text-[#6B7280] hover:text-[#FAFAFA] py-3 border-b border-[#1a1a1a] transition-colors lowercase"
                >
                  {link.label}
                </Link>
              ))}
              {user && (
                <Link
                  href="/home"
                  onClick={closeMobileMenu}
                  className="block font-jetbrains text-base text-palette-orange py-3 border-b border-[#1a1a1a] transition-colors lowercase"
                >
                  $ dashboard
                </Link>
              )}
            </div>

            {/* Language toggle */}
            <button
              onClick={() => { switchLocale(); closeMobileMenu(); }}
              className="flex items-center gap-2 font-jetbrains text-sm text-[#6B7280] hover:text-[#FAFAFA] py-3 border-b border-[#1a1a1a] transition-colors"
            >
              <Globe className="w-4 h-4" />
              {locale === 'en' ? 'Cambiar a Español' : 'Switch to English'}
            </button>

            {/* Bottom section */}
            <div className="mt-auto pt-6 space-y-4">
              {user ? (
                <button
                  onClick={handleAuthClick}
                  className="w-full py-3.5 font-jetbrains text-base font-medium bg-palette-orange text-[#0A0A0A] lowercase"
                >
                  {t('signOut')}
                </button>
              ) : (
                <Link
                  href="/login"
                  onClick={closeMobileMenu}
                  className="flex items-center justify-center w-full py-3.5 font-jetbrains text-base font-medium bg-palette-orange text-[#0A0A0A] lowercase"
                >
                  $ get started
                </Link>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
