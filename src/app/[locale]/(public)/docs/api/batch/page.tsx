import React from 'react'
import { setRequestLocale } from 'next-intl/server'
import { getMessages, createTranslator } from '@/lib/translations'
import { P, Pre, Callout, renderInlineCode, type DocsSection } from '@/components/docs/docs-page-layout'
import { CodeTabs } from '@/components/docs/code-tabs'
import { ApiDocsFrame, bodySamples, simpleSamples, docsPageMetadata } from '@/components/docs/api-docs'
import { MAX_BATCH_CHANGE, MAX_BATCH_COMMENTS, MAX_BATCH_MEDIA, MAX_BATCH_PUBLISH, MAX_BATCH_READ, MAX_BATCH_SCHEDULE } from '@/lib/api-v1/batch-limits'

/**
 * Several stored posts in one request (#3096): `POST /api/v1/posts/schedule`,
 * `/publish`, `/unschedule` and `/delete`, `PATCH /api/v1/posts`,
 * `PUT /api/v1/posts/media` (#3181), and `GET /api/v1/posts?ids=` and
 * `/posts/comments?ids=`.
 *
 * Every bound on the page is read from `batch-limits.ts`, the constants the
 * routes enforce, so the page cannot name a number the API does not hold.
 */
export const revalidate = 3600

const HREF = '/docs/api/batch'

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return docsPageMetadata(params, {
    surfaceKey: 'apiBatch',
    description: (locale) => createTranslator(getMessages(locale), 'docsApi.pages.batch')('description'),
    path: HREF,
  })
}

