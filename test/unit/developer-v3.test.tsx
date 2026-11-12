/**
 * Developer v3 (antwork.pen XtrIc / X8YT6 / uqpwB): the API keys and Webhooks
 * tabs and a webhook's own page. Every message key a view reads must exist in
 * both locales (the mock throws on a missing one), and the state a row shows
 * (on, failing, paused) comes from one pure function.
 */
jest.mock('@/components/auth/auth-context', () => ({ useAuth: () => ({ user: null, loading: false }) }))
jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn() } }))
jest.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(), useParams: () => ({}) }))
jest.mock('@/i18n/routing', () => {
  const React = jest.requireActual('react')
  return {
    Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => React.createElement('a', { href, ...rest }, children),
    useRouter: () => ({ push: jest.fn() }),
  }
})
let mockLocale: 'en' | 'es' = 'en'
jest.mock('next-intl', () => {
  const catalogs = { en: jest.requireActual('@/messages/en.json'), es: jest.requireActual('@/messages/es.json') }
  return {
    useLocale: () => mockLocale,
    useTranslations: (ns: string) => (key: string, values: Record<string, unknown> = {}) => {
      const text = `${ns}.${key}`.split('.').reduce((node: any, part) => node?.[part], catalogs[mockLocale]) // eslint-disable-line @typescript-eslint/no-explicit-any
      if (typeof text !== 'string') throw new Error(`missing message ${mockLocale}:${ns}.${key}`)
      return text.replace(/\{(\w+)\}/g, (m, name) => (name in values ? String(values[name]) : m))
    },
  }
})

import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { useTranslations } from 'next-intl'
import { ApiKeysEmpty, ApiKeysTable, type ApiKeyRow } from '@/components/developer/api-keys-view'
import { WebhooksEmpty, WebhooksTable } from '@/components/webhooks/webhooks-page'
import { Deliveries, FailingAlert } from '@/components/webhooks/webhook-detail'
import { WEBHOOK_EVENT_TYPES } from '@/lib/webhooks/types'
import {
  agoParts,
  deliveryOutcome,
  deliveryWhen,
  eventGroupOf,
  webhookHealth,
  webhookName,
  type DeliveryView,
  type WebhookView,
} from '@/lib/webhooks/display'

const NOW = new Date('2026-11-12T13:45:00')

const key = (over: Partial<ApiKeyRow>): ApiKeyRow => ({
  keyId: '3f9c1e07a2b4d6e8',
  name: 'Production server',
  scopes: ['read', 'write', 'publish', 'media'],
  createdAt: '2026-11-12T10:00:00Z',
  lastUsedAt: null,
  revokedAt: null,
  prefix: 'ak_3f9c1e07a2b4d6e8',
  ...over,
})

const hook = (over: Partial<WebhookView>): WebhookView => ({
  id: 'w1',
  url: 'https://api.nighthawkpizza.com/antwork/events',
  events: ['post.failed'],
  description: 'Shop server',
  status: 'active',
  disabledReason: null,
  consecutiveFailures: 0,
  lastDeliveryAt: '2026-11-12T13:00:00Z',
  lastStatus: 200,
  createdAt: '2026-10-28T09:00:00Z',
  ...over,
})

const delivery = (over: Partial<DeliveryView>): DeliveryView => ({
  id: 'd1',
  eventId: 'evt_01JD9C2W',
  type: 'post.failed',
  attempt: 1,
  ok: true,
  final: true,
  status: 200,
  latencyMs: 248,
  error: null,
  createdAt: '2026-11-12T12:01:00Z',
  ...over,
})

function render(locale: 'en' | 'es', el: (t: ReturnType<typeof useTranslations>) => React.ReactElement, ns: string) {
  mockLocale = locale
  function Host() {
    return el(useTranslations(ns))
  }
  return renderToStaticMarkup(<Host />)
}

