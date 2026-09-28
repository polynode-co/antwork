import React from 'react'
import { setRequestLocale } from 'next-intl/server'
import { getMessages, createTranslator } from '@/lib/translations'
import { P, Pre, Callout, ToolTable, renderInlineCode, type DocsSection } from '@/components/docs/docs-page-layout'
import { ApiDocsFrame, docsPageMetadata } from '@/components/docs/api-docs'
import { API_KEY_SCOPES } from '@/lib/api-keys/types'

/** API keys and scopes. The scope table is `API_KEY_SCOPES`, so a new scope appears here on its own. */
export const revalidate = 3600

const HREF = '/docs/api/keys'

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return docsPageMetadata(params, {
    surfaceKey: 'apiKeys',
    description: (locale) => createTranslator(getMessages(locale), 'docsApi.pages.keys')('description'),
    path: HREF,
  })
}

export default async function ApiKeysPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  const t = createTranslator(getMessages(locale), 'docsApi')
  const scopeRows = API_KEY_SCOPES.map((scope) => ({ name: scope, desc: t(`auth.scopes.${scope}`) }))

  const sections: DocsSection[] = [
    {
      id: 'create',
      title: t('auth.createTitle'),
      content: (
        <>
          <P>{renderInlineCode(t('auth.createBody'))}</P>
          <Pre label="Authorization">{`Authorization: Bearer ak_a1b2c3d4e5f6a7b8_<secret>`}</Pre>
          <P>{renderInlineCode(t('auth.formatBody'))}</P>
          <Callout>{renderInlineCode(t('auth.callout'))}</Callout>
        </>
      ),
    },
    {
      id: 'scopes',
      title: t('auth.scopesTitle'),
      headMeta: t('auth.meta', { count: String(API_KEY_SCOPES.length) }),
      content: (
        <>
          <P>{renderInlineCode(t('auth.scopesBody'))}</P>
          <ToolTable rows={scopeRows} headers={{ name: t('auth.scopeHeaders.name'), desc: t('auth.scopeHeaders.desc') }} />
        </>
      ),
    },
  ]

  return (
    <ApiDocsFrame locale={locale} href={HREF} surfaceKey="apiKeys" subtitle={t('auth.intro')} sections={sections} />
  )
}
