/**
 * Setting up recurring posts (`src/lib/posts/recurrence/store.ts`): the one
 * door the web, MCP and the REST API share.
 */
import { Timestamp } from 'firebase-admin/firestore'
import { MemoryFirestore } from '../utils/memory-firestore'

const db = new MemoryFirestore()
let paid = true
let mayAct = true
const captureServer = jest.fn(async () => {})

jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => db }))
jest.mock('@/lib/billing/analytics-access', () => ({ ownerHasRecurring: async () => paid }))
jest.mock('@/lib/workspace-access', () => ({
  canInWorkspace: async () => mayAct,
  workspaceBillingOwner: async () => 'owner1',
}))
jest.mock('@/lib/server-analytics', () => ({ captureServer: (...a: unknown[]) => captureServer(...(a as [])) }))

import { getRecurrence, listRecurrences, setRecurrence, setRecurrenceStatus } from '@/lib/posts/recurrence/store'

const NOW = new Date('2026-11-07T12:00:00Z')

function seedPost(id: string, over: Record<string, unknown> = {}) {
  db.seed('posts', id, {
    workspaceId: 'ws1',
    accountId: 'acc1',
    platform: 'linkedin',
    status: 'scheduled',
    scheduledFor: Timestamp.fromDate(new Date('2026-11-08T09:00:00Z')),
    content: { text: 'Hello' },
    ...over,
  })
}

beforeEach(() => {
  db.data.clear()
  paid = true
  mayAct = true
  captureServer.mockClear()
})

describe('setRecurrence', () => {
  it('makes a scheduled post repeat from its own time, and records it once', async () => {
    seedPost('p1')
    const out = await setRecurrence({ postId: 'p1', actorId: 'u1', repeat: { every: 1, unit: 'week', count: 3 }, surface: 'web', now: NOW })
    expect(out).toMatchObject({ ok: true, recurrence: { kind: 'repeat', status: 'active', nextAt: '2026-11-15T09:00:00.000Z', made: 0 } })
    expect(db.read('recurrences', 'p1')).toMatchObject({ ownerId: 'owner1', createdBy: 'u1', accountId: 'acc1', platform: 'linkedin' })
    expect(captureServer).toHaveBeenCalledWith('u1', 'recurrence_created', expect.objectContaining({ kind: 'repeat' }), undefined, undefined)
    // Changing the rhythm is an update, not a second recurrence.
    await setRecurrence({ postId: 'p1', actorId: 'u1', repeat: { every: 2, unit: 'day' }, surface: 'web', now: NOW })
    expect(captureServer).toHaveBeenCalledTimes(1)
    expect((await getRecurrence('p1'))?.repeat).toMatchObject({ every: 2, unit: 'day' })
  })

  it('refuses a repeat on a draft: there is no time to repeat from', async () => {
    seedPost('p1', { status: 'draft', scheduledFor: null })
    const out = await setRecurrence({ postId: 'p1', actorId: 'u1', repeat: { every: 1, unit: 'week' }, surface: 'mcp', now: NOW })
    expect(out).toEqual({ ok: false, refusal: { kind: 'needs_scheduled_post' } })
  })

  it('refuses TikTok, a Free owner, an unbound post and a stranger', async () => {
    seedPost('tt', { platform: 'tiktok' })
    expect(await setRecurrence({ postId: 'tt', actorId: 'u1', evergreen: true, surface: 'web', now: NOW })).toEqual({
      ok: false,
      refusal: { kind: 'unsupported_platform', platform: 'tiktok' },
    })
    seedPost('free')
    paid = false
    expect(await setRecurrence({ postId: 'free', actorId: 'u1', evergreen: true, surface: 'web', now: NOW })).toEqual({
      ok: false,
      refusal: { kind: 'requires_upgrade', workspaceId: 'ws1' },
    })
    paid = true
    seedPost('loose', { accountId: null })
    expect((await setRecurrence({ postId: 'loose', actorId: 'u1', evergreen: true, surface: 'web', now: NOW })).ok).toBe(false)
    seedPost('other')
    mayAct = false
    expect(await setRecurrence({ postId: 'other', actorId: 'u2', evergreen: true, surface: 'web', now: NOW })).toEqual({
      ok: false,
      refusal: { kind: 'forbidden' },
    })
    // A scoped route (MCP, REST) on another workspace's post hears "not found".
    expect(await setRecurrence({ postId: 'other', actorId: 'u2', workspaceId: 'ws9', evergreen: true, surface: 'api', now: NOW })).toEqual({
      ok: false,
      refusal: { kind: 'post_not_found' },
    })
  })

  it('refuses a repeat and evergreen at once, and bad versions', async () => {
    seedPost('p1')
    expect(
      (await setRecurrence({ postId: 'p1', actorId: 'u1', repeat: { every: 1, unit: 'day' }, evergreen: true, surface: 'web', now: NOW })).ok,
    ).toBe(false)
    expect((await setRecurrence({ postId: 'p1', actorId: 'u1', evergreen: true, variants: 'no', surface: 'web', now: NOW })).ok).toBe(false)
  })

  it('puts a post in the evergreen queue, its own time counting as its last send, and shares the pace across the account', async () => {
    seedPost('a')
    seedPost('b', { status: 'published', scheduledFor: null, publishedAt: Timestamp.fromDate(new Date('2026-10-01T10:00:00Z')) })
    await setRecurrence({ postId: 'a', actorId: 'u1', evergreen: true, surface: 'web', now: NOW })
    const b = await setRecurrence({ postId: 'b', actorId: 'u1', evergreen: true, evergreenPerWeek: 5, surface: 'web', now: NOW })
    expect(b).toMatchObject({ ok: true, recurrence: { kind: 'evergreen', evergreenPerWeek: 5, lastScheduledFor: '2026-10-01T10:00:00.000Z' } })
    expect(db.read('recurrences', 'a')?.evergreenPerWeek).toBe(5)
  })

  it('says at setup that an account with no posting slots sends nothing, and still keeps it (#3427)', async () => {
    seedPost('p1')
    db.seed('social_accounts', 'acc1', { posting: { maxPostsPerDay: 2 } })
    const out = await setRecurrence({ postId: 'p1', actorId: 'u1', evergreen: true, surface: 'mcp', now: NOW })
    expect(out).toMatchObject({
      ok: true,
      recurrence: {
        kind: 'evergreen',
        status: 'active',
        notice: { code: 'no_posting_slots', nextStep: 'posting.slots', connectionsUrl: expect.stringMatching(/\/workspace\/ws1\/connections$/) },
      },
    })
    // Allowed as before, and the notice is an answer, not stored.
    expect(db.read('recurrences', 'p1')).toMatchObject({ kind: 'evergreen', status: 'active' })
    expect(db.read('recurrences', 'p1')?.notice).toBeUndefined()
    // The panel's read says it too, until the slots are set.
    expect((await getRecurrence('p1'))?.notice?.code).toBe('no_posting_slots')
    db.seed('social_accounts', 'acc1', { posting: { slots: [{ day: 1, time: '09:00' }] } })
    expect((await getRecurrence('p1'))?.notice).toBeUndefined()
  })

  it('has no notice when the account has posting slots, or on a repeat', async () => {
    seedPost('p1')
    seedPost('p2')
    db.seed('social_accounts', 'acc1', { posting: { slots: [{ day: 3, time: '10:30' }] } })
    const evergreen = await setRecurrence({ postId: 'p1', actorId: 'u1', evergreen: true, surface: 'web', now: NOW })
    expect(evergreen.ok && evergreen.recurrence?.notice).toBeFalsy()
    db.data.delete('social_accounts')
    const repeat = await setRecurrence({ postId: 'p2', actorId: 'u1', repeat: { every: 1, unit: 'week' }, surface: 'api', now: NOW })
    expect(repeat.ok && repeat.recurrence?.notice).toBeFalsy()
  })

  it('stops with repeat null or evergreen false', async () => {
    seedPost('p1')
    await setRecurrence({ postId: 'p1', actorId: 'u1', repeat: { every: 1, unit: 'day' }, surface: 'web', now: NOW })
    expect(await setRecurrence({ postId: 'p1', actorId: 'u1', repeat: null, surface: 'web', now: NOW })).toEqual({ ok: true, recurrence: null })
    expect(db.read('recurrences', 'p1')).toBeUndefined()
  })
})

