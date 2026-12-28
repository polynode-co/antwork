/**
 * The drafts count behind the "went quiet" email: who is counted, what counts
 * as a draft they can publish, and that every run counts again.
 */
import { Timestamp } from 'firebase-admin/firestore'
import { MemoryFirestore } from '../utils/memory-firestore'

let db = new MemoryFirestore()
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => db }))
jest.mock('@/lib/billing/agency-features', () => ({ hasFeature: async () => false }))

let posthog: object | null = {}
jest.mock('@/lib/posthog-server-client', () => ({ getPostHogServerClient: () => posthog }))

const identify = jest.fn(async (..._args: unknown[]) => {})
jest.mock('@/lib/server-analytics', () => ({ identifyServer: (...a: unknown[]) => identify(...a) }))

const reportServerError = jest.fn(async (..._args: unknown[]) => {})
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: (...a: unknown[]) => reportServerError(...a) }))

import { QUIET_MS, countWaitingDrafts, sweepWaitingDrafts } from '@/lib/emails/waiting-drafts'

const NOW = Date.UTC(2026, 0, 15, 12)
const MINUTE = 60_000
const at = (ms: number) => Timestamp.fromMillis(ms)

const draft = (id: string, over: Record<string, unknown> = {}) =>
  db.seed('posts', id, { ownerId: 'u1', workspaceId: 'ws1', accountId: 'a1', status: 'draft', content: { text: 'Hello' }, ...over })

const published = (id: string, publishedMs: number, over: Record<string, unknown> = {}) =>
  db.seed('posts', id, {
    ownerId: 'u1',
    workspaceId: 'ws1',
    accountId: 'a1',
    status: 'published',
    publishedAt: at(publishedMs),
    scheduledFor: at(publishedMs),
    ...over,
  })

beforeEach(() => {
  db = new MemoryFirestore()
  posthog = {}
  identify.mockClear()
  reportServerError.mockClear()
  for (const ws of ['ws1', 'ws2']) db.seed('workspaces', ws, { ownerId: 'u1', isActive: true, members: ['u1'] })
  db.seed('social_accounts', 'a1', { workspaceId: 'ws1', platform: 'linkedin', isActive: true })
  db.seed('social_accounts', 'a2', { workspaceId: 'ws2', platform: 'x', isActive: true })
})

describe('countWaitingDrafts', () => {
  it('counts the drafts they can open and publish, and nothing else', async () => {
    db.seed('social_accounts', 'off', { workspaceId: 'ws1', platform: 'x', isActive: false })
    db.seed('social_accounts', 'expired', { workspaceId: 'ws1', platform: 'x', isActive: true, tokenHealthStatus: 'needs_reconnection' })
    db.seed('workspaces', 'theirs', { ownerId: 'u2', isActive: true, members: ['u2'] })
    db.seed('social_accounts', 'a3', { workspaceId: 'theirs', platform: 'x', isActive: true })
    draft('text')
    draft('media', { content: { text: '', mediaUrls: ['https://example.com/a.png'] } })
    draft('no-account-yet', { accountId: null })
    draft('blank', { content: { text: '  ', mediaUrls: [] } })
    draft('deleted', { deletedAt: at(NOW) })
    draft('account-gone', { accountId: 'missing' })
    draft('account-off', { accountId: 'off' })
    draft('account-expired', { accountId: 'expired' })
    draft('left-workspace', { workspaceId: 'theirs', accountId: 'a3' })
    draft('someone-else', { ownerId: 'u2' })
    draft('scheduled', { status: 'scheduled' })
    draft('pending', { status: 'pending_approval' })
    expect(await countWaitingDrafts('u1', 'ws1')).toEqual({ count: 3, workspaceId: 'ws1' })
  })

  it('counts one workspace: the last published in, or the one with the most', async () => {
    draft('d1')
    draft('d2', { workspaceId: 'ws2', accountId: 'a2' })
    draft('d3', { workspaceId: 'ws2', accountId: 'a2' })
    expect(await countWaitingDrafts('u1', 'ws1')).toEqual({ count: 1, workspaceId: 'ws1' })
    expect(await countWaitingDrafts('u1', 'elsewhere')).toEqual({ count: 2, workspaceId: 'ws2' })
  })

  it('is zero with no drafts', async () => {
    expect(await countWaitingDrafts('u1', 'ws1')).toEqual({ count: 0, workspaceId: null })
  })
})

describe('sweepWaitingDrafts', () => {
  const due = NOW - QUIET_MS

  it('writes the count for the posts whose 7 days are about to end', async () => {
    published('p1', due + 5 * MINUTE)
    published('p2', due + 6 * MINUTE)
    draft('d1')
    expect(await sweepWaitingDrafts(NOW)).toEqual({ quiet: 1, withDrafts: 1 })
    expect(identify).toHaveBeenCalledTimes(1)
    expect(identify).toHaveBeenCalledWith('u1', {
      waiting_drafts: 1,
      waiting_drafts_workspace_id: 'ws1',
      waiting_drafts_for: ['p1', 'p2'],
    })
  })

  it.each([
    ['deleted', () => void db.collection('posts').doc('d1').delete()],
    ['scheduled', () => void db.collection('posts').doc('d1').update({ status: 'scheduled' })],
    ['published', () => void db.collection('posts').doc('d1').update({ status: 'published' })],
  ])('the next run drops a draft %s since the last one', async (_what, change) => {
    published('p1', due + 20 * MINUTE)
    draft('d1')
    draft('d2')
    await sweepWaitingDrafts(NOW)
    change()
    await sweepWaitingDrafts(NOW + 15 * MINUTE)
    expect(identify.mock.calls.map(([, props]) => (props as { waiting_drafts: number }).waiting_drafts)).toEqual([2, 1])
  })

  it('skips people who published again, and posts outside the window', async () => {
    published('p1', due)
    published('later', due + 60 * MINUTE)
    published('too-early', due + 31 * MINUTE, { ownerId: 'u3' })
    published('long-gone', due - 46 * MINUTE, { ownerId: 'u4' })
    draft('d1')
    expect(await sweepWaitingDrafts(NOW)).toEqual({ quiet: 0, withDrafts: 0 })
    expect(identify).not.toHaveBeenCalled()
  })

  it('reads nothing without PostHog', async () => {
    posthog = null
    published('p1', due)
    expect(await sweepWaitingDrafts(NOW)).toEqual({ quiet: 0, withDrafts: 0 })
  })

  it('one failed person is reported once and leaves the rest counted', async () => {
    published('p1', due)
    published('p2', due, { ownerId: 'u2' })
    identify.mockRejectedValueOnce(new Error('down'))
    await sweepWaitingDrafts(NOW)
    expect(identify).toHaveBeenCalledTimes(2)
    expect(reportServerError).toHaveBeenCalledTimes(1)
    expect(reportServerError).toHaveBeenCalledWith(expect.any(Error), 'cron.waiting_drafts.count', { failed: 1, owners: 2 })
  })
})
