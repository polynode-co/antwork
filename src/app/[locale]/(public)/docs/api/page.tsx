import React from 'react'
import { setRequestLocale } from 'next-intl/server'
import { Link } from '@/i18n/routing'
import { getMessages, createTranslator } from '@/lib/translations'
import { P, Pre, Callout, FieldTable, renderInlineCode, type DocsSection } from '@/components/docs/docs-page-layout'
import { ApiDocsFrame, API_BASE_URL, docsPageMetadata } from '@/components/docs/api-docs'
import { ApiAnchorRedirect } from '@/components/docs/api-anchor-redirect'
import { BURST_PER_MINUTE, DAILY_CALL_LIMIT } from '@/lib/api-v1/rate-limit'

/**
 * The REST API introduction: the base URL, how a request authenticates, the
 * endpoints, and the rate limits every one of them shares.
 *
 * This was the whole API reference on one page. Each topic has its own page
 * now; the old `#create`, `#poll`… anchors are forwarded to them by
 * `ApiAnchorRedirect`, so links into the single page still land.
 *
 * The ceilings are imported from the limiter, never typed: a reference quoting
 * a figure the code does not hold describes an API we do not serve.
 */
export const revalidate = 3600

const HREF = '/docs/api'

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return docsPageMetadata(params, {
    surfaceKey: 'api',
    description: (locale) => createTranslator(getMessages(locale), 'docsApi.meta')('description'),
    path: HREF,
  })
}

const ENDPOINTS = [
  { key: 'create', method: 'POST', path: '/v1/posts', href: '/docs/api/create-post' },
  { key: 'get', method: 'GET', path: '/v1/posts/{id}', href: '/docs/api/get-post' },
  { key: 'list', method: 'GET', path: '/v1/posts', href: '/docs/api/list-posts' },
  { key: 'update', method: 'PATCH', path: '/v1/posts/{id}', href: '/docs/api/update-post' },
  { key: 'postMedia', method: 'PUT', path: '/v1/posts/{id}/media', href: '/docs/api/update-post' },
  { key: 'publish', method: 'POST', path: '/v1/posts/{id}/publish', href: '/docs/api/send-post' },
  { key: 'schedule', method: 'POST', path: '/v1/posts/{id}/schedule', href: '/docs/api/send-post' },
  { key: 'unschedule', method: 'POST', path: '/v1/posts/{id}/unschedule', href: '/docs/api/send-post' },
  { key: 'campaignPublish', method: 'POST', path: '/v1/campaigns/{id}/publish', href: '/docs/api/send-post' },
  { key: 'campaignSchedule', method: 'POST', path: '/v1/campaigns/{id}/schedule', href: '/docs/api/send-post' },
  { key: 'delete', method: 'DELETE', path: '/v1/posts/{id}', href: '/docs/api/delete-post' },
  { key: 'accounts', method: 'GET', path: '/v1/accounts', href: '/docs/api/list-accounts' },
  { key: 'account', method: 'GET', path: '/v1/accounts/{id}', href: '/docs/api/get-account' },
  { key: 'platformPosts', method: 'POST', path: '/v1/accounts/{id}/platform-posts:fetch', href: '/docs/api/platform-posts' },
  { key: 'workspaces', method: 'GET', path: '/v1/workspaces', href: '/docs/api/list-workspaces' },
  { key: 'workspaceCreate', method: 'POST', path: '/v1/workspaces', href: '/docs/api/create-workspace' },
  { key: 'workspaceUpdate', method: 'PATCH', path: '/v1/workspaces/{id}', href: '/docs/api/update-workspace' },
  { key: 'connectUrls', method: 'GET', path: '/v1/workspaces/{id}/connect-urls', href: '/docs/api/connect-urls' },
  { key: 'platforms', method: 'GET', path: '/v1/platforms', href: '/docs/api/platforms' },
  { key: 'performance', method: 'GET', path: '/v1/analytics/performance', href: '/docs/api/performance' },
  { key: 'daily', method: 'GET', path: '/v1/analytics/daily', href: '/docs/api/daily' },
  { key: 'usage', method: 'GET', path: '/v1/usage', href: '/docs/api/usage' },
  { key: 'media', method: 'GET', path: '/v1/media', href: '/docs/api/list-media' },
  { key: 'mediaUpload', method: 'POST', path: '/v1/media', href: '/docs/api/upload-media' },
  { key: 'mediaDelete', method: 'DELETE', path: '/v1/media/{id}', href: '/docs/api/delete-media' },
] as const

export default async function ApiIntroPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  const messages = getMessages(locale)
  const t = createTranslator(messages, 'docsApi')
  const chrome = createTranslator(messages, 'docsChrome')
  const nf = locale === 'es' ? 'es-ES' : 'en-US'
  const daily = DAILY_CALL_LIMIT.toLocaleString(nf)
  const burst = String(BURST_PER_MINUTE)

  const sections: DocsSection[] = [
    {
      id: 'base',
      title: t('sections.base'),
      content: (
        <>
          <P>{renderInlineCode(t('intro.baseBody'))}</P>
          <Pre label="Authorization">{`Authorization: Bearer ak_a1b2c3d4e5f6a7b8_<secret>`}</Pre>
          <P>{renderInlineCode(t('auth.intro'))}</P>
        </>
      ),
    },
    {
      id: 'endpoints',
      title: t('sections.endpoints'),
      content: (
        <>
          <P>{t('intro.endpointsBody')}</P>
          <FieldTable
            requiredLabel={chrome('required')}
            rows={ENDPOINTS.map((e) => ({
              name: `${e.method} ${e.path}`,
              desc: (
                <Link href={e.href} className="text-ink underline underline-offset-2 decoration-[#D8D3C9] hover:decoration-flame">
                  {t(`intro.endpoints.${e.key}`)}
                </Link>
              ),
            }))}
          />
          <P>{renderInlineCode(t('intro.openapiBody'))}</P>
        </>
      ),
    },
    {
      id: 'limits',
      title: t('limits.title'),
      headMeta: t('limits.meta', { count: daily }),
      content: (
        <>
          <P>{renderInlineCode(t('limits.intro', { daily, burst }))}</P>
          <Pre label="Headers">{`X-RateLimit-Limit: ${DAILY_CALL_LIMIT}
X-RateLimit-Remaining: 9812
X-RateLimit-Reset: 1790035200
Retry-After: 37`}</Pre>
          <P>{renderInlineCode(t('limits.headersBody'))}</P>
          <Callout>{renderInlineCode(t('limits.meterCallout'))}</Callout>
        </>
      ),
    },
  ]

  return (
    <>
      <ApiAnchorRedirect />
      <ApiDocsFrame
        locale={locale}
        href={HREF}
        surfaceKey="api"
        title={t('hero.title')}
        subtitle={t('hero.subtitle')}
        heroUrl={API_BASE_URL}
        metaChips={[
          { label: t('chips.version'), value: 'v1' },
          { label: t('chips.auth'), value: t('chips.authValue') },
          { label: t('chips.rate'), value: t('chips.rateValue', { count: daily }) },
        ]}
        sections={sections}
      />
    </>
  )
}
