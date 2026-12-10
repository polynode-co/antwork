import React from 'react'
import { setRequestLocale } from 'next-intl/server'
import { getMessages, createTranslator } from '@/lib/translations'
import { P, Pre, Callout, renderInlineCode, type DocsSection } from '@/components/docs/docs-page-layout'
import { CodeTabs } from '@/components/docs/code-tabs'
import { ApiDocsFrame, bodySamples, docsPageMetadata } from '@/components/docs/api-docs'
import { PLATFORM_POSTS_DEFAULT, PLATFORM_POSTS_MAX, PLATFORM_READS_PER_WINDOW } from '@/lib/api-v1/platform-read-limit'

/** `POST /api/v1/accounts/{id}/platform-posts:fetch`. The bounds are the spec's and the limiter's own. */
export const revalidate = 3600

const HREF = '/docs/api/platform-posts'

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return docsPageMetadata(params, {
    surfaceKey: 'apiPlatformPosts',
    description: (locale) => createTranslator(getMessages(locale), 'docsApi.pages.platformPosts')('description'),
    path: HREF,
  })
}

export default async function PlatformPostsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  const t = createTranslator(getMessages(locale), 'docsApi')

  const sections: DocsSection[] = [
    {
      id: 'request',
      title: t('sections.request'),
      content: (
        <>
          <CodeTabs samples={bodySamples('POST', '/accounts/acc_x/platform-posts:fetch', { maxPosts: PLATFORM_POSTS_DEFAULT }, 'posts')} />
          <P>{renderInlineCode(t('pages.platformPosts.body', { max: String(PLATFORM_POSTS_MAX), default: String(PLATFORM_POSTS_DEFAULT) }))}</P>
          <P>{renderInlineCode(t('pages.platformPosts.pagingBody'))}</P>
          <Callout>{renderInlineCode(t('pages.platformPosts.costBody', { limit: String(PLATFORM_READS_PER_WINDOW) }))}</Callout>
          <P>{renderInlineCode(t('pages.platformPosts.discoveryBody'))}</P>
        </>
      ),
    },
    {
      id: 'response',
      title: t('sections.response'),
      content: (
        <>
          <Pre label="200 OK">{`{
  "object": "platform_posts",
  "accountId": "acc_x",
  "workspaceId": "ws_...",
  "platform": "x",
  "accountName": "Antwork",
  "accountHandle": "@antwork",
  "posts": [
    {
      "id": "1849...",
      "text": "Shipped the API today.",
      "publishedAt": "2026-10-21T09:00:04.000Z",
      "engagementMetrics": { "likes": 52, "comments": 4, "shares": 9, "impressions": 2400 },
      "mediaType": "text",
      "permalink": "https://x.com/antwork/status/1849..."
    }
  ],
  "postCount": 1
}`}</Pre>
          <P>{renderInlineCode(t('pages.platformPosts.previewBody'))}</P>
          <P>{renderInlineCode(t('pages.platformPosts.scheduledBody'))}</P>
          <P>{renderInlineCode(t('pages.platformPosts.unsupportedBody'))}</P>
        </>
      ),
    },
    {
      id: 'comments',
      title: t('pages.platformPosts.commentsTitle'),
      content: (
        <>
          <CodeTabs samples={bodySamples('POST', '/accounts/acc_x/comments', { platformPostId: '1849...', commentId: '1850...', text: 'Thanks!' }, 'reply', { idempotent: true })} />
          <P>{renderInlineCode(t('pages.platformPosts.commentsBody'))}</P>
        </>
      ),
    },
  ]

  return (
    <ApiDocsFrame
      locale={locale}
      href={HREF}
      surfaceKey="apiPlatformPosts"
      subtitle={t('pages.platformPosts.subtitle')}
      endpoint={{ method: 'POST', path: '/accounts/{id}/platform-posts:fetch', scopes: 'read' }}
      sections={sections}
    />
  )
}
