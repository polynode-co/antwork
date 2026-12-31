import React from 'react'
import { Link } from '@/i18n/routing'
import { setRequestLocale } from 'next-intl/server'
import { getMessages, createTranslator } from '@/lib/translations'
import { P, Pre, List, Callout, renderInlineCode, type DocsSection } from '@/components/docs/docs-page-layout'
import { ApiDocsFrame, docsPageMetadata } from '@/components/docs/api-docs'

/** Outbound webhooks: `/api/v1/webhooks` and what a delivery looks like. */
export const revalidate = 3600

const HREF = '/docs/api/webhooks'

const EVENTS = ['post.scheduled', 'post.published', 'post.failed', 'account.needs_reconnect', 'account.disconnected', 'routine.due'] as const

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return docsPageMetadata(params, {
    surfaceKey: 'apiWebhooks',
    description: (locale) => createTranslator(getMessages(locale), 'docsApi.pages.webhooks')('description'),
    path: HREF,
  })
}

export default async function WebhooksPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  setRequestLocale(locale)
  const t = createTranslator(getMessages(locale), 'docsApi.pages.webhooks')

  const sections: DocsSection[] = [
    {
      id: 'register',
      title: t('registerTitle'),
      headMeta: 'POST /v1/webhooks',
      content: (
        <>
          <Pre label="Request">{`curl https://antwork.io/api/v1/webhooks \\
  -H "Authorization: Bearer ak_..." \\
  -H "Content-Type: application/json" \\
  -d '{ "url": "https://example.com/antwork", "events": ["post.published", "post.failed"] }'`}</Pre>
          <Pre label="201 Created">{`{
  "object": "webhook",
  "id": "Hk2...",
  "workspaceId": "ws_...",
  "url": "https://example.com/antwork",
  "events": ["post.published", "post.failed"],
  "status": "active",
  "secret": "whsec_..."
}`}</Pre>
          <P>{renderInlineCode(t('registerBody'))}</P>
          <List
            items={[
              renderInlineCode(t('routes.list')),
              renderInlineCode(t('routes.update')),
              renderInlineCode(t('routes.delete')),
              renderInlineCode(t('routes.test')),
              renderInlineCode(t('routes.deliveries')),
              renderInlineCode(t('routes.rotate')),
            ]}
          />
        </>
      ),
    },
    {
      id: 'events',
      title: t('eventsTitle'),
      tocMeta: String(EVENTS.length),
      content: (
        <>
          <List items={EVENTS.map((e) => renderInlineCode(`\`${e}\` — ${t(`events.${e.replace('.', '_')}`)}`))} />
          <P>{renderInlineCode(t('noYouTube'))}</P>
          <P>
            {renderInlineCode(t('autopilotNote'))}{' '}
            <Link href="/docs/autopilot#webhook" className="text-flame underline hover:no-underline">
              {t('autopilotLink')}
            </Link>
          </P>
          <Pre label="POST to your URL">{`{
  "id": "evt_8f3a...",
  "type": "post.published",
  "createdAt": "2026-11-03T10:00:04.512Z",
  "workspaceId": "ws_...",
  "data": {
    "post": { "object": "post", "id": "pQ7x...", "status": "published", "publishedUrl": "https://...", ... }
  }
}`}</Pre>
          <P>{renderInlineCode(t('payloadBody'))}</P>
        </>
      ),
    },
    {
      id: 'verify',
      title: t('verifyTitle'),
      headMeta: 'webhook-signature',
      content: (
        <>
          <P>{renderInlineCode(t('verifyBody'))}</P>
          <Pre label="Node">{`import crypto from 'node:crypto'

function verify(rawBody, headers, secret) {
  const id = headers['webhook-id']
  const ts = headers['webhook-timestamp']
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64')
  const expected = crypto.createHmac('sha256', key).update(\`\${id}.\${ts}.\${rawBody}\`).digest('base64')
  return headers['webhook-signature'].split(' ').some((s) => s === \`v1,\${expected}\`)
}`}</Pre>
          <Pre label="Python">{`import base64, hashlib, hmac, time

def verify(raw_body: bytes, headers, secret: str) -> bool:
    msg_id, ts = headers["webhook-id"], headers["webhook-timestamp"]
    if abs(time.time() - int(ts)) > 300:
        return False
    key = base64.b64decode(secret.removeprefix("whsec_"))
    mac = hmac.new(key, f"{msg_id}.{ts}.".encode() + raw_body, hashlib.sha256).digest()
    expected = "v1," + base64.b64encode(mac).decode()
    return any(hmac.compare_digest(s, expected) for s in headers["webhook-signature"].split())`}</Pre>
          <Callout>{renderInlineCode(t('verifyCallout'))}</Callout>
        </>
      ),
    },
    {
      id: 'retries',
      title: t('retriesTitle'),
      content: (
        <List
          items={[
            renderInlineCode(t('retries.success')),
            renderInlineCode(t('retries.retry')),
            renderInlineCode(t('retries.refuse')),
            renderInlineCode(t('retries.disable')),
            renderInlineCode(t('retries.dedupe')),
          ]}
        />
      ),
    },
  ]

  return <ApiDocsFrame locale={locale} href={HREF} surfaceKey="apiWebhooks" subtitle={t('subtitle')} sections={sections} />
}