describe('pause and resume', () => {
  it('resuming a repeat whose time passed picks the next step from now', async () => {
    seedPost('p1')
    await setRecurrence({ postId: 'p1', actorId: 'u1', repeat: { every: 1, unit: 'day' }, surface: 'web', now: NOW })
    await setRecurrenceStatus({ id: 'p1', actorId: 'u1', status: 'paused', now: NOW })
    const later = new Date('2026-11-20T12:00:00Z')
    const out = await setRecurrenceStatus({ id: 'p1', actorId: 'u1', status: 'active', now: later })
    expect(out).toMatchObject({ ok: true, recurrence: { status: 'active', nextAt: '2026-11-21T09:00:00.000Z' } })
  })

  it('a Free owner cannot resume one', async () => {
    seedPost('p1')
    await setRecurrence({ postId: 'p1', actorId: 'u1', evergreen: true, surface: 'web', now: NOW })
    await setRecurrenceStatus({ id: 'p1', actorId: 'u1', status: 'paused', now: NOW })
    paid = false
    expect(await setRecurrenceStatus({ id: 'p1', actorId: 'u1', status: 'active', now: NOW })).toEqual({
      ok: false,
      refusal: { kind: 'requires_upgrade', workspaceId: 'ws1' },
    })
  })

  it('lists active before paused', async () => {
    seedPost('p1')
    seedPost('p2')
    await setRecurrence({ postId: 'p1', actorId: 'u1', evergreen: true, surface: 'web', now: NOW })
    await setRecurrence({ postId: 'p2', actorId: 'u1', repeat: { every: 1, unit: 'week' }, surface: 'web', now: NOW })
    await setRecurrenceStatus({ id: 'p2', actorId: 'u1', status: 'paused', now: NOW })
    expect((await listRecurrences('ws1')).map((r) => [r.id, r.status])).toEqual([
      ['p1', 'active'],
      ['p2', 'paused'],
    ])
  })
})
