'use client'

import React from 'react'
import Image from 'next/image'
import { Link } from '@/i18n/routing'
import { useRouter } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { useTranslations } from 'next-intl'
import { ArrowLeft, Send, Calendar, BarChart3, PenTool, ImageIcon, Users } from 'lucide-react'

interface PlatformSpec {
  label: string
  value: string
}

interface Feature {
  icon: 'publish' | 'schedule' | 'analytics' | 'ai' | 'media' | 'multi'
  title: string
  description: string
}

interface OtherPlatform {
  name: string
  href: string
  logo: string
  invert?: boolean
  unoptimized?: boolean
}

interface SocialPageProps {
  platformName: string
  platformLogo: string
  platformLogoInvert?: boolean
  platformLogoUnoptimized?: boolean
  title: string
  subtitle: string
  features: Feature[]
  steps: { title: string; description: string }[]
  specs: PlatformSpec[]
  otherPlatforms: OtherPlatform[]
}

const featureIcons = {
  publish: Send,
  schedule: Calendar,
  analytics: BarChart3,
  ai: PenTool,
  media: ImageIcon,
  multi: Users,
}

export function SocialPageTemplate({
  platformName,
  platformLogo,
  platformLogoInvert,
  platformLogoUnoptimized,
  title,
  subtitle,
  features,
  steps,
  specs,
  otherPlatforms,
}: SocialPageProps) {
  const router = useRouter()
  const { user } = useAuth()
  const t = useTranslations('publicSocials.template')

  const handleCTA = () => {
    router.push(user ? '/home' : '/login')
  }

  return (
    <div className="bg-[#0A0A0A] min-h-screen">
      {/* Hero */}
      <section className="flex flex-col items-center px-6 md:px-16 pt-32 md:pt-40 pb-16 gap-5">
        <Link href="/socials" className="flex items-center gap-1.5 font-jetbrains text-xs text-[#666] hover:text-[#999] transition-colors lowercase">
          <ArrowLeft className="w-3.5 h-3.5" />
          {t('allPlatforms')}
        </Link>

        <Image
          src={platformLogo}
          alt={platformName}
          width={80}
          height={80}
          className={`object-contain w-20 h-20 ${platformLogoInvert ? 'brightness-0 invert' : ''}`}
          unoptimized={platformLogoUnoptimized}
        />

        <h1 className="font-jetbrains text-3xl sm:text-4xl md:text-[48px] font-bold text-[#FAFAFA] lowercase leading-[1.15] text-center max-w-[900px]">
          {title}
        </h1>
        <p className="font-ibm-plex text-base md:text-lg text-[#6B7280] text-center max-w-[700px] leading-relaxed whitespace-pre-line">
          {subtitle}
        </p>

        <div className="flex flex-col sm:flex-row items-center gap-4 pt-3">
          <button
            onClick={handleCTA}
            className="inline-flex items-center px-8 py-3.5 bg-palette-orange font-jetbrains text-sm font-medium text-[#0A0A0A] lowercase hover:bg-palette-orange/90 transition-colors"
          >
            {t('ctaStart')}
          </button>
          <Link
            href={`/docs`}
            className="inline-flex items-center px-8 py-3.5 border border-[#2a2a2a] font-jetbrains text-sm text-[#FAFAFA] lowercase hover:border-[#3a3a3a] transition-colors"
          >
            {t('ctaDocs')}
          </Link>
        </div>
      </section>

      {/* Features */}
      <section className="flex flex-col items-center px-6 md:px-16 py-20 gap-10 border-t border-[#1a1a1a]">
        <span className="font-jetbrains text-xs text-palette-orange tracking-wider lowercase">{'// '}{t('featuresLabel')}</span>
        <h2 className="font-jetbrains text-2xl md:text-[32px] font-bold text-[#FAFAFA] lowercase text-center">
          {t('featuresTitle', { platform: platformName.toLowerCase() })}
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 w-full max-w-[1312px]">
          {features.map((f, i) => {
            const Icon = featureIcons[f.icon]
            return (
              <div key={i} className="flex flex-col gap-3 p-7 bg-[#0F0F0F] border border-[#1a1a1a] hover:border-[#2a2a2a] transition-colors">
                <Icon className="w-[22px] h-[22px] text-palette-orange" />
                <h3 className="font-jetbrains text-sm font-semibold text-[#FAFAFA] lowercase">{f.title}</h3>
                <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed lowercase">{f.description}</p>
              </div>
            )
          })}
        </div>
      </section>

      {/* How it works */}
      <section className="flex flex-col items-center px-6 md:px-16 py-20 gap-10 border-t border-[#1a1a1a] bg-[#0F0F0F]">
        <span className="font-jetbrains text-xs text-palette-orange tracking-wider lowercase">{'// '}{t('howLabel')}</span>
        <h2 className="font-jetbrains text-2xl md:text-[32px] font-bold text-[#FAFAFA] lowercase text-center">
          {t('howTitle', { platform: platformName.toLowerCase() })}
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 w-full max-w-[1312px]">
          {steps.map((step, i) => (
            <div key={i} className="flex flex-col items-center gap-4 p-8 border border-[#1a1a1a] text-center">
              <div className="w-10 h-10 rounded-full bg-palette-orange flex items-center justify-center">
                <span className="font-jetbrains text-base font-bold text-[#0A0A0A]">{i + 1}</span>
              </div>
              <h3 className="font-jetbrains text-sm font-semibold text-[#FAFAFA] lowercase">{step.title}</h3>
              <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed lowercase">{step.description}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Platform specs */}
      <section className="flex flex-col items-center px-6 md:px-16 py-20 gap-10 border-t border-[#1a1a1a]">
        <span className="font-jetbrains text-xs text-palette-orange tracking-wider lowercase">{'// '}{t('specsLabel')}</span>
        <h2 className="font-jetbrains text-2xl md:text-[32px] font-bold text-[#FAFAFA] lowercase text-center">
          {t('specsTitle', { platform: platformName.toLowerCase() })}
        </h2>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 w-full max-w-[1312px]">
          {specs.map((spec, i) => (
            <div key={i} className="flex flex-col gap-1 p-5 bg-[#0F0F0F] border border-[#1a1a1a]">
              <span className="font-jetbrains text-[11px] text-[#6B7280] lowercase">{spec.label}</span>
              <span className="font-jetbrains text-xl md:text-2xl font-bold text-[#FAFAFA]">{spec.value}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Other platforms */}
      <section className="flex flex-col items-center px-6 md:px-16 py-16 gap-8 border-t border-[#1a1a1a]">
        <h2 className="font-jetbrains text-lg md:text-xl font-semibold text-[#FAFAFA] lowercase text-center">
          {t('otherTitle', { count: otherPlatforms.length })}
        </h2>
        <p className="font-ibm-plex text-sm text-[#6B7280] text-center max-w-[600px] leading-relaxed lowercase">
          {t('otherSubtitle')}
        </p>
        <div className="flex flex-wrap justify-center gap-5">
          {otherPlatforms.map((p) => (
            <Link
              key={p.name}
              href={p.href}
              className="flex flex-col items-center justify-center gap-1.5 w-14 h-14 rounded-[14px] bg-[#111] border border-[#222] hover:border-[#444] transition-colors group"
            >
              <Image
                src={p.logo}
                alt={p.name}
                width={22}
                height={22}
                className={`object-contain opacity-60 group-hover:opacity-100 transition-opacity ${p.invert ? 'brightness-0 invert' : ''}`}
                unoptimized={p.unoptimized}
              />
              <span className="font-jetbrains text-[7px] text-[#666] group-hover:text-[#999] transition-colors">{p.name}</span>
            </Link>
          ))}
        </div>
      </section>

      {/* Final CTA */}
      <section className="flex flex-col items-center px-6 md:px-16 py-20 gap-6 border-t border-[#1a1a1a]" style={{ background: 'linear-gradient(180deg, rgba(255,109,31,0.04) 0%, #0A0A0A 100%)' }}>
        <h2 className="font-jetbrains text-2xl md:text-[28px] font-bold text-[#FAFAFA] lowercase text-center">
          {t('ctaTitle', { platform: platformName.toLowerCase() })}
        </h2>
        <p className="font-ibm-plex text-sm text-[#6B7280] text-center lowercase">
          {t('ctaSubtitle')}
        </p>
        <div className="flex flex-col sm:flex-row items-center gap-4 pt-2">
          <button
            onClick={handleCTA}
            className="inline-flex items-center px-8 py-3.5 bg-palette-orange font-jetbrains text-sm font-medium text-[#0A0A0A] lowercase hover:bg-palette-orange/90 transition-colors"
          >
            {t('ctaStart')}
          </button>
          <Link
            href={`/docs`}
            className="inline-flex items-center px-8 py-3.5 border border-[#2a2a2a] font-jetbrains text-sm text-[#FAFAFA] lowercase hover:border-[#3a3a3a] transition-colors"
          >
            {t('ctaDocsplatform', { platform: platformName.toLowerCase() })}
          </Link>
        </div>
      </section>
    </div>
  )
}
