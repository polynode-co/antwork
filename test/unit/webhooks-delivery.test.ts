/**
 * The webhook pipeline: emit (who gets an event), deliver (retry semantics,
 * auto-disable) and the SSRF guard on the POST itself.
 */
import { SsrfError } from '@/lib/ssrf-safe-fetch'

type Doc = Record<string, unknown>
const store: Record<string, Record<string, Doc>> = {}
const added: Record<string, Doc[]> = {}
const updates: { col: string; id: string; data: Doc }[] = []

function docRef(col: string, id: string) {
  return {
    id,
    get: async () => ({ exists: !!store[col]?.[id], id, data: () => store[col]?.[id] }),
    update: async (data: Doc) => {
      updates.push({ col, id, data })
      store[col][id] = { ...store[col][id], ...Object.fromEntries(Object.entries(data).filter(([, v]) => typeof v !== 'object' || v === null || !('operand' in (v as object)))) }
    },
  }
}
function query(col: string, wheres: [string, unknown][] = []) {
  return {
    where: (f: string, _op: string, v: unknown) => query(col, [...wheres, [f, v]]),
    get: async () => ({
      docs: Object.entries(store[col] ?? {})
        .filter(([, d]) => wheres.every(([f, v]) => d[f] === v))
        .map(([id, d]) => ({ id, data: () => d })),
    }),
  }
}
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (col: string) => ({
      ...query(col),
      doc: (id: string) => docRef(col, id),
      add: async (d: Doc) => {
        ;(added[col] ??= []).push(d)
      },
    }),
  }),
}))

const enqueue = jest.fn(async () => 'task-1')
jest.mock('@/services/cloud-tasks-service', () => ({
  CloudTasksService: { enqueueWebhookDelivery: (...a: unknown[]) => enqueue(...(a as [])) },
}))
const capture = jest.fn(async () => {})
jest.mock('@/lib/server-analytics', () => ({ captureServer: (...a: unknown[]) => capture(...(a as [])) }))
jest.mock('@/lib/log', () => ({ log: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }))

const post = jest.fn()
jest.mock('@/lib/ssrf-safe-fetch', () => {
  const actual = jest.requireActual('@/lib/ssrf-safe-fetch')
  return { ...actual, ssrfSafePost: (...a: unknown[]) => post(...a) }
})

import { emitPostEvent, forgetWebhookEndpoints } from '@/lib/webhooks/emit'
import { deliverWebhook } from '@/lib/webhooks/deliver'
import { sealWebhookSecret, generateWebhookSecret } from '@/lib/webhooks/secret'
import { DISABLE_AFTER_CONSECUTIVE_FAILURES, MAX_DELIVERY_ATTEMPTS } from '@/lib/webhooks/types'

process.env.MCP_CONNECT_SECRET = 'test-secret'

function endpoint(over: Doc = {}): Doc {
  return {
    ownerId: 'u1', workspaceId: 'ws1', url: 'https://hooks.example.com/in', events: ['post.published'],
    secretSealed: sealWebhookSecret(generateWebhookSecret()), status: 'active', consecutiveFailures: 0, ...over,
  }
}
const task = (type = 'post.published') => ({
  endpointId: 'ep1',
  event: { id: 'evt_1', type, createdAt: '2026-11-03T00:00:00Z', workspaceId: 'ws1', data: {} },
}) as never

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k]
  for (const k of Object.keys(added)) delete added[k]
  updates.length = 0
  enqueue.mockClear(); capture.mockClear(); post.mockReset()
  forgetWebhookEndpoints('ws1')
})

