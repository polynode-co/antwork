/**
 * Meta's data deletion callback: a POST to the public data-deletion page's
 * address carrying a `signed_request`. A request signed with an app secret
 * deletes that app-scoped user's connections and what hangs off them, records
 * the request without storing the id, and answers `{ url, confirmation_code }`;
 * a bad signature is refused and touches nothing; a user Antwork has never
 * seen still gets a completed record.
 */
import crypto from 'crypto'
import { NextRequest } from 'next/server'
import type { MemoryFirestore } from '../utils/memory-firestore'

// One store for the whole file, built inside the factory: modules read
// `getAdminDb()` while they load, before any `const` here exists.
jest.mock('@/lib/firebase-admin', () => {
  const { MemoryFirestore: Store } = jest.requireActual('../utils/memory-firestore')
  const store = new Store()
  const deleted: string[] = []
  return {
    initializeAdmin: () => undefined,
    getAdminDb: () => store,
    deletedFiles: deleted,
    getAdminStorage: () => ({
      bucket: () => ({
        file: (path: string) => ({
          delete: async () => {
            deleted.push(path)
          },
        }),
      }),
    }),
  }
})
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/socials/draft-stranded-posts', () => ({ draftScheduledPostsForAccount: jest.fn(async () => 0) }))
jest.mock('@/lib/webhooks/emit', () => ({ emitAccountEvent: jest.fn(async () => undefined) }))
jest.mock('@/lib/billing/account-subscription', () => ({ syncAccountQuantity: jest.fn(async () => ({ changed: false })) }))
jest.mock('@/lib/billing/pro-subscription', () => ({ enforcePlanAccountLimit: jest.fn(async () => undefined) }))

import { POST } from '@/app/api/socials/meta/data-deletion/route'
import { readSignedRequest } from '@/lib/meta/signed-request'
import { META_DELETION_CALLBACK_ROUTE, isMetaDeletionCallback } from '@/lib/meta/deletion-callback-path'
import { draftScheduledPostsForAccount } from '@/lib/socials/draft-stranded-posts'
import { syncAccountQuantity } from '@/lib/billing/account-subscription'
import { reportServerError } from '@/lib/server-error-reporting'

const adminMock = jest.requireMock('@/lib/firebase-admin') as { getAdminDb: () => MemoryFirestore; deletedFiles: string[] }
const db = adminMock.getAdminDb()
const deletedFiles = adminMock.deletedFiles

const SECRET = 'facebook-app-secret-for-tests'
const THREADS_SECRET = 'threads-app-secret-for-tests'
const META_USER = '10000000000000001'

function sign(payload: Record<string, unknown>, secret: string): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url')
  const signature = crypto.createHmac('sha256', secret).update(encoded).digest('base64url')
  return `${signature}.${encoded}`
}

