import React from 'react'
import type { Metadata } from 'next'
import { Link } from '@/i18n/routing'
import { generatePageMetadata, breadcrumbStructuredData, siteConfig } from '@/lib/seo'
import { StructuredData } from '@/components/seo/structured-data'
import { getMessages, createTranslator } from '@/lib/translations'
import { DocsPageLayout, type DocsSection, P, List, Callout, Pre, renderInlineCode } from '@/components/docs/docs-page-layout'
import { REPOSITORY_URL, SELF_HOSTING_URL } from '@/lib/repository'

/**
 * The self-hosting pages: the overview at `/docs/self-hosting` and one page per
 * step of the README's "Running it yourself" (run it locally, your own Firebase
 * project, your platform apps, scheduled publishing, configuration, upgrades).
 *
 * The README stays the source: each step page carries its text for that step,
 * and links back to it. Copy lives in `docsSelfHosting` (the overview) and
 * `docsSelfHosting.topics.<topic>` (a step). A section's `links` name a
 * repository URL by key, or a site path, so no external URL is typed in the
 * messages.
 */

export type SelfHostingTopic = 'local' | 'firebase' | 'apps' | 'scheduling' | 'config' | 'upgrades'

export const SELF_HOSTING_HREF: Record<SelfHostingTopic | 'overview', string> = {
  overview: '/docs/self-hosting',
  local: '/docs/self-hosting/run-locally',
  firebase: '/docs/self-hosting/firebase',
  apps: '/docs/self-hosting/platform-apps',
  scheduling: '/docs/self-hosting/scheduled-publishing',
  config: '/docs/self-hosting/configuration',
  upgrades: '/docs/self-hosting/upgrades',
}

const LINK_TARGETS = {
  readme: SELF_HOSTING_URL,
  repository: REPOSITORY_URL,
  trademarks: `${REPOSITORY_URL}/blob/dev/TRADEMARKS.md`,
  envExample: `${REPOSITORY_URL}/blob/dev/.env.example`,
} as const

const linkClass = 'text-flame underline hover:no-underline'

interface SectionCopy {
  id: string
  title: string
  body?: string[]
  items?: string[]
  /** A shell block, shown after the body and the list. */
  code?: string
  /** Paragraphs after the shell block. */
  after?: string[]
  callout?: string
  /** `to` is a key of `LINK_TARGETS`, or a site path starting with `/`. */
  links?: { to: string; label: string }[]
}

function namespaceOf(topic: SelfHostingTopic | 'overview') {
  return topic === 'overview' ? 'docsSelfHosting' : `docsSelfHosting.topics.${topic}`
}

const isDevEnv = () =>
  process.env.NEXT_PUBLIC_ENV === 'dev' ||
  process.env.NEXT_PUBLIC_ENV === 'stg' ||
  process.env.NODE_ENV === 'development'

export function selfHostingMetadata(locale: string, topic: SelfHostingTopic | 'overview'): Metadata {
  const t = createTranslator(getMessages(locale), `${namespaceOf(topic)}.meta`)
  return generatePageMetadata({
    locale,
    title: t('title'),
    description: t('description'),
    type: 'docs',
    path: SELF_HOSTING_HREF[topic],
    noIndex: isDevEnv(),
  })
}

function SectionLink({ to, label }: { to: string; label: string }) {
  if (to.startsWith('/')) {
    return (
      <Link href={to as never} className={linkClass}>
        {label}
      </Link>
    )
  }
  const href = LINK_TARGETS[to as keyof typeof LINK_TARGETS]
  return (
    <a href={href} target="_blank" rel="noopener" className={linkClass}>
      {label}
    </a>
  )
}

export function SelfHostingPage({ locale, topic }: { locale: string; topic: SelfHostingTopic | 'overview' }) {
  const messages = getMessages(locale)
  const root = createTranslator(messages, 'docsSelfHosting')
  const t = createTranslator(messages, namespaceOf(topic))
  const localePath = locale === 'es' ? '/es' : ''
  const copy = (t.raw('sections') as SectionCopy[] | undefined) ?? []
  const href = SELF_HOSTING_HREF[topic]

  const sections: DocsSection[] = copy.map((s) => ({
    id: s.id,
    title: s.title,
    content: (
      <>
        {(s.body ?? []).map((line, i) => (
          <P key={i}>{renderInlineCode(line)}</P>
        ))}
        {s.items?.length ? <List items={s.items.map((item) => renderInlineCode(item))} /> : null}
        {s.code ? <Pre>{s.code}</Pre> : null}
        {(s.after ?? []).map((line, i) => (
          <P key={`after-${i}`}>{renderInlineCode(line)}</P>
        ))}
        {s.callout ? <Callout>{renderInlineCode(s.callout)}</Callout> : null}
        {s.links?.length ? (
          <P>
            {s.links.map((l, i) => (
              <React.Fragment key={l.to}>
                {i > 0 ? ' · ' : null}
                <SectionLink to={l.to} label={l.label} />
              </React.Fragment>
            ))}
          </P>
        ) : null}
      </>
    ),
  }))

  const crumbs = [
    { name: root('breadcrumbRoot'), url: `${siteConfig.url}${localePath}/docs` },
    ...(topic === 'overview'
      ? []
      : [{ name: root('header.title'), url: `${siteConfig.url}${localePath}${SELF_HOSTING_HREF.overview}` }]),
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
        tocHeaderLabel={root('toc')}
        sections={sections}
        contactEmail=""
      />
    </>
  )
}
