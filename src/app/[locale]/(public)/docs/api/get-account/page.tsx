import React from 'react'
import { setRequestLocale } from 'next-intl/server'
import { getMessages, createTranslator } from '@/lib/translations'
import { P, Pre, Callout, renderInlineCode, type DocsSection } from '@/components/docs/docs-page-layout'
import { CodeTabs } from '@/components/docs/code-tabs'
import { ApiDocsFrame, docsPageMetadata, simpleSamples } from '@/components/docs/api-docs'
import { platformSettingFields } from '@/lib/posts/draft-input'
import { DAILY_POST_CAPS } from '@/lib/posts/daily-cap-limits'
import { VOICE_SAMPLE_COUNT } from '@/lib/posts/voice-samples'

/** `GET /api/v1/accounts/{id}`. The settings in the sample are Pinterest's real fields. */
export const revalidate = 3600

const HREF = '/docs/api/get-account'

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return docsPageMetadata(params, {
    surfaceKey: 'apiAccount',
    description: (locale) => createTranslator(getMessages(locale), 'docsApi.pages.account')('description'),
    path: HREF,
  })
}

export default async function GetAccountPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  const t = createTranslator(getMessages(locale), 'docsApi')
  const settings = JSON.stringify(platformSettingFields('pinterest'), null, 2).replace(/\n/g, '\n  ')

  const sections: DocsSection[] = [
    {
      id: 'request',
      title: t('sections.request'),
      content: (
        <>
          <CodeTabs samples={simpleSamples('GET', '/accounts/acc_pinterest', 'account')} />
          <P>{renderInlineCode(t('pages.account.body'))}</P>
        </>
      ),
    },
    {
      id: 'response',
      title: t('sections.response'),
      content: (
        <>
          <Pre label="200 OK">{`{
  "object": "account",
  "id": "acc_pinterest",
  "workspaceId": "ws_...",
  "platform": "pinterest",
  "name": "Antwork",
  "handle": "antwork",
  "accountType": "business",
  "active": true,
  "tokenHealth": "healthy",
  "connectedAt": "2026-01-05T09:00:00.000Z",
  "settings": ${settings},
  "boards": [
    { "id": "1234567890", "name": "Product updates" }
  ],
  "dailyPostCap": { "limit": ${DAILY_POST_CAPS.free.pinterest}, "windowHours": 24, "tier": "free", "publishedLast24h": 1, "scheduledNext24h": 1, "remaining": ${DAILY_POST_CAPS.free.pinterest - 2} }
}`}</Pre>
          <P>{renderInlineCode(t('pages.account.boardsBody'))}</P>
          <P>{renderInlineCode(t('pages.account.capBody'))}</P>
          <P>{renderInlineCode(t('pages.account.capNextFreeBody'))}</P>
          <P>{renderInlineCode(t('pages.account.includeBody', { count: String(VOICE_SAMPLE_COUNT) }))}</P>
          <Callout>{renderInlineCode(t('pages.account.notFoundBody'))}</Callout>
        </>
      ),
    },
  ]

  return (
    <ApiDocsFrame
      locale={locale}
      href={HREF}
      surfaceKey="apiAccount"
      subtitle={t('pages.account.subtitle')}
      endpoint={{ method: 'GET', path: '/accounts/{id}', scopes: 'read' }}
      sections={sections}
    />
  )
}
