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
  { name: 'LinkedIn', slug: 'linkedin', logo: '/linkedin-logo.svg', descKey: 'list.linkedin' as const },
  { name: 'X', slug: 'x', logo: '/x-logo.svg', descKey: 'list.x' as const },
  { name: 'Instagram', slug: 'instagram', logo: '/Instagram_logo_2022.svg.webp', unoptimized: true, descKey: 'list.instagram' as const },
  { name: 'Facebook', slug: 'facebook', logo: '/facebook-logo.svg', descKey: 'list.facebook' as const },
  { name: 'YouTube', slug: 'youtube', logo: '/youtube-logo.svg', descKey: 'list.youtube' as const },
  { name: 'TikTok', slug: 'tiktok', logo: '/tiktok-logo.svg', descKey: 'list.tiktok' as const },
  { name: 'Threads', slug: 'threads', logo: '/threads-white-icon.webp', unoptimized: true, descKey: 'list.threads' as const },
  { name: 'Pinterest', slug: 'pinterest', logo: '/pinterest-logo.svg', descKey: 'list.pinterest' as const },
]

function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="w-6 h-px bg-[#FF6D1F]" />
      <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#FF6D1F] uppercase">
        {children}
      </span>
    </div>
  )
}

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
      <section className="px-6 md:px-12 lg:px-[72px] pt-16 md:pt-24 pb-16 md:pb-20">
        <div className="max-w-4xl mx-auto flex flex-col gap-6 items-start">
          <Eyebrow>{t('hub.label')}</Eyebrow>
          <h1 className="font-playfair text-[40px] sm:text-[52px] md:text-[64px] font-semibold text-[#1A1A1A] tracking-[-0.025em] leading-[1.05]">
            {t('hub.title')}
          </h1>
          <p className="font-sans text-[16px] md:text-[17px] text-[#555555] leading-[1.65] max-w-2xl whitespace-pre-line">
            {t('hub.subtitle')}
          </p>
        </div>
      </section>

      {/* Platform grid */}
      <section className="px-6 md:px-12 lg:px-[72px] py-16 md:py-20 bg-[#FAF7F1] border-y border-[#E5E2DC]">
        <div className="max-w-6xl mx-auto flex flex-col gap-10">
          <div className="flex items-end justify-between flex-wrap gap-4">
            <div className="flex flex-col gap-3">
              <Eyebrow>{t('hub.allLabel')}</Eyebrow>
              <h2 className="font-playfair text-[28px] md:text-[36px] font-semibold text-[#1A1A1A] tracking-[-0.02em]">
                {t('hub.allHeadline')}
              </h2>
            </div>
            <span className="font-sans text-[12px] text-[#777777]">
              {t('hub.platformCount', { count: platforms.length })}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {platforms.map((p) => (
              <Link
                key={p.slug}
                href={`/socials/${p.slug}` as never}
                className="group flex flex-col gap-4 p-6 bg-[#FDFCF9] border border-[#E5E2DC] hover:border-[#FF6D1F] transition-colors"
              >
                <div className="flex items-center justify-between">
                  <Image
                    src={p.logo}
                    alt={p.name}
                    width={36}
                    height={36}
                    className="object-contain w-9 h-9"
                    unoptimized={p.unoptimized}
                  />
                  <ArrowRight className="w-4 h-4 text-[#777777] group-hover:text-[#FF6D1F] group-hover:translate-x-0.5 transition-all" />
                </div>
                <h3 className="font-playfair text-[20px] font-semibold text-[#1A1A1A] tracking-[-0.015em] group-hover:text-[#FF6D1F] transition-colors">
                  {p.name}
                </h3>
                <p className="font-sans text-[13px] text-[#555555] leading-[1.6]">
                  {t(p.descKey)}
                </p>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="px-6 md:px-12 lg:px-[72px] py-20 md:py-24">
        <div className="max-w-3xl mx-auto flex flex-col gap-5 items-center text-center">
          <Eyebrow>{t('hub.ctaLabel')}</Eyebrow>
          <h2 className="font-playfair text-[32px] md:text-[44px] font-semibold text-[#1A1A1A] tracking-[-0.02em] leading-[1.1]">
            {t('hub.ctaTitle')}
          </h2>
          <p className="font-sans text-[15px] md:text-[16px] text-[#555555] leading-[1.6] max-w-xl">
            {t('hub.ctaSubtitle')}
          </p>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-3">
            <button
              onClick={handleCTA}
              className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-[#1A1A1A] text-[#FDFCF9] font-sans text-[14px] font-semibold hover:bg-[#FF6D1F] transition-colors"
            >
              {t('hub.ctaStart')}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <Link
              href="/pricing"
              className="inline-flex items-center justify-center gap-2 px-6 py-3 border border-[#E5E2DC] bg-[#FDFCF9] text-[#1A1A1A] font-sans text-[14px] font-medium hover:bg-[#FAF7F1] transition-colors"
            >
              {t('hub.ctaPricing')}
            </Link>
          </div>
        </div>
      </section>

      <LandingFooter />
    </div>
  )
}
