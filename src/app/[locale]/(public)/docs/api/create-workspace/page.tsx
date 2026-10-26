import React from 'react'
import { setRequestLocale } from 'next-intl/server'
import { getMessages, createTranslator } from '@/lib/translations'
import { P, Pre, Callout, renderInlineCode, type DocsSection } from '@/components/docs/docs-page-layout'
import { CodeTabs } from '@/components/docs/code-tabs'
import { ApiDocsFrame, bodySamples, docsPageMetadata } from '@/components/docs/api-docs'
import { WORKSPACE_NAME_MAX_LENGTH } from '@/lib/workspace-name-limit'

/** `POST /api/v1/workspaces`. The name limit is the one every surface enforces. */
export const revalidate = 3600

const HREF = '/docs/api/create-workspace'

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return docsPageMetadata(params, {
    surfaceKey: 'apiWorkspaceCreate',
    description: (locale) => createTranslator(getMessages(locale), 'docsApi.pages.workspaceCreate')('description'),
    path: HREF,
  })
}

export default async function CreateWorkspacePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  const t = createTranslator(getMessages(locale), 'docsApi')

  const sections: DocsSection[] = [
    {
      id: 'request',
      title: t('sections.request'),
      content: (
        <>
          <CodeTabs
            samples={bodySamples('POST', '/workspaces', { name: 'Acme', website: 'acme.com' }, 'workspace', { idempotent: true })}
          />
          <P>{renderInlineCode(t('pages.workspaceCreate.body', { max: String(WORKSPACE_NAME_MAX_LENGTH) }))}</P>
        </>
      ),
    },
    {
      id: 'response',
      title: t('sections.response'),
      content: (
        <>
          <Pre label="201 Created">{`{
  "object": "workspace",
  "id": "ws_...",
  "name": "Acme",
  "website": "https://acme.com/",
  "logoUrl": null,
  "timezone": null,
  "brandVersion": 1,
  "createdAt": "2026-10-22T10:00:00.000Z",
  "updatedAt": "2026-10-22T10:00:00.000Z"
}`}</Pre>
          <P>{renderInlineCode(t('pages.workspaceCreate.nextBody'))}</P>
          <Callout>{renderInlineCode(t('pages.workspaceCreate.reviewBody'))}</Callout>
        </>
      ),
    },
  ]

  return (
    <ApiDocsFrame
      locale={locale}
      href={HREF}
      surfaceKey="apiWorkspaceCreate"
      subtitle={t('pages.workspaceCreate.subtitle')}
      endpoint={{ method: 'POST', path: '/workspaces', scopes: 'write' }}
      sections={sections}
    />
  )
}
