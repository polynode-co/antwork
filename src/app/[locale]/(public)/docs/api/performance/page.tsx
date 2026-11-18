import React from 'react'
import { setRequestLocale } from 'next-intl/server'
import { getMessages, createTranslator } from '@/lib/translations'
import { P, Pre, Callout, renderInlineCode, type DocsSection } from '@/components/docs/docs-page-layout'
import { CodeTabs } from '@/components/docs/code-tabs'
import { ApiDocsFrame, docsPageMetadata, simpleSamples } from '@/components/docs/api-docs'
import { MAX_WINDOW_DAYS } from '@/lib/metrics/performance'

/** `GET /api/v1/analytics/performance`. The window bound is the builder's own constant. */
export const revalidate = 3600

const HREF = '/docs/api/performance'

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return docsPageMetadata(params, {
    surfaceKey: 'apiPerformance',
    description: (locale) => createTranslator(getMessages(locale), 'docsApi.pages.performance')('description'),
    path: HREF,
  })
}

export default async function PerformancePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  const t = createTranslator(getMessages(locale), 'docsApi')

  const sections: DocsSection[] = [
    {
      id: 'request',
      title: t('sections.request'),
      content: (
        <>
          <CodeTabs samples={simpleSamples('GET', '/analytics/performance?days=30&platform=linkedin', 'report')} />
          <P>{renderInlineCode(t('pages.performance.body', { max: String(MAX_WINDOW_DAYS) }))}</P>
        </>
      ),
    },
    {
      id: 'response',
      title: t('sections.response'),
      content: (
        <>
          <Pre label="200 OK">{`{
  "object": "performance",
  "workspaceId": "ws_...",
  "window": { "from": "2026-09-23T00:00:00.000Z", "to": "2026-10-22T12:00:00.000Z" },
  "platforms": [
    {
      "platform": "linkedin",
      "postCount": 12,
      "totals": { "likes": 340, "comments": 41, "shares": 9, "impressions": 18200 },
      "engagement": 390,
      "rate": 0.0214,
      "skipped": 0,
      "syncedAt": "2026-10-22T06:00:00.000Z",
      "oldestAsOf": "2026-10-22T06:00:00.000Z"
    }
  ],
  "rows": [
    {
      "postId": "pQ7x...",
      "platform": "linkedin",
      "text": "Shipped the API today.",
      "publishedAt": "2026-10-01T09:00:04.000Z",
      "metrics": {
        "likes": { "value": 52, "state": "measured", "asOf": "2026-10-22T06:00:00.000Z" },
        "impressions": { "value": 2400, "state": "measured", "basis": "impressions" }
      },
      "engagement": 61,
      "rate": 0.0254,
      "degraded": []
    }
  ],
  "rowCount": 12,
  "degradedRows": 0
}`}</Pre>
          <P>{renderInlineCode(t('pages.performance.cellsBody'))}</P>
          <P>{renderInlineCode(t('pages.performance.coverageBody'))}</P>
          <P>{renderInlineCode(t('pages.performance.versionsBody'))}</P>
          <Callout>{renderInlineCode(t('pages.performance.freshnessBody'))}</Callout>
        </>
      ),
    },
  ]

  return (
    <ApiDocsFrame
      locale={locale}
      href={HREF}
      surfaceKey="apiPerformance"
      subtitle={t('pages.performance.subtitle')}
      endpoint={{ method: 'GET', path: '/analytics/performance', scopes: 'read' }}
      sections={sections}
    />
  )
}
