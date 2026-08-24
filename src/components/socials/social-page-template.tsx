'use client'

import React from 'react'
import Image from 'next/image'
import { Link } from '@/i18n/routing'
import { useRouter } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { useTranslations } from 'next-intl'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'

interface PlatformSpec {
  label: string
  value: string
}

interface UseCaseProps {
  tag: string
  prompt: string
  outcome: string
}

interface OtherPlatform {
  name: string
  href: string
  logo: string
  invert?: boolean
  unoptimized?: boolean
}

/** One `/automate/<client>/<platform>` page that exists for this platform. */
interface AutomationLink {
  client: string
  name: string
  href: string
}

interface SocialPageProps {
  platformName: string
  platformLogo: string
  platformLogoInvert?: boolean
  platformLogoUnoptimized?: boolean
  eyebrow: string
  title: string
  subtitle: string
  useCases: UseCaseProps[]
  specs: PlatformSpec[]
  otherPlatforms: OtherPlatform[]
  /**
   * Resolved by the route (a server component) rather than here, so
   * `automation-pages.ts` and the rules file it reads stay out of this
   * client bundle. Empty for the 7 platforms with no pair yet.
   */
  automations?: AutomationLink[]
}


export function SocialPageTemplate({
  platformName,
  platformLogo,
  platformLogoUnoptimized,
  eyebrow,
  title,
  subtitle,
  useCases,
  specs,
  otherPlatforms,
  automations = [],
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
      <section className="px-6 md:px-12 lg:px-[72px] pt-16 md:pt-24 pb-16 md:pb-20">
        <div className="max-w-4xl mx-auto flex flex-col gap-6 items-start">
          <Link
            href="/socials"
            className="inline-flex items-center gap-1.5 font-sans text-[12px] text-[#777777] hover:text-[#1A1A1A] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            {t('allPlatforms')}
          </Link>

          <div className="flex items-center gap-3">
            <div className="w-12 h-12 bg-[#FAF7F1] border border-[#E5E2DC] flex items-center justify-center">
              <Image
                src={platformLogo}
                alt={platformName}
                width={28}
                height={28}
                className="object-contain w-7 h-7"
                unoptimized={platformLogoUnoptimized}
              />
            </div>
          </div>

          <h1 className="text-[40px] sm:text-[52px] md:text-[64px] font-semibold text-[#1A1A1A] tracking-[-0.025em] leading-[1.05] max-w-3xl">
            {title}
          </h1>
          <p className="font-sans text-[16px] md:text-[17px] text-[#555555] leading-[1.65] max-w-2xl">
            {subtitle}
          </p>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-4">
            <button
              onClick={handleCTA}
              className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-[#1A1A1A] text-[#FDFCF9] font-sans text-[14px] font-semibold hover:bg-[#FF6D1F] transition-colors"
            >
              {t('ctaStart')}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <Link
              href="/pricing"
              className="inline-flex items-center justify-center gap-2 px-6 py-3 border border-[#E5E2DC] bg-[#FDFCF9] text-[#1A1A1A] font-sans text-[14px] font-medium hover:bg-[#FAF7F1] transition-colors"
            >
              {t('ctaPricing')}
            </Link>
          </div>
        </div>
      </section>

      {/* Use cases — the heart of the page */}
      <section className="px-6 md:px-12 lg:px-[72px] py-16 md:py-24 bg-[#FAF7F1] border-y border-[#E5E2DC]">
        <div className="max-w-5xl mx-auto flex flex-col gap-12">
          <div className="flex flex-col gap-4 max-w-2xl">
            <h2 className="text-[28px] md:text-[36px] font-semibold text-[#1A1A1A] tracking-[-0.02em] leading-[1.15]">
              {t('useCasesHeadline', { platform: platformName })}
            </h2>
            <p className="font-sans text-[15px] text-[#555555] leading-[1.65]">
              {t('useCasesIntro')}
            </p>
          </div>

          <div className="flex flex-col gap-5">
            {useCases.map((uc, i) => (
              <article
                key={i}
                className="grid grid-cols-1 md:grid-cols-[200px_1fr] gap-6 md:gap-10 p-6 md:p-8 bg-[#FDFCF9] border border-[#E5E2DC]"
              >
                <div className="flex flex-col gap-2">
                  <span className="font-sans text-[10px] font-bold tracking-[0.22em] text-[#777777] uppercase">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <span className="text-[18px] text-[#1A1A1A]">
                    {uc.tag}
                  </span>
                </div>
                <div className="flex flex-col gap-4">
                  <p className="text-[18px] md:text-[20px] text-[#1A1A1A] leading-[1.4]">
                    {uc.prompt}
                  </p>
                  <div className="flex items-start gap-2.5">
                    <span className="mt-1.5 w-4 h-px bg-[#FF6D1F] shrink-0" />
                    <p className="font-sans text-[14px] text-[#555555] leading-[1.6]">
                      {uc.outcome}
                    </p>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Platform specs */}
      <section className="px-6 md:px-12 lg:px-[72px] py-16 md:py-20">
        <div className="max-w-5xl mx-auto flex flex-col gap-8">
          <div className="flex flex-col gap-3">
            <h2 className="text-[24px] md:text-[28px] font-semibold text-[#1A1A1A] tracking-[-0.02em]">
              {t('specsHeadline', { platform: platformName })}
            </h2>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 border-y border-[#E5E2DC]">
            {specs.map((spec, i) => (
              <div
                key={i}
                className={`flex flex-col gap-1.5 px-5 py-6 ${i < specs.length - 1 ? 'md:border-r md:border-[#E5E2DC]' : ''}`}
              >
                <span className="font-sans text-[10px] font-bold tracking-[0.22em] text-[#777777] uppercase">
                  {spec.label}
                </span>
                <span className="text-[28px] font-semibold text-[#1A1A1A] leading-none tracking-[-0.03em]">
                  {spec.value}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Drive it from an agent.
          Sits between the specs and the other-platform grid on purpose: this is
          "here is how you actually use it" before "here is what else we do".
          Renders nothing when the platform has no /automate pair — an empty
          heading would be worse than no section. */}
      {automations.length > 0 && (
        <section className="px-6 md:px-12 lg:px-[72px] py-16 md:py-20">
          <div className="max-w-5xl mx-auto flex flex-col gap-8">
            <div className="flex flex-col gap-3 max-w-xl">
              <h2 className="text-[24px] md:text-[28px] font-semibold text-[#1A1A1A] tracking-[-0.02em]">
                {t('automateHeadline', { platform: platformName })}
              </h2>
              <p className="font-sans text-[14px] text-[#555555]">{t('automateSubtitle')}</p>
            </div>
            <div className="flex flex-wrap gap-3">
              {automations.map((a) => (
                <Link
                  key={a.href}
                  href={a.href as never}
                  className="group inline-flex items-center gap-2 px-5 py-4 bg-[#FDFCF9] border border-[#E5E2DC] hover:border-[#FF6D1F] transition-colors"
                >
                  <span className="font-sans text-[14px] font-medium text-[#1A1A1A] group-hover:text-[#FF6D1F] transition-colors">
                    {t('automateLinkLabel', { platform: platformName, client: a.name })}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-[#FF6D1F] group-hover:translate-x-1 transition-transform" />
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Other platforms */}
      <section className="px-6 md:px-12 lg:px-[72px] py-16 md:py-20 bg-[#FAF7F1] border-y border-[#E5E2DC]">
        <div className="max-w-5xl mx-auto flex flex-col gap-8">
          <div className="flex flex-col gap-3 max-w-xl">
            <h2 className="text-[24px] md:text-[28px] font-semibold text-[#1A1A1A] tracking-[-0.02em]">
              {t('otherHeadline')}
            </h2>
            <p className="font-sans text-[14px] text-[#555555]">
              {t('otherSubtitle')}
            </p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
            {otherPlatforms.map((p) => (
              <Link
                key={p.name}
                href={p.href as never}
                className="group flex flex-col items-center justify-center gap-2 py-5 px-3 bg-[#FDFCF9] border border-[#E5E2DC] hover:border-[#FF6D1F] transition-colors"
              >
                <Image
                  src={p.logo}
                  alt={p.name}
                  width={24}
                  height={24}
                  className="object-contain"
                  unoptimized={p.unoptimized}
                />
                <span className="font-sans text-[12px] font-medium text-[#1A1A1A] group-hover:text-[#FF6D1F] transition-colors">
                  {p.name}
                </span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="px-6 md:px-12 lg:px-[72px] py-20 md:py-24">
        <div className="max-w-3xl mx-auto flex flex-col gap-5 items-center text-center">
          <h2 className="text-[32px] md:text-[44px] font-semibold text-[#1A1A1A] tracking-[-0.02em] leading-[1.1]">
            {t('finalHeadline', { platform: platformName })}
          </h2>
          <p className="font-sans text-[15px] md:text-[16px] text-[#555555] leading-[1.6] max-w-xl">
            {t('finalSubtitle')}
          </p>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-3">
            <button
              onClick={handleCTA}
              className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-[#1A1A1A] text-[#FDFCF9] font-sans text-[14px] font-semibold hover:bg-[#FF6D1F] transition-colors"
            >
              {t('ctaStart')}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <Link
              href="/pricing"
              className="inline-flex items-center justify-center gap-2 px-6 py-3 border border-[#E5E2DC] bg-[#FDFCF9] text-[#1A1A1A] font-sans text-[14px] font-medium hover:bg-[#FAF7F1] transition-colors"
            >
              {t('ctaPricing')}
            </Link>
          </div>
        </div>
      </section>

      <LandingFooter />
    </div>
  )
}
