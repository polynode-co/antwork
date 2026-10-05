'use client'

import React from 'react'
import { useLocale } from 'next-intl'
import { SocialPageTemplate } from './social-page-template'
import { getPlatformConfig, getOtherPlatforms } from './platform-data'
import type { PlatformFacts } from '@/lib/automation-pages'
import type { ToolLink } from '@/lib/cross-links'

function resolveLocale<T extends { en: string; es: string }>(obj: T, locale: string): string {
  return locale === 'es' ? obj.es : obj.en
}

/**
 * `automations` is threaded through from the route rather than resolved here.
 * This component is a client component, so importing `automation-pages.ts`
 * would pull the matrix, `mcp-install.ts` and `platform-rules.json` into every
 * socials page bundle for the sake of one link.
 */
export function SocialPlatformPage({
  slug,
  automations,
  guide,
  facts,
  tools,
}: {
  slug: string
  automations?: { client: string; name: string; href: string }[]
  guide?: { href: string; label: string }
  facts: PlatformFacts
  tools?: ToolLink[]
}) {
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
      eyebrow={resolveLocale(config.eyebrow, locale)}
      title={resolveLocale(config.title, locale)}
      subtitle={resolveLocale(config.subtitle, locale)}
      useCases={config.useCases.map((uc) => ({
        tag: resolveLocale(uc.tag, locale),
        prompt: resolveLocale(uc.prompt, locale),
        outcome: resolveLocale(uc.outcome, locale),
      }))}
      otherPlatforms={otherPlatforms}
      automations={automations}
      guide={guide}
      facts={facts}
      tools={tools}
    />
  )
}
