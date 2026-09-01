import React from 'react'
import type { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { generatePageMetadata } from '@/lib/seo'
import { getMessages, createTranslator } from '@/lib/translations'
import { docsNeighbours } from '@/lib/docs-surfaces'
import {
  DocsPageLayout,
  type DocsSection,
  P,
  renderInlineCode,
} from '@/components/docs/docs-page-layout'

/**
 * The failures, on a URL someone can be sent.
 *
 * Each item is its own section rather than a `<Sub>` in one, so every failure
 * gets a heading, a TOC row and an anchor — which is the whole reason to send
 * somebody a troubleshooting link rather than a page.
 */

export const revalidate = 3600

interface TroubleshootItem {
  title: string
  body: string
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)
  const t = createTranslator(getMessages(locale), 'docsMcp.pages.troubleshooting')
  const isDev =
    process.env.NEXT_PUBLIC_ENV === 'dev' ||
    process.env.NEXT_PUBLIC_ENV === 'stg' ||
    process.env.NODE_ENV === 'development'
  return generatePageMetadata({
    locale,
    title: t('metaTitle'),
    description: t('metaDescription'),
    type: 'docs',
    path: '/docs/mcp/troubleshooting',
    noIndex: isDev,
  })
}

/** `"Post stays as DRAFT"` → `post-stays-as-draft`. */
function anchorOf(title: string, i: number): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return slug || `issue-${i + 1}`
}

export default async function McpTroubleshootingPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)
  const messages = getMessages(locale)
  const t = createTranslator(messages, 'docsMcp')
  const p = createTranslator(messages, 'docsMcp.pages.troubleshooting')

  const items = t.raw('troubleshooting.items') as TroubleshootItem[]

  const sections: DocsSection[] = items.map((item, i) => ({
    id: anchorOf(item.title, i),
    title: item.title,
    content: <P>{renderInlineCode(item.body)}</P>,
  }))

  return (
    <DocsPageLayout
      eyebrow={t('header.eyebrow')}
      title={p('title')}
      subtitle={p('subtitle')}
      breadcrumb={[
        { label: t('header.breadcrumbRoot'), href: '/docs' },
        { label: t('header.breadcrumbCurrent'), href: '/docs/mcp' },
        p('breadcrumbCurrent'),
      ]}
      tocHeaderLabel={locale === 'es' ? 'En esta página' : 'On this page'}
      sections={sections}
      showContact
      neighbours={docsNeighbours(locale, '/docs/mcp/troubleshooting')}
      neighbourLabels={{ prev: locale === 'es' ? 'Anterior' : 'Previous', next: locale === 'es' ? 'Siguiente' : 'Next' }}
      contactEmail="iker.gonzalez@antwork.io"
      contactFormLabel={t('contact.formCta')}
      contactTitle={t('contact.title')}
      contactSubtitle={t('contact.subtitle')}
      contactLocation={t('contact.location')}
      contactSectionLabel={t('contact.title')}
    />
  )
}
