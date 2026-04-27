'use client'

import React from 'react'
import Image from 'next/image'
import { Link } from '@/i18n/routing'
import { useRouter } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { useTranslations } from 'next-intl'
import { ArrowRight } from 'lucide-react'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'

const platforms = [
  {
    name: 'LinkedIn',
    slug: 'linkedin',
    logo: '/linkedin-logo.svg',
    descKey: 'list.linkedin' as const,
  },
  {
    name: 'X / Twitter',
    slug: 'x',
    logo: '/x-logo.svg',
    descKey: 'list.x' as const,
  },
  {
    name: 'Instagram',
    slug: 'instagram',
    logo: '/Instagram_logo_2022.svg.webp',
    unoptimized: true,
    descKey: 'list.instagram' as const,
  },
  {
    name: 'Facebook',
    slug: 'facebook',
    logo: '/facebook-logo.svg',
    descKey: 'list.facebook' as const,
  },
  {
    name: 'YouTube',
    slug: 'youtube',
    logo: '/youtube-logo.svg',
    descKey: 'list.youtube' as const,
  },
  {
    name: 'TikTok',
    slug: 'tiktok',
    logo: '/tiktok-logo.svg',
    descKey: 'list.tiktok' as const,
  },
  {
    name: 'Threads',
    slug: 'threads',
    logo: '/threads-white-icon.webp',
    unoptimized: true,
    descKey: 'list.threads' as const,
  },
  {
    name: 'Pinterest',
    slug: 'pinterest',
    logo: '/pinterest-logo.svg',
    descKey: 'list.pinterest' as const,
  },
]

export function SocialsHubPage() {
  const router = useRouter()
  const { user } = useAuth()
  const t = useTranslations('publicSocials')

  const handleCTA = () => {
    router.push(user ? '/home' : '/login')
  }

  return (
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen">
      <LandingHeader />

      {/* Hero */}
      <section className="py-16 sm:py-20 px-4 sm:px-8 text-center">
        <div className="max-w-3xl mx-auto space-y-4">
          <span className="font-sans text-[11px] font-semibold text-palette-orange bg-[#FAF7F1] border border-[#E5E2DC] px-4 py-1.5 inline-block">
            {'// '}{String(t('hub.label')).toLowerCase()}
          </span>
          <h1 className="font-sans text-3xl sm:text-4xl font-bold text-[#1A1A1A]">
            {String(t('hub.title')).toLowerCase()}
          </h1>
          <p className="font-sans text-sm text-[#777777] whitespace-pre-line">
            {String(t('hub.subtitle')).toLowerCase()}
          </p>

          {/* Logo strip */}
          <div className="flex flex-wrap justify-center gap-3 pt-4">
            {platforms.map((p) => (
              <Link
                key={p.slug}
                href={`/socials/${p.slug}`}
                className="w-12 h-12 bg-[#FAF7F1] border border-[#E5E2DC] flex items-center justify-center hover:border-palette-orange/30 transition-colors"
              >
                <Image
                  src={p.logo}
                  alt={p.name}
                  width={22}
                  height={22}
                  className="object-contain"
                  unoptimized={p.unoptimized}
                />
              </Link>
            ))}
          </div>
        </div>
      </section>

      <div className="h-px bg-[#E5E2DC]" />

      {/* Platform cards grid */}
      <section className="py-12 sm:py-16 px-4 sm:px-8">
        <div className="max-w-6xl mx-auto">
          <div className="flex items-center justify-center gap-2 mb-10">
            <span className="font-sans text-palette-orange text-sm font-bold">{'>'}</span>
            <span className="font-sans text-[15px] font-bold text-[#1A1A1A]">all platforms</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {platforms.map((p) => (
              <Link
                key={p.slug}
                href={`/socials/${p.slug}`}
                className="flex flex-col gap-3 p-6 bg-[#FAF7F1] border border-[#E5E2DC] hover:border-palette-orange/30 transition-colors group"
              >
                <Image
                  src={p.logo}
                  alt={p.name}
                  width={36}
                  height={36}
                  className="object-contain w-9 h-9"
                  unoptimized={p.unoptimized}
                />
                <h3 className="font-sans text-[14px] font-bold text-[#1A1A1A] group-hover:text-palette-orange transition-colors">
                  {p.name.toLowerCase()}
                </h3>
                <p className="font-sans text-xs text-[#777777] leading-relaxed">
                  {String(t(p.descKey)).toLowerCase()}
                </p>
                <span className="font-sans text-[11px] font-semibold text-palette-orange mt-auto">
                  {String(t('learnMore')).toLowerCase()} {'>>'}
                </span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <div className="h-px bg-[#E5E2DC]" />

      {/* Final CTA */}
      <section className="py-16 sm:py-20 px-4 sm:px-8">
        <div className="max-w-3xl mx-auto text-center space-y-4">
          <span className="font-sans text-[11px] font-semibold text-palette-orange bg-[#FAF7F1] border border-[#E5E2DC] px-4 py-1.5 inline-block">
            {'// ready'}
          </span>
          <h2 className="font-sans text-2xl sm:text-3xl font-bold text-[#1A1A1A]">
            {String(t('hub.ctaTitle')).toLowerCase()}
          </h2>
          <p className="font-sans text-sm text-[#777777]">
            {String(t('hub.ctaSubtitle')).toLowerCase()}
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
            <button
              onClick={handleCTA}
              className="inline-flex items-center gap-2 px-7 py-3 bg-palette-orange text-[#0A0A0A] font-sans text-[13px] font-semibold hover:bg-palette-orange/90 transition-colors"
            >
              {`$ ${String(t('hub.ctaStart')).toLowerCase()}`}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <Link
              href="/docs"
              className="inline-flex items-center gap-2 px-7 py-3 border border-[#E5E2DC] bg-[#FAF7F1] text-[#1A1A1A] font-sans text-[13px] font-semibold hover:border-palette-orange/30 transition-colors"
            >
              {String(t('hub.ctaDocs')).toLowerCase()}
            </Link>
          </div>
        </div>
      </section>

      <LandingFooter />
    </div>
  )
}