describe('webhook display', () => {
  it('reads a webhook as paused, failing, on or idle', () => {
    expect(webhookHealth(hook({ status: 'disabled' }))).toBe('paused')
    expect(webhookHealth(hook({ consecutiveFailures: 6, lastStatus: 503 }))).toBe('failing')
    expect(webhookHealth(hook({ lastStatus: 502 }))).toBe('failing')
    expect(webhookHealth(hook({}))).toBe('on')
    expect(webhookHealth(hook({ lastDeliveryAt: null, lastStatus: null }))).toBe('idle')
  })

  it('names a webhook by its description, else its host', () => {
    expect(webhookName(hook({}))).toBe('Shop server')
    expect(webhookName(hook({ description: null }))).toBe('api.nighthawkpizza.com')
  })

  it('puts every event type in a group', () => {
    for (const type of WEBHOOK_EVENT_TYPES) expect(eventGroupOf(type)).not.toBeNull()
  })

  it('words an attempt as delivered, retrying or given up', () => {
    expect(deliveryOutcome({ ok: true, final: true })).toBe('ok')
    expect(deliveryOutcome({ ok: false, final: false })).toBe('retry')
    expect(deliveryOutcome({ ok: false, final: true })).toBe('fail')
  })

  it('dates an attempt today, yesterday or by day', () => {
    expect(deliveryWhen('2026-11-12T08:00:00', NOW, 'en').day).toBe('today')
    expect(deliveryWhen('2026-11-11T19:02:00', NOW, 'en').day).toBe('yesterday')
    expect(deliveryWhen('2026-11-10T19:00:00', NOW, 'en').day).toBe('date')
  })

  it('counts minutes and hours ago, then falls back to the date', () => {
    expect(agoParts('2026-11-12T13:44:30', NOW)).toEqual({ unit: 'now', n: 0 })
    expect(agoParts('2026-11-12T13:33:00', NOW)).toEqual({ unit: 'minutes', n: 12 })
    expect(agoParts('2026-11-12T11:40:00', NOW)).toEqual({ unit: 'hours', n: 2 })
    expect(agoParts('2026-11-10T11:40:00', NOW)).toBeNull()
  })
})

describe.each(['en', 'es'] as const)('Developer v3 views (%s)', locale => {
  it('API keys table: live keys with scopes, a fresh one flagged, revoked ones kept', () => {
    const html = render(
      locale,
      t => (
        <ApiKeysTable
          active={[key({}), key({ keyId: 'b', name: 'Zapier · weekly menu', prefix: 'ak_b', lastUsedAt: new Date().toISOString() })]}
          revoked={[key({ keyId: 'c', name: 'Old Zapier test', prefix: 'ak_c', revokedAt: '2026-10-01T10:00:00Z' })]}
          freshId="3f9c1e07a2b4d6e8"
          onRevoke={() => {}}
          t={t}
        />
      ),
      'apiKeys',
    )
    expect(html).toContain('ak_3f9c1e07a2b4d6e8_…')
    expect(html).toContain('publish')
    expect(html).toContain('Old Zapier test')
    expect(html).toContain(locale === 'en' ? 'Revoked · 1' : 'Revocadas · 1')
    expect(html).toContain(locale === 'en' ? 'Never used' : 'Sin usar')
  })

  it('API keys empty state offers MCP, the API and webhooks', () => {
    const html = render(locale, t => <ApiKeysEmpty workspaceId="ws1" onCreate={async () => {}} t={t} />, 'apiKeys')
    expect(html).toContain('/workspace/ws1/connections')
    expect(html).toContain('/workspace/ws1/webhooks?add=1')
    expect(html).toContain('/docs/api')
  })

  it('webhooks table: status, last answer, and a link to each webhook', () => {
    const html = render(
      locale,
      t => (
        <WebhooksTable
          rows={[
            hook({ consecutiveFailures: 6, lastStatus: 503 }),
            hook({ id: 'w2', description: null, status: 'disabled', disabledReason: 'consecutive_failures', events: [...WEBHOOK_EVENT_TYPES] }),
          ]}
          workspaceId="ws1"
          busy={null}
          onTest={() => {}}
          onToggle={() => {}}
          onDelete={() => {}}
          t={t}
        />
      ),
      'webhooks',
    )
    expect(html).toContain('/workspace/ws1/webhooks/w1')
    expect(html).toContain('503')
    expect(html).toContain(locale === 'en' ? '6 failed in a row, retrying' : '6 fallos seguidos, reintentando')
    expect(html).toContain(locale === 'en' ? 'All events' : 'Todos los eventos')
    expect(html).toContain(locale === 'en' ? '3 slots left' : 'Quedan 3 huecos')
  })

  it('webhooks empty state names where each URL comes from', () => {
    const html = render(locale, t => <WebhooksEmpty onAdd={() => {}} t={t} />, 'webhooks')
    expect(html).toContain('Zapier')
    expect(html).toContain('n8n')
    expect(html).toContain('Make')
  })

  it('deliveries: one line per attempt with its try, status and result', () => {
    const html = render(
      locale,
      t => (
        <Deliveries
          deliveries={[
            delivery({ ok: false, final: false, status: 503, attempt: 3, latencyMs: 1204 }),
            delivery({ id: 'd2', type: 'ping', eventId: 'evt_ping', ok: false, final: true, status: null }),
            delivery({ id: 'd3', attempt: 2 }),
          ]}
          refreshing={false}
          onRefresh={() => {}}
          t={t}
        />
      ),
      'webhooks',
    )
    expect(html).toContain('evt_01JD9C2W')
    expect(html).toContain(locale === 'en' ? 'Answered 503 · retrying' : 'Respondió 503 · reintentando')
    expect(html).toContain(locale === 'en' ? 'Delivered on try 2' : 'Entregado en el intento 2')
    expect(html).toContain(locale === 'en' ? 'Showing 3 of 3' : 'Mostrando 3 de 3')
  })

  it('the failing alert counts toward the pause, and is absent when healthy', () => {
    const failing = render(locale, t => <FailingAlert row={hook({ consecutiveFailures: 6, lastStatus: 503 })} t={t} />, 'webhooks')
    expect(failing).toContain('6 / 20')
    expect(render(locale, t => <FailingAlert row={hook({})} t={t} />, 'webhooks')).toBe('')
  })
})

