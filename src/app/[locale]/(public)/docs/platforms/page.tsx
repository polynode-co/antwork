import React from 'react'
import type { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { generatePageMetadata, breadcrumbStructuredData } from '@/lib/seo'
import { StructuredData } from '@/components/seo/structured-data'
import { getMessages, createTranslator } from '@/lib/translations'
import { docsSectionNav } from '@/lib/docs-surfaces'
import {
  DocsPageLayout,
  type DocsSection,
  P,
  Sub,
  List,
  Callout,
  Code,
  ToolTable,
} from '@/components/docs/docs-page-layout'
import { getPlatformFacts, type AutomationLocale } from '@/lib/automation-pages'
import { getPlatformSpecs } from '@/lib/platforms/common/media-specs'
import { PLATFORM_TEXT_LIMITS, type Platform } from '@/lib/platforms/common/text-validations'

/**
 * The per-platform reference.
 *
 * NOT A NEW COPY OF THE NUMBERS. This repo has had four hand-typed duplicates
 * of `platform-rules.json` and three of them were wrong at once: the MCP
 * instruction block said TikTok took 4000 characters against a real 2200, a
 * markdown table in `docs/` said YouTube took 32 GB against 256, and the image
 * size guide published a 60-second Shorts cap that YouTube raised to three
 * minutes in 2024. A fifth copy is the one thing this page must not become.
 *
 * So every value here is read through the same accessors the publishers use —
 * `getPlatformFacts` for what `/socials/<platform>` already shows, and
 * `getPlatformSpecs` for the fields it does not project. Only the prose is
 * translated; the numbers have no locale.
 *
 * The platform list is derived too, so a ninth platform appears here the moment
 * it appears in the rules file rather than when someone remembers this page.
 */

export const revalidate = 3600

const PLATFORM_ORDER = Object.keys(PLATFORM_TEXT_LIMITS) as Platform[]

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)
  const messages = getMessages(locale)
  const t = createTranslator(messages, 'docsPlatforms.meta')
  const isDev =
    process.env.NEXT_PUBLIC_ENV === 'dev' ||
    process.env.NEXT_PUBLIC_ENV === 'stg' ||
    process.env.NODE_ENV === 'development'
  return generatePageMetadata({
    locale,
    title: t('title'),
    description: t('description'),
    type: 'docs',
    path: '/docs/platforms',
    noIndex: isDev,
  })
}

