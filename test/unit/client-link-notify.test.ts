/**
 * "N posts waiting for your approval" (`lib/client-links/notify.ts`): at most
 * once an hour per link, only to live links with an email and the review
 * scope, only while the owner is on Agency, and never throwing into the hold
 * that called it.
 */

type Doc = Record<string, unknown>
const store: Record<string, Record<string, Doc>> = {}

jest.mock('firebase-admin/firestore', () => ({ Timestamp: { fromMillis: (ms: number) => ts(ms) } }))
function ts(ms: number) {
  return { toMillis: () => ms, toDate: () => new Date(ms) }
}

function docRef(collection: string, id: string) {
  return {
    id,
    get: async () => ({ id, exists: !!store[collection]?.[id], data: () => store[collection]?.[id] }),
    update: async (patch: Doc) => void Object.assign(store[collection][id], patch),
  }
}
function query(collection: string, filters: Array<[string, unknown]>) {
  const docs = () =>
    Object.keys(store[collection] ?? {})
      .filter((id) => filters.every(([f, v]) => store[collection][id][f] === v))
      .map((id) => ({ id, data: () => store[collection][id] }))
  return {
    where: (field: string, _op: string, value: unknown) => query(collection, [...filters, [field, value]]),
    get: async () => ({ docs: docs() }),
    count: () => ({ get: async () => ({ data: () => ({ count: docs().length }) }) }),
  }
}

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => ({ ...query(name, []), doc: (id: string) => docRef(name, id) }),
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        get: (ref: { get: () => Promise<unknown> }) => ref.get(),
        update: (ref: { update: (p: Doc) => Promise<void> }, patch: Doc) => void ref.update(patch),
      }),
  }),
  getAdminAuth: () => ({ getUser: async () => ({ displayName: 'Iker' }) }),
}))

let agency = true
jest.mock('@/lib/billing/agency-features', () => ({ hasFeature: async () => agency }))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))
const send = jest.fn(async () => undefined)
jest.mock('@/services/email-service', () => ({ EmailService: { sendClientApprovalRequest: (...a: unknown[]) => send(...(a as [])) } }))

import { NOTIFY_INTERVAL_MS, claimNotifySlot, notifyClientsOfPendingPosts } from '@/lib/client-links/notify'
import { sealClientLinkToken } from '@/lib/client-links/client-links'

const NOW = Date.UTC(2026, 9, 28, 12)

function link(over: Doc = {}): Doc {
  return {
    workspaceId: 'ws1',
    clientName: 'Maria',
    clientEmail: 'maria@nighthawk.example',
    tokenCipher: sealClientLinkToken('t'.repeat(43)),
    scopes: ['review', 'connect'],
    createdBy: 'owner',
    locale: 'en',
    expiresAt: ts(NOW + 86_400_000),
    revokedAt: null,
    lastNotifiedAt: null,
    ...over,
  }
}

beforeEach(() => {
  jest.clearAllMocks()
  agency = true
  process.env.MCP_CONNECT_SECRET = 'test-secret'
  for (const key of Object.keys(store)) delete store[key]
  store.workspaces = { ws1: { ownerId: 'owner', name: 'Nighthawk Pizza' } }
  store.posts = {
    p1: { workspaceId: 'ws1', status: 'pending_approval' },
    p2: { workspaceId: 'ws1', status: 'pending_approval' },
    p3: { workspaceId: 'ws1', status: 'scheduled' },
  }
})

describe('claimNotifySlot', () => {
  it('lets one send through per hour', async () => {
    store.client_links = { l1: link() }
    expect(await claimNotifySlot('l1', NOW)).toBe(true)
    expect(await claimNotifySlot('l1', NOW + 10 * 60_000)).toBe(false)
    expect(await claimNotifySlot('l1', NOW + NOTIFY_INTERVAL_MS + 1)).toBe(true)
  })

  it('refuses a link with no email, no review scope, revoked or expired', async () => {
    store.client_links = {
      noEmail: link({ clientEmail: null }),
      connectOnly: link({ scopes: ['connect'] }),
      revoked: link({ revokedAt: ts(NOW - 1) }),
      expired: link({ expiresAt: ts(NOW - 1) }),
    }
    for (const id of Object.keys(store.client_links)) expect(await claimNotifySlot(id, NOW)).toBe(false)
  })
})

describe('notifyClientsOfPendingPosts', () => {
  it('emails each client once, with the pending count and their link', async () => {
    store.client_links = { l1: link(), l2: link({ clientEmail: null }) }
    expect(await notifyClientsOfPendingPosts('ws1', NOW)).toBe(1)
    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith('maria@nighthawk.example', {
      workspaceName: 'Nighthawk Pizza',
      sharedByName: 'Iker',
      count: 2,
      reviewUrl: `https://app.test/client/${'t'.repeat(43)}`,
      locale: 'en',
    })
    // A second hold within the hour sends nothing.
    expect(await notifyClientsOfPendingPosts('ws1', NOW + 60_000)).toBe(0)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('sends nothing once the owner is off Agency', async () => {
    store.client_links = { l1: link() }
    agency = false
    expect(await notifyClientsOfPendingPosts('ws1', NOW)).toBe(0)
    expect(send).not.toHaveBeenCalled()
  })

  it('never throws, even when the send fails', async () => {
    store.client_links = { l1: link() }
    send.mockRejectedValueOnce(new Error('resend down') as never)
    await expect(notifyClientsOfPendingPosts('ws1', NOW)).resolves.toBe(0)
  })
})
