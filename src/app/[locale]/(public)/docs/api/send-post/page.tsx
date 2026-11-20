import React from 'react'
import { setRequestLocale } from 'next-intl/server'
import { getMessages, createTranslator } from '@/lib/translations'
import { P, Pre, Callout, renderInlineCode, type DocsSection } from '@/components/docs/docs-page-layout'
import { CodeTabs } from '@/components/docs/code-tabs'
import { ApiDocsFrame, bodySamples, docsPageMetadata, batchPointerSection } from '@/components/docs/api-docs'
import { MAX_SCHEDULE_DAYS } from '@/lib/posts/create-posts'
import { MAX_CAMPAIGN_POSTS } from '@/lib/api-v1/send'

/**
 * Sending stored posts: `POST /api/v1/posts/{id}/publish`, `/schedule`,
 * `/unschedule`, and `POST /api/v1/campaigns/{id}/publish` and `/schedule`.
 */
export const revalidate = 3600

const HREF = '/docs/api/send-post'

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return docsPageMetadata(params, {
    surfaceKey: 'apiSend',
    description: (locale) => createTranslator(getMessages(locale), 'docsApi.pages.send')('description'),
    path: HREF,
  })
}

export default async function SendPostPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  const t = createTranslator(getMessages(locale), 'docsApi')
  const vars = { days: String(MAX_SCHEDULE_DAYS), max: String(MAX_CAMPAIGN_POSTS), id: '{id}' }

  const sections: DocsSection[] = [
    {
      id: 'publish',
      title: t('pages.send.publishTitle'),
      content: (
        <>
          <P>{renderInlineCode(t('pages.send.publishBody', vars))}</P>
          <CodeTabs samples={bodySamples('POST', '/posts/pQ7x.../publish', {}, 'post', { idempotent: true })} />
          <Pre label="202 Accepted">{`{
  "object": "post",
  "id": "pQ7x...",
  "status": "scheduled",
  "scheduledFor": "2026-11-05T10:00:00.000Z",
  "readiness": { "characterCount": 112, "characterLimit": 280, "overLimit": false,
                 "mediaRequired": false, "settingsRequired": false, "publishBlocker": null },
  "editUrl": "https://antwork.io/workspace/ws_.../compose?postId=pQ7x...",
  "retried": false,
  ...
}`}</Pre>
          <P>{renderInlineCode(t('pages.send.retryBody', vars))}</P>
        </>
      ),
    },
    {
      id: 'schedule',
      title: t('pages.send.scheduleTitle'),
      content: (
        <>
          <P>{renderInlineCode(t('pages.send.scheduleBody', vars))}</P>
          <CodeTabs
            samples={bodySamples('POST', '/posts/pQ7x.../schedule', { scheduledFor: '2026-11-05T10:00:00Z' }, 'post', { idempotent: true })}
          />
          <P>{renderInlineCode(t('pages.send.unscheduleBody', vars))}</P>
        </>
      ),
    },
    {
      id: 'refusals',
      title: t('pages.send.refusalsTitle'),
      content: (
        <>
          <P>{renderInlineCode(t('pages.send.refusalsBody', vars))}</P>
          <Pre label="409 Conflict">{`{
  "error": {
    "type": "invalid_request_error",
    "code": "daily_cap_reached",
    "message": "This X account has reached its daily cap ..."
  }
}`}</Pre>
          <Callout>{renderInlineCode(t('pages.send.tiktokBody', vars))}</Callout>
        </>
      ),
    },
    {
      id: 'campaigns',
      title: t('pages.send.campaignsTitle'),
      content: (
        <>
          <P>{renderInlineCode(t('pages.send.campaignsBody', vars))}</P>
          <CodeTabs samples={bodySamples('POST', '/campaigns/camp-1a2b3c4d5e6f/publish', {}, 'batch', { idempotent: true })} />
          <Pre label="202 Accepted">{`{
  "object": "post_batch",
  "campaignId": "camp-1a2b3c4d5e6f",
  "posts": [
    { "object": "post_result", "id": "pQ7x...", "platform": "linkedin", "status": "accepted", "reason": null, ... },
    { "object": "post_result", "id": "pR2k...", "platform": "x", "status": "rejected", "reason": "text_too_long", ... }
  ]
}`}</Pre>
          <P>{renderInlineCode(t('pages.send.campaignsScheduleBody', vars))}</P>
        </>
      ),
    },
  ]
  // The batch form of this endpoint (#3096).
  sections.push(batchPointerSection(t, 'send'))

  return (
    <ApiDocsFrame
      locale={locale}
      href={HREF}
      surfaceKey="apiSend"
      subtitle={t('pages.send.subtitle')}
      endpoint={{ method: 'POST', path: '/posts/{id}/publish', scopes: 'publish' }}
      sections={sections}
    />
  )
}
