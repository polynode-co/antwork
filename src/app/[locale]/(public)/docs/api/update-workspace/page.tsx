import React from 'react'
import { setRequestLocale } from 'next-intl/server'
import { getMessages, createTranslator } from '@/lib/translations'
import { P, Pre, Callout, renderInlineCode, type DocsSection } from '@/components/docs/docs-page-layout'
import { CodeTabs } from '@/components/docs/code-tabs'
import { ApiDocsFrame, bodySamples, docsPageMetadata } from '@/components/docs/api-docs'
import { WORKSPACE_NAME_MAX_LENGTH } from '@/lib/workspace-name-limit'

/** `PATCH /api/v1/workspaces/{id}`. */
export const revalidate = 3600

const HREF = '/docs/api/update-workspace'

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return docsPageMetadata(params, {
    surfaceKey: 'apiWorkspaceUpdate',
    description: (locale) => createTranslator(getMessages(locale), 'docsApi.pages.workspaceUpdate')('description'),
    path: HREF,
  })
}

export default async function UpdateWorkspacePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  const t = createTranslator(getMessages(locale), 'docsApi')

  const sections: DocsSection[] = [
    {
      id: 'request',
      title: t('sections.request'),
      content: (
        <>
          <CodeTabs samples={bodySamples('PATCH', '/workspaces/ws_...', { name: 'Acme Studio', logoUrl: '', timezone: 'Europe/Madrid', preferredTimes: ['09:00', '18:00'] }, 'workspace')} />
          <P>{renderInlineCode(t('pages.workspaceUpdate.body', { max: String(WORKSPACE_NAME_MAX_LENGTH) }))}</P>
        </>
      ),
    },
    {
      id: 'response',
      title: t('sections.response'),
      content: (
        <>
          <Pre label="200 OK">{`{
  "object": "workspace",
  "id": "ws_...",
  "name": "Acme Studio",
  "website": "https://acme.com/",
  "logoUrl": null,
  "timezone": "Europe/Madrid",
  "preferredTimes": ["09:00", "18:00"],
  "tagOutboundLinks": false,
  "brandVersion": 5,
  "createdAt": "2026-01-05T09:00:00.000Z",
  "updatedAt": "2026-10-22T10:00:00.000Z"
}`}</Pre>
          <Callout>{renderInlineCode(t('pages.workspaceUpdate.deleteBody'))}</Callout>
        </>
      ),
    },
  ]

  return (
    <ApiDocsFrame
      locale={locale}
      href={HREF}
      surfaceKey="apiWorkspaceUpdate"
      subtitle={t('pages.workspaceUpdate.subtitle')}
      endpoint={{ method: 'PAT', path: '/workspaces/{id}', scopes: 'write' }}
      sections={sections}
    />
  )
}
