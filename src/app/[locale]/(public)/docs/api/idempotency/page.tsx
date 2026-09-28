import React from 'react'
import { setRequestLocale } from 'next-intl/server'
import { getMessages, createTranslator } from '@/lib/translations'
import { P, Pre, List, Callout, renderInlineCode, type DocsSection } from '@/components/docs/docs-page-layout'
import { ApiDocsFrame, docsPageMetadata } from '@/components/docs/api-docs'

/** The `Idempotency-Key` header on `POST /api/v1/posts`. */
export const revalidate = 3600

const HREF = '/docs/api/idempotency'

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return docsPageMetadata(params, {
    surfaceKey: 'apiIdempotency',
    description: (locale) => createTranslator(getMessages(locale), 'docsApi.pages.idempotency')('description'),
    path: HREF,
  })
}

export default async function IdempotencyPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  const t = createTranslator(getMessages(locale), 'docsApi')

  const sections: DocsSection[] = [
    {
      id: 'how',
      title: t('sections.howItWorks'),
      headMeta: 'Idempotency-Key',
      content: (
        <>
          <Pre label="Header">{`Idempotency-Key: 7c9e6679-7425-40de-944b-e07fc1f90ae7`}</Pre>
          <P>{renderInlineCode(t('idempotency.scopeBody'))}</P>
        </>
      ),
    },
    {
      id: 'outcomes',
      title: t('sections.outcomes'),
      content: (
        <>
          <List
            items={[
              renderInlineCode(t('idempotency.outcomes.replay')),
              renderInlineCode(t('idempotency.outcomes.inFlight')),
              renderInlineCode(t('idempotency.outcomes.mismatch')),
            ]}
          />
          <Callout>{renderInlineCode(t('idempotency.validationCallout'))}</Callout>
        </>
      ),
    },
  ]

  return (
    <ApiDocsFrame
      locale={locale}
      href={HREF}
      surfaceKey="apiIdempotency"
      subtitle={t('idempotency.intro')}
      sections={sections}
    />
  )
}
