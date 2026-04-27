'use client'

import React, { useState } from 'react'
import Image from 'next/image'
import { Link } from '@/i18n/routing'
import { useTranslations } from 'next-intl'
import { Menu, X, ArrowRight } from 'lucide-react'
import { cn } from '@/lib/utils'

export function LandingHeader() {
  const t = useTranslations('aiNative.header')
  const [open, setOpen] = useState(false)

  const navLinks = [
    { href: '#how-it-works', label: t('nav.howItWorks') },
    { href: '#integrations', label: t('nav.integrations') },
    { href: '/pricing', label: t('nav.pricing') },
    { href: '#examples', label: t('nav.examples') },
    { href: '/blog', label: t('nav.changelog') },
  ]

  return (
    <header className="sticky top-0 z-50 w-full bg-[#FDFCF9]/90 backdrop-blur-md border-b border-[#E5E2DC]">
      <div className="flex items-center justify-between px-6 md:px-12 lg:px-[72px] py-4 md:py-5">
        {/* Logo */}
        <Link href="/" className="flex items-center gap-2.5 group">
          <Image
            src="/logo.svg"
            alt="Antwork"
            width={44}
            height={44}
            className="w-11 h-11"
            priority
          />
          <span className="font-playfair text-[22px] font-bold text-[#1A1A1A] tracking-tight">
            Antwork
          </span>
        </Link>

        {/* Desktop nav */}
        <nav className="hidden md:flex items-center gap-7 lg:gap-8">
          {navLinks.map((link) => (
            <a
              key={link.label}
              href={link.href}
              className="font-sans text-[14px] font-medium text-[#1A1A1A] hover:text-[#FF6D1F] transition-colors"
            >
              {link.label}
            </a>
          ))}
        </nav>

        {/* Desktop actions */}
        <div className="hidden md:flex items-center gap-5">
          <Link
            href="/login"
            className="font-sans text-[14px] font-medium text-[#1A1A1A] hover:text-[#FF6D1F] transition-colors"
          >
            {t('signIn')}
          </Link>
          <Link
            href="/login"
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#1A1A1A] text-[#FDFCF9] text-[14px] font-semibold hover:bg-[#FF6D1F] transition-colors"
          >
            {t('connectYourAi')}
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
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
          open ? 'max-h-[500px]' : 'max-h-0'
        )}
      >
        <div className="px-6 py-6 flex flex-col gap-1 bg-[#FDFCF9]">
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
          <Link
            href="/login"
            onClick={() => setOpen(false)}
            className="mt-4 inline-flex items-center justify-center gap-2 px-5 py-3 bg-[#1A1A1A] text-[#FDFCF9] text-[14px] font-semibold"
          >
            {t('connectYourAi')}
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>
    </header>
  )
}
