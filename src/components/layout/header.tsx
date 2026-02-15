'use client';

import React, { useState, useEffect } from 'react';
import { Button, buttonVariants } from '@/components/ui/button';
import Image from 'next/image';
import { useAuth } from '@/components/auth/auth-context';
import { Link, useRouter, usePathname } from '@/i18n/routing';
import { useTranslations, useLocale } from 'next-intl';
import { Menu, X, ChevronDown, Sparkles, Zap, Calendar, Megaphone, DollarSign, BookOpen, Wrench, Mail } from 'lucide-react';
import { LanguageSwitcher } from '@/components/ui/language-switcher';
import { cn } from '@/lib/utils';
import { localeConfig } from '@/i18n/config';

const features = [
  { nameKey: 'featureBrandDna' as const, descKey: 'featureBrandDnaDesc' as const, slug: 'brand-dna', icon: Sparkles },
  { nameKey: 'featureAiContent' as const, descKey: 'featureAiContentDesc' as const, slug: 'ai-content', icon: Zap },
  { nameKey: 'featureCampaigns' as const, descKey: 'featureCampaignsDesc' as const, slug: 'campaigns', icon: Megaphone },
  { nameKey: 'featureScheduling' as const, descKey: 'featureSchedulingDesc' as const, slug: 'scheduling', icon: Calendar },
];

const platforms = [
  { name: 'LinkedIn', slug: 'linkedin', logo: '/linkedin-logo.svg', isWebp: false, useGray: false },
  { name: 'Instagram', slug: 'instagram', logo: '/instagram-logo.png', isWebp: false, useGray: false },
  { name: 'X', slug: 'x', logo: '/x-logo.svg', isWebp: false, useGray: true },
  { name: 'Facebook', slug: 'facebook', logo: '/facebook-logo.svg', isWebp: false, useGray: false },
  { name: 'YouTube', slug: 'youtube', logo: '/youtube-logo.svg', isWebp: false, useGray: false },
  { name: 'TikTok', slug: 'tiktok', logo: '/tiktok-logo.svg', isWebp: false, useGray: true },
  { name: 'Pinterest', slug: 'pinterest', logo: '/pinterest-logo.svg', isWebp: false, useGray: false },
  { name: 'Threads', slug: 'threads', logo: '/threads-logo.webp', isWebp: true, useGray: false },
];

