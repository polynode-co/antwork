import React from 'react'
import { setRequestLocale } from 'next-intl/server'
import { getMessages, createTranslator } from '@/lib/translations'
import { P, Pre, renderInlineCode, type DocsSection } from '@/components/docs/docs-page-layout'
import { CodeTabs } from '@/components/docs/code-tabs'
import { ApiDocsFrame, docsPageMetadata, simpleSamples } from '@/components/docs/api-docs'
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from '@/lib/api-v1/constants'

/** `GET /api/v1/media`. Page sizes are the route's own constants. */
export const revalidate = 3600

const HREF = '/docs/api/list-media'

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return docsPageMetadata(params, {
    surfaceKey: 'apiMedia',
    description: (locale) => createTranslator(getMessages(locale), 'docsApi.pages.media')('description'),
    path: HREF,
  })
}

export default async function ListMediaPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  const t = createTranslator(getMessages(locale), 'docsApi')

  const sections: DocsSection[] = [
    {
      id: 'request',
      title: t('sections.request'),
      content: (
        <>
          <CodeTabs samples={simpleSamples('GET', '/media?type=video&limit=25', 'page')} />
          <P>
            {renderInlineCode(
              t('pages.media.body', { max: String(MAX_PAGE_SIZE), default: String(DEFAULT_PAGE_SIZE) }),
            )}
          </P>
        </>
      ),
    },
    {
      id: 'response',
      title: t('sections.response'),
      content: (
        <Pre label="200 OK">{`{
  "object": "list",
  "media": [
    {
      "object": "media",
      "id": "med_...",
      "workspaceId": "ws_...",
      "url": "https://firebasestorage.googleapis.com/v0/b/.../o/...mp4?alt=media",
      "name": "launch.mp4",
      "type": "video",
      "size": 18342011,
      "durationSec": 42.5,
      "uploadedAt": "2026-10-01T09:00:00.000Z"
    }
  ],
  "nextCursor": null
}`}</Pre>
      ),
    },
  ]

  return (
    <ApiDocsFrame
      locale={locale}
      href={HREF}
      surfaceKey="apiMedia"
      subtitle={t('pages.media.subtitle')}
      endpoint={{ method: 'GET', path: '/media', scopes: 'read' }}
      sections={sections}
    />
  )
}
