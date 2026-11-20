import React from 'react'
import { setRequestLocale } from 'next-intl/server'
import { getMessages, createTranslator } from '@/lib/translations'
import { P, Pre, Callout, renderInlineCode, type DocsSection } from '@/components/docs/docs-page-layout'
import { CodeTabs } from '@/components/docs/code-tabs'
import { ApiDocsFrame, docsPageMetadata, simpleSamples, batchPointerSection } from '@/components/docs/api-docs'

/** `DELETE /api/v1/posts/{id}`. */
export const revalidate = 3600

const HREF = '/docs/api/delete-post'

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return docsPageMetadata(params, {
    surfaceKey: 'apiDelete',
    description: (locale) => createTranslator(getMessages(locale), 'docsApi.pages.delete')('description'),
    path: HREF,
  })
}

export default async function DeletePostPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  const t = createTranslator(getMessages(locale), 'docsApi')

  const sections: DocsSection[] = [
    {
      id: 'request',
      title: t('sections.request'),
      content: (
        <>
          <P>{renderInlineCode(t('remove.intro'))}</P>
          <CodeTabs samples={simpleSamples('DELETE', '/posts/pQ7x...', 'result')} />
          <P>{renderInlineCode(t('remove.platformBody'))}</P>
        </>
      ),
    },
    {
      id: 'response',
      title: t('sections.response'),
      content: (
        <>
          <Pre label="200 OK">{`{
  "object": "post_deleted",
  "id": "pQ7x...",
  "softDeleted": true,
  "platformDeletionQueuedFor": ["linkedin"],
  "platformDeletionUnsupported": []
}`}</Pre>
          <Callout>{renderInlineCode(t('remove.callout'))}</Callout>
        </>
      ),
    },
  ]
  // The batch form of this endpoint (#3096).
  sections.push(batchPointerSection(t, 'delete'))

  return (
    <ApiDocsFrame
      locale={locale}
      href={HREF}
      surfaceKey="apiDelete"
      subtitle={t('pages.delete.subtitle')}
      endpoint={{ method: 'DEL', path: '/posts/{id}', scopes: 'write' }}
      sections={sections}
    />
  )
}
