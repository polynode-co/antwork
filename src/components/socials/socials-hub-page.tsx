'use client'

import React from 'react'
import Image from 'next/image'
import { Link } from '@/i18n/routing'
import { useRouter } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { useTranslations } from 'next-intl'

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
    invert: true,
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
    invert: true,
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
    <div className="bg-[#0A0A0A] min-h-screen">
      {/* Hero */}
      <section className="flex flex-col items-center px-6 md:px-16 pt-32 md:pt-40 pb-12 gap-5">
        <span className="font-jetbrains text-xs text-palette-orange tracking-wider lowercase">
          {'// '}{t('hub.label')}
        </span>

        <h1 className="font-jetbrains text-3xl sm:text-4xl md:text-[44px] font-bold text-[#FAFAFA] lowercase leading-[1.15] text-center max-w-[1000px]">
          {t('hub.title')}
        </h1>
        <p className="font-ibm-plex text-base md:text-lg text-[#6B7280] text-center max-w-[700px] leading-relaxed whitespace-pre-line">
          {t('hub.subtitle')}
        </p>

        {/* Logo strip */}
        <div className="flex flex-wrap justify-center gap-4 pt-4">
          {platforms.map((p) => (
            <Link
              key={p.slug}
              href={`/socials/${p.slug}`}
              className="w-[52px] h-[52px] rounded-xl bg-[#111] border border-[#222] flex items-center justify-center hover:border-[#444] transition-colors group"
            >
              <Image
                src={p.logo}
                alt={p.name}
                width={24}
                height={24}
                className={`object-contain opacity-60 group-hover:opacity-100 transition-opacity ${p.invert ? 'brightness-0 invert' : ''}`}
                unoptimized={p.unoptimized}
              />
            </Link>
          ))}
        </div>
      </section>

      {/* Platform cards grid */}
      <section className="px-6 md:px-16 py-12 border-t border-[#1a1a1a]">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 max-w-[1312px] mx-auto">
          {platforms.map((p) => (
            <Link
              key={p.slug}
              href={`/socials/${p.slug}`}
              className="flex flex-col gap-3.5 p-7 bg-[#0F0F0F] border border-[#1a1a1a] hover:border-[#2a2a2a] transition-colors group"
            >
              <Image
                src={p.logo}
                alt={p.name}
                width={40}
                height={40}
                className={`object-contain w-10 h-10 ${p.invert ? 'brightness-0 invert' : ''}`}
                unoptimized={p.unoptimized}
              />
              <h3 className="font-jetbrains text-base font-bold text-[#FAFAFA] lowercase group-hover:text-palette-orange transition-colors">
                {p.name.toLowerCase()}
              </h3>
              <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed lowercase">
                {t(p.descKey)}
              </p>
              <span className="font-jetbrains text-xs text-palette-orange lowercase">
                {t('learnMore')} {'>>'}
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* Final CTA */}
      <section
        className="flex flex-col items-center px-6 md:px-16 py-20 gap-6 border-t border-[#1a1a1a]"
        style={{ background: 'linear-gradient(180deg, rgba(255,109,31,0.04) 0%, #0A0A0A 100%)' }}
      >
        <h2 className="font-jetbrains text-2xl md:text-[28px] font-bold text-[#FAFAFA] lowercase text-center">
          {t('hub.ctaTitle')}
        </h2>
        <p className="font-ibm-plex text-sm text-[#6B7280] text-center lowercase">
          {t('hub.ctaSubtitle')}
        </p>
        <div className="flex flex-col sm:flex-row items-center gap-4 pt-2">
          <button
            onClick={handleCTA}
            className="inline-flex items-center px-8 py-3.5 bg-palette-orange font-jetbrains text-sm font-medium text-[#0A0A0A] lowercase hover:bg-palette-orange/90 transition-colors"
          >
            {t('hub.ctaStart')}
          </button>
          <Link
            href="/docs"
            className="inline-flex items-center px-8 py-3.5 border border-[#2a2a2a] font-jetbrains text-sm text-[#FAFAFA] lowercase hover:border-[#3a3a3a] transition-colors"
          >
            {t('hub.ctaDocs')}
          </Link>
        </div>
      </section>
    </div>
  )
}
