import React from 'react'
import { setRequestLocale } from 'next-intl/server'
import { getMessages, createTranslator } from '@/lib/translations'
import { P, Pre, Callout, renderInlineCode, type DocsSection } from '@/components/docs/docs-page-layout'
import { CodeTabs } from '@/components/docs/code-tabs'
import { ApiDocsFrame, docsPageMetadata, simpleSamples } from '@/components/docs/api-docs'

/** `GET /api/v1/usage`. */
export const revalidate = 3600

const HREF = '/docs/api/usage'

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return docsPageMetadata(params, {
    surfaceKey: 'apiUsage',
    description: (locale) => createTranslator(getMessages(locale), 'docsApi.pages.usage')('description'),
    path: HREF,
  })
}

export default async function UsagePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  const t = createTranslator(getMessages(locale), 'docsApi')

  const sections: DocsSection[] = [
    {
      id: 'request',
      title: t('sections.request'),
      content: (
        <>
          <CodeTabs samples={simpleSamples('GET', '/usage', 'usage')} />
          <P>{renderInlineCode(t('pages.usage.body'))}</P>
        </>
      ),
    },
    {
      id: 'response',
      title: t('sections.response'),
      content: (
        <>
          <Pre label="200 OK">{`{
  "object": "usage",
  "plan": "usage",
  "posts": {
    "used": 0,
    "limit": null,
    "remaining": null,
    "unlimited": true,
    "cycleStart": "2026-10-01T00:00:00.000Z",
    "cycleEnd": "2026-11-01T00:00:00.000Z"
  },
  "workspaces": { "used": 0, "limit": null, "remaining": null, "unlimited": true }
}`}</Pre>
          <Callout>{renderInlineCode(t('pages.usage.unlimitedBody'))}</Callout>
        </>
      ),
    },
  ]

  return (
    <ApiDocsFrame
      locale={locale}
      href={HREF}
      surfaceKey="apiUsage"
      subtitle={t('pages.usage.subtitle')}
      endpoint={{ method: 'GET', path: '/usage', scopes: 'read' }}
      sections={sections}
    />
  )
}
