import React from 'react'
import { setRequestLocale } from 'next-intl/server'
import { getMessages, createTranslator } from '@/lib/translations'
import { P, Pre, FieldTable, renderInlineCode, type DocsSection } from '@/components/docs/docs-page-layout'
import { CodeTabs } from '@/components/docs/code-tabs'
import { ApiDocsFrame, docsPageMetadata, simpleSamples, batchPointerSection } from '@/components/docs/api-docs'
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from '@/lib/api-v1/constants'

/** `GET /api/v1/posts`. Page sizes are the route's own constants. */
export const revalidate = 3600

const HREF = '/docs/api/list-posts'

/** The filters `listPosts` answers from an index (`src/lib/posts/list-posts.ts`). */
const FILTERS = [
  { name: 'status', type: 'string' },
  { name: 'workspaceId', type: 'string' },
  { name: 'accountId', type: 'string' },
  { name: 'campaignId', type: 'string' },
  { name: 'from', type: 'ISO 8601' },
  { name: 'to', type: 'ISO 8601' },
  { name: 'updatedSince', type: 'ISO 8601' },
  { name: 'attention', type: 'boolean' },
] as const

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return docsPageMetadata(params, {
    surfaceKey: 'apiList',
    description: (locale) => createTranslator(getMessages(locale), 'docsApi.pages.list')('description'),
    path: HREF,
  })
}

export default async function ListPostsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  const messages = getMessages(locale)
  const t = createTranslator(messages, 'docsApi')
  const chrome = createTranslator(messages, 'docsChrome')
  const filterRows = FILTERS.map((f) => ({
    name: f.name,
    type: f.type,
    desc: renderInlineCode(t(`pages.list.filters.${f.name}`)),
  }))

  const sections: DocsSection[] = [
    {
      id: 'request',
      title: t('sections.request'),
      content: (
        <>
          <P>
            {renderInlineCode(
              t('poll.listBody', { max: String(MAX_PAGE_SIZE), default: String(DEFAULT_PAGE_SIZE) }),
            )}
          </P>
          <CodeTabs samples={simpleSamples('GET', '/posts?status=scheduled&limit=25', 'page')} />
        </>
      ),
    },
    {
      id: 'filters',
      title: t('sections.filters'),
      content: (
        <>
          <P>{renderInlineCode(t('pages.list.filters.intro'))}</P>
          <FieldTable rows={filterRows} requiredLabel={chrome('required')} />
          <P>{renderInlineCode(t('pages.list.filters.orderBody'))}</P>
          <CodeTabs
            samples={simpleSamples('GET', '/posts?workspaceId=ws_...&from=2026-11-01T00:00:00Z&to=2026-11-30T23:59:59Z', 'calendar')}
          />
        </>
      ),
    },
    {
      id: 'response',
      title: t('sections.response'),
      content: (
        <Pre label="200 OK">{`{
  "object": "list",
  "posts": [ ... ],
  "nextCursor": "MTc5MDA3..."
}`}</Pre>
      ),
    },
  ]
  // The batch form of this endpoint (#3096).
  sections.push(batchPointerSection(t, 'list'))

  return (
    <ApiDocsFrame
      locale={locale}
      href={HREF}
      surfaceKey="apiList"
      subtitle={t('pages.list.subtitle')}
      endpoint={{ method: 'GET', path: '/posts', scopes: 'read' }}
      sections={sections}
    />
  )
}
