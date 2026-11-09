import React from 'react'
import type { Metadata } from 'next'
import { Link } from '@/i18n/routing'
import { generatePageMetadata, siteConfig, breadcrumbStructuredData } from '@/lib/seo'
import { StructuredData } from '@/components/seo/structured-data'
import { getMessages, createTranslator } from '@/lib/translations'
import { DocsPageLayout, type DocsSection, P, List, Callout } from '@/components/docs/docs-page-layout'

/**
 * The Troubleshooting pages under `/docs/troubleshooting`.
 *
 * Each one is the same shape — a symptom per section, what the platform said,
 * what fixes it — so the copy lives in `docsTroubleshooting.<page>` and this
 * renders it. The topics: abandoned and failed connects, health-check
 * refusals, final publish failures and the MCP refusals people hit.
 *
 * A section is `{ id, title, body[], steps?[], callout?, links?[] }`. Message
 * text is plain: links are separate entries, never markup inside a string.
 */

export type TroubleshootingPageKey = 'hub' | 'connect' | 'instagram' | 'postFailed' | 'media' | 'autopilot'

interface SectionCopy {
  id: string
  title: string
  body?: string[]
  steps?: string[]
  callout?: string
  links?: { href: string; label: string }[]
}

const linkClass = 'text-flame underline hover:no-underline'

export async function troubleshootingMetadata(locale: string, page: TroubleshootingPageKey, href: string): Promise<Metadata> {
  const t = createTranslator(getMessages(locale), `docsTroubleshooting.${page}.meta`)
  const isDev =
    process.env.NEXT_PUBLIC_ENV === 'dev' ||
    process.env.NEXT_PUBLIC_ENV === 'stg' ||
    process.env.NODE_ENV === 'development'
  return generatePageMetadata({
    locale,
    title: t('title'),
    description: t('description'),
    type: 'docs',
    path: href,
    noIndex: isDev,
  })
}

export function TroubleshootingPage({
  locale,
  page,
  href,
}: {
  locale: string
  page: TroubleshootingPageKey
  href: string
}) {
  const messages = getMessages(locale)
  const t = createTranslator(messages, `docsTroubleshooting.${page}`)
  const common = createTranslator(messages, 'docsTroubleshooting.common')
  const localePath = locale === 'es' ? '/es' : ''
  const copy = (t.raw('sections') as SectionCopy[] | undefined) ?? []

  const sections: DocsSection[] = copy.map((s) => ({
    id: s.id,
    title: s.title,
    content: (
      <>
        {(s.body ?? []).map((line, i) => (
          <P key={i}>{line}</P>
        ))}
        {s.steps?.length ? <List items={s.steps.map((step, i) => `${i + 1}. ${step}`)} /> : null}
        {s.callout ? <Callout>{s.callout}</Callout> : null}
        {s.links?.length ? (
          <P>
            {s.links.map((l, i) => (
              <React.Fragment key={l.href}>
                {i > 0 ? ' · ' : null}
                <Link href={l.href as never} className={linkClass}>
                  {l.label}
                </Link>
              </React.Fragment>
            ))}
          </P>
        ) : null}
      </>
    ),
  }))

  const crumbs = [
    { name: common('breadcrumbRoot'), url: `${siteConfig.url}${localePath}/docs` },
    ...(page === 'hub'
      ? []
      : [{ name: common('breadcrumbSection'), url: `${siteConfig.url}${localePath}/docs/troubleshooting` }]),
    { name: t('header.title'), url: `${siteConfig.url}${localePath}${href}` },
  ]

  return (
    <>
      <StructuredData data={breadcrumbStructuredData(crumbs)} />
      <DocsPageLayout
        href={href}
        locale={locale}
        title={t('header.title')}
        subtitle={t('header.subtitle')}
        tocHeaderLabel={common('toc')}
        sections={sections}
        showContact
        contactEmail="iker.gonzalez@antwork.io"
        contactFormLabel={common('contactForm')}
        contactTitle={common('contactTitle')}
        contactSubtitle={common('contactSubtitle')}
        contactLocation={common('contactLocation')}
        contactSectionLabel={common('contactTitle')}
      />
    </>
  )
}