/**
 * The dialogs render into a portal, which a static render skips, so their keys
 * are checked from the source: every literal `t('…')` in a Developer file, and
 * every key a template expands to, exists in both locales.
 */
describe('Developer v3 message keys', () => {
  const fs = jest.requireActual('fs') as typeof import('fs')
  const path = jest.requireActual('path') as typeof import('path')
  const catalogs = { en: jest.requireActual('@/messages/en.json'), es: jest.requireActual('@/messages/es.json') }
  const has = (locale: 'en' | 'es', dotted: string) =>
    typeof dotted.split('.').reduce((node: any, part) => node?.[part], catalogs[locale]) === 'string' // eslint-disable-line @typescript-eslint/no-explicit-any
  const files: Array<[string, string]> = [
    ['src/components/developer/api-keys-view.tsx', 'apiKeys'],
    ['src/components/developer/developer-header.tsx', 'developer'],
    ['src/components/developer/developer-time.ts', 'developer'],
    ['src/components/webhooks/webhooks-page.tsx', 'webhooks'],
    ['src/components/webhooks/webhook-detail.tsx', 'webhooks'],
    ['src/components/webhooks/webhook-parts.tsx', 'webhooks'],
  ]
  const expanded: Record<string, string[]> = {
    apiKeys: [
      ...['ai', 'api', 'hook'].flatMap(k => ['title', 'meta', 'cta'].map(f => `empty.${k}.${f}`)),
      ...['webhooks', 'docs', 'mcp'].flatMap(k => ['title', 'body', 'cta'].map(f => `next.${k}.${f}`)),
      ...['read', 'write', 'publish', 'media'].map(s => `scope.${s}`),
    ],
    webhooks: [
      ...['posts', 'accounts', 'autopilot'].map(g => `groups.${g}`),
      ...['paste', 'pick', 'test'].flatMap(s => [`steps.${s}.title`, `steps.${s}.body`]),
      ...['zapier', 'n8n', 'make', 'server'].flatMap(d => ['label', 'short', 'hint'].map(f => `where.${d}.${f}`)),
      ...WEBHOOK_EVENT_TYPES.map(type => `events.${type.replace('.', '_')}`),
    ],
  }

  it.each(['en', 'es'] as const)('every key exists in %s', locale => {
    const missing: string[] = []
    for (const [file, ns] of files) {
      const src = fs.readFileSync(path.join(process.cwd(), file), 'utf8')
      for (const m of src.matchAll(/\bt\('([\w.]+)'/g)) if (!has(locale, `${ns}.${m[1]}`)) missing.push(`${ns}.${m[1]}`)
    }
    for (const [ns, keys] of Object.entries(expanded)) for (const k of keys) if (!has(locale, `${ns}.${k}`)) missing.push(`${ns}.${k}`)
    expect(missing).toEqual([])
  })
})
