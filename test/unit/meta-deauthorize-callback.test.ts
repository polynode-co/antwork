/**
 * Meta's deauthorize (Threads: uninstall) callback: someone removed the app,
 * which is not a request to delete. A request signed with an app secret
 * disconnects that app-scoped user's connections the way their own disconnect
 * does (tokens dropped, scheduled posts back to draft) and deletes nothing; a
 * bad signature is refused; a user Antwork has never seen still answers 200.
 */
import crypto from 'crypto'
import { NextRequest } from 'next/server'
import type { MemoryFirestore } from '../utils/memory-firestore'

// One store for the whole file, built inside the factory: modules read
// `getAdminDb()` while they load, before any `const` here exists.
jest.mock('@/lib/firebase-admin', () => {
  const { MemoryFirestore: Store } = jest.requireActual('../utils/memory-firestore')
  const store = new Store()
  return { initializeAdmin: () => undefined, getAdminDb: () => store, getAdminStorage: () => ({}) }
})
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/socials/draft-stranded-posts', () => ({ draftScheduledPostsForAccount: jest.fn(async () => 2) }))
jest.mock('@/lib/webhooks/emit', () => ({ emitAccountEvent: jest.fn(async () => undefined) }))
jest.mock('@/lib/billing/account-subscription', () => ({ syncAccountQuantity: jest.fn(async () => ({ changed: false })) }))
jest.mock('@/lib/billing/pro-subscription', () => ({ enforcePlanAccountLimit: jest.fn(async () => undefined) }))
jest.mock('@/lib/admin-notice', () => ({ sendAdminNotice: jest.fn(async () => undefined) }))
jest.mock('@/lib/social-connect-analytics', () => ({ captureSocialAccountDisconnected: jest.fn(async () => undefined) }))

import { POST } from '@/app/api/socials/meta/deauthorize/route'
import { draftScheduledPostsForAccount } from '@/lib/socials/draft-stranded-posts'
import { emitAccountEvent } from '@/lib/webhooks/emit'
import { syncAccountQuantity } from '@/lib/billing/account-subscription'
import { captureSocialAccountDisconnected } from '@/lib/social-connect-analytics'
import { Timestamp } from 'firebase-admin/firestore'
import { hashMetaUserId } from '@/lib/meta/unmatched-notice'
import { sendAdminNotice } from '@/lib/admin-notice'
import { reportServerError } from '@/lib/server-error-reporting'

const db = (jest.requireMock('@/lib/firebase-admin') as { getAdminDb: () => MemoryFirestore }).getAdminDb()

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
  return new NextRequest('https://antwork.io/api/socials/meta/deauthorize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  })
}

function seed() {
  db.seed('social_accounts', 'threads-one', {
    platform: 'threads', accountId: '3001', appScopedUserId: META_USER, ownerId: 'owner-1', workspaceId: 'ws-1',
    accountHandle: 'kept', accessToken: 'token', mainAccessToken: 'main', refreshToken: 'refresh',
    billingState: 'billable', isActive: true,
  })
  db.seed('social_accounts', 'threads-parked', {
    platform: 'threads', accountId: '3002', appScopedUserId: META_USER, ownerId: 'owner-1', workspaceId: 'ws-1',
    accessToken: 'token', billingState: 'pending_payment', isActive: false,
  })
  db.seed('social_accounts', 'threads-gone', {
    platform: 'threads', accountId: '3003', appScopedUserId: META_USER, ownerId: 'owner-1', workspaceId: 'ws-1',
    billingState: 'released', isActive: false,
  })
  db.seed('social_accounts', 'someone-else', {
    platform: 'threads', accountId: '3004', appScopedUserId: '10000000000000002', ownerId: 'owner-2', workspaceId: 'ws-2',
    accessToken: 'theirs', billingState: 'billable', isActive: true,
  })
  db.seed('account_recent_posts', 'threads-one', { posts: [] })
  db.seed('account_metric_snapshots', 'threads-one_2026-01-01', { accountId: 'threads-one', followers: 1 })
  db.seed('posts', 'post-1', { accountId: 'threads-one', status: 'published', content: 'kept' })
  db.seed('workspaces', 'ws-1', { name: 'One' })
}

const original = { ...process.env }

beforeEach(() => {
  db.data.clear()
  jest.clearAllMocks()
  delete process.env.FACEBOOK_CLIENT_SECRET
  delete process.env.INSTAGRAM_CLIENT_SECRET
  process.env.THREADS_CLIENT_SECRET = THREADS_SECRET
})

afterEach(() => {
  process.env = { ...original }
})

