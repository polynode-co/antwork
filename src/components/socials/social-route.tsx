import React from 'react'
import type { Metadata } from 'next'
import { generatePageMetadata, faqStructuredData, breadcrumbStructuredData, siteConfig } from '@/lib/seo'
import { StructuredData } from '@/components/seo/structured-data'
import { getPlatformFacts, standaloneSourcesForPlatform, type AutomationClientLink } from '@/lib/automation-pages'
import type { ToolLink } from '@/lib/cross-links'
import { FREE_ACCOUNT_ALLOWANCE } from '@/lib/plan-limits'
import { ACCOUNT_PRICE_USD } from '@/components/pricing/plan-data'
import { MAX_SCHEDULE_DAYS } from '@/lib/posts/schedule-window'
import { DAILY_POST_CAPS } from '@/lib/posts/daily-cap-limits'
import { CAPTION_LIMITS, PLATFORM_TEXT_LIMITS } from '@/lib/platforms/common/text-validations'
import rules from '@/lib/platforms/common/platform-rules.json'
import { comparePostExistsInLocale, getComparePostBySlug } from '@/lib/compare'
import { SocialPageTemplate, type McpCompareLink } from './social-page-template'
import { SocialsHubPage, type HubAgent } from './socials-hub-page'
import { HUB, HUB_PLATFORMS } from './socials-hub-content'
import { SOCIAL_CONTENT, fill, type SocialSlug } from './socials-content'

/**
 * What every `/socials/<slug>` route shares: the numbers the copy refers to,
 * the metadata, and the FAQ and breadcrumb structured data.
 *
 * The numbers come from where they are enforced, never from the copy:
 * character and media limits from platform-rules.json (via getPlatformFacts),
 * including the per-type ones the LinkedIn formats band quotes,
 * the free allowance and price from billing, the window from the scheduler,
 * the per-account daily caps ({capFree}, {capPaid}) from the publish guard.
 * {caption} is Telegram's caption limit (the text limit elsewhere) and
 * {urlLength} what one link costs where a link has a flat cost (X, Mastodon).
 */
function socialVars(slug: SocialSlug, locale: string) {
  const facts = getPlatformFacts(slug, locale === 'es' ? 'es' : 'en')
  const num = (n: number) => n.toLocaleString(locale === 'es' ? 'es-ES' : 'en-US')
  const media = (type: string) => facts.media.find((row) => row.type === type)
  const urlLength =
    (rules.graphemeUrlLength as Record<string, number>)[slug] ??
    (rules.textCounting as Record<string, { transformedUrlLength?: number }>)[slug]?.transformedUrlLength
  return {
    facts,
    vars: {
      chars: num(facts.textLimit),
      caption: num(CAPTION_LIMITS[slug] ?? PLATFORM_TEXT_LIMITS[slug]),
      items: facts.maxTotalItems,
      images: media('image')?.maxItems ?? '',
      imageSize: media('image')?.maxSize ?? '',
      videoSize: media('video')?.maxSize ?? '',
      videoCeiling: media('video')?.ceiling ?? '',
      urlLength: urlLength ?? '',
      pdfSize: media('document')?.maxSize ?? '',
      free: FREE_ACCOUNT_ALLOWANCE,
      price: ACCOUNT_PRICE_USD,
      days: MAX_SCHEDULE_DAYS,
      capFree: DAILY_POST_CAPS.free[slug],
      capPaid: DAILY_POST_CAPS.paid[slug],
      platform: HUB_PLATFORMS.find((p) => p.slug === slug)?.name ?? facts.displayName,
    },
  }
}

/**
 * The roundup of this platform's MCP servers, when one is published in this
 * locale (`content/compare/<locale>/<platform>-mcp-servers.mdx`). Its own
 * title and description, so the card says what the page actually covers.
 */
