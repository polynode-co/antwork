'use client'

import React from 'react'
import Image from 'next/image'
import { Link } from '@/i18n/routing'
import { useRouter } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { useTranslations } from 'next-intl'
import { ArrowLeft, ArrowRight, Send, Calendar, BarChart3, PenTool, ImageIcon, Users } from 'lucide-react'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'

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
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen">
      <LandingHeader />

      {/* Hero */}
      <section className="py-16 sm:py-20 px-4 sm:px-8 text-center">
        <div className="max-w-3xl mx-auto space-y-4 flex flex-col items-center">
          <Link
            href="/socials"
            className="inline-flex items-center gap-1.5 font-sans text-[11px] text-[#777777] hover:text-[#1A1A1A] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            {String(t('allPlatforms')).toLowerCase()}
          </Link>

          <div className="w-16 h-16 bg-[#FAF7F1] border border-[#E5E2DC] flex items-center justify-center">
            <Image
              src={platformLogo}
              alt={platformName}
              width={36}
              height={36}
              className="object-contain w-9 h-9"
              unoptimized={platformLogoUnoptimized}
            />
          </div>

          <span className="font-sans text-[11px] font-semibold text-palette-orange bg-[#FAF7F1] border border-[#E5E2DC] px-4 py-1.5 inline-block">
            {`// ${platformName.toLowerCase()}`}
          </span>
          <h1 className="font-sans text-3xl sm:text-4xl font-bold text-[#1A1A1A]">
            {title.toLowerCase()}
          </h1>
          <p className="font-sans text-sm text-[#777777] whitespace-pre-line">
            {subtitle.toLowerCase()}
          </p>

          <div className="flex flex-col sm:flex-row items-center gap-3 pt-2">
            <button
              onClick={handleCTA}
              className="inline-flex items-center gap-2 px-7 py-3 bg-palette-orange text-[#0A0A0A] font-sans text-[13px] font-semibold hover:bg-palette-orange/90 transition-colors"
            >
              {`$ ${String(t('ctaStart')).toLowerCase()}`}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <Link
              href="/docs"
              className="inline-flex items-center gap-2 px-7 py-3 border border-[#E5E2DC] bg-[#FAF7F1] text-[#1A1A1A] font-sans text-[13px] font-semibold hover:border-palette-orange/30 transition-colors"
            >
              {String(t('ctaDocs')).toLowerCase()}
            </Link>
          </div>
        </div>
      </section>

      <div className="h-px bg-[#E5E2DC]" />

      {/* Features */}
      <section className="py-12 sm:py-16 px-4 sm:px-8">
        <div className="max-w-6xl mx-auto">
          <div className="flex items-center justify-center gap-2 mb-10">
            <span className="font-sans text-palette-orange text-sm font-bold">{'>'}</span>
            <span className="font-sans text-[15px] font-bold text-[#1A1A1A]">
              {String(t('featuresTitle', { platform: platformName.toLowerCase() })).toLowerCase()}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {features.map((f, i) => {
              const Icon = featureIcons[f.icon]
              return (
                <div
                  key={i}
                  className="flex flex-col gap-2.5 p-6 bg-[#FAF7F1] border border-[#E5E2DC] hover:border-palette-orange/30 transition-colors"
                >
                  <Icon className="w-5 h-5 text-palette-orange" />
                  <h3 className="font-sans text-[13px] font-bold text-[#1A1A1A]">
                    {f.title.toLowerCase()}
                  </h3>
                  <p className="font-sans text-xs text-[#777777] leading-relaxed">
                    {f.description.toLowerCase()}
                  </p>
                </div>
              )
            })}
          </div>
        </div>
      </section>

      <div className="h-px bg-[#E5E2DC]" />

      {/* How it works */}
      <section className="py-12 sm:py-16 px-4 sm:px-8">
        <div className="max-w-6xl mx-auto">
          <div className="flex items-center justify-center gap-2 mb-10">
            <span className="font-sans text-palette-orange text-sm font-bold">{'>'}</span>
            <span className="font-sans text-[15px] font-bold text-[#1A1A1A]">
              {String(t('howTitle', { platform: platformName.toLowerCase() })).toLowerCase()}
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {steps.map((step, i) => (
              <div
                key={i}
                className="flex flex-col gap-3 p-6 bg-[#FAF7F1] border border-[#E5E2DC]"
              >
                <span className="font-sans text-xs font-bold text-palette-orange">
                  {`0${i + 1}`}
                </span>
                <h3 className="font-sans text-[13px] font-bold text-[#1A1A1A]">
                  {step.title.toLowerCase()}
                </h3>
                <p className="font-sans text-xs text-[#777777] leading-relaxed">
                  {step.description.toLowerCase()}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <div className="h-px bg-[#E5E2DC]" />

      {/* Platform specs */}
      <section className="py-12 sm:py-16 px-4 sm:px-8">
        <div className="max-w-6xl mx-auto">
          <div className="flex items-center justify-center gap-2 mb-10">
            <span className="font-sans text-palette-orange text-sm font-bold">{'>'}</span>
            <span className="font-sans text-[15px] font-bold text-[#1A1A1A]">
              {String(t('specsTitle', { platform: platformName.toLowerCase() })).toLowerCase()}
            </span>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {specs.map((spec, i) => (
              <div
                key={i}
                className="flex flex-col gap-1.5 p-5 bg-[#FAF7F1] border border-[#E5E2DC]"
              >
                <span className="font-sans text-[10px] text-[#999999] uppercase tracking-wider">
                  {spec.label.toLowerCase()}
                </span>
                <span className="font-sans text-xl font-bold text-[#1A1A1A]">
                  {spec.value}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <div className="h-px bg-[#E5E2DC]" />

      {/* Other platforms */}
      <section className="py-12 sm:py-16 px-4 sm:px-8">
        <div className="max-w-3xl mx-auto text-center space-y-4">
          <div className="flex items-center justify-center gap-2">
            <span className="font-sans text-palette-orange text-sm font-bold">{'>'}</span>
            <span className="font-sans text-[15px] font-bold text-[#1A1A1A]">
              {String(t('otherTitle', { count: otherPlatforms.length })).toLowerCase()}
            </span>
          </div>
          <p className="font-sans text-xs text-[#777777]">
            {String(t('otherSubtitle')).toLowerCase()}
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            {otherPlatforms.map((p) => (
              <Link
                key={p.name}
                href={p.href}
                className="flex flex-col items-center justify-center gap-1 w-14 h-14 bg-[#FAF7F1] border border-[#E5E2DC] hover:border-palette-orange/30 transition-colors group"
              >
                <Image
                  src={p.logo}
                  alt={p.name}
                  width={20}
                  height={20}
                  className="object-contain"
                  unoptimized={p.unoptimized}
                />
                <span className="font-sans text-[7px] text-[#777777] group-hover:text-[#1A1A1A] transition-colors">
                  {p.name.toLowerCase()}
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
            {String(t('ctaTitle', { platform: platformName.toLowerCase() })).toLowerCase()}
          </h2>
          <p className="font-sans text-sm text-[#777777]">
            {String(t('ctaSubtitle')).toLowerCase()}
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
            <button
              onClick={handleCTA}
              className="inline-flex items-center gap-2 px-7 py-3 bg-palette-orange text-[#0A0A0A] font-sans text-[13px] font-semibold hover:bg-palette-orange/90 transition-colors"
            >
              {`$ ${String(t('ctaStart')).toLowerCase()}`}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <Link
              href="/docs"
              className="inline-flex items-center gap-2 px-7 py-3 border border-[#E5E2DC] bg-[#FAF7F1] text-[#1A1A1A] font-sans text-[13px] font-semibold hover:border-palette-orange/30 transition-colors"
            >
              {String(t('ctaDocsplatform', { platform: platformName.toLowerCase() })).toLowerCase()}
            </Link>
          </div>
        </div>
      </section>

      <LandingFooter />
    </div>
  )
}
