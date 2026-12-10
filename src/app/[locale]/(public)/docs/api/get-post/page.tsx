import React from 'react'
import { setRequestLocale } from 'next-intl/server'
import { getMessages, createTranslator } from '@/lib/translations'
import { P, Pre, List, renderInlineCode, type DocsSection } from '@/components/docs/docs-page-layout'
import { CodeTabs } from '@/components/docs/code-tabs'
import { ApiDocsFrame, docsPageMetadata, simpleSamples, batchPointerSection } from '@/components/docs/api-docs'
import { POST_STATUSES } from '@/lib/api-v1/constants'

/** `GET /api/v1/posts/{id}`. The status list is `POST_STATUSES`, the set the route can return. */
export const revalidate = 3600

const HREF = '/docs/api/get-post'

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return docsPageMetadata(params, {
    surfaceKey: 'apiGet',
    description: (locale) => createTranslator(getMessages(locale), 'docsApi.pages.get')('description'),
    path: HREF,
  })
}

export default async function GetPostPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  const t = createTranslator(getMessages(locale), 'docsApi')

  const sections: DocsSection[] = [
    {
      id: 'request',
      title: t('sections.request'),
      content: <CodeTabs samples={simpleSamples('GET', '/posts/pQ7x...', 'post')} />,
    },
    {
      id: 'response',
      title: t('sections.response'),
      content: (
        <>
          <Pre label="200 OK">{`{
  "object": "post",
  "id": "pQ7x...",
  "workspaceId": "ws_...",
  "accountId": "acc_linkedin",
  "platform": "linkedin",
  "campaignId": "b3f1...",
  "status": "published",
  "text": "Shipped the API today.",
  "mediaUrls": [],
  "scheduledFor": "2026-10-01T09:00:00.000Z",
  "publishedAt": "2026-10-01T09:00:04.000Z",
  "publishedUrl": "https://www.linkedin.com/feed/update/...",
  "platformPostId": "urn:li:share:...",
  "error": null,
  "createdAt": "2026-09-22T10:00:00.000Z",
  "updatedAt": "2026-10-01T09:00:04.000Z",
  "readiness": null,
  "editUrl": "https://antwork.io/workspace/ws_.../compose?postId=pQ7x...",
  "settingsUrl": "https://antwork.io/workspace/ws_.../compose?postId=pQ7x...&focus=settings"
}`}</Pre>
          <P>{renderInlineCode(t('poll.errorBody'))}</P>
          <P>{renderInlineCode(t('poll.readinessBody'))}</P>
          <P>{renderInlineCode(t('poll.linksBody'))}</P>
          <P>{renderInlineCode(t('poll.previewBody'))}</P>
          <P>{renderInlineCode(t('poll.notFoundBody'))}</P>
        </>
      ),
    },
    {
      id: 'statuses',
      title: t('poll.statusTitle'),
      content: <List items={POST_STATUSES.map((status) => renderInlineCode(t(`poll.statuses.${status}`)))} />,
    },
  ]
  // The batch form of this endpoint (#3096).
  sections.push(batchPointerSection(t, 'get'))

  return (
    <ApiDocsFrame
      locale={locale}
      href={HREF}
      surfaceKey="apiGet"
      subtitle={t('poll.intro')}
      endpoint={{ method: 'GET', path: '/posts/{id}', scopes: 'read' }}
      sections={sections}
    />
  )
}