export default async function BatchPostsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  const t = createTranslator(getMessages(locale), 'docsApi')
  const vars = {
    schedule: String(MAX_BATCH_SCHEDULE),
    read: String(MAX_BATCH_READ),
    comments: String(MAX_BATCH_COMMENTS),
    publish: String(MAX_BATCH_PUBLISH),
    change: String(MAX_BATCH_CHANGE),
    media: String(MAX_BATCH_MEDIA),
    id: '{id}',
  }

  const sections: DocsSection[] = [
    {
      id: 'overview',
      title: t('pages.batch.overviewTitle'),
      content: (
        <>
          <P>{renderInlineCode(t('pages.batch.overviewBody', vars))}</P>
          <Callout>{renderInlineCode(t('pages.batch.limitsBody', vars))}</Callout>
        </>
      ),
    },
    {
      id: 'schedule',
      title: t('pages.batch.scheduleTitle'),
      content: (
        <>
          <P>{renderInlineCode(t('pages.batch.scheduleBody', vars))}</P>
          <CodeTabs
            samples={bodySamples(
              'POST',
              '/posts/schedule',
              {
                schedules: [
                  { postId: 'pQ7x...', scheduledFor: '2026-12-01T09:00:00Z' },
                  { postId: 'pR2k...', scheduledFor: '2026-12-02T09:00:00Z' },
                ],
              },
              'batch',
              { idempotent: true },
            )}
          />
          <Pre label="202 Accepted">{`{
  "object": "post_batch",
  "campaignId": null,
  "posts": [
    { "object": "post_result", "id": "pQ7x...", "status": "accepted", "reason": null,
      "scheduledFor": "2026-12-01T09:00:00.000Z", ... },
    { "object": "post_result", "id": "pR2k...", "status": "rejected", "reason": "daily_cap_reached", ... }
  ]
}`}</Pre>
          <P>{renderInlineCode(t('pages.batch.scheduleMovesBody', vars))}</P>
        </>
      ),
    },
    {
      id: 'publish',
      title: t('pages.batch.publishTitle'),
      content: (
        <>
          <P>{renderInlineCode(t('pages.batch.publishBody', vars))}</P>
          <CodeTabs samples={bodySamples('POST', '/posts/publish', { postIds: ['pQ7x...', 'pR2k...'] }, 'batch', { idempotent: true })} />
          <Pre label="202 Accepted">{`{
  "object": "post_batch",
  "campaignId": null,
  "posts": [
    { "object": "post_result", "id": "pQ7x...", "platform": "linkedin", "status": "accepted", "reason": null, ... },
    { "object": "post_result", "id": "pR2k...", "platform": "x", "status": "rejected", "reason": "text_too_long", ... }
  ]
}`}</Pre>
          <P>{renderInlineCode(t('pages.batch.publishTikTokBody', vars))}</P>
        </>
      ),
    },
    {
      id: 'read',
      title: t('pages.batch.readTitle'),
      content: (
        <>
          <P>{renderInlineCode(t('pages.batch.readBody', vars))}</P>
          <CodeTabs samples={simpleSamples('GET', '/posts?ids=pQ7x...,pR2k...', 'posts')} />
          <Pre label="200 OK">{`{
  "object": "list",
  "posts": [
    { "object": "post", "id": "pQ7x...", "status": "published", "publishedUrl": "https://...", ... }
  ],
  "nextCursor": null,
  "notFound": ["pR2k..."]
}`}</Pre>
        </>
      ),
    },
    {
      id: 'comments',
      title: t('pages.batch.commentsTitle'),
      content: (
        <>
          <P>{renderInlineCode(t('pages.batch.commentsBody', vars))}</P>
          <CodeTabs samples={simpleSamples('GET', '/posts/comments?ids=pQ7x...,pR2k...', 'batch')} />
          <Pre label="200 OK">{`{
  "object": "post_comments_batch",
  "readCount": 1,
  "failedCount": 1,
  "posts": [
    { "postId": "pQ7x...", "platform": "x", "comments": [ { "id": "...", "text": "..." } ], "nextCursor": null, ... },
    { "object": "post_error", "id": "pR2k...",
      "error": { "type": "invalid_request_error", "code": "comments_unsupported", "message": "..." } }
  ]
}`}</Pre>
        </>
      ),
    },
    {
      id: 'update',
      title: t('pages.batch.updateTitle'),
      content: (
        <>
          <P>{renderInlineCode(t('pages.batch.updateBody', vars))}</P>
          <CodeTabs
            samples={bodySamples(
              'PATCH',
              '/posts',
              {
                updates: [
                  { postId: 'pQ7x...', text: 'New copy for this one.' },
                  { postId: 'pR2k...', scheduledFor: '2026-12-02T09:30:00Z' },
                ],
              },
              'batch',
              { idempotent: true },
            )}
          />
          <Pre label="200 OK">{`{
  "object": "post_update_batch",
  "updatedCount": 1,
  "failedCount": 1,
  "posts": [
    { "object": "post", "id": "pQ7x...", "status": "draft", ... },
    { "object": "post_error", "id": "pR2k...",
      "error": { "type": "invalid_request_error", "code": "daily_cap_reached", "message": "..." },
      "post": { "object": "post", "id": "pR2k...", "status": "scheduled", ... } }
  ]
}`}</Pre>
          <P>{renderInlineCode(t('pages.batch.updateMovesBody', vars))}</P>
        </>
      ),
    },
    {
      id: 'media',
      title: t('pages.batch.mediaTitle'),
      content: (
        <>
          <P>{renderInlineCode(t('pages.batch.mediaBody', vars))}</P>
          <CodeTabs
            samples={bodySamples(
              'PUT',
              '/posts/media',
              {
                updates: [
                  { postId: 'pQ7x...', media: ['med_8sKq...'] },
                  { postId: 'pR2k...', media: [] },
                ],
              },
              'batch',
            )}
          />
          <Pre label="200 OK">{`{
  "object": "post_media_batch",
  "updatedCount": 1,
  "failedCount": 1,
  "posts": [
    { "object": "post", "id": "pQ7x...", "status": "scheduled", "readiness": { ... }, ... },
    { "object": "post_error", "id": "pR2k...",
      "error": { "type": "invalid_request_error", "code": "post_already_published", "message": "..." } }
  ]
}`}</Pre>
        </>
      ),
    },
    {
      id: 'unschedule',
      title: t('pages.batch.unscheduleTitle'),
      content: (
        <>
          <P>{renderInlineCode(t('pages.batch.unscheduleBody', vars))}</P>
          <CodeTabs samples={bodySamples('POST', '/posts/unschedule', { postIds: ['pQ7x...', 'pR2k...'] }, 'batch')} />
          <Pre label="200 OK">{`{
  "object": "post_unschedule_batch",
  "unscheduledCount": 1,
  "failedCount": 1,
  "posts": [
    { "object": "post", "id": "pQ7x...", "status": "draft", "unscheduled": true, ... },
    { "object": "post_error", "id": "pR2k...",
      "error": { "type": "invalid_request_error", "code": "post_already_published", "message": "..." } }
  ]
}`}</Pre>
        </>
      ),
    },
    {
      id: 'delete',
      title: t('pages.batch.deleteTitle'),
      content: (
        <>
          <P>{renderInlineCode(t('pages.batch.deleteBody', vars))}</P>
          <CodeTabs samples={bodySamples('POST', '/posts/delete', { postIds: ['pQ7x...', 'pR2k...'] }, 'batch')} />
          <Pre label="200 OK">{`{
  "object": "post_delete_batch",
  "deletedCount": 2,
  "failedCount": 0,
  "posts": [
    { "object": "post_deleted", "id": "pQ7x...", "softDeleted": false, ... },
    { "object": "post_deleted", "id": "pR2k...", "softDeleted": true, ... }
  ]
}`}</Pre>
          <Callout>{renderInlineCode(t('pages.batch.deletePlatformBody', vars))}</Callout>
        </>
      ),
    },
    {
      id: 'failures',
      title: t('pages.batch.failuresTitle'),
      content: <P>{renderInlineCode(t('pages.batch.failuresBody', vars))}</P>,
    },
  ]

  return (
    <ApiDocsFrame
      locale={locale}
      href={HREF}
      surfaceKey="apiBatch"
      subtitle={t('pages.batch.subtitle')}
      endpoint={{ method: 'POST', path: '/posts/schedule', scopes: 'publish' }}
      sections={sections}
    />
  )
}
