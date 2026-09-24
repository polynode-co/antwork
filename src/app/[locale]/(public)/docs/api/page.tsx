import React from 'react'
import type { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { generatePageMetadata, siteConfig, breadcrumbStructuredData } from '@/lib/seo'
import { StructuredData } from '@/components/seo/structured-data'
import { getMessages, createTranslator } from '@/lib/translations'
import { docsNeighbours } from '@/lib/docs-surfaces'
import {
  DocsPageLayout,
  type DocsSection,
  P,
  Sub,
  List,
  Callout,
  Pre,
  ToolTable,
  renderInlineCode,
} from '@/components/docs/docs-page-layout'
import { API_KEY_SCOPES } from '@/lib/api-keys/types'
import { BURST_PER_MINUTE, DAILY_CALL_LIMIT } from '@/lib/api-v1/rate-limit'
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  MAX_TARGETS_PER_REQUEST,
  POST_STATUSES,
} from '@/lib/api-v1/constants'
import { MAX_SCHEDULE_DAYS } from '@/lib/posts/create-posts'
import { PLATFORM_OPTIONS } from '@/lib/platforms/common/platform-options'
import { getPlatformDisplayName } from '@/lib/platform-utils'
import { DOCUMENTED_ERROR_CODES, DOCUMENTED_REJECTION_REASONS } from '@/lib/api-v1/documented-codes'

/**
 * The REST API reference.
 *
 * Same rule as `/docs/limits` and `/docs/platforms`: every number here is
 * imported from the constant the server enforces — the scopes from
 * `API_KEY_SCOPES`, the ceilings from the limiter, the 30-day horizon from the
 * Cloud Tasks cap, the platform options from `PLATFORM_OPTIONS` itself. A
 * reference that quotes a figure the code does not hold is describing an API
 * we do not serve, and the drift is silent.
 *
 * The platform-options table is generated rather than written, which is what
 * keeps it honest as platforms are added: it renders exactly what the mapper
 * accepts, including the fact that LinkedIn currently accepts nothing.
 *
 * Request and response bodies are `Pre` blocks of literal JSON rather than
 * translated strings. They are code, and a translated `curl` is a broken one.
 *
 * The platforms the API publishes to are named from `PLATFORM_OPTIONS` too,
 * which is the list the create route gates on. The error-code and rejection-
 * reason tables are written out, but `api-docs-sync.test.ts` reads the route
 * sources and fails when the code emits a code this page does not describe, or
 * the page describes one the code no longer emits.
 */

export const revalidate = 3600

const BASE_URL = `${siteConfig.url}/api/v1`

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)
  const t = createTranslator(getMessages(locale), 'docsApi.meta')
  const isDev =
    process.env.NEXT_PUBLIC_ENV === 'dev' ||
    process.env.NEXT_PUBLIC_ENV === 'stg' ||
    process.env.NODE_ENV === 'development'
  return generatePageMetadata({
    locale,
    title: t('title'),
    description: t('description'),
    type: 'docs',
    path: '/docs/api',
    noIndex: isDev,
  })
}

