'use client'

import React, { useState } from 'react'
import Image from 'next/image'
import { Link, useRouter } from '@/i18n/routing'
import { useTranslations } from 'next-intl'
import {
  Menu,
  X,
  ArrowRight,
  LogOut,
  CreditCard,
  Workflow,
  Sparkles,
  CircleDollarSign,
  Users,
} from 'lucide-react'
import { cn, getInitials } from '@/lib/utils'
import { useAuth } from '@/components/auth/auth-context'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { LanguageSwitcher } from '@/components/ui/language-switcher'
import { raisedClass } from '@/components/ui/raised-button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'


export function LandingHeader() {
  const t = useTranslations('aiNative.header')
  const tNav = useTranslations('navigation')
  const [open, setOpen] = useState(false)
  const { user, userProfile, loading, logout } = useAuth()
  const router = useRouter()

  // Same glyphs the footer uses for the matching destinations, so a link means
  // the same thing at both ends of the page.
  const navLinks = [
    { href: '/#how-it-works', label: t('nav.howItWorks'), icon: Workflow },
    { href: '/#use-cases', label: t('nav.solutions'), icon: Users },
    { href: '/#features', label: t('nav.features'), icon: Sparkles },
    { href: '/pricing', label: t('nav.pricing'), icon: CircleDollarSign },
  ]

  const isAuthed = !loading && !!user
  const displayName = userProfile?.displayName || user?.displayName || 'User'
  const userEmail = user?.email || ''
  const avatarUrl = userProfile?.photoURL || user?.photoURL || ''

  const handleLogout = async () => {
    try {
      await logout()
      router.push('/')
    } catch (error) {
      // error-reporting: log-only — the redirect below runs either way, and the
      // session is cleared server-side on the next request.
      console.error('Logout error:', error)
      router.push('/')
    }
  }

  const dropdownItemClasses =
    'cursor-pointer font-sans text-[13px] rounded-none text-[#1A1A1A] dark:text-[#1A1A1A] focus:bg-[#FAF7F1] focus:text-[#1A1A1A] hover:bg-[#FAF7F1] dark:focus:bg-[#FAF7F1] dark:focus:text-[#1A1A1A] dark:hover:bg-[#FAF7F1] py-2.5 px-3.5 gap-2.5 [&_svg]:size-3.5 [&_svg]:text-[#6B6B6B] dark:[&_svg]:text-[#6B6B6B]'

  return (
    <header className="sticky top-0 z-50 w-full bg-white/90 backdrop-blur-md border-b border-[#E5E2DC]">
      <div className="flex items-center justify-between px-6 md:px-12 lg:px-[72px] py-4 md:py-5">
        {/* Logo — the ant sits bare, no tile. It is a silhouette with its own
            negative space, and boxing it just fought the mark. */}
        <Link href="/" className="flex items-center gap-3 group">
          <Image
            src="/logo.svg"
            alt="Antwork"
            width={48}
            height={48}
            className="w-12 h-12 shrink-0"
            priority
          />
          <span className="text-[24px] font-bold text-[#1A1A1A] tracking-[-0.02em]">
            Antwork
          </span>
        </Link>

        {/* Desktop nav */}
        <nav className="hidden md:flex items-center gap-7 lg:gap-8">
          {navLinks.map((link) => (
            <a
              key={link.label}
              href={link.href}
              className="group inline-flex items-center gap-2 font-sans text-[14px] font-medium text-[#1A1A1A] hover:text-[#FF6D1F] transition-colors"
            >
              <link.icon
                aria-hidden="true"
                strokeWidth={1.75}
                className="w-[15px] h-[15px] shrink-0 text-[#A8A29B] group-hover:text-[#FF6D1F] transition-colors"
              />
              {link.label}
            </a>
          ))}
        </nav>

        {/* Desktop actions */}
        <div className="hidden md:flex items-center gap-5">
          <LanguageSwitcher variant="cream" />
          <div className="w-px h-4 bg-[#E5E2DC]" />
          {isAuthed ? (
            <>
              <Link
                href="/home"
                className={raisedClass(
                  'primary',
                  'gap-2 px-5 py-2.5 text-[14px] font-semibold'
                )}
              >
                {t('goToApp')}
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    className="rounded-full focus:outline-none focus:ring-2 focus:ring-[#FF6D1F] focus:ring-offset-2 focus:ring-offset-white"
                    aria-label={displayName}
                  >
                    <Avatar className="h-9 w-9 border border-[#E5E2DC]">
                      {avatarUrl ? (
                        <AvatarImage src={avatarUrl} alt={displayName} />
                      ) : null}
                      <AvatarFallback className="bg-[#1A1A1A] text-[#FDFCF9] font-sans text-[12px] font-semibold">
                        {getInitials(displayName)}
                      </AvatarFallback>
                    </Avatar>
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  sideOffset={8}
                  className="w-64 rounded-none border border-[#E5E2DC] dark:border-[#E5E2DC] bg-[#FDFCF9] dark:bg-[#FDFCF9] text-[#1A1A1A] dark:text-[#1A1A1A] p-0 shadow-[0_18px_50px_-12px_rgba(26,26,26,0.18)]"
                >
                  <DropdownMenuLabel className="p-0 font-normal">
                    <div className="flex flex-col gap-2.5 px-3.5 pt-3.5 pb-3 border-b border-[#E5E2DC] bg-[#FAF7F1]">
                      <div className="flex items-center gap-2">
                        <span className="w-5 h-px bg-[#FF6D1F]" />
                        <span className="font-sans text-[10px] font-bold tracking-[0.25em] text-[#FF6D1F] uppercase">
                          Account
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <Avatar className="h-9 w-9 border border-[#E5E2DC]">
                          {avatarUrl ? (
                            <AvatarImage src={avatarUrl} alt={displayName} />
                          ) : null}
                          <AvatarFallback className="bg-[#1A1A1A] text-[#FDFCF9] font-sans text-[11px] font-semibold">
                            {getInitials(displayName)}
                          </AvatarFallback>
                        </Avatar>
                        <div className="grid flex-1 text-left leading-tight min-w-0">
                          <span className="truncate text-[15px] font-semibold text-[#1A1A1A] tracking-[-0.012em]">
                            {displayName}
                          </span>
                          {userEmail && (
                            <span className="truncate font-sans text-[11.5px] text-[#777777]">
                              {userEmail}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </DropdownMenuLabel>
                  <DropdownMenuGroup className="py-1.5">
                    <DropdownMenuItem
                      onClick={() => router.push('/billing')}
                      className={dropdownItemClasses}
                    >
                      <CreditCard />
                      {tNav('billing')}
                    </DropdownMenuItem>
                  </DropdownMenuGroup>
                  <DropdownMenuSeparator className="bg-[#E5E2DC] dark:bg-[#E5E2DC] my-0" />
                  <DropdownMenuItem
                    onClick={handleLogout}
                    className={cn(
                      dropdownItemClasses,
                      'my-1.5 hover:!text-[#B91C1C] focus:!text-[#B91C1C] dark:hover:!text-[#B91C1C] dark:focus:!text-[#B91C1C] [&_svg]:hover:!text-[#B91C1C] [&_svg]:focus:!text-[#B91C1C]'
                    )}
                  >
                    <LogOut />
                    {tNav('signOut')}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          ) : (
            <>
              <Link
                href="/login"
                className="font-sans text-[14px] font-medium text-[#1A1A1A] hover:text-[#FF6D1F] transition-colors"
              >
                {t('signIn')}
              </Link>
              <Link
                href="/connect"
                className={raisedClass(
                  'primary',
                  'gap-2 px-5 py-2.5 text-[14px] font-semibold'
                )}
              >
                {t('connectYourAi')}
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </>
          )}
        </div>

        {/* Mobile hamburger */}
        <button
          className="md:hidden p-2 text-[#1A1A1A]"
          onClick={() => setOpen((o) => !o)}
          aria-label={t('toggleMenu')}
        >
          {open ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
        </button>
      </div>

      {/* Mobile menu */}
      <div
        className={cn(
          'md:hidden overflow-hidden transition-[max-height] duration-300 ease-out border-t border-[#E5E2DC]',
          open ? 'max-h-[600px]' : 'max-h-0'
        )}
      >
        <div className="px-6 py-6 flex flex-col gap-1 bg-white">
          {navLinks.map((link) => (
            <a
              key={link.label}
              href={link.href}
              onClick={() => setOpen(false)}
              className="py-3 font-sans text-base text-[#1A1A1A] border-b border-[#E5E2DC]"
            >
              {link.label}
            </a>
          ))}

          <div className="flex items-center justify-center pt-4 pb-2">
            <LanguageSwitcher variant="cream" />
          </div>

          {isAuthed ? (
            <>
              <div className="flex items-center gap-3 mt-4 px-1 py-3 border-b border-[#E5E2DC]">
                <Avatar className="h-9 w-9 border border-[#E5E2DC]">
                  {avatarUrl ? (
                    <AvatarImage src={avatarUrl} alt={displayName} />
                  ) : null}
                  <AvatarFallback className="bg-[#1A1A1A] text-[#FDFCF9] font-sans text-[12px] font-semibold">
                    {getInitials(displayName)}
                  </AvatarFallback>
                </Avatar>
                <div className="grid flex-1 text-left leading-tight">
                  <span className="truncate font-sans text-[13px] font-semibold text-[#1A1A1A]">
                    {displayName}
                  </span>
                  {userEmail && (
                    <span className="truncate font-sans text-[11px] text-[#6B6B6B]">
                      {userEmail}
                    </span>
                  )}
                </div>
              </div>
              <Link
                href="/home"
                onClick={() => setOpen(false)}
                className={raisedClass(
                  'primary',
                  'mt-4 justify-center gap-2 px-5 py-3 text-[14px] font-semibold'
                )}
              >
                {t('goToApp')}
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
              <Link
                href="/billing"
                onClick={() => setOpen(false)}
                className="mt-2 inline-flex items-center justify-center gap-2 px-5 py-3 border border-[#E5E2DC] text-[#1A1A1A] text-[14px] font-medium"
              >
                <CreditCard className="w-3.5 h-3.5" />
                {tNav('billing')}
              </Link>
              <button
                onClick={() => {
                  setOpen(false)
                  handleLogout()
                }}
                className="mt-2 inline-flex items-center justify-center gap-2 px-5 py-3 text-[#B91C1C] text-[14px] font-medium"
              >
                <LogOut className="w-3.5 h-3.5" />
                {tNav('signOut')}
              </button>
            </>
          ) : (
            <>
              <Link
                href="/connect"
                onClick={() => setOpen(false)}
                className={raisedClass(
                  'primary',
                  'mt-4 justify-center gap-2 px-5 py-3 text-[14px] font-semibold'
                )}
              >
                {t('connectYourAi')}
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
              <Link
                href="/login"
                onClick={() => setOpen(false)}
                className="mt-2 inline-flex items-center justify-center px-5 py-3 border border-[#E5E2DC] text-[#1A1A1A] font-sans text-[14px] font-medium"
              >
                {t('signIn')}
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  )
}
