import React from 'react'
import { setRequestLocale } from 'next-intl/server'
import { getMessages, createTranslator } from '@/lib/translations'
import { P, Pre, Callout, renderInlineCode, type DocsSection } from '@/components/docs/docs-page-layout'
import { CodeTabs } from '@/components/docs/code-tabs'
import { ApiDocsFrame, bodySamples, docsPageMetadata } from '@/components/docs/api-docs'
import { MAX_IMAGE_UPLOAD_BYTES, MAX_URL_FETCH_UPLOAD_BYTES } from '@/lib/media/upload-limits'

/** `POST /api/v1/media`. The caps are the store's own (`platform-rules.json` `uploadLimits`). */
export const revalidate = 3600

const HREF = '/docs/api/upload-media'

const mb = (bytes: number) => String(Math.round(bytes / (1024 * 1024)))

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return docsPageMetadata(params, {
    surfaceKey: 'apiMediaUpload',
    description: (locale) => createTranslator(getMessages(locale), 'docsApi.pages.mediaUpload')('description'),
    path: HREF,
  })
}

export default async function UploadMediaPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  const t = createTranslator(getMessages(locale), 'docsApi')
  const vars = { image: mb(MAX_IMAGE_UPLOAD_BYTES), link: mb(MAX_URL_FETCH_UPLOAD_BYTES), id: '{id}' }

  const sections: DocsSection[] = [
    {
      id: 'request',
      title: t('sections.request'),
      content: (
        <>
          <P>{renderInlineCode(t('pages.mediaUpload.urlBody', vars))}</P>
          <CodeTabs
            samples={bodySamples(
              'POST',
              '/media',
              { url: 'https://cdn.example.com/launch.png', attachToPostIds: ['pQ7x...'] },
              'media',
              { idempotent: true },
            )}
          />
          <P>{renderInlineCode(t('pages.mediaUpload.attachBody', vars))}</P>
        </>
      ),
    },
    {
      id: 'response',
      title: t('sections.response'),
      content: (
        <>
          <Pre label="201 Created">{`{
  "object": "media",
  "id": "m_8f2...",
  "workspaceId": "ws_...",
  "url": "https://firebasestorage.googleapis.com/v0/b/.../o/workspaces%2Fws_...%2Fmedia%2Fupload-...png?alt=media&token=...",
  "name": "launch.png",
  "type": "image",
  "size": 482113,
  "durationSec": null,
  "uploadedAt": "2026-10-22T10:00:00.000Z",
  "attached": ["pQ7x..."],
  "notAttached": []
}`}</Pre>
          <P>{renderInlineCode(t('pages.mediaUpload.responseBody', vars))}</P>
          <Callout>{renderInlineCode(t('pages.mediaUpload.failuresBody', vars))}</Callout>
        </>
      ),
    },
  ]

  return (
    <ApiDocsFrame
      locale={locale}
      href={HREF}
      surfaceKey="apiMediaUpload"
      subtitle={t('pages.mediaUpload.subtitle')}
      endpoint={{ method: 'POST', path: '/media', scopes: 'media' }}
      sections={sections}
    />
  )
}