export default async function ApiDocsPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)
  const messages = getMessages(locale)
  const t = createTranslator(messages, 'docsApi')
  const localePath = locale === 'es' ? '/es' : ''
  const nf = locale === 'es' ? 'es-ES' : 'en-US'

  const daily = DAILY_CALL_LIMIT.toLocaleString(nf)
  const burst = String(BURST_PER_MINUTE)
  const platformNames = Object.keys(PLATFORM_OPTIONS).map(getPlatformDisplayName)
  const platforms =
    platformNames.length > 1
      ? `${platformNames.slice(0, -1).join(', ')} ${t('platformsAnd')} ${platformNames.at(-1)}`
      : platformNames.join('')

  const fieldRows = (
    [
      'accounts',
      'text',
      'texts',
      'media',
      'scheduledFor',
      'draft',
      'options',
      'workspaceId',
      'campaignId',
    ] as const
  ).map(field => ({
    name: field,
    desc: t(`create.fields.${field}`, {
      count: String(MAX_TARGETS_PER_REQUEST),
      days: String(MAX_SCHEDULE_DAYS),
    }),
  }))

  const codeRows = DOCUMENTED_ERROR_CODES.map(code => ({ name: code, desc: t(`errors.codes.${code}`) }))
  const reasonRows = DOCUMENTED_REJECTION_REASONS.map(reason => ({
    name: reason,
    desc: t(`errors.reasons.${reason}`),
  }))

  const scopeRows = API_KEY_SCOPES.map(scope => ({
    name: scope,
    desc: t(`auth.scopes.${scope}`),
  }))

  // Generated from the mapper, so a platform added there appears here without
  // anyone remembering. An empty field list is rendered as such rather than
  // omitted: "accepts nothing" and "not available" are different answers.
  const optionRows = Object.entries(PLATFORM_OPTIONS).map(([platform, fields]) => {
    const names = Object.keys(fields ?? {})
    return {
      name: platform,
      desc: names.length ? names.map(n => `\`${n}\``).join(', ') : t('options.none'),
    }
  })

  const errorRows = (
    [
      'authentication_error',
      'permission_error',
      'invalid_request_error',
      'rate_limit_error',
      'api_error',
    ] as const
  ).map(type => ({ name: type, desc: t(`errors.types.${type}`) }))

  const sections: DocsSection[] = [
    {
      id: 'auth',
      title: t('auth.title'),
      headMeta: t('auth.meta', { count: String(API_KEY_SCOPES.length) }),
      content: (
        <>
          <P>{renderInlineCode(t('auth.intro'))}</P>
          <Sub>{t('auth.createTitle')}</Sub>
          <P>{renderInlineCode(t('auth.createBody'))}</P>
          <Pre label="Authorization">{`Authorization: Bearer ak_a1b2c3d4e5f6a7b8_<secret>`}</Pre>
          <P>{renderInlineCode(t('auth.formatBody'))}</P>
          <Callout>{renderInlineCode(t('auth.callout'))}</Callout>
          <Sub>{t('auth.scopesTitle')}</Sub>
          <P>{renderInlineCode(t('auth.scopesBody'))}</P>
          <ToolTable
            rows={scopeRows}
            headers={{ name: t('auth.scopeHeaders.name'), desc: t('auth.scopeHeaders.desc') }}
          />
        </>
      ),
    },
    {
      id: 'create',
      title: t('create.title'),
      headMeta: 'POST /v1/posts',
      content: (
        <>
          <P>{renderInlineCode(t('create.intro'))}</P>
          <Pre label="Request">{`curl ${BASE_URL}/posts \\
  -H "Authorization: Bearer $ANTWORK_API_KEY" \\
  -H "Content-Type: application/json" \\
  -H "Idempotency-Key: $(uuidgen)" \\
  -d '{
    "accounts": ["acc_linkedin", "acc_x"],
    "text": "Shipped the API today.",
    "scheduledFor": "2026-10-01T09:00:00Z"
  }'`}</Pre>
          <Sub>{t('create.fieldsTitle')}</Sub>
          <ToolTable
            rows={fieldRows}
            headers={{ name: t('create.fieldHeaders.name'), desc: t('create.fieldHeaders.desc') }}
          />
          <Callout>{renderInlineCode(t('create.platformCallout', { platforms }))}</Callout>
          <P>{renderInlineCode(t('create.responseBody'))}</P>
          <Pre label="202 Accepted">{`{
  "object": "post_batch",
  "campaignId": "b3f1...",
  "posts": [
    {
      "object": "post_result",
      "id": "pQ7x...",
      "accountId": "acc_linkedin",
      "platform": "linkedin",
      "status": "accepted",
      "reason": null,
      "message": null
    },
    {
      "object": "post_result",
      "id": null,
      "accountId": "acc_x",
      "platform": "x",
      "status": "rejected",
      "reason": "text_too_long",
      "message": "@antwork: Text exceeds x character limit"
    }
  ]
}`}</Pre>
          <Sub>{t('create.statusTitle')}</Sub>
          <List
            marker="chevron"
            items={[
              renderInlineCode(t('create.statuses.accepted')),
              renderInlineCode(t('create.statuses.rejected')),
              renderInlineCode(t('create.statuses.failed')),
            ]}
          />
          <Callout>{renderInlineCode(t('create.partialCallout'))}</Callout>
          <Sub>{t('create.scheduleTitle')}</Sub>
          <P>{renderInlineCode(t('create.scheduleBody', { days: String(MAX_SCHEDULE_DAYS) }))}</P>
        </>
      ),
    },
    {
      id: 'poll',
      title: t('poll.title'),
      headMeta: 'GET /v1/posts/{id}',
      content: (
        <>
          <P>{renderInlineCode(t('poll.intro'))}</P>
          <Pre label="200 OK">{`{
  "object": "post",
  "id": "pQ7x...",
  "workspaceId": "ws_...",
  "accountId": "acc_linkedin",
  "platform": "linkedin",
  "campaignId": "b3f1...",
  "status": "published",
  "text": "Shipped the API today.",
  "mediaUrls": [],
  "scheduledFor": "2026-10-01T09:00:00.000Z",
  "publishedAt": "2026-10-01T09:00:04.000Z",
  "publishedUrl": "https://www.linkedin.com/feed/update/...",
  "platformPostId": "urn:li:share:...",
  "error": null,
  "createdAt": "2026-09-22T10:00:00.000Z",
  "updatedAt": "2026-10-01T09:00:04.000Z"
}`}</Pre>
          <P>{renderInlineCode(t('poll.errorBody'))}</P>
          <P>{renderInlineCode(t('poll.notFoundBody'))}</P>
          <Sub>{t('poll.statusTitle')}</Sub>
          <List
            marker="chevron"
            items={POST_STATUSES.map(status => renderInlineCode(t(`poll.statuses.${status}`)))}
          />
          <Sub>{t('poll.listTitle')}</Sub>
          <P>
            {renderInlineCode(
              t('poll.listBody', { max: String(MAX_PAGE_SIZE), default: String(DEFAULT_PAGE_SIZE) }),
            )}
          </P>
          <Pre label="GET /v1/posts">{`curl "${BASE_URL}/posts?status=scheduled&limit=25" \\
  -H "Authorization: Bearer $ANTWORK_API_KEY"

{ "object": "list", "posts": [ ... ], "nextCursor": "MTc5MDA3..." }`}</Pre>
        </>
      ),
    },
    {
      id: 'accounts',
      title: t('accounts.title'),
      headMeta: 'GET /v1/accounts',
      content: (
        <>
          <P>{renderInlineCode(t('accounts.intro'))}</P>
          <Pre label="200 OK">{`{
  "object": "list",
  "accounts": [
    {
      "object": "account",
      "id": "acc_linkedin",
      "workspaceId": "ws_...",
      "platform": "linkedin",
      "name": "Iker on LinkedIn",
      "handle": "iker",
      "accountType": "personal",
      "active": true,
      "tokenHealth": "healthy",
      "connectedAt": "2026-01-05T09:00:00.000Z"
    }
  ]
}`}</Pre>
          <P>{renderInlineCode(t('accounts.filterBody'))}</P>
          <P>{renderInlineCode(t('accounts.platformNote', { platforms }))}</P>
          <Callout>{renderInlineCode(t('accounts.healthCallout'))}</Callout>
        </>
      ),
    },
    {
      id: 'remove',
      title: t('remove.title'),
      headMeta: 'DELETE /v1/posts/{id}',
      content: (
        <>
          <P>{renderInlineCode(t('remove.intro'))}</P>
          <P>{renderInlineCode(t('remove.platformBody'))}</P>
          <Pre label="200 OK">{`{
  "object": "post_deleted",
  "id": "pQ7x...",
  "softDeleted": true,
  "platformDeletionQueuedFor": ["linkedin"]
}`}</Pre>
          <Callout>{renderInlineCode(t('remove.callout'))}</Callout>
        </>
      ),
    },
    {
      id: 'options',
      title: t('options.title'),
      content: (
        <>
          <P>{renderInlineCode(t('options.intro'))}</P>
          <ToolTable
            rows={optionRows}
            headers={{ name: t('options.headers.name'), desc: t('options.headers.desc') }}
          />
          <Pre label="options">{`{
  "accounts": ["acc_x"],
  "text": "Shipped the API today.",
  "options": {
    "x": { "communityId": "1493446837214", "shareWithFollowers": true }
  }
}`}</Pre>
          <Callout>{renderInlineCode(t('options.strictCallout'))}</Callout>
        </>
      ),
    },
    {
      id: 'idempotency',
      title: t('idempotency.title'),
      headMeta: 'Idempotency-Key',
      content: (
        <>
          <P>{renderInlineCode(t('idempotency.intro'))}</P>
          <P>{renderInlineCode(t('idempotency.scopeBody'))}</P>
          <List
            marker="chevron"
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
    {
      id: 'errors',
      title: t('errors.title'),
      content: (
        <>
          <P>{renderInlineCode(t('errors.intro'))}</P>
          <Pre label="4xx / 5xx">{`{
  "error": {
    "type": "invalid_request_error",
    "code": "scheduled_for_too_far",
    "message": "Posts can be scheduled at most ${MAX_SCHEDULE_DAYS} days ahead. The latest accepted time is 2026-10-22T10:00:00.000Z.",
    "param": "scheduledFor"
  }
}`}</Pre>
          <ToolTable
            rows={errorRows}
            headers={{ name: t('errors.headers.name'), desc: t('errors.headers.desc') }}
          />
          <P>{renderInlineCode(t('errors.codeBody'))}</P>
          <Sub>{t('errors.codesTitle')}</Sub>
          <ToolTable
            rows={codeRows}
            headers={{ name: t('errors.codeHeaders.name'), desc: t('errors.codeHeaders.desc') }}
          />
          <P>{renderInlineCode(t('errors.codesBody'))}</P>
          <Sub>{t('errors.reasonsTitle')}</Sub>
          <P>{renderInlineCode(t('errors.reasonsBody'))}</P>
          <ToolTable
            rows={reasonRows}
            headers={{ name: t('errors.codeHeaders.name'), desc: t('errors.codeHeaders.desc') }}
          />
        </>
      ),
    },
  ]

  return (
    <>
      <DocsPageLayout
        title={t('hero.title')}
        subtitle={t('hero.subtitle')}
        breadcrumb={[{ label: t('hero.docsCrumb'), href: '/docs' }, t('hero.title')]}
        metaChips={[
          { label: t('chips.version'), value: 'v1' },
          { label: t('chips.auth'), value: t('chips.authValue') },
          { label: t('chips.rate'), value: t('chips.rateValue', { count: daily }) },
        ]}
        heroUrl={{
          value: BASE_URL,
          copyLabel: t('hero.copy'),
          copiedLabel: t('hero.copied'),
        }}
        sections={sections}
        contactEmail="iker.gonzalez@antwork.io"
        tocHeaderLabel={t('toc.header')}
        tocHelp={{ title: t('toc.helpTitle'), body: t('toc.helpBody') }}
        crossLinks={[
          { href: '/docs/mcp', label: t('cross.mcp') },
          { href: '/docs/limits', label: t('cross.limits') },
          { href: '/docs/platforms', label: t('cross.platforms') },
        ]}
        neighbours={docsNeighbours(locale, '/docs/api')}
        neighbourLabels={{ prev: t('neighbours.prev'), next: t('neighbours.next') }}
      />
      <StructuredData
        data={breadcrumbStructuredData([
          { name: 'Antwork', url: `${siteConfig.url}${localePath}` },
          { name: t('hero.docsCrumb'), url: `${siteConfig.url}${localePath}/docs` },
          { name: t('hero.title'), url: `${siteConfig.url}${localePath}/docs/api` },
        ])}
      />
    </>
  )
}