describe('emitPostEvent', () => {
  it('queues one delivery per active endpoint subscribed to the event', async () => {
    store.webhook_endpoints = {
      a: endpoint(), b: endpoint({ events: ['post.failed'] }), c: endpoint({ status: 'disabled' }),
    }
    store.posts = { p1: { workspaceId: 'ws1', status: 'published', content: { text: 'hi' } } }
    await emitPostEvent('post.published', 'p1', 'ws1')
    expect(enqueue).toHaveBeenCalledTimes(1)
    const [arg] = enqueue.mock.calls[0] as unknown as [{ endpointId: string; event: { type: string; id: string; data: { post: { id: string } } } }]
    expect(arg.endpointId).toBe('a')
    expect(arg.event).toMatchObject({ type: 'post.published', data: { post: { id: 'p1', status: 'published' } } })
    expect(arg.event.id).toMatch(/^evt_/)
  })

  it('sends nothing when the post is not in the state the event names', async () => {
    store.webhook_endpoints = { a: endpoint() }
    store.posts = { p1: { workspaceId: 'ws1', status: 'scheduled' } }
    await emitPostEvent('post.published', 'p1', 'ws1')
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('reads no post when no endpoint listens, and never throws', async () => {
    await expect(emitPostEvent('post.published', 'p1', 'ws1')).resolves.toBeUndefined()
    enqueue.mockRejectedValueOnce(new Error('queue down') as never)
    store.webhook_endpoints = { a: endpoint() }
    store.posts = { p1: { workspaceId: 'ws1', status: 'published' } }
    forgetWebhookEndpoints('ws1')
    await expect(emitPostEvent('post.published', 'p1', 'ws1')).resolves.toBeUndefined()
  })
})

describe('deliverWebhook', () => {
  it('delivers a 2xx, signs it, and resets the failure count', async () => {
    store.webhook_endpoints = { ep1: endpoint({ consecutiveFailures: 3 }) }
    post.mockResolvedValue({ status: 204, body: Buffer.alloc(0) })
    await expect(deliverWebhook(task(), 1)).resolves.toEqual({ retry: false, outcome: 'delivered' })
    const [url, body, opts] = post.mock.calls[0]
    expect(url).toBe('https://hooks.example.com/in')
    expect(JSON.parse(body)).toMatchObject({ id: 'evt_1' })
    expect(opts.headers['webhook-id']).toBe('evt_1')
    expect(opts.headers['webhook-signature']).toMatch(/^v1,/)
    expect(store.webhook_endpoints.ep1.consecutiveFailures).toBe(0)
    expect(added.webhook_deliveries[0]).toMatchObject({ ok: true, final: true, status: 204, attempt: 1 })
  })

  it.each([500, 503, 429, 408])('retries a %i while attempts remain', async (status) => {
    store.webhook_endpoints = { ep1: endpoint() }
    post.mockResolvedValue({ status, body: Buffer.alloc(0) })
    await expect(deliverWebhook(task(), 1)).resolves.toEqual({ retry: true, outcome: 'failed' })
    expect(capture).not.toHaveBeenCalled()
  })

  it('retries a timeout, and stops on the last attempt', async () => {
    store.webhook_endpoints = { ep1: endpoint() }
    post.mockRejectedValue(new Error('Timed out after 10000ms'))
    expect((await deliverWebhook(task(), 1)).retry).toBe(true)
    expect((await deliverWebhook(task(), MAX_DELIVERY_ATTEMPTS)).retry).toBe(false)
    expect(capture).toHaveBeenCalledWith('u1', 'webhook_delivery_failed', expect.objectContaining({ attempts: MAX_DELIVERY_ATTEMPTS }))
  })

  it.each([400, 404, 410, 301])('gives up at once on a %i', async (status) => {
    store.webhook_endpoints = { ep1: endpoint() }
    post.mockResolvedValue({ status, body: Buffer.alloc(0) })
    await expect(deliverWebhook(task(), 1)).resolves.toEqual({ retry: false, outcome: 'failed' })
  })

  it('gives up at once on a refused URL', async () => {
    store.webhook_endpoints = { ep1: endpoint() }
    post.mockRejectedValue(new SsrfError('Host resolves to a private address'))
    expect((await deliverWebhook(task(), 1)).retry).toBe(false)
  })

  it('switches the endpoint off after enough undelivered events in a row', async () => {
    store.webhook_endpoints = { ep1: endpoint({ consecutiveFailures: DISABLE_AFTER_CONSECUTIVE_FAILURES - 1 }) }
    post.mockResolvedValue({ status: 410, body: Buffer.alloc(0) })
    await deliverWebhook(task(), 1)
    expect(store.webhook_endpoints.ep1).toMatchObject({ status: 'disabled', disabledReason: 'consecutive_failures' })
    expect(capture).toHaveBeenCalledWith('u1', 'webhook_endpoint_disabled', expect.anything())
  })

  it('records a failed ping as final: it is never retried', async () => {
    store.webhook_endpoints = { ep1: endpoint() }
    post.mockResolvedValue({ status: 500, body: Buffer.alloc(0) })
    await expect(deliverWebhook(task('ping'), 1)).resolves.toEqual({ retry: false, outcome: 'failed' })
    expect(added.webhook_deliveries[0]).toMatchObject({ ok: false, final: true, status: 500 })
    expect(capture).not.toHaveBeenCalled()
  })

  it('skips a disabled endpoint, but still sends it a ping', async () => {
    store.webhook_endpoints = { ep1: endpoint({ status: 'disabled' }) }
    post.mockResolvedValue({ status: 200, body: Buffer.alloc(0) })
    expect((await deliverWebhook(task(), 1)).outcome).toBe('skipped')
    expect(post).not.toHaveBeenCalled()
    expect((await deliverWebhook(task('ping'), 1)).outcome).toBe('delivered')
    expect(updates.filter((u) => u.col === 'webhook_endpoints')).toHaveLength(0)
  })
})
