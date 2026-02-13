'use client';

import React, { useState } from 'react';
import { Button, buttonVariants } from '@/components/ui/button';
import Image from 'next/image';
import { useAuth } from '@/components/auth/auth-context';
import { Link, useRouter } from '@/i18n/routing';
import { useTranslations } from 'next-intl';
import { Menu, X, ChevronDown, Sparkles, Zap, Calendar, Megaphone } from 'lucide-react';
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
  const [socialsOpen, setSocialsOpen] = useState(false);
  const [featuresOpen, setFeaturesOpen] = useState(false);
  const [mobileSocialsOpen, setMobileSocialsOpen] = useState(false);
  const [mobileFeaturesOpen, setMobileFeaturesOpen] = useState(false);
  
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
    <header className="fixed top-0 left-0 right-0 z-50 shadow-sm backdrop-blur-sm bg-palette-dark/95">
      <div className="absolute bottom-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-palette-orange/30 to-transparent blur-[0.5px]"></div>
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
          
          {/* Right: Desktop Navigation - Critical links always rendered for SEO */}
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
                <div className="absolute top-full left-0 pt-1 w-56 z-50">
                  <div className="bg-palette-dark-lighter border border-palette-cream/10 rounded-md shadow-lg p-2">
                  <div className="space-y-1">
                    {[
                      { nameKey: 'featureBrandDna' as const, slug: 'brand-dna', icon: Sparkles },
                      { nameKey: 'featureAiContent' as const, slug: 'ai-content', icon: Zap },
                      { nameKey: 'featureCampaigns' as const, slug: 'campaigns', icon: Megaphone },
                      { nameKey: 'featureScheduling' as const, slug: 'scheduling', icon: Calendar },
                    ].map((feature) => {
                      const Icon = feature.icon;
                      return (
                        <Link
                          key={feature.slug}
                          href={`/features/${feature.slug}`}
                          className="flex items-center gap-3 px-3 py-2 text-sm text-palette-cream/70 hover:text-palette-cream hover:bg-[#383838] dark:hover:bg-[#383838] rounded-md transition-colors"
                        >
                          <Icon className="w-5 h-5 text-palette-orange flex-shrink-0" />
                          <span>{t(feature.nameKey)}</span>
                        </Link>
                      );
                    })}
                  </div>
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
                <div className="absolute top-full left-0 pt-1 w-56 z-50">
                  <div className="bg-palette-dark-lighter border border-palette-cream/10 rounded-md shadow-lg p-2">
                  <div className="space-y-1">
                    {[
                      { name: 'LinkedIn', slug: 'linkedin', logo: '/linkedin-logo.svg', isWebp: false, useGray: false },
                      { name: 'Instagram', slug: 'instagram', logo: '/instagram-logo.png', isWebp: false, useGray: false },
                      { name: 'X', slug: 'x', logo: '/x-logo.svg', isWebp: false, useGray: true },
                      { name: 'Facebook', slug: 'facebook', logo: '/facebook-logo.svg', isWebp: false, useGray: false },
                      { name: 'YouTube', slug: 'youtube', logo: '/youtube-logo.svg', isWebp: false, useGray: false },
                      { name: 'TikTok', slug: 'tiktok', logo: '/tiktok-logo.svg', isWebp: false, useGray: true },
                      { name: 'Pinterest', slug: 'pinterest', logo: '/pinterest-logo.svg', isWebp: false, useGray: false },
                      { name: 'Threads', slug: 'threads', logo: '/threads-logo.webp', isWebp: true, useGray: false },
                    ].map((platform) => (
                      <Link
                        key={platform.slug}
                        href={`/platforms/${platform.slug}`}
                        className="flex items-center gap-3 px-3 py-2 text-sm text-palette-cream/70 hover:text-palette-cream hover:bg-[#383838] dark:hover:bg-[#383838] rounded-md transition-colors"
                      >
                        <Image
                          src={platform.logo}
                          alt={platform.name}
                          width={20}
                          height={20}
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
            {/* Always render pricing link for SEO */}
            <Link 
              href="/pricing"
              className={cn(
                buttonVariants({ variant: "ghost" }),
                "hover:bg-[#383838] dark:hover:bg-[#383838] hover:text-palette-cream text-palette-cream"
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
                  "hover:bg-[#383838] dark:hover:bg-[#383838] hover:text-palette-cream text-palette-cream"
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
            className="md:hidden p-2 hover:bg-[#383838] dark:hover:bg-[#383838] rounded-lg transition-colors"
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
          {/* Critical SEO links - always in HTML */}
          {/* Features dropdown */}
          <div className="px-2 pb-3 mb-3 border-b border-palette-cream/10 shadow-sm">
            <button
              onClick={() => setMobileFeaturesOpen(!mobileFeaturesOpen)}
              className={cn(
                buttonVariants({ variant: "ghost" }),
                "w-full justify-between hover:bg-[#383838] dark:hover:bg-[#383838] hover:text-palette-cream text-palette-cream px-3"
              )}
            >
              <span className="text-palette-cream">{t('featuresMenu')}</span>
              <ChevronDown className={cn("w-4 h-4 transition-transform text-palette-cream", mobileFeaturesOpen && "rotate-180")} />
            </button>
            {mobileFeaturesOpen && (
              <div className="pl-4 space-y-1 mt-1">
                {[
                  { nameKey: 'featureBrandDna' as const, slug: 'brand-dna', icon: Sparkles },
                  { nameKey: 'featureAiContent' as const, slug: 'ai-content', icon: Zap },
                  { nameKey: 'featureCampaigns' as const, slug: 'campaigns', icon: Megaphone },
                  { nameKey: 'featureScheduling' as const, slug: 'scheduling', icon: Calendar },
                ].map((feature) => {
                  const Icon = feature.icon;
                  return (
                    <Link
                      key={feature.slug}
                      href={`/features/${feature.slug}`}
                      onClick={() => {
                        setMobileMenuOpen(false);
                        setMobileFeaturesOpen(false);
                      }}
                      className={cn(
                        buttonVariants({ variant: "ghost" }),
                        "w-full justify-start hover:bg-[#383838] dark:hover:bg-[#383838] hover:text-palette-cream text-palette-cream pl-6 flex items-center gap-3"
                      )}
                    >
                      <Icon className="w-5 h-5 text-palette-orange flex-shrink-0" />
                      <span>{t(feature.nameKey)}</span>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
          {/* Socials dropdown */}
          <div className="px-2 pb-3 mb-3 border-b border-palette-cream/10 shadow-sm">
            <button
              onClick={() => setMobileSocialsOpen(!mobileSocialsOpen)}
              className={cn(
                buttonVariants({ variant: "ghost" }),
                "w-full justify-between hover:bg-[#383838] dark:hover:bg-[#383838] hover:text-palette-cream text-palette-cream px-3"
              )}
            >
              <span className="text-palette-cream">{t('platformsMenu')}</span>
              <ChevronDown className={cn("w-4 h-4 transition-transform text-palette-cream", mobileSocialsOpen && "rotate-180")} />
            </button>
            {mobileSocialsOpen && (
              <div className="pl-4 space-y-1 mt-1">
                {[
                  { name: 'LinkedIn', slug: 'linkedin', logo: '/linkedin-logo.svg', isWebp: false, useGray: false },
                  { name: 'Instagram', slug: 'instagram', logo: '/instagram-logo.png', isWebp: false, useGray: false },
                  { name: 'X', slug: 'x', logo: '/x-logo.svg', isWebp: false, useGray: true },
                  { name: 'Facebook', slug: 'facebook', logo: '/facebook-logo.svg', isWebp: false, useGray: false },
                  { name: 'YouTube', slug: 'youtube', logo: '/youtube-logo.svg', isWebp: false, useGray: false },
                  { name: 'TikTok', slug: 'tiktok', logo: '/tiktok-logo.svg', isWebp: false, useGray: true },
                  { name: 'Pinterest', slug: 'pinterest', logo: '/pinterest-logo.svg', isWebp: false, useGray: false },
                  { name: 'Threads', slug: 'threads', logo: '/threads-logo.webp', isWebp: true, useGray: false },
                ].map((platform) => (
                  <Link
                    key={platform.slug}
                    href={`/platforms/${platform.slug}`}
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setMobileSocialsOpen(false);
                    }}
                    className={cn(
                      buttonVariants({ variant: "ghost" }),
                      "w-full justify-start hover:bg-[#383838] dark:hover:bg-[#383838] hover:text-palette-cream text-palette-cream pl-6 flex items-center gap-3"
                    )}
                  >
                    <Image
                      src={platform.logo}
                      alt={platform.name}
                      width={20}
                      height={20}
                      className={`object-contain flex-shrink-0 ${platform.useGray ? 'brightness-0 invert opacity-70' : ''}`}
                      unoptimized={platform.isWebp}
                    />
                    <span>{platform.name}</span>
                  </Link>
                ))}
              </div>
            )}
          </div>
          <Link 
            href="/pricing"
            onClick={() => setMobileMenuOpen(false)} 
            className={cn(
              buttonVariants({ variant: "ghost" }),
              "w-full justify-start hover:bg-[#383838] dark:hover:bg-[#383838] hover:text-palette-cream text-palette-cream px-3"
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
                "w-full justify-start hover:bg-[#383838] dark:hover:bg-[#383838] hover:text-palette-cream text-palette-cream px-3"
              )}
            >
              {t('dashboard')}
            </Link>
          )}
          {user ? (
            <Button 
              variant="ghost" 
              onClick={handleAuthClick} 
              className="w-full justify-start hover:bg-[#383838] dark:hover:bg-[#383838] hover:text-palette-cream text-palette-cream px-3"
            >
              {t('signOut')}
            </Button>
          ) : (
            <Link 
              href="/login"
              onClick={() => setMobileMenuOpen(false)} 
              className={cn(
                buttonVariants({ variant: "ghost" }),
                "w-full justify-start hover:bg-[#383838] dark:hover:bg-[#383838] hover:text-palette-cream text-palette-cream px-3"
              )}
            >
              {t('signIn')}
            </Link>
          )}
          {/* Language Switcher - moved below Sign In */}
          <div className="px-2 pt-2">
            <LanguageSwitcher />
          </div>
        </div>
      </div>
    </header>
  );
} 
