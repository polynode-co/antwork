import React from 'react'
import { setRequestLocale } from 'next-intl/server'
import { Link } from '@/i18n/routing'
import { getMessages, createTranslator } from '@/lib/translations'
import {
  P,
  Pre,
  List,
  Callout,
  FieldTable,
  ToolTable,
  renderInlineCode,
  type DocsSection,
  type FieldRow,
} from '@/components/docs/docs-page-layout'
import { CodeTabs } from '@/components/docs/code-tabs'
import { ApiDocsFrame, apiPlatformList, createPostSamples, docsPageMetadata } from '@/components/docs/api-docs'
import { MAX_TARGETS_PER_REQUEST } from '@/lib/api-v1/constants'
import { MAX_SCHEDULE_DAYS } from '@/lib/posts/create-posts'
import { apiOptionKeys, isPublicApiPlatform } from '@/lib/platforms/common/platform-options'
import { PLATFORM_TEXT_LIMITS } from '@/lib/platforms/common/text-validations'
import { PUBLIC_PLATFORMS } from '@/lib/platforms/gated';

/**
 * `POST /api/v1/posts`.
 *
 * The platform-options table is generated from the `postSettings` table the
 * route validates against (`apiOptionKeys`), so it renders exactly what is
 * accepted, including a platform that accepts nothing.
 */
export const revalidate = 3600

const HREF = '/docs/api/create-post'

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return docsPageMetadata(params, {
    surfaceKey: 'apiCreate',
    description: (locale) => createTranslator(getMessages(locale), 'docsApi.pages.create')('description'),
    path: HREF,
  })
}

/** Field types are code. Every request sends `accounts` or `posts`. */
const FIELDS: ReadonlyArray<{ name: string; type: string; required?: boolean }> = [
  { name: 'accounts', type: 'string[]' },
  { name: 'posts', type: 'object[]' },
  { name: 'text', type: 'string' },
  { name: 'texts', type: 'object' },
  { name: 'media', type: 'string[]' },
  { name: 'scheduledFor', type: 'ISO 8601' },
  { name: 'draft', type: 'boolean' },
  { name: 'options', type: 'object' },
  { name: 'workspaceId', type: 'string' },
  { name: 'campaignId', type: 'string' },
]

