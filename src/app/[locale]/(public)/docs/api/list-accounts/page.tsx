import React from 'react'
import { setRequestLocale } from 'next-intl/server'
import { getMessages, createTranslator } from '@/lib/translations'
import { P, Pre, Callout, renderInlineCode, type DocsSection } from '@/components/docs/docs-page-layout'
import { CodeTabs } from '@/components/docs/code-tabs'
import { ApiDocsFrame, apiPlatformList, docsPageMetadata, simpleSamples } from '@/components/docs/api-docs'

/** `GET /api/v1/accounts`. The first call any integration makes. */
export const revalidate = 3600

const HREF = '/docs/api/list-accounts'

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return docsPageMetadata(params, {
    surfaceKey: 'apiAccounts',
    description: (locale) => createTranslator(getMessages(locale), 'docsApi.pages.accounts')('description'),
    path: HREF,
  })
}

export default async function ListAccountsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  const t = createTranslator(getMessages(locale), 'docsApi')
  const platforms = apiPlatformList(locale)

  const sections: DocsSection[] = [
    {
      id: 'request',
      title: t('sections.request'),
      content: (
        <>
          <CodeTabs samples={simpleSamples('GET', '/accounts', 'accounts')} />
          <P>{renderInlineCode(t('accounts.filterBody'))}</P>
        </>
      ),
    },
    {
      id: 'response',
      title: t('sections.response'),
      content: (
        <>
          <Pre label="200 OK">{`{
  "object": "list",
  "accounts": [
    {
      "object": "account",
      "id": "acc_linkedin",
      "workspaceId": "ws_...",
      "platform": "linkedin",
      "name": "Iker on LinkedIn",
      "handle": "iker",
      "accountType": "personal",
      "active": true,
      "tokenHealth": "healthy",
      "connectedAt": "2026-01-05T09:00:00.000Z"
    }
  ]
}`}</Pre>
          <P>{renderInlineCode(t('accounts.platformNote', { platforms }))}</P>
          <Callout>{renderInlineCode(t('accounts.healthCallout'))}</Callout>
        </>
      ),
    },
  ]

  return (
    <ApiDocsFrame
      locale={locale}
      href={HREF}
      surfaceKey="apiAccounts"
      subtitle={t('accounts.intro')}
      endpoint={{ method: 'GET', path: '/accounts', scopes: 'read' }}
      sections={sections}
    />
  )
}
