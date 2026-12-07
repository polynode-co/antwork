import React from 'react'
import type { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { generatePageMetadata, breadcrumbStructuredData, siteConfig } from '@/lib/seo'
import { StructuredData } from '@/components/seo/structured-data'
import { getMessages, createTranslator } from '@/lib/translations'
import { DocsPageLayout, type DocsSection, P, List, Callout, renderInlineCode } from '@/components/docs/docs-page-layout'
import { REPOSITORY_URL, SELF_HOSTING_URL } from '@/lib/repository'

/**
 * Self-hosting: a short summary of the README's "Running it yourself", and
 * the link to it. The steps, requirements and commands live in the README
 * only, so this page never drifts from them: it says what self-hosting is and
 * what it asks of you, then sends the reader there. Copy lives in
 * `docsSelfHosting.sections`; a section's `links` name one of the two
 * repository URLs by key, so no URL is typed in the messages.
 */

export const revalidate = 3600

const HREF = '/docs/self-hosting'
const linkClass = 'text-flame underline hover:no-underline'

const LINK_TARGETS = {
  readme: SELF_HOSTING_URL,
  repository: REPOSITORY_URL,
  trademarks: `${REPOSITORY_URL}/blob/dev/TRADEMARKS.md`,
} as const

interface SectionCopy {
  id: string
  title: string
  body?: string[]
  items?: string[]
  callout?: string
  links?: { to: keyof typeof LINK_TARGETS; label: string }[]
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)
  const t = createTranslator(getMessages(locale), 'docsSelfHosting.meta')
  const isDev =
    process.env.NEXT_PUBLIC_ENV === 'dev' ||
    process.env.NEXT_PUBLIC_ENV === 'stg' ||
    process.env.NODE_ENV === 'development'
  return generatePageMetadata({
    locale,
    title: t('title'),
    description: t('description'),
    type: 'docs',
    path: HREF,
    noIndex: isDev,
  })
}

export default async function SelfHostingDocsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  const messages = getMessages(locale)
  const t = createTranslator(messages, 'docsSelfHosting')
  const localePath = locale === 'es' ? '/es' : ''
  const copy = (t.raw('sections') as SectionCopy[] | undefined) ?? []

  const sections: DocsSection[] = copy.map((s) => ({
    id: s.id,
    title: s.title,
    content: (
      <>
        {(s.body ?? []).map((line, i) => (
          <P key={i}>{renderInlineCode(line)}</P>
        ))}
        {s.items?.length ? <List items={s.items.map((item) => renderInlineCode(item))} /> : null}
        {s.callout ? <Callout>{renderInlineCode(s.callout)}</Callout> : null}
        {s.links?.length ? (
          <P>
            {s.links.map((l, i) => (
              <React.Fragment key={l.to}>
                {i > 0 ? ' · ' : null}
                <a href={LINK_TARGETS[l.to]} target="_blank" rel="noopener" className={linkClass}>
                  {l.label}
                </a>
              </React.Fragment>
            ))}
          </P>
        ) : null}
      </>
    ),
  }))

  const crumbs = [
    { name: t('breadcrumbRoot'), url: `${siteConfig.url}${localePath}/docs` },
    { name: t('header.title'), url: `${siteConfig.url}${localePath}${HREF}` },
  ]

  return (
    <>
      <StructuredData data={breadcrumbStructuredData(crumbs)} />
      <DocsPageLayout
        href={HREF}
        locale={locale}
        title={t('header.title')}
        subtitle={t('header.subtitle')}
        tocHeaderLabel={t('toc')}
        sections={sections}
        contactEmail=""
      />
    </>
  )
}
