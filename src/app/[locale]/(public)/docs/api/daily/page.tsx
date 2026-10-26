import React from 'react'
import { setRequestLocale } from 'next-intl/server'
import { getMessages, createTranslator } from '@/lib/translations'
import { P, Pre, Callout, renderInlineCode, type DocsSection } from '@/components/docs/docs-page-layout'
import { CodeTabs } from '@/components/docs/code-tabs'
import { ApiDocsFrame, docsPageMetadata, simpleSamples } from '@/components/docs/api-docs'
import { getDailyEngagement } from '@/lib/api-v1/spec/analytics'

/** `GET /api/v1/analytics/daily`. The window bound is the spec's own, which the route test holds to the route. */
export const revalidate = 3600

const HREF = '/docs/api/daily'
const MAX_DAYS = getDailyEngagement.params?.find((p) => p.name === 'days')?.schema.maximum as number

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return docsPageMetadata(params, {
    surfaceKey: 'apiDaily',
    description: (locale) => createTranslator(getMessages(locale), 'docsApi.pages.daily')('description'),
    path: HREF,
  })
}

export default async function DailyPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  const t = createTranslator(getMessages(locale), 'docsApi')

  const sections: DocsSection[] = [
    {
      id: 'request',
      title: t('sections.request'),
      content: (
        <>
          <CodeTabs samples={simpleSamples('GET', '/analytics/daily?days=7', 'history')} />
          <P>{renderInlineCode(t('pages.daily.body', { max: String(MAX_DAYS) }))}</P>
        </>
      ),
    },
    {
      id: 'response',
      title: t('sections.response'),
      content: (
        <>
          <Pre label="200 OK">{`{
  "object": "engagement_history",
  "schema": { "fields": [
    { "name": "date", "type": "DATE", "mode": "NULLABLE" },
    { "name": "platform", "type": "STRING", "mode": "NULLABLE" },
    { "name": "likes", "type": "INTEGER", "mode": "NULLABLE" },
    ...
  ] },
  "rows": [
    { "date": "2026-10-21", "platform": "linkedin", "likes": 7, "comments": 3, "shares": 1,
      "impressions": 210, "reachBasis": "impressions", "reach": null, "profileVisits": 4,
      "degraded": null, "awaitingPermission": null, ... },
    { "date": "2026-10-21", "platform": "all", "likes": 7, "comments": 3, "shares": 1,
      "impressions": 210, "reachBasis": "impressions", "reach": null, ... }
  ],
  "rowCount": 14,
  "workspaceId": "ws_...",
  "days": 7,
  "startDate": "2026-10-16",
  "endDate": "2026-10-22",
  "platforms": ["linkedin"],
  "platformTotals": { "linkedin": { "likes": 31, "comments": 9, "shares": 4, "impressions": 1480 } },
  "rangeTotals": { "likes": 31, "comments": 9, "shares": 4, "impressions": 1480 },
  "followers": {
    "schema": { "fields": [ ... ] },
    "rows": [
      { "date": "2026-10-21", "accountId": "acc_...", "accountName": "Antwork", "platform": "linkedin",
        "followers": 415, "dailyChange": 5, "approximate": null, "unavailableReason": null }
    ],
    "rowCount": 7
  }
}`}</Pre>
          <P>{renderInlineCode(t('pages.daily.tableBody'))}</P>
          <P>{renderInlineCode(t('pages.daily.followersBody'))}</P>
        </>
      ),
    },
    {
      id: 'post',
      title: 'postId',
      content: (
        <>
          <CodeTabs samples={simpleSamples('GET', '/analytics/daily?postId=pQ7x...', 'history')} />
          <P>{renderInlineCode(t('pages.daily.postBody'))}</P>
          <Callout>{renderInlineCode(t('pages.daily.freshnessBody'))}</Callout>
        </>
      ),
    },
  ]

  return (
    <ApiDocsFrame
      locale={locale}
      href={HREF}
      surfaceKey="apiDaily"
      subtitle={t('pages.daily.subtitle')}
      endpoint={{ method: 'GET', path: '/analytics/daily', scopes: 'read' }}
      sections={sections}
    />
  )
}
