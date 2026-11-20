import React from 'react'
import { setRequestLocale } from 'next-intl/server'
import { getMessages, createTranslator } from '@/lib/translations'
import { P, Pre, Callout, FieldTable, renderInlineCode, type DocsSection } from '@/components/docs/docs-page-layout'
import { CodeTabs } from '@/components/docs/code-tabs'
import { ApiDocsFrame, docsPageMetadata, bodySamples, batchPointerSection } from '@/components/docs/api-docs'
import { MAX_SCHEDULE_DAYS } from '@/lib/posts/create-posts'

/** `PATCH /api/v1/posts/{id}` and `PUT /api/v1/posts/{id}/media`. */
export const revalidate = 3600

const HREF = '/docs/api/update-post'

const FIELDS = [
  { name: 'text', type: 'string' },
  { name: 'hashtags', type: 'string[]' },
  { name: 'goal', type: 'string' },
  { name: 'accountId', type: 'string' },
  { name: 'options', type: 'object | null' },
  { name: 'newBoardName', type: 'string' },
  { name: 'scheduledFor', type: 'ISO 8601' },
  { name: 'status', type: "'draft'" },
] as const

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return docsPageMetadata(params, {
    surfaceKey: 'apiUpdate',
    description: (locale) => createTranslator(getMessages(locale), 'docsApi.pages.update')('description'),
    path: HREF,
  })
}

export default async function UpdatePostPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  const messages = getMessages(locale)
  const t = createTranslator(messages, 'docsApi')
  const chrome = createTranslator(messages, 'docsChrome')

  const sections: DocsSection[] = [
    {
      id: 'request',
      title: t('sections.request'),
      content: (
        <>
          <P>{renderInlineCode(t('pages.update.intro'))}</P>
          <CodeTabs
            samples={bodySamples(
              'PATCH',
              '/posts/pQ7x...',
              { text: 'Shipping the new editor today', options: { privacyStatus: 'unlisted' }, scheduledFor: '2026-11-05T10:00:00Z' },
              'post',
              { idempotent: true },
            )}
          />
          <FieldTable
            requiredLabel={chrome('required')}
            rows={FIELDS.map(({ name, type }) => ({
              name,
              type,
              desc: renderInlineCode(t(`pages.update.fields.${name}`, { days: String(MAX_SCHEDULE_DAYS), id: '{id}' })),
            }))}
          />
          <P>{renderInlineCode(t('pages.update.scopeBody'))}</P>
        </>
      ),
    },
    {
      id: 'response',
      title: t('sections.response'),
      content: (
        <>
          <P>{renderInlineCode(t('pages.update.responseBody'))}</P>
          <Pre label="409 Conflict">{`{
  "error": {
    "type": "invalid_request_error",
    "code": "daily_cap_reached",
    "message": "This account has reached its daily cap ... The edit is saved; the post keeps its old time."
  },
  "post": { "object": "post", "id": "pQ7x...", "status": "scheduled", ... }
}`}</Pre>
          <Callout>{renderInlineCode(t('pages.update.refusalsBody'))}</Callout>
        </>
      ),
    },
    {
      id: 'media',
      title: t('pages.update.mediaTitle'),
      content: (
        <>
          <P>{renderInlineCode(t('pages.update.mediaBody'))}</P>
          <CodeTabs
            samples={bodySamples(
              'PUT',
              '/posts/pQ7x.../media',
              { media: ['https://firebasestorage.googleapis.com/v0/b/.../o/workspaces%2Fws_...%2Fmedia%2Fcover.jpg?alt=media'] },
              'post',
            )}
          />
          <P>{renderInlineCode(t('pages.update.mediaResponseBody'))}</P>
          <P>{renderInlineCode(t('pages.update.fitBody'))}</P>
          <CodeTabs samples={bodySamples('POST', '/posts/pQ7x.../media/fit', { mode: 'crop' }, 'post')} />
        </>
      ),
    },
  ]
  // The batch form of this endpoint (#3096).
  sections.push(batchPointerSection(t, 'update'))

  return (
    <ApiDocsFrame
      locale={locale}
      href={HREF}
      surfaceKey="apiUpdate"
      subtitle={t('pages.update.subtitle')}
      endpoint={{ method: 'PAT', path: '/posts/{id}', scopes: 'write · publish' }}
      sections={sections}
    />
  )
}