function mcpCompareFor(slug: SocialSlug, locale: string): McpCompareLink | undefined {
  const compareSlug = `${slug}-mcp-servers`
  const loc = locale === 'es' ? 'es' : 'en'
  if (!comparePostExistsInLocale(compareSlug, loc)) return undefined
  const post = getComparePostBySlug(compareSlug, loc)
  if (!post.published) return undefined
  return { href: `/compare/${compareSlug}`, title: post.shortTitle ?? post.title, description: post.description }
}

const isDev =
  process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development'

export function socialMetadata(slug: SocialSlug, locale: string): Metadata {
  const { vars } = socialVars(slug, locale)
  const c = SOCIAL_CONTENT[slug]
  const es = locale === 'es'
  return generatePageMetadata({
    locale,
    title: fill(es ? c.meta.title.es : c.meta.title.en, vars),
    description: fill(es ? c.meta.description.es : c.meta.description.en, vars),
    path: `/socials/${slug}`,
    noIndex: isDev,
  })
}

export function SocialRoutePage({
  slug,
  locale,
  automations,
  tools,
}: {
  slug: SocialSlug
  locale: string
  automations: AutomationClientLink[]
  tools: ToolLink[]
}) {
  const { facts, vars } = socialVars(slug, locale)
  const c = SOCIAL_CONTENT[slug]
  const es = locale === 'es'
  const localePath = es ? '/es' : ''
  const name = String(vars.platform)
  return (
    <>
      <SocialPageTemplate
        locale={locale}
        slug={slug}
        platformName={name}
        content={c}
        vars={vars}
        facts={facts}
        // The MCP clients from the matrix, then the sources with a page of
        // their own (Zapier, Telegram, WhatsApp) that can post here.
        automations={[...automations, ...standaloneSourcesForPlatform(slug)]}
        tools={tools}
        mcpCompare={mcpCompareFor(slug, locale)}
      />
      <StructuredData
        data={[
          breadcrumbStructuredData([
            { name: es ? 'Inicio' : 'Home', url: `${siteConfig.url}${localePath}` },
            { name: es ? 'Redes sociales' : 'Socials', url: `${siteConfig.url}${localePath}/socials` },
            { name, url: `${siteConfig.url}${localePath}/socials/${slug}` },
          ]),
          faqStructuredData(
            c.faq.map((f) => ({
              question: fill(es ? f.q.es : f.q.en, vars),
              answer: fill(es ? f.a.es : f.a.en, vars),
            })),
          ),
        ]}
      />
    </>
  )
}

/**
 * The `/socials` hub: its numbers are the billing and scheduling ones, and
 * {networks}, how many platforms Antwork publishes to (the rules file's).
 */
function hubVars() {
  return {
    free: FREE_ACCOUNT_ALLOWANCE,
    price: ACCOUNT_PRICE_USD,
    days: MAX_SCHEDULE_DAYS,
    networks: Object.keys(PLATFORM_TEXT_LIMITS).length,
  }
}

export function socialsHubMetadata(locale: string): Metadata {
  const es = locale === 'es'
  return generatePageMetadata({
    locale,
    title: fill(es ? HUB.meta.title.es : HUB.meta.title.en, hubVars()),
    description: fill(es ? HUB.meta.description.es : HUB.meta.description.en, hubVars()),
    path: '/socials',
    noIndex: isDev,
  })
}

export function SocialsHubRoutePage({ locale, agents }: { locale: string; agents: HubAgent[] }) {
  const vars = hubVars()
  const es = locale === 'es'
  const localePath = es ? '/es' : ''
  return (
    <>
      <SocialsHubPage locale={locale} vars={vars} agents={agents} />
      <StructuredData
        data={[
          breadcrumbStructuredData([
            { name: es ? 'Inicio' : 'Home', url: `${siteConfig.url}${localePath}` },
            { name: es ? HUB.crumb.es : HUB.crumb.en, url: `${siteConfig.url}${localePath}/socials` },
          ]),
          faqStructuredData(
            HUB.faq.map((f) => ({
              question: fill(es ? f.q.es : f.q.en, vars),
              answer: fill(es ? f.a.es : f.a.en, vars),
            })),
          ),
        ]}
      />
    </>
  )
}