export default async function CreatePostPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  const messages = getMessages(locale)
  const t = createTranslator(messages, 'docsApi')
  const chrome = createTranslator(messages, 'docsChrome')
  const platforms = apiPlatformList(locale)

  const fieldRows: FieldRow[] = FIELDS.map((f) => ({
    name: f.name,
    type: f.type,
    required: f.required,
    desc: renderInlineCode(
      t(`create.fields.${f.name}`, { count: String(MAX_TARGETS_PER_REQUEST), days: String(MAX_SCHEDULE_DAYS) }),
    ),
  }))

  const optionRows = (PUBLIC_PLATFORMS as Array<keyof typeof PLATFORM_TEXT_LIMITS>)
    .filter(isPublicApiPlatform)
    .map((platform) => {
      const names = apiOptionKeys(platform)
      return { name: platform, desc: names.length ? names.map((n) => `\`${n}\``).join(', ') : t('options.none') }
    })

  const sections: DocsSection[] = [
    {
      id: 'request',
      title: t('sections.request'),
      content: (
        <CodeTabs
          samples={createPostSamples({
            accounts: ['acc_linkedin', 'acc_x'],
            text: 'Shipped the API today.',
            scheduledFor: '2026-10-01T09:00:00Z',
          })}
        />
      ),
    },
    {
      id: 'response',
      title: t('sections.response'),
      content: (
        <>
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
      "message": null,
      "readiness": {
        "characterCount": 22,
        "characterLimit": 3000,
        "overLimit": false,
        "mediaRequired": false,
        "settingsRequired": false,
        "publishBlocker": null
      },
      "editUrl": "https://antwork.io/workspace/ws_1/compose?postId=pQ7x...",
      "settingsUrl": "https://antwork.io/workspace/ws_1/compose?postId=pQ7x...&focus=settings"
    },
    {
      "object": "post_result",
      "id": null,
      "accountId": "acc_x",
      "platform": "x",
      "status": "rejected",
      "reason": "text_too_long",
      "message": "@antwork: Text exceeds x character limit",
      "readiness": null,
      "editUrl": null,
      "settingsUrl": null
    }
  ]
}`}</Pre>
          <Callout>{renderInlineCode(t('create.partialCallout'))}</Callout>
        </>
      ),
    },
    {
      id: 'entries',
      title: t('create.entriesTitle'),
      content: (
        <>
          <P>{renderInlineCode(t('create.entriesBody'))}</P>
          <Pre label="POST /api/v1/posts">{`{
  "draft": true,
  "posts": [
    { "accountId": "acc_linkedin", "text": "Shipped the API today. @Acme", "hashtags": ["buildinpublic"],
      "userTags": [{ "company": "https://www.linkedin.com/company/acme" }] },
    { "accountId": "acc_youtube", "text": "How the API works", "media": ["https://firebasestorage.googleapis.com/..."],
      "options": { "privacyStatus": "unlisted", "title": "The Antwork API in 60 seconds" } },
    { "accountId": "acc_pinterest", "text": "Ship notes", "media": ["https://firebasestorage.googleapis.com/..."],
      "options": { "boardId": "1234567890" } }
  ]
}`}</Pre>
        </>
      ),
    },
    {
      id: 'readiness',
      title: t('create.readinessTitle'),
      content: (
        <>
          <P>{renderInlineCode(t('create.readinessBody'))}</P>
          <Pre label="post_result">{`{
  "object": "post_result",
  "id": "pQ7x...",
  "accountId": "acc_tiktok",
  "platform": "tiktok",
  "status": "accepted",
  "reason": null,
  "message": null,
  "readiness": {
    "characterCount": 42,
    "characterLimit": 2200,
    "overLimit": false,
    "mediaRequired": false,
    "settingsRequired": true,
    "publishBlocker": "tiktok_privacy_required"
  },
  "editUrl": "https://antwork.io/workspace/ws_1/compose?postId=pQ7x...",
  "settingsUrl": "https://antwork.io/workspace/ws_1/compose?postId=pQ7x...&focus=settings"
}`}</Pre>
        </>
      ),
    },
    {
      id: 'statuses',
      title: t('create.statusTitle'),
      content: (
        <List
          items={[
            renderInlineCode(t('create.statuses.accepted')),
            renderInlineCode(t('create.statuses.rejected')),
            renderInlineCode(t('create.statuses.failed')),
          ]}
        />
      ),
    },
    {
      id: 'scheduling',
      title: t('create.scheduleTitle'),
      content: <P>{renderInlineCode(t('create.scheduleBody', { days: String(MAX_SCHEDULE_DAYS) }))}</P>,
    },
    {
      id: 'body',
      title: t('create.fieldsTitle'),
      content: (
        <>
          <FieldTable rows={fieldRows} requiredLabel={chrome('required')} />
          <Callout>{renderInlineCode(t('create.platformCallout', { platforms }))}</Callout>
        </>
      ),
    },
    {
      id: 'options',
      title: t('options.title'),
      content: (
        <>
          <P>{renderInlineCode(t('options.intro'))}</P>
          <ToolTable rows={optionRows} headers={{ name: t('options.headers.name'), desc: t('options.headers.desc') }} />
          <Callout>{renderInlineCode(t('options.strictCallout'))}</Callout>
        </>
      ),
    },
    {
      id: 'idempotency',
      title: t('idempotency.title'),
      content: (
        <P>
          {renderInlineCode(t('idempotencyPointer'))}{' '}
          <Link href="/docs/api/idempotency" className="font-semibold text-ink underline underline-offset-2 hover:text-flame">
            {t('idempotency.title')} →
          </Link>
        </P>
      ),
    },
  ]

  return (
    <ApiDocsFrame
      locale={locale}
      href={HREF}
      surfaceKey="apiCreate"
      subtitle={t('create.intro')}
      endpoint={{ method: 'POST', path: '/posts', scopes: 'write · publish' }}
      sections={sections}
    />
  )
}
