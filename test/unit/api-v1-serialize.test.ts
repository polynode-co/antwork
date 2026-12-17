/**
 * What `/api/v1` is allowed to say about a document.
 *
 * `social_accounts` holds `accessToken` and `refreshToken` in application
 * plaintext — the `// Encrypted` comment on those fields in
 * `src/types/database.ts` is not true, there is no encryption helper anywhere
 * in `src/`. So the one thing standing between a customer's API response and
 * somebody else's LinkedIn token is that these functions build their output
 * field by field instead of spreading the document.
 *
 * That property is invisible: a serializer that started spreading would still
 * pass every other test in this repo. Hence this file.
 */

import { serializeAccount, serializePost } from '@/lib/api-v1/serialize'

const ts = (iso: string) => ({ toDate: () => new Date(iso) })

/** A document with every field that must never reach a caller. */
const ACCOUNT = {
  workspaceId: 'ws-1',
  ownerId: 'user-1',
  platform: 'linkedin',
  accountId: 'urn:li:person:abc',
  accountName: 'Iker on LinkedIn',
  accountHandle: 'iker',
  accountType: 'personal',
  isActive: true,
  tokenHealthStatus: 'healthy',
  connectedAt: ts('2026-01-05T09:00:00Z'),
  accessToken: 'AQX-SUPER-SECRET-ACCESS-TOKEN',
  refreshToken: 'AQX-SUPER-SECRET-REFRESH-TOKEN',
  mainAccessToken: 'AQX-SUPER-SECRET-MAIN-TOKEN',
  expiresAt: ts('2026-03-05T09:00:00Z'),
  appScopedUserId: '1234567890',
}

const POST = {
  workspaceId: 'ws-1',
  ownerId: 'user-1',
  accountId: 'acc-li',
  platform: 'linkedin',
  campaignId: 'camp-1',
  status: 'published',
  content: { text: 'Shipped the API today.', mediaUrls: ['https://cdn/x.png'] },
  scheduledFor: ts('2026-09-22T10:00:00Z'),
  publishedAt: ts('2026-09-22T10:00:04Z'),
  createdAt: ts('2026-09-22T09:00:00Z'),
  updatedAt: ts('2026-09-22T10:00:04Z'),
  platformStatus: {
    linkedin: { status: 'success', postId: 'urn:li:share:999', publishedUrl: 'https://linkedin.com/feed/999' },
  },
  cloudTaskName: 'projects/p/locations/l/queues/q/tasks/SECRET-TASK',
  deadLetteredTaskName: 'projects/p/locations/l/queues/q/tasks/OTHER',
  platformMetadata: { 'acc-li': { internalKnob: true } },
}

describe('accounts never leak credentials', () => {
  const serialized = serializeAccount('acc-li', ACCOUNT)
  const json = JSON.stringify(serialized)

  it.each([
    ['accessToken', ACCOUNT.accessToken],
    ['refreshToken', ACCOUNT.refreshToken],
    ['mainAccessToken', ACCOUNT.mainAccessToken],
  ])('omits %s', (_field, value) => {
    expect(json).not.toContain(value)
  })

  it('exposes only the documented keys', () => {
    expect(Object.keys(serialized).sort()).toEqual(
      [
        'accountType',
        'active',
        'connectedAt',
        'handle',
        'id',
        'name',
        'object',
        'platform',
        'tokenHealth',
        'workspaceId',
      ].sort(),
    )
  })

  it('does not carry ownerId, so a response cannot identify the account holder', () => {
    expect(json).not.toContain('user-1')
  })

  it("names a YouTube channel's URL, and only a YouTube channel's", () => {
    const yt = serializeAccount('acc-yt', { ...ACCOUNT, platform: 'youtube', accountId: 'UC' + 'a'.repeat(22), accountHandle: '@brandchan' })
    expect(yt.channelUrl).toBe('https://www.youtube.com/@brandchan')
    expect(JSON.stringify(yt)).not.toContain(ACCOUNT.accessToken)
    expect('channelUrl' in serialized).toBe(false)
  })
})