function MobileLanguageToggle() {
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const { user, updateUserProfile } = useAuth();

  const switchLocale = async (newLocale: string) => {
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

  const locales = Object.entries(localeConfig);

  return (
    <div className="flex items-center bg-palette-cream/[0.06] rounded-full p-0.5">
      {locales.map(([loc, config]) => {
        const isActive = locale === loc;
        return (
          <button
            key={loc}
            onClick={() => switchLocale(loc)}
            className={cn(
              "px-4 py-1.5 rounded-full text-sm font-medium transition-all",
              isActive
                ? "bg-palette-orange text-white shadow-sm"
                : "text-palette-cream/60 hover:text-palette-cream"
            )}
          >
            {config.label}
          </button>
        );
      })}
    </div>
  );
}

function MobileMenu({
  user,
  t,
  tFooter,
  features: featureItems,
  platforms: platformItems,
  onClose,
  onAuthClick,
}: {
  user: ReturnType<typeof useAuth>['user'];
  t: ReturnType<typeof useTranslations>;
  tFooter: ReturnType<typeof useTranslations>;
  features: typeof features;
  platforms: typeof platforms;
  onClose: () => void;
  onAuthClick: () => void;
}) {
  return (
    <div className="fixed inset-0 z-40 md:hidden pt-[73px] bg-palette-dark">
      <div className="h-full overflow-y-auto px-6 pt-8 pb-8 flex flex-col">
        {/* Features - always expanded, no accordion */}
        <div className="mb-8">
          <div className="text-[11px] font-semibold uppercase tracking-widest text-palette-cream/30 mb-3">
            {t('featuresMenu')}
          </div>
          <div className="grid grid-cols-2 gap-2">
            {featureItems.map((feature) => {
              const Icon = feature.icon;
              return (
                <Link
                  key={feature.slug}
                  href={`/features/${feature.slug}`}
                  onClick={onClose}
                  className="flex items-center gap-2.5 py-2.5 px-3 bg-palette-cream/[0.04] hover:bg-palette-cream/[0.08] rounded-lg transition-colors"
                >
                  <div className="w-7 h-7 rounded-md bg-palette-orange/10 flex items-center justify-center flex-shrink-0">
                    <Icon className="w-3.5 h-3.5 text-palette-orange" />
                  </div>
                  <span className="text-sm font-medium text-palette-cream">{t(feature.nameKey)}</span>
                </Link>
              );
            })}
          </div>
        </div>

        {/* Platforms */}
        <div className="mb-8">
          <div className="text-[11px] font-semibold uppercase tracking-widest text-palette-cream/30 mb-3">
            {t('platformsMenu')}
          </div>
          <div className="grid grid-cols-4 gap-2">
            {platformItems.map((platform) => (
              <Link
                key={platform.slug}
                href={`/platforms/${platform.slug}`}
                onClick={onClose}
                className="flex flex-col items-center gap-1.5 py-2.5 bg-palette-cream/[0.04] hover:bg-palette-cream/[0.08] rounded-lg transition-colors"
              >
                <Image
                  src={platform.logo}
                  alt={platform.name}
                  width={22}
                  height={22}
                  className={`object-contain ${platform.useGray ? 'brightness-0 invert opacity-70' : ''}`}
                  unoptimized={platform.isWebp}
                />
                <span className="text-[11px] text-palette-cream/50">{platform.name}</span>
              </Link>
            ))}
          </div>
        </div>

        {/* Quick links */}
        <div className="mb-8">
          <div className="text-[11px] font-semibold uppercase tracking-widest text-palette-cream/30 mb-3">
            {tFooter('sections.company')}
          </div>
          <div className="grid grid-cols-2 gap-2">
            {[
              { href: '/pricing', label: t('pricing'), icon: DollarSign },
              { href: '/blog', label: tFooter('links.blog'), icon: BookOpen },
              { href: '/tools', label: tFooter('links.freeTools'), icon: Wrench },
              { href: '/contact', label: tFooter('links.contact'), icon: Mail },
            ].map((link) => {
              const Icon = link.icon;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  onClick={onClose}
                  className="flex items-center gap-2.5 py-2.5 px-3 bg-palette-cream/[0.04] hover:bg-palette-cream/[0.08] rounded-lg transition-colors"
                >
                  <div className="w-7 h-7 rounded-md bg-palette-cream/[0.06] flex items-center justify-center flex-shrink-0">
                    <Icon className="w-3.5 h-3.5 text-palette-cream/50" />
                  </div>
                  <span className="text-sm font-medium text-palette-cream">{link.label}</span>
                </Link>
              );
            })}
            {user && (
              <Link href="/home" onClick={onClose} className="flex items-center gap-2.5 py-2.5 px-3 bg-palette-cream/[0.04] hover:bg-palette-cream/[0.08] rounded-lg transition-colors">
                <div className="w-7 h-7 rounded-md bg-palette-cream/[0.06] flex items-center justify-center flex-shrink-0">
                  <Sparkles className="w-3.5 h-3.5 text-palette-cream/50" />
                </div>
                <span className="text-sm font-medium text-palette-cream">{t('dashboard')}</span>
              </Link>
            )}
          </div>
        </div>

        {/* Bottom section pushed down */}
        <div className="mt-auto pt-6 space-y-4">
          {/* Language toggle */}
          <div className="flex justify-center">
            <MobileLanguageToggle />
          </div>

          {/* CTA */}
          {user ? (
            <Button
              onClick={onAuthClick}
              className="w-full py-5 text-base font-semibold bg-palette-orange hover:bg-palette-orange/90 text-white rounded-xl"
            >
              {t('signOut')}
            </Button>
          ) : (
            <Link
              href="/login"
              onClick={onClose}
              className="flex items-center justify-center w-full py-3.5 text-base font-semibold bg-palette-orange hover:bg-palette-orange/90 text-white rounded-xl"
            >
              {t('signIn')}
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

interface HeaderProps {
  onSignIn?: () => void;
}

export function Header({
  onSignIn
}: HeaderProps) {
  const { user, logout } = useAuth();
  const router = useRouter();
  const t = useTranslations('navigation');
  const tFooter = useTranslations('landing.footer');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [socialsOpen, setSocialsOpen] = useState(false);
  const [featuresOpen, setFeaturesOpen] = useState(false);
  // Body scroll lock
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

  return (
    <>
    <header className="fixed top-0 left-0 right-0 z-50 shadow-sm backdrop-blur-sm bg-palette-dark/95">
      <div className="absolute bottom-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-palette-orange/30 to-transparent blur-[0.5px]"></div>
      <div className="container mx-auto px-4 md:px-6 py-4">
        <div className="flex items-center justify-between">
          {/* Left: Logo */}
          <Link
            href="/"
            className="flex items-center gap-2 md:gap-3 hover:opacity-80 transition-opacity duration-200"
            onClick={() => mobileMenuOpen && closeMobileMenu()}
          >
            <div className="flex items-center justify-center flex-shrink-0">
              <Image
                src="/logo.svg"
                alt="Antwork Logo"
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
              <span className="logo-fallback hidden text-palette-cream font-bold text-sm">A</span>
            </div>
            <span className="text-xl md:text-2xl font-bold text-palette-cream">
              {process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'}
            </span>
          </Link>

          {/* Right: Desktop Navigation */}
          <div className="hidden md:flex items-center gap-4">
            <LanguageSwitcher />
            {/* Features dropdown */}
            <div
              className="relative"
              onMouseEnter={() => setFeaturesOpen(true)}
              onMouseLeave={() => setFeaturesOpen(false)}
            >
              <button
                className={cn(
                  buttonVariants({ variant: "ghost" }),
                  "hover:bg-[#383838] dark:hover:bg-[#383838] hover:text-palette-cream text-palette-cream flex items-center gap-1"
                )}
              >
                {t('featuresMenu')}
                <ChevronDown className={cn("w-4 h-4 transition-transform", featuresOpen && "rotate-180")} />
              </button>
              {featuresOpen && (
                <div className="absolute top-full -left-4 pt-2 w-[340px] z-50">
                  <div className="bg-palette-dark-lighter border border-palette-cream/10 rounded-xl shadow-2xl shadow-black/40 p-1.5">
                    {features.map((feature) => {
                      const Icon = feature.icon;
                      return (
                        <Link
                          key={feature.slug}
                          href={`/features/${feature.slug}`}
                          className="group flex items-start gap-3.5 px-3.5 py-3 rounded-lg hover:bg-palette-cream/[0.06] transition-colors"
                        >
                          <div className="mt-0.5 w-8 h-8 rounded-lg bg-palette-orange/10 flex items-center justify-center flex-shrink-0 group-hover:bg-palette-orange/15 transition-colors">
                            <Icon className="w-4 h-4 text-palette-orange" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-palette-cream">{t(feature.nameKey)}</div>
                            <div className="text-xs text-palette-cream/45 mt-0.5 leading-snug">{t(feature.descKey)}</div>
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
            {/* Socials dropdown */}
            <div
              className="relative"
              onMouseEnter={() => setSocialsOpen(true)}
              onMouseLeave={() => setSocialsOpen(false)}
            >
              <button
                className={cn(
                  buttonVariants({ variant: "ghost" }),
                  "hover:bg-[#383838] dark:hover:bg-[#383838] hover:text-palette-cream text-palette-cream flex items-center gap-1"
                )}
              >
                {t('platformsMenu')}
                <ChevronDown className={cn("w-4 h-4 transition-transform", socialsOpen && "rotate-180")} />
              </button>
              {socialsOpen && (
                <div className="absolute top-full -left-4 pt-2 w-[320px] z-50">
                  <div className="bg-palette-dark-lighter border border-palette-cream/10 rounded-xl shadow-2xl shadow-black/40 p-1.5">
                    <div className="grid grid-cols-2 gap-0.5">
                      {platforms.map((platform) => (
                        <Link
                          key={platform.slug}
                          href={`/platforms/${platform.slug}`}
                          className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm text-palette-cream/70 hover:text-palette-cream hover:bg-palette-cream/[0.06] transition-colors"
                        >
                          <Image
                            src={platform.logo}
                            alt={platform.name}
                            width={18}
                            height={18}
                            className={`object-contain flex-shrink-0 ${platform.useGray ? 'brightness-0 invert opacity-70' : ''}`}
                            unoptimized={platform.isWebp}
                          />
                          <span>{platform.name}</span>
                        </Link>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
            <Link
              href="/pricing"
              className={cn(
                buttonVariants({ variant: "ghost" }),
                "hover:bg-[#383838] dark:hover:bg-[#383838] hover:text-palette-cream text-palette-cream"
              )}
            >
              {t('pricing')}
            </Link>
            {user && (
              <Link
                href="/home"
                className={cn(
                  buttonVariants({ variant: "ghost" }),
                  "hover:bg-[#383838] dark:hover:bg-[#383838] hover:text-palette-cream text-palette-cream"
                )}
              >
                {t('dashboard')}
              </Link>
            )}
            {user ? (
              <Button
                variant="ghost"
                onClick={handleAuthClick}
                className="hover:bg-[#383838] dark:hover:bg-[#383838] hover:text-palette-cream text-palette-cream"
              >
                {t('signOut')}
              </Button>
            ) : (
              <Link
                href="/login"
                className={cn(
                  buttonVariants({ variant: "ghost" }),
                  "hover:bg-[#383838] dark:hover:bg-[#383838] hover:text-palette-cream text-palette-cream"
                )}
              >
                {t('signIn')}
              </Link>
            )}
          </div>

          {/* Right: Mobile Hamburger */}
          <button
            className="md:hidden p-2 hover:bg-[#383838] dark:hover:bg-[#383838] rounded-lg transition-colors relative z-50"
            onClick={() => mobileMenuOpen ? closeMobileMenu() : setMobileMenuOpen(true)}
            aria-label="Toggle menu"
          >
            <div className="relative w-6 h-6">
              <Menu
                className={cn(
                  "w-6 h-6 text-palette-cream absolute inset-0 transition-all duration-300",
                  mobileMenuOpen ? "opacity-0 rotate-90 scale-75" : "opacity-100 rotate-0 scale-100"
                )}
              />
              <X
                className={cn(
                  "w-6 h-6 text-palette-cream absolute inset-0 transition-all duration-300",
                  mobileMenuOpen ? "opacity-100 rotate-0 scale-100" : "opacity-0 -rotate-90 scale-75"
                )}
              />
            </div>
          </button>
        </div>
      </div>

    </header>

      {/* Mobile Full-Screen Overlay - outside header because backdrop-blur creates a containing block for fixed children */}
      {mobileMenuOpen && (
        <MobileMenu
          user={user}
          t={t}
          tFooter={tFooter}
          features={features}
          platforms={platforms}
          onClose={closeMobileMenu}
          onAuthClick={handleAuthClick}
        />
      )}
    </>
  );
}
