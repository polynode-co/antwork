import React from 'react'
import { setRequestLocale } from 'next-intl/server'
import { getMessages, createTranslator } from '@/lib/translations'
import { P, Pre, renderInlineCode, type DocsSection } from '@/components/docs/docs-page-layout'
import { CodeTabs } from '@/components/docs/code-tabs'
import { ApiDocsFrame, docsPageMetadata, simpleSamples } from '@/components/docs/api-docs'

/** `GET /api/v1/workspaces`. */
export const revalidate = 3600

const HREF = '/docs/api/list-workspaces'

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return docsPageMetadata(params, {
    surfaceKey: 'apiWorkspaces',
    description: (locale) => createTranslator(getMessages(locale), 'docsApi.pages.workspaces')('description'),
    path: HREF,
  })
}

export default async function ListWorkspacesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  const t = createTranslator(getMessages(locale), 'docsApi')

  const sections: DocsSection[] = [
    {
      id: 'request',
      title: t('sections.request'),
      content: (
        <>
          <CodeTabs samples={simpleSamples('GET', '/workspaces', 'workspaces')} />
          <P>{renderInlineCode(t('pages.workspaces.body'))}</P>
        </>
      ),
    },
    {
      id: 'response',
      title: t('sections.response'),
      content: (
        <>
          <Pre label="200 OK">{`{
  "object": "list",
  "workspaces": [
    {
      "object": "workspace",
      "id": "ws_...",
      "name": "Antwork",
      "website": "https://antwork.io",
      "logoUrl": "https://firebasestorage.googleapis.com/...",
      "timezone": "Europe/Madrid",
      "preferredTimes": ["09:00"],
      "tagOutboundLinks": true,
      "brandVersion": 4,
      "createdAt": "2026-01-05T09:00:00.000Z",
      "updatedAt": "2026-10-01T09:00:00.000Z"
    }
  ]
}`}</Pre>
          <P>{renderInlineCode(t('pages.workspaces.brandVersionBody'))}</P>
        </>
      ),
    },
  ]

  return (
    <ApiDocsFrame
      locale={locale}
      href={HREF}
      surfaceKey="apiWorkspaces"
      subtitle={t('pages.workspaces.subtitle')}
      endpoint={{ method: 'GET', path: '/workspaces', scopes: 'read' }}
      sections={sections}
    />
  )
}
