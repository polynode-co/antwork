import React from 'react'
import { setRequestLocale } from 'next-intl/server'
import { getMessages, createTranslator } from '@/lib/translations'
import { P, Pre, ToolTable, renderInlineCode, type DocsSection } from '@/components/docs/docs-page-layout'
import { ApiDocsFrame, docsPageMetadata } from '@/components/docs/api-docs'
import { MAX_SCHEDULE_DAYS } from '@/lib/posts/create-posts'
import { DOCUMENTED_ERROR_CODES, DOCUMENTED_REJECTION_REASONS } from '@/lib/api-v1/documented-codes'

/**
 * Errors and rejection reasons.
 *
 * The code and reason tables come from `documented-codes.ts`, and
 * `api-docs-sync.test.ts` reads the route sources and fails when the API emits
 * a code this page does not describe, or this page describes one it no longer
 * emits.
 */
export const revalidate = 3600

const HREF = '/docs/api/errors'

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return docsPageMetadata(params, {
    surfaceKey: 'apiErrors',
    description: (locale) => createTranslator(getMessages(locale), 'docsApi.pages.errors')('description'),
    path: HREF,
  })
}

const ERROR_TYPES = [
  'authentication_error',
  'permission_error',
  'invalid_request_error',
  'rate_limit_error',
  'api_error',
] as const

export default async function ErrorsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  const t = createTranslator(getMessages(locale), 'docsApi')

  const typeRows = ERROR_TYPES.map((type) => ({ name: type, desc: t(`errors.types.${type}`) }))
  const codeRows = DOCUMENTED_ERROR_CODES.map((code) => ({ name: code, desc: t(`errors.codes.${code}`) }))
  const reasonRows = DOCUMENTED_REJECTION_REASONS.map((reason) => ({ name: reason, desc: t(`errors.reasons.${reason}`) }))
  const codeHeaders = { name: t('errors.codeHeaders.name'), desc: t('errors.codeHeaders.desc') }

  const sections: DocsSection[] = [
    {
      id: 'shape',
      title: t('sections.shape'),
      content: (
        <>
          <P>{renderInlineCode(t('errors.intro'))}</P>
          <Pre label="4xx / 5xx">{`{
  "error": {
    "type": "invalid_request_error",
    "code": "scheduled_for_too_far",
    "message": "On Free, posts can be scheduled up to ${MAX_SCHEDULE_DAYS} days ahead; every paid plan schedules any time. The latest time accepted now is 2026-10-22T10:00:00.000Z.",
    "param": "scheduledFor"
  }
}`}</Pre>
          <ToolTable rows={typeRows} headers={{ name: t('errors.headers.name'), desc: t('errors.headers.desc') }} />
          <P>{renderInlineCode(t('errors.codeBody'))}</P>
        </>
      ),
    },
    {
      id: 'codes',
      title: t('errors.codesTitle'),
      tocMeta: String(DOCUMENTED_ERROR_CODES.length),
      content: (
        <>
          <ToolTable rows={codeRows} headers={codeHeaders} />
          <P>{renderInlineCode(t('errors.codesBody'))}</P>
        </>
      ),
    },
    {
      id: 'reasons',
      title: t('errors.reasonsTitle'),
      tocMeta: String(DOCUMENTED_REJECTION_REASONS.length),
      content: (
        <>
          <P>{renderInlineCode(t('errors.reasonsBody'))}</P>
          <ToolTable rows={reasonRows} headers={codeHeaders} />
        </>
      ),
    },
  ]

  return (
    <ApiDocsFrame locale={locale} href={HREF} surfaceKey="apiErrors" subtitle={t('pages.errors.subtitle')} sections={sections} />
  )
}
