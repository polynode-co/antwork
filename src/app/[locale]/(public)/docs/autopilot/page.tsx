import React from 'react'
import type { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { Link } from '@/i18n/routing'
import { generatePageMetadata, breadcrumbStructuredData, siteConfig } from '@/lib/seo'
import { StructuredData } from '@/components/seo/structured-data'
import { getMessages, createTranslator } from '@/lib/translations'
import { DocsPageLayout, type DocsSection, P, List, Callout, renderInlineCode } from '@/components/docs/docs-page-layout'
import { PLANS } from '@/lib/billing/entitlements'

/**
 * Autopilot: routines the user's own AI runs on a schedule (`src/lib/routines/`).
 *
 * The how-to for the Autopilot page. The Autopilot page's setup tabs link to
 * this page's anchors (`#claude`, `#chatgpt`, `#grok`, `#codex`, `#webhook`),
 * so those section ids are part of the contract. Copy lives in
 * `docsAutopilot.sections`; the only number on the page, the Free plan's
 * routine allowance, is read from the plan table, never typed.
 */

export const revalidate = 3600

const HREF = '/docs/autopilot'
const CONTACT_EMAIL = 'iker.gonzalez@antwork.io'
const linkClass = 'text-flame underline hover:no-underline'

interface SectionCopy {
  id: string
  title: string
  body?: string[]
  steps?: string[]
  callout?: string
  links?: { href: string; label: string }[]
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)
  const t = createTranslator(getMessages(locale), 'docsAutopilot.meta')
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

export default async function AutopilotDocsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  const messages = getMessages(locale)
  const t = createTranslator(messages, 'docsAutopilot')
  const localePath = locale === 'es' ? '/es' : ''
  const freeRoutines = String(PLANS.free.routines ?? '')
  const fill = (s: string) => s.replace('{freeRoutines}', freeRoutines)
  const copy = (t.raw('sections') as SectionCopy[] | undefined) ?? []

  const sections: DocsSection[] = copy.map((s) => ({
    id: s.id,
    title: s.title,
    content: (
      <>
        {(s.body ?? []).map((line, i) => (
          <P key={i}>{renderInlineCode(fill(line))}</P>
        ))}
        {s.steps?.length ? <List items={s.steps.map((step, i) => renderInlineCode(`${i + 1}. ${fill(step)}`))} /> : null}
        {s.callout ? <Callout>{renderInlineCode(fill(s.callout))}</Callout> : null}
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
        showContact
        contactEmail={CONTACT_EMAIL}
      />
    </>
  )
}