function callback(signedRequest: string | null): NextRequest {
  const body = new URLSearchParams()
  if (signedRequest !== null) body.set('signed_request', signedRequest)
  return new NextRequest(`https://antwork.io${META_DELETION_CALLBACK_ROUTE}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  })
}

const requests = () => [...(db.data.get('dataDeletionRequests')?.values() ?? [])]

function seedConnections() {
  db.seed('social_accounts', 'page-one', {
    platform: 'facebook', accountId: '2001', appScopedUserId: META_USER, ownerId: 'owner-1', workspaceId: 'ws-1',
    accessToken: 'page-token', mainAccessToken: 'user-token', billingState: 'billable', isActive: true,
  })
  db.seed('social_accounts', 'page-two', {
    platform: 'facebook', accountId: '2002', appScopedUserId: META_USER, ownerId: 'owner-1', workspaceId: 'ws-1',
    billingState: 'released', isActive: false,
  })
  db.seed('social_accounts', 'someone-else', {
    platform: 'facebook', accountId: '2003', appScopedUserId: '10000000000000002', ownerId: 'owner-2', workspaceId: 'ws-2',
  })
  // Another network's account id can collide with a Meta id; it is not Meta's to delete.
  db.seed('social_accounts', 'not-meta', { platform: 'linkedin', accountId: META_USER, ownerId: 'owner-3', workspaceId: 'ws-3' })
  db.seed('account_recent_posts', 'page-one', { posts: [] })
  db.seed('account_draft_posts', 'page-one', { posts: [] })
  db.seed('account_metric_snapshots', 'page-one_2026-01-01', { accountId: 'page-one', followers: 1 })
  db.seed('account_metric_snapshots', 'someone-else_2026-01-01', { accountId: 'someone-else', followers: 1 })
  db.seed('comment_cache', 'post-1', { accountId: 'page-one', page: '{}' })
  db.seed('posts', 'post-1', { accountId: 'page-one', status: 'published', content: 'kept' })
  db.seed('oauth_sessions', 'picker', { platform: 'facebook', appScopedUserId: META_USER, accessToken: 'user-token' })
  db.seed('oauth_sessions', 'other-picker', { platform: 'facebook', appScopedUserId: '10000000000000002' })
  db.seed('workspaces', 'ws-1', { name: 'One' })
}

const original = { ...process.env }

beforeEach(() => {
  db.data.clear()
  deletedFiles.length = 0
  jest.clearAllMocks()
  process.env.FACEBOOK_CLIENT_SECRET = SECRET
  process.env.THREADS_CLIENT_SECRET = THREADS_SECRET
  delete process.env.INSTAGRAM_CLIENT_SECRET
  process.env.APP_URL = 'https://antwork.io'
})

afterEach(() => {
  process.env = { ...original }
})

describe('readSignedRequest', () => {
  const payload = { algorithm: 'HMAC-SHA256', issued_at: 1, user_id: META_USER }

  it('reads the user id from a request signed with any configured secret', () => {
    expect(readSignedRequest(sign(payload, THREADS_SECRET), [SECRET, THREADS_SECRET])).toEqual({ userId: META_USER })
  })

  it('refuses another secret, a changed payload, another algorithm and a malformed value', () => {
    const [signature] = sign(payload, SECRET).split('.')
    const forged = Buffer.from(JSON.stringify({ ...payload, user_id: '10000000000000002' })).toString('base64url')
    expect(readSignedRequest(sign(payload, 'not-the-secret'), [SECRET])).toBeNull()
    expect(readSignedRequest(`${signature}.${forged}`, [SECRET])).toBeNull()
    expect(readSignedRequest(sign({ ...payload, algorithm: 'none' }, SECRET), [SECRET])).toBeNull()
    expect(readSignedRequest(sign({ algorithm: 'HMAC-SHA256' }, SECRET), [SECRET])).toBeNull()
    expect(readSignedRequest('no-dot-here', [SECRET])).toBeNull()
    expect(readSignedRequest(sign(payload, SECRET), [])).toBeNull()
  })
})

describe('isMetaDeletionCallback', () => {
  it('is a POST to the data-deletion page in either locale, and nothing else', () => {
    expect(isMetaDeletionCallback('POST', '/data-deletion-request')).toBe(true)
    expect(isMetaDeletionCallback('POST', '/es/data-deletion-request/')).toBe(true)
    expect(isMetaDeletionCallback('GET', '/data-deletion-request')).toBe(false)
    expect(isMetaDeletionCallback('POST', '/data-deletion-status')).toBe(false)
    expect(isMetaDeletionCallback('POST', '/pricing')).toBe(false)
  })
})

describe('POST data deletion callback', () => {
  it('deletes the signed user’s Meta data and answers with a status url and code', async () => {
    seedConnections()
    const response = await POST(callback(sign({ algorithm: 'HMAC-SHA256', user_id: META_USER }, SECRET)))
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(Object.keys(body).sort()).toEqual(['confirmation_code', 'url'])
    expect(body.url).toBe(`https://antwork.io/data-deletion-status?id=${body.confirmation_code}`)

    // Both of the user's Pages, connected or disconnected, with what hangs off them.
    expect(db.read('social_accounts', 'page-one')).toBeUndefined()
    expect(db.read('social_accounts', 'page-two')).toBeUndefined()
    expect(db.read('account_recent_posts', 'page-one')).toBeUndefined()
    expect(db.read('account_draft_posts', 'page-one')).toBeUndefined()
    expect(db.read('account_metric_snapshots', 'page-one_2026-01-01')).toBeUndefined()
    expect(db.read('comment_cache', 'post-1')).toBeUndefined()
    expect(db.read('oauth_sessions', 'picker')).toBeUndefined()
    expect(deletedFiles.sort()).toEqual(['social-profiles/ws-1/facebook-2001.jpg', 'social-profiles/ws-1/facebook-2002.jpg'])

    // Nobody else's, and the workspace's own posts stay.
    expect(db.read('social_accounts', 'someone-else')).toBeDefined()
    expect(db.read('social_accounts', 'not-meta')).toBeDefined()
    expect(db.read('account_metric_snapshots', 'someone-else_2026-01-01')).toBeDefined()
    expect(db.read('oauth_sessions', 'other-picker')).toBeDefined()
    expect(db.read('posts', 'post-1')).toMatchObject({ content: 'kept' })

    expect(draftScheduledPostsForAccount).toHaveBeenCalledWith('page-one', 'owner-1')
    expect(syncAccountQuantity).toHaveBeenCalledTimes(1)
    expect(db.read('workspaces', 'ws-1')?.connectionsModifiedAt).toBeDefined()

    // The record is found by the code, and holds a hash, never the id.
    const record = db.read('dataDeletionRequests', body.confirmation_code)
    expect(record).toMatchObject({ status: 'completed', source: 'meta-callback', deletedAccountsCount: 2, platform: 'facebook' })
    expect(JSON.stringify(record)).not.toContain(META_USER)
    expect(body.confirmation_code).not.toContain(META_USER)
  })

  it('refuses a bad signature and touches nothing', async () => {
    seedConnections()
    const response = await POST(callback(sign({ algorithm: 'HMAC-SHA256', user_id: META_USER }, 'not-the-secret')))
    expect(response.status).toBe(400)
    expect(db.read('social_accounts', 'page-one')).toBeDefined()
    expect(requests()).toHaveLength(0)
    expect(reportServerError).not.toHaveBeenCalled()
  })

  it('refuses a request with no signed_request', async () => {
    expect((await POST(callback(null))).status).toBe(400)
    expect(requests()).toHaveLength(0)
  })

  it('records a completed request for a user it holds nothing on', async () => {
    seedConnections()
    const response = await POST(callback(sign({ algorithm: 'HMAC-SHA256', user_id: '10000000000000009' }, SECRET)))
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(db.read('dataDeletionRequests', body.confirmation_code)).toMatchObject({ status: 'completed', deletedAccountsCount: 0 })
    expect(db.read('social_accounts', 'page-one')).toBeDefined()
    expect(deletedFiles).toHaveLength(0)
    expect(syncAccountQuantity).not.toHaveBeenCalled()
  })

  it('answers 500 and reports when no app secret is configured', async () => {
    delete process.env.FACEBOOK_CLIENT_SECRET
    delete process.env.THREADS_CLIENT_SECRET
    const response = await POST(callback(sign({ algorithm: 'HMAC-SHA256', user_id: META_USER }, SECRET)))
    expect(response.status).toBe(500)
    expect(reportServerError).toHaveBeenCalledTimes(1)
  })
})
