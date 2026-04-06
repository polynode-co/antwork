'use client'

import React from 'react'
import { useLocale } from 'next-intl'
import { SocialPageTemplate } from './social-page-template'
import { getPlatformConfig, getOtherPlatforms } from './platform-data'

function resolveLocale<T extends { en: string; es: string }>(obj: T, locale: string): string {
  return locale === 'es' ? obj.es : obj.en
}

export function SocialPlatformPage({ slug }: { slug: string }) {
  const locale = useLocale()
  const config = getPlatformConfig(slug)
  if (!config) return null

  const otherPlatforms = getOtherPlatforms(slug)

  return (
    <SocialPageTemplate
      platformName={config.name}
      platformLogo={config.logo}
      platformLogoInvert={config.logoInvert}
      platformLogoUnoptimized={config.logoUnoptimized}
      title={resolveLocale(config.title, locale)}
      subtitle={resolveLocale(config.subtitle, locale)}
      features={config.features.map((f) => ({
        icon: f.icon,
        title: resolveLocale(f.title, locale),
        description: resolveLocale(f.description, locale),
      }))}
      steps={config.steps.map((s) => ({
        title: resolveLocale(s.title, locale),
        description: resolveLocale(s.description, locale),
      }))}
      specs={config.specs.map((s) => ({
        label: resolveLocale(s.label, locale),
        value: s.value,
      }))}
      otherPlatforms={otherPlatforms}
    />
  )
}
