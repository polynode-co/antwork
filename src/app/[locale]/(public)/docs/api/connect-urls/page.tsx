import React from 'react'
import { setRequestLocale } from 'next-intl/server'
import { getMessages, createTranslator } from '@/lib/translations'
import { P, Pre, Callout, renderInlineCode, type DocsSection } from '@/components/docs/docs-page-layout'
import { CodeTabs } from '@/components/docs/code-tabs'
import { ApiDocsFrame, docsPageMetadata, simpleSamples } from '@/components/docs/api-docs'

/** `GET /api/v1/workspaces/{id}/connect-urls`. */
export const revalidate = 3600

const HREF = '/docs/api/connect-urls'

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return docsPageMetadata(params, {
    surfaceKey: 'apiConnectUrls',
    description: (locale) => createTranslator(getMessages(locale), 'docsApi.pages.connectUrls')('description'),
    path: HREF,
  })
}

export default async function ConnectUrlsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  const t = createTranslator(getMessages(locale), 'docsApi')

  const sections: DocsSection[] = [
    {
      id: 'request',
      title: t('sections.request'),
      content: (
        <>
          <CodeTabs samples={simpleSamples('GET', '/workspaces/ws_.../connect-urls', 'links')} />
          <P>{renderInlineCode(t('pages.connectUrls.body'))}</P>
        </>
      ),
    },
    {
      id: 'response',
      title: t('sections.response'),
      content: (
        <>
          <Pre label="200 OK">{`{
  "object": "connect_urls",
  "workspaceId": "ws_...",
  "urls": {
    "linkedin": "https://antwork.io/connect/linkedin?workspaceId=ws_...&userId=...&mcpToken=...",
    "x": "https://antwork.io/connect/x?workspaceId=ws_...&userId=...&mcpToken=...",
    "...": "one per platform"
  },
  "alreadyConnected": ["linkedin"],
  "notConnected": ["bluesky", "facebook", "instagram", "mastodon", "pinterest", "threads", "tiktok", "x", "youtube"],
  "requirements": { "instagram": "Instagram connects only a Professional account ..." },
  "expiresAt": "2026-10-22T10:15:00.000Z"
}`}</Pre>
          <P>{renderInlineCode(t('pages.connectUrls.expiryBody'))}</P>
          <Callout>{renderInlineCode(t('pages.connectUrls.disconnectBody'))}</Callout>
        </>
      ),
    },
  ]

  return (
    <ApiDocsFrame
      locale={locale}
      href={HREF}
      surfaceKey="apiConnectUrls"
      subtitle={t('pages.connectUrls.subtitle')}
      endpoint={{ method: 'GET', path: '/workspaces/{id}/connect-urls', scopes: 'read' }}
      sections={sections}
    />
  )
}