/** Mirrors the helper in /docs/mcp and /docs/cli rather than sharing it. */
function renderInlineCode(text: string): React.ReactNode {
  const parts = text.split(/(`[^`]+`)/g)
  return (
    <>
      {parts.map((part, i) =>
        part.startsWith('`') && part.endsWith('`') && part.length > 1 ? (
          <Code key={i}>{part.slice(1, -1)}</Code>
        ) : (
          <React.Fragment key={i}>{part}</React.Fragment>
        ),
      )}
    </>
  )
}

export default async function PlatformsDocsPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)
  const messages = getMessages(locale)
  const t = createTranslator(messages, 'docsPlatforms')
  const loc: AutomationLocale = locale === 'es' ? 'es' : 'en'
  // `localePrefix` is `as-needed`, so only `es` carries one.
  const localePath = locale === 'es' ? '/es' : ''

  const platforms = PLATFORM_ORDER.map((platform) => ({
    platform,
    facts: getPlatformFacts(platform, loc),
    specs: getPlatformSpecs(platform),
  }))

  const mediaLabel = {
    image: t('media.image'),
    video: t('media.video'),
    gif: t('media.gif'),
    document: t('media.document'),
  } as Record<string, string>

  const platformSections: DocsSection[] = platforms.map(({ platform, facts, specs }) => ({
    id: platform,
    title: facts.displayName,
    headMeta: t('platform.charsMeta', { count: String(facts.textLimit) }),
    tocMeta: String(facts.textLimit),
    content: (
      <>
        <P>{t(`platform.blurb.${platform}`)}</P>

        <Sub>{t('platform.textTitle')}</Sub>
        <List
          marker="chevron"
          items={[
            t('platform.textLimit', { count: String(facts.textLimit) }),
            ...(facts.weightedCounting ? [t('platform.weighted')] : []),
            ...(facts.derivedTitleLimit
              ? [t('platform.derivedTitle', { count: String(facts.derivedTitleLimit) })]
              : []),
          ]}
        />

        <Sub>{t('platform.mediaTitle')}</Sub>
        {/* Two columns, not three. `ToolTable`'s `kind` is a semantic union
            (read / write / destructive) for access levels, so a per-post count
            does not belong in it — it rides in the spec line instead. */}
        <ToolTable
          headers={{ name: t('table.type'), desc: t('table.limits') }}
          rows={facts.media.map((row) => ({
            name: mediaLabel[row.type] ?? row.type,
            desc: [
              t('table.perPostValue', { count: String(row.maxItems) }),
              row.extensions,
              row.maxSize,
              row.ceiling,
            ]
              .filter(Boolean)
              .join(' · '),
          }))}
        />

        <List
          marker="check"
          items={[
            t('platform.maxTotal', { count: String(facts.maxTotalItems) }),
            facts.canMixImageAndVideo ? t('platform.mixYes') : t('platform.mixNo'),
            ...(specs?.canMixDocumentWithMedia ? [t('platform.mixDocument')] : []),
            ...(facts.media.some((m) => m.type === 'video' && specs?.mediaTypes.video?.required)
              ? [t('platform.videoRequired')]
              : []),
          ]}
        />
      </>
    ),
  }))

  const sections: DocsSection[] = [
    {
      id: 'overview',
      title: t('overview.title'),
      content: (
        <>
          <P>{t('overview.intro')}</P>
          <Callout>{renderInlineCode(t('overview.calloutBody'))}</Callout>
          <Sub>{t('overview.enforcedTitle')}</Sub>
          <P>{renderInlineCode(t('overview.enforcedBody'))}</P>
        </>
      ),
    },
    ...platformSections,
  ]

  return (
    <>
      <StructuredData
        data={breadcrumbStructuredData([
          // Locale-prefixed, like the solutions pages. Unprefixed, the Spanish
          // page's breadcrumb pointed at the English one — `localePrefix` is
          // `as-needed`, so only `es` carries a prefix.
          { name: t('header.breadcrumbRoot'), url: `${localePath}/docs` },
          { name: t('header.breadcrumbCurrent'), url: `${localePath}/docs/platforms` },
        ])}
      />
      <DocsPageLayout
        eyebrow={t('header.eyebrow')}
        title={t('header.title')}
        subtitle={t('header.subtitle')}
        lastUpdated={t('header.lastUpdated')}
        lastUpdatedLabel={locale === 'es' ? 'Actualizado' : 'Updated'}
        breadcrumb={[{ label: t('header.breadcrumbRoot'), href: '/docs' }, t('header.breadcrumbCurrent')]}
        metaChips={[
          { label: t('header.chips.platformsLabel'), value: String(platforms.length) },
          { label: t('header.chips.sourceLabel'), value: t('header.chips.sourceValue'), dot: true },
        ]}
        tocHeaderLabel={locale === 'es' ? 'En esta página' : 'On this page'}
        sectionNav={docsSectionNav(locale, '/docs/platforms')}
        sectionNavLabel={locale === 'es' ? 'Documentación' : 'Documentation'}
        tocHelp={{ title: t('header.tocHelp.title'), body: t('header.tocHelp.body') }}
        sections={sections}
        contactEmail="iker.gonzalez@antwork.io"
        contactFormLabel={t('contact.formCta')}
        contactTitle={t('contact.title')}
        contactSubtitle={t('contact.subtitle')}
        contactLocation={t('contact.location')}
        contactSectionLabel={t('contact.title')}
        crossLinks={[
          { href: '/docs', label: t('crossLinks.index') },
          { href: '/socials', label: t('crossLinks.socials') },
          { href: '/docs/mcp', label: t('crossLinks.mcp') },
          { href: '/docs/cli', label: t('crossLinks.cli') },
          // The two free tools that answer a question this page raises. Nothing
          // outside the footer linked into /tools before, so the cluster was a
          // dead end fed by one edge.
          { href: '/tools/character-counter', label: t('crossLinks.counter') },
          { href: '/tools/image-size-guide', label: t('crossLinks.sizes') },
        ]}
      />
    </>
  )
}