describe('posts never leak internals', () => {
  const serialized = serializePost('post-1', POST)
  const json = JSON.stringify(serialized)

  it('omits the Cloud Task names', () => {
    expect(json).not.toContain('SECRET-TASK')
    expect(json).not.toContain('deadLetteredTaskName')
  })

  it('omits platformMetadata, which is an untyped internal escape hatch', () => {
    expect(json).not.toContain('internalKnob')
  })

  it('exposes only the documented keys', () => {
    expect(Object.keys(serialized).sort()).toEqual(
      [
        'accountId',
        'approval',
        'campaignId',
        'createdAt',
        'error',
        'goal',
        'id',
        'mediaUrls',
        'object',
        'platform',
        'platformPostId',
        'processing',
        'publishedAt',
        'publishedUrl',
        'scheduledFor',
        'status',
        'text',
        'userTags',
        'updatedAt',
        'workspaceId',
      ].sort(),
    )
  })
})

describe('the platformStatus union is flattened', () => {
  it('reads a success into publishedUrl and platformPostId', () => {
    const post = serializePost('post-1', POST)
    expect(post.publishedUrl).toBe('https://linkedin.com/feed/999')
    expect(post.platformPostId).toBe('urn:li:share:999')
    expect(post.error).toBeNull()
  })

  it('reads a failure into error, keeping the actionable advice', () => {
    const post = serializePost('post-2', {
      ...POST,
      status: 'failed',
      platformStatus: {
        linkedin: {
          status: 'failed',
          errorMessage: 'The token expired',
          actionableAdvice: 'Reconnect this LinkedIn account.',
        },
      },
    })

    expect(post.error).toEqual({
      message: 'The token expired',
      advice: 'Reconnect this LinkedIn account.',
    })
    expect(post.publishedUrl).toBeNull()
  })

  it('survives the bare string form the field can also take', () => {
    const post = serializePost('post-3', { ...POST, platformStatus: { linkedin: 'success' } })
    expect(post.publishedUrl).toBeNull()
    expect(post.error).toBeNull()
  })

  it('falls back to the document-level errorMessage when there is no platform entry', () => {
    const post = serializePost('post-4', {
      ...POST,
      status: 'failed',
      platformStatus: undefined,
      errorMessage: 'Failed to schedule task',
    })
    expect(post.error).toEqual({ message: 'Failed to schedule task', advice: null })
  })
})

describe('timestamps', () => {
  it('renders Firestore Timestamps as ISO strings', () => {
    expect(serializePost('post-1', POST).scheduledFor).toBe('2026-09-22T10:00:00.000Z')
  })

  it('renders an absent timestamp as null rather than omitting the key', () => {
    // A key that disappears is a shape change; null is a value.
    const post = serializePost('post-1', { ...POST, publishedAt: undefined })
    expect(post.publishedAt).toBeNull()
    expect('publishedAt' in post).toBe(true)
  })
})

describe('approval', () => {
  const decided = {
    requestedAt: ts('2026-09-22T08:00:00Z'),
    requestedBy: 'user-1',
    intent: { kind: 'at', at: '2026-09-23T10:00:00.000Z' },
    decidedAt: ts('2026-09-22T09:00:00Z'),
  }

  it('is null on a post that never went through approval', () => {
    expect(serializePost('post-1', POST).approval).toBeNull()
  })

  it("carries a client's note and names the link, never its id", () => {
    const approval = { ...decided, state: 'changes_requested', decidedBy: 'client:lnk1', decidedVia: 'client_link', note: 'Fix the price.' }
    const post = serializePost('post-1', { ...POST, status: 'draft', approval }, new Map([['lnk1', 'Acme Co']]))
    expect(post.approval).toEqual({
      state: 'changes_requested',
      note: 'Fix the price.',
      decidedBy: 'Acme Co',
      decidedAt: '2026-09-22T09:00:00.000Z',
    })
  })

  it('reads an in-app decision as admin, and a pending one as the time it asked for', () => {
    const approved = serializePost('post-1', { ...POST, approval: { ...decided, state: 'approved', decidedBy: 'user-9', decidedVia: 'app' } })
    expect(approved.approval).toMatchObject({ state: 'approved', decidedBy: 'admin' })
    expect(JSON.stringify(approved)).not.toContain('user-9')
    const pending = serializePost('post-1', {
      ...POST,
      status: 'pending_approval',
      approval: { state: 'pending', requestedAt: decided.requestedAt, requestedBy: 'user-1', intent: { kind: 'now' } },
    })
    expect(pending.approval).toEqual({ state: 'pending', requestedFor: 'now' })
  })
})
