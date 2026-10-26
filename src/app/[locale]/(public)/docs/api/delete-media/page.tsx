import React from 'react'
import { setRequestLocale } from 'next-intl/server'
import { getMessages, createTranslator } from '@/lib/translations'
import { P, Pre, Callout, renderInlineCode, type DocsSection } from '@/components/docs/docs-page-layout'
import { CodeTabs } from '@/components/docs/code-tabs'
import { ApiDocsFrame, docsPageMetadata, simpleSamples } from '@/components/docs/api-docs'

/** `DELETE /api/v1/media/{id}`. */
export const revalidate = 3600

const HREF = '/docs/api/delete-media'

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return docsPageMetadata(params, {
    surfaceKey: 'apiMediaDelete',
    description: (locale) => createTranslator(getMessages(locale), 'docsApi.pages.mediaDelete')('description'),
    path: HREF,
  })
}

export default async function DeleteMediaPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  const t = createTranslator(getMessages(locale), 'docsApi')

  const sections: DocsSection[] = [
    {
      id: 'request',
      title: t('sections.request'),
      content: (
        <>
          <CodeTabs samples={simpleSamples('DELETE', '/media/med_...', 'deleted')} />
          <P>{renderInlineCode(t('pages.mediaDelete.body'))}</P>
        </>
      ),
    },
    {
      id: 'response',
      title: t('sections.response'),
      content: (
        <>
          <Pre label="200 OK">{`{ "object": "media_deleted", "id": "med_...", "deleted": true }`}</Pre>
          <Pre label="409 Conflict">{`{
  "error": {
    "type": "invalid_request_error",
    "code": "media_in_use",
    "message": "launch.mp4 is attached to 1 post(s). Remove it from them first, then delete it."
  },
  "usedInPosts": [
    { "id": "pQ7x...", "status": "scheduled", "scheduledFor": "2026-11-01T09:00:00.000Z" }
  ]
}`}</Pre>
          <P>{renderInlineCode(t('pages.mediaDelete.inUseBody'))}</P>
          <Callout>{renderInlineCode(t('pages.mediaDelete.notFoundBody'))}</Callout>
        </>
      ),
    },
  ]

  return (
    <ApiDocsFrame
      locale={locale}
      href={HREF}
      surfaceKey="apiMediaDelete"
      subtitle={t('pages.mediaDelete.subtitle')}
      endpoint={{ method: 'DEL', path: '/media/{id}', scopes: 'media' }}
      sections={sections}
    />
  )
}
