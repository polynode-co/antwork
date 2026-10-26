import React from 'react'
import { setRequestLocale } from 'next-intl/server'
import { getMessages, createTranslator } from '@/lib/translations'
import { P, Pre, renderInlineCode, type DocsSection } from '@/components/docs/docs-page-layout'
import { CodeTabs } from '@/components/docs/code-tabs'
import { ApiDocsFrame, docsPageMetadata, simpleSamples } from '@/components/docs/api-docs'
import { publicPlatforms } from '@/lib/api-v1/platforms'

/**
 * `GET /api/v1/platforms`. The sample response is the route's own builder
 * applied to X, so the page shows the real figures and cannot drift from them.
 */
export const revalidate = 3600

const HREF = '/docs/api/platforms'

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return docsPageMetadata(params, {
    surfaceKey: 'apiPlatforms',
    description: (locale) => createTranslator(getMessages(locale), 'docsApi.pages.platforms')('description'),
    path: HREF,
  })
}

export default async function PlatformsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  const t = createTranslator(getMessages(locale), 'docsApi')
  const sample = publicPlatforms().find((p) => p.id === 'x')

  const sections: DocsSection[] = [
    {
      id: 'request',
      title: t('sections.request'),
      content: (
        <>
          <CodeTabs samples={simpleSamples('GET', '/platforms', 'platforms')} />
          <P>{renderInlineCode(t('pages.platforms.body'))}</P>
        </>
      ),
    },
    {
      id: 'response',
      title: t('sections.response'),
      content: (
        <>
          <Pre label="200 OK">{JSON.stringify({ object: 'list', platforms: [sample, '...'] }, null, 2)}</Pre>
          <P>{renderInlineCode(t('pages.platforms.countingBody'))}</P>
          <P>{renderInlineCode(t('pages.platforms.settingsBody'))}</P>
        </>
      ),
    },
  ]

  return (
    <ApiDocsFrame
      locale={locale}
      href={HREF}
      surfaceKey="apiPlatforms"
      subtitle={t('pages.platforms.subtitle')}
      endpoint={{ method: 'GET', path: '/platforms' }}
      sections={sections}
    />
  )
}