describe('POST deauthorize callback', () => {
  it('disconnects the signed user’s connections and deletes nothing', async () => {
    seed()
    const response = await POST(callback(sign({ algorithm: 'HMAC-SHA256', user_id: META_USER }, THREADS_SECRET)))
    expect(response.status).toBe(200)

    // Released like a user disconnect: tokens gone, the document and its identity kept.
    const one = db.read('social_accounts', 'threads-one')
    expect(one).toMatchObject({ isActive: false, billingState: 'released', accountHandle: 'kept', appScopedUserId: META_USER })
    expect(one).not.toHaveProperty('accessToken')
    expect(one).not.toHaveProperty('mainAccessToken')
    expect(one).not.toHaveProperty('refreshToken')
    // A checkout never completed is abandoned, and one already given back is left alone.
    expect(db.read('social_accounts', 'threads-parked')).toMatchObject({ billingState: 'abandoned' })
    expect(db.read('social_accounts', 'threads-parked')).not.toHaveProperty('accessToken')
    expect(db.read('social_accounts', 'threads-gone')).toEqual({
      platform: 'threads', accountId: '3003', appScopedUserId: META_USER, ownerId: 'owner-1', workspaceId: 'ws-1',
      billingState: 'released', isActive: false,
    })

    // Nothing is deleted, nobody else is touched, and no deletion request is recorded.
    expect(db.read('account_recent_posts', 'threads-one')).toBeDefined()
    expect(db.read('account_metric_snapshots', 'threads-one_2026-01-01')).toBeDefined()
    expect(db.read('posts', 'post-1')).toMatchObject({ content: 'kept' })
    expect(db.read('social_accounts', 'someone-else')).toMatchObject({ accessToken: 'theirs', isActive: true })
    expect(db.data.get('dataDeletionRequests')?.size ?? 0).toBe(0)

    // The one already given back too: its cleanup may have been cut short.
    expect(draftScheduledPostsForAccount).toHaveBeenCalledTimes(3)
    expect(draftScheduledPostsForAccount).toHaveBeenCalledWith('threads-one', 'owner-1')
    expect(emitAccountEvent).toHaveBeenCalledTimes(2)
    expect(syncAccountQuantity).toHaveBeenCalledWith('owner-1')
    expect(captureSocialAccountDisconnected).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'owner-1', platform: 'threads', alreadyReleased: false, movedToDraft: 2 }),
    )
    expect(db.read('workspaces', 'ws-1')?.connectionsModifiedAt).toBeDefined()
  })

  it('refuses a bad signature and touches nothing', async () => {
    seed()
    const response = await POST(callback(sign({ algorithm: 'HMAC-SHA256', user_id: META_USER }, 'not-the-secret')))
    expect(response.status).toBe(400)
    expect(db.read('social_accounts', 'threads-one')).toMatchObject({ isActive: true, accessToken: 'token' })
    expect(emitAccountEvent).not.toHaveBeenCalled()
    expect(reportServerError).not.toHaveBeenCalled()
  })

  it('refuses a request with no signed_request', async () => {
    expect((await POST(callback(null))).status).toBe(400)
  })

  it('answers 200 for a user it holds nothing on', async () => {
    seed()
    const response = await POST(callback(sign({ algorithm: 'HMAC-SHA256', user_id: '10000000000000009' }, THREADS_SECRET)))
    expect(response.status).toBe(200)
    expect(db.read('social_accounts', 'threads-one')).toMatchObject({ isActive: true, accessToken: 'token' })
    expect(emitAccountEvent).not.toHaveBeenCalled()
    expect(syncAccountQuantity).not.toHaveBeenCalled()
    expect(sendAdminNotice).toHaveBeenCalledWith(expect.objectContaining({ kind: 'meta_notice_unmatched' }))
  })

  it('answers 500 and reports when no app secret is configured', async () => {
    delete process.env.THREADS_CLIENT_SECRET
    const response = await POST(callback(sign({ algorithm: 'HMAC-SHA256', user_id: META_USER }, THREADS_SECRET)))
    expect(response.status).toBe(500)
    expect(reportServerError).toHaveBeenCalledTimes(1)
  })

  const notice = (extra: Record<string, unknown> = {}) =>
    POST(callback(sign({ algorithm: 'HMAC-SHA256', user_id: META_USER, ...extra }, THREADS_SECRET)))

  it('finishes on a repeat what an interrupted notice left, without a second event', async () => {
    seed()
    ;(draftScheduledPostsForAccount as jest.Mock).mockRejectedValueOnce(new Error('unavailable'))
    await notice()
    ;(draftScheduledPostsForAccount as jest.Mock).mockClear()
    await notice()
    expect(draftScheduledPostsForAccount).toHaveBeenCalledWith('threads-one', 'owner-1')
    expect(syncAccountQuantity).toHaveBeenLastCalledWith('owner-1')
    expect(emitAccountEvent).toHaveBeenCalledTimes(2)
    expect(captureSocialAccountDisconnected).toHaveBeenCalledTimes(2)
  })

  it('disconnects the others when one connection fails, and answers 500', async () => {
    seed()
    ;(emitAccountEvent as jest.Mock).mockRejectedValueOnce(new Error('unavailable'))
    expect((await notice()).status).toBe(500)
    expect(db.read('social_accounts', 'threads-parked')).toMatchObject({ billingState: 'abandoned' })
  })

  it('leaves a connection made after the notice, and says nothing of it', async () => {
    db.seed('social_accounts', 'again', {
      platform: 'threads', accountId: '3001', appScopedUserId: META_USER, ownerId: 'owner-1', workspaceId: 'ws-1',
      accessToken: 'new', billingState: 'billable', isActive: true, connectedAt: Timestamp.fromMillis(2_000_000),
    })
    expect((await notice({ issued_at: 1_000 })).status).toBe(200)
    expect(db.read('social_accounts', 'again')).toMatchObject({ isActive: true, accessToken: 'new' })
    expect(sendAdminNotice).not.toHaveBeenCalled()
  })

  it('does not alert when a deletion request already covered the user', async () => {
    db.seed('dataDeletionRequests', 'earlier', { platformUserIdSha256: hashMetaUserId(META_USER), status: 'completed' })
    expect((await notice()).status).toBe(200)
    expect(sendAdminNotice).not.toHaveBeenCalled()
  })
})
