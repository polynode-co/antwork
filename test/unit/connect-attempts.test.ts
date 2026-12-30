/**
 * Server-side connect attempts, and the sweep that turns the ones nobody
 * finished into `social_connect_abandoned`.
 *
 * Abandonment used to be seen only by the browser tab that started the
 * connect. These pin the three things that make the server record trustworthy:
 * every write is fail-soft (a connect never fails on bookkeeping), the
 * closers catch both live statuses, and the sweep says which stage the user
 * walked away from.
 */

const captured: { distinctId: string; event: string; properties: Record<string, unknown> }[] = []

jest.mock('@/lib/server-analytics', () => ({
  captureServer: jest.fn(async (distinctId: string, event: string, properties: Record<string, unknown>) => {
    captured.push({ distinctId, event, properties })
  }),
}))

jest.mock('firebase-admin/firestore', () => ({
  Timestamp: {
    now: () => ({ toMillis: () => 1_000_000_000_000 }),
    fromMillis: (ms: number) => ({ toMillis: () => ms }),
  },
}))

type Where = [string, string, unknown]
type FakeDoc = { data: () => Record<string, unknown>; ref: { update: jest.Mock } }

const state: {
  added: Record<string, unknown>[]
  wheres: Where[]
  orderBy: string[]
  limit: number | null
  docs: FakeDoc[]
  /** What a `social_accounts` query returns. */
  accounts: { data: () => Record<string, unknown> }[]
  batchUpdates: Record<string, unknown>[]
  committed: number
  failAdd: boolean
  failGet: boolean
} = {
  added: [],
  wheres: [],
  orderBy: [],
  limit: null,
  docs: [],
  accounts: [],
  batchUpdates: [],
  committed: 0,
  failAdd: false,
  failGet: false,
}

function makeQuery(name: string) {
  const q = {
    where: (field: string, op: string, value: unknown) => {
      state.wheres.push([field, op, value])
      return q
    },
    orderBy: (field: string) => {
      state.orderBy.push(field)
      return q
    },
    limit: (n: number) => {
      state.limit = n
      return q
    },
    get: async () => {
      if (state.failGet) throw new Error('firestore down')
      const docs = name === 'social_accounts' ? state.accounts : state.docs
      return { empty: docs.length === 0, size: docs.length, docs }
    },
    add: async (data: Record<string, unknown>) => {
      if (state.failAdd) throw new Error('firestore down')
      state.added.push(data)
    },
  }
  return q
}

const collectionNames: string[] = []
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => {
      collectionNames.push(name)
      return makeQuery(name)
    },
    batch: () => ({
      update: (_ref: unknown, data: Record<string, unknown>) => state.batchUpdates.push(data),
      commit: async () => {
        state.committed++
      },
    }),
  }),
}))

import {
  ABANDON_AFTER_MS,
  CONNECT_ATTEMPTS_COLLECTION,
  SWEEP_BATCH_SIZE,
  closeConnectAttempts,
  markConnectAttemptsAtPicker,
  recentConnectAttempts,
  recordConnectAttempt,
  sweepAbandonedConnectAttempts,
} from '@/lib/socials/connect-attempts'
import { EVENTS } from '@/lib/events'

function doc(data: Record<string, unknown>): FakeDoc {
  return { data: () => data, ref: { update: jest.fn(async () => {}) } }
}

describe('connect attempts', () => {
  let errorSpy: jest.SpyInstance

  beforeEach(() => {
    captured.length = 0
    collectionNames.length = 0
    Object.assign(state, {
      added: [],
      wheres: [],
      orderBy: [],
      limit: null,
      docs: [],
      accounts: [],
      batchUpdates: [],
      committed: 0,
      failAdd: false,
      failGet: false,
    })
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => errorSpy.mockRestore())

  it('records an open attempt that expires a week later', async () => {
    await recordConnectAttempt({
      userId: 'u1',
      workspaceId: 'w1',
      platform: 'instagram',
      isReconnect: false,
      surface: 'mcp',
    })
    expect(new Set(collectionNames)).toEqual(new Set([CONNECT_ATTEMPTS_COLLECTION]))
    type Stamp = { toMillis: () => number }
    const [row] = state.added as Array<Record<string, unknown> & { startedAt: Stamp; expireAt: Stamp }>
    expect(row).toMatchObject({
      userId: 'u1',
      workspaceId: 'w1',
      platform: 'instagram',
      isReconnect: false,
      surface: 'mcp',
      status: 'open',
    })
    expect(row.expireAt.toMillis() - row.startedAt.toMillis()).toBe(7 * 24 * 60 * 60 * 1000)
  })

  it("replaces the user's earlier open attempt on the platform, so a burst of clicks is one abandon at most", async () => {
    state.docs = [doc({ status: 'open' }), doc({ status: 'open' })]
    await recordConnectAttempt({ userId: 'u1', workspaceId: 'w1', platform: 'instagram', isReconnect: false, surface: 'web' })
    expect(state.wheres).toEqual([
      ['userId', '==', 'u1'],
      ['platform', '==', 'instagram'],
      // Only `open`: an attempt already at the picker came back from the
      // provider, and walking away from it is still worth counting.
      ['status', 'in', ['open']],
    ])
    expect(state.batchUpdates).toEqual([
      expect.objectContaining({ status: 'superseded' }),
      expect.objectContaining({ status: 'superseded' }),
    ])
    expect(state.added).toHaveLength(1)
  })

  it('never throws when the record cannot be written', async () => {
    state.failAdd = true
    await expect(
      recordConnectAttempt({ userId: 'u1', workspaceId: 'w1', platform: 'x', isReconnect: false, surface: 'web' })
    ).resolves.toBeNull()
    expect(errorSpy).toHaveBeenCalled()
  })

  it('closes both live statuses for the user and platform', async () => {
    state.docs = [doc({ status: 'open' }), doc({ status: 'picker' })]
    await closeConnectAttempts({ userId: 'u1', platform: 'linkedin', status: 'connected' })
    expect(state.wheres).toEqual([
      ['userId', '==', 'u1'],
      ['platform', '==', 'linkedin'],
      ['status', 'in', ['open', 'picker']],
    ])
    expect(state.batchUpdates).toHaveLength(2)
    for (const update of state.batchUpdates) {
      expect(update.status).toBe('connected')
      expect(update.resolvedAt).toBeDefined()
    }
    expect(state.committed).toBe(1)
  })

  it("keeps a failure's reason on the attempt, and only a failure's", async () => {
    state.docs = [doc({ status: 'open' })]
    await closeConnectAttempts({ userId: 'u1', platform: 'facebook', status: 'failed', reason: 'no_facebook_pages' })
    expect(state.batchUpdates[0]).toMatchObject({ status: 'failed', failureReason: 'no_facebook_pages' })
    state.batchUpdates.length = 0
    await closeConnectAttempts({ userId: 'u1', platform: 'facebook', status: 'connected', reason: 'ignored' })
    expect(state.batchUpdates[0].failureReason).toBeUndefined()
  })

  it("keeps a connect's same-channel note on a connected attempt, and only there", async () => {
    state.docs = [doc({ status: 'picker' })]
    await closeConnectAttempts({ userId: 'u1', platform: 'youtube', status: 'connected', connectedNote: 'same_channel_again' })
    expect(state.batchUpdates[0]).toMatchObject({ status: 'connected', connectedNote: 'same_channel_again' })
    state.batchUpdates.length = 0
    await closeConnectAttempts({ userId: 'u1', platform: 'youtube', status: 'failed', connectedNote: 'same_channel_again' })
    expect(state.batchUpdates[0].connectedNote).toBeUndefined()
  })

  it('closes every live duplicate, past one page', async () => {
    // The fake returns the same page each time, so a full page drains to the cap.
    state.docs = Array.from({ length: 20 }, () => doc({ status: 'open' }))
    await closeConnectAttempts({ userId: 'u1', platform: 'x', status: 'connected' })
    expect(state.committed).toBe(5)
    expect(state.batchUpdates).toHaveLength(100)
  })

  it('writes nothing when there is nothing to close', async () => {
    await closeConnectAttempts({ userId: 'u1', platform: 'x', status: 'failed' })
    expect(state.committed).toBe(0)
  })

  it('never throws when closing fails', async () => {
    state.failGet = true
    await expect(closeConnectAttempts({ userId: 'u1', platform: 'x', status: 'failed' })).resolves.toBeNull()
    await expect(markConnectAttemptsAtPicker({ userId: 'u1', platform: 'youtube' })).resolves.toBeUndefined()
  })

  describe('device', () => {
    const IPHONE_SAFARI = { os: 'ios', deviceType: 'mobile', inAppBrowser: 'none', client: null } as const
    const ANDROID_IG = { os: 'android', deviceType: 'mobile', inAppBrowser: 'instagram', client: 'Claude' } as const

    it('keeps the device on the attempt, and nothing when there is none', async () => {
      const returned = await recordConnectAttempt({
        userId: 'u1',
        workspaceId: 'w1',
        platform: 'instagram',
        isReconnect: false,
        surface: 'mcp',
        device: ANDROID_IG,
      })
      expect(state.added[0]).toMatchObject({ device: ANDROID_IG })
      expect(returned).toEqual(ANDROID_IG)
      await recordConnectAttempt({ userId: 'u1', workspaceId: 'w1', platform: 'x', isReconnect: false, surface: 'web' })
      expect(state.added[1]).not.toHaveProperty('device')
    })

    it("takes the superseded attempt's client on a continuing leg, and only there", async () => {
      state.docs = [
        doc({ status: 'open', device: { ...ANDROID_IG, client: 'ChatGPT' }, startedAt: { toMillis: () => 1 } }),
        doc({ status: 'open', device: ANDROID_IG, startedAt: { toMillis: () => 2 } }),
      ]
      const base = { userId: 'u1', workspaceId: 'w1', platform: 'facebook', isReconnect: false, surface: 'web' } as const
      const continued = await recordConnectAttempt({ ...base, device: IPHONE_SAFARI, continuesAttempt: true })
      // The latest superseded attempt's client; the rest is this request's.
      expect(continued).toEqual({ ...IPHONE_SAFARI, client: 'Claude' })
      expect(state.added[0]).toMatchObject({ device: { ...IPHONE_SAFARI, client: 'Claude' } })
      const fresh = await recordConnectAttempt({ ...base, device: IPHONE_SAFARI })
      expect(fresh).toEqual(IPHONE_SAFARI)
    })

    it('answers the device of the latest attempt it closes, or null without one', async () => {
      state.docs = [
        doc({ status: 'open', device: IPHONE_SAFARI, startedAt: { toMillis: () => 5 } }),
        doc({ status: 'open', device: ANDROID_IG, startedAt: { toMillis: () => 9 } }),
        doc({ status: 'open', device: { os: 'bogus' }, startedAt: { toMillis: () => 20 } }),
      ]
      await expect(closeConnectAttempts({ userId: 'u1', platform: 'instagram', status: 'failed', reason: 'user_denied' })).resolves.toEqual(
        ANDROID_IG
      )
      state.docs = [doc({ status: 'open' })]
      await expect(closeConnectAttempts({ userId: 'u1', platform: 'instagram', status: 'failed' })).resolves.toBeNull()
    })

    it("carries an Instagram or Facebook attempt's device into the sweep's abandon, and no one else's", async () => {
      const NOW = 2_000_000_000_000
      const startedAt = { toMillis: () => NOW - 40 * 60 * 1000 }
      state.docs = [
        doc({ userId: 'u1', platform: 'instagram', status: 'open', device: ANDROID_IG, startedAt }),
        doc({ userId: 'u2', platform: 'facebook', status: 'picker', device: IPHONE_SAFARI, startedAt }),
        doc({ userId: 'u3', platform: 'linkedin', status: 'open', device: IPHONE_SAFARI, startedAt }),
        doc({ userId: 'u4', platform: 'instagram', status: 'open', startedAt }),
      ]
      await sweepAbandonedConnectAttempts(NOW)
      expect(captured[0].properties).toMatchObject({
        os: 'android',
        device_type: 'mobile',
        in_app_browser: 'instagram',
        client: 'Claude',
      })
      expect(captured[1].properties).toMatchObject({ os: 'ios', device_type: 'mobile', in_app_browser: 'none', client: null })
      for (const c of captured.slice(2)) {
        for (const key of ['os', 'device_type', 'in_app_browser', 'client']) expect(c.properties).not.toHaveProperty(key)
      }
    })
  })

  it('moves only open attempts to the picker stage', async () => {
    state.docs = [doc({ status: 'open' })]
    await markConnectAttemptsAtPicker({ userId: 'u1', platform: 'youtube' })
    expect(state.wheres).toContainEqual(['status', 'in', ['open']])
    expect(state.batchUpdates[0].status).toBe('picker')
  })

  describe('sweep', () => {
    const NOW = 2_000_000_000_000

    it('selects live attempts older than the cutoff, bounded', async () => {
      await sweepAbandonedConnectAttempts(NOW)
      expect(state.wheres[0]).toEqual(['status', 'in', ['open', 'picker']])
      const [field, op, cutoff] = state.wheres[1] as [string, string, { toMillis: () => number }]
      expect([field, op]).toEqual(['startedAt', '<'])
      expect(cutoff.toMillis()).toBe(NOW - ABANDON_AFTER_MS)
      expect(state.orderBy).toEqual(['startedAt'])
      expect(state.limit).toBe(SWEEP_BATCH_SIZE)
    })

    it('emits one abandon per attempt, at the right stage, then closes it', async () => {
      const provider = doc({
        userId: 'u1',
        workspaceId: 'w1',
        platform: 'instagram',
        surface: 'mcp',
        isReconnect: false,
        status: 'open',
        startedAt: { toMillis: () => NOW - 45 * 60 * 1000 },
      })
      const picker = doc({
        userId: 'u2',
        workspaceId: 'w2',
        platform: 'linkedin',
        surface: 'web',
        isReconnect: true,
        status: 'picker',
        startedAt: { toMillis: () => NOW - 31 * 60 * 1000 },
      })
      state.docs = [provider, picker]

      const result = await sweepAbandonedConnectAttempts(NOW)

      expect(result).toEqual({ attemptsSwept: 2, batchFull: false })
      expect(captured).toEqual([
        {
          distinctId: 'u1',
          event: EVENTS.SOCIAL_CONNECT_ABANDONED,
          properties: {
            platform: 'instagram',
            workspace_id: 'w1',
            connect_surface: 'mcp',
            is_reconnect: false,
            stage: 'provider',
            // No callback ever closed it: the user stopped on the provider's page (#3547).
            reason: 'provider_never_returned',
            detected_by: 'server_sweep',
            minutes_open: 45,
          },
        },
        {
          distinctId: 'u2',
          event: EVENTS.SOCIAL_CONNECT_ABANDONED,
          properties: {
            platform: 'linkedin',
            workspace_id: 'w2',
            connect_surface: 'web',
            is_reconnect: true,
            stage: 'picker',
            reason: 'picker_not_finished',
            detected_by: 'server_sweep',
            minutes_open: 31,
          },
        },
      ])
      for (const d of [provider, picker]) {
        expect(d.ref.update).toHaveBeenCalledWith(expect.objectContaining({ status: 'abandoned' }))
      }
    })

    it("carries an Instagram attempt's login_type into its abandon, and nothing else's", async () => {
      await recordConnectAttempt({
        userId: 'u1',
        workspaceId: 'w1',
        platform: 'instagram',
        isReconnect: false,
        surface: 'web',
        loginType: 'unified',
      })
      expect(state.added[0]).toMatchObject({ loginType: 'unified' })
      const startedAt = { toMillis: () => NOW - 40 * 60 * 1000 }
      state.docs = [
        doc({ userId: 'u1', platform: 'instagram', status: 'open', loginType: 'unified', startedAt }),
        doc({ userId: 'u2', platform: 'linkedin', status: 'open', loginType: 'unified', startedAt }),
        doc({ userId: 'u3', platform: 'instagram', status: 'open', loginType: 'bogus', startedAt }),
      ]
      captured.length = 0
      await sweepAbandonedConnectAttempts(NOW)
      expect(captured[0].properties.login_type).toBe('unified')
      expect(captured[1].properties).not.toHaveProperty('login_type')
      expect(captured[2].properties).not.toHaveProperty('login_type')
    })

    it('closes as connected, with no abandon, an attempt whose platform was connected after it started', async () => {
      const startedAt = { toMillis: () => NOW - 45 * 60 * 1000 }
      const attempt = doc({ userId: 'u1', workspaceId: 'w1', platform: 'linkedin', status: 'open', startedAt })
      state.docs = [attempt]
      state.accounts = [{ data: () => ({ connectedAt: { toMillis: () => NOW - 40 * 60 * 1000 } }) }]
      await sweepAbandonedConnectAttempts(NOW)
      expect(state.wheres).toEqual(
        expect.arrayContaining([
          ['workspaceId', '==', 'w1'],
          ['platform', '==', 'linkedin'],
        ])
      )
      expect(captured).toEqual([])
      expect(attempt.ref.update).toHaveBeenCalledWith(expect.objectContaining({ status: 'connected', closedBy: 'server_sweep' }))
    })

    it('still abandons when the only account on the platform was connected before the attempt', async () => {
      const startedAt = { toMillis: () => NOW - 45 * 60 * 1000 }
      const attempt = doc({ userId: 'u1', workspaceId: 'w1', platform: 'linkedin', status: 'open', startedAt })
      state.docs = [attempt]
      state.accounts = [{ data: () => ({ connectedAt: { toMillis: () => NOW - 50 * 60 * 1000 } }) }]
      await sweepAbandonedConnectAttempts(NOW)
      expect(captured).toHaveLength(1)
      expect(attempt.ref.update).toHaveBeenCalledWith(expect.objectContaining({ status: 'abandoned' }))
    })

    it('throws on a Firestore failure so the route can report it', async () => {
      state.failGet = true
      await expect(sweepAbandonedConnectAttempts(NOW)).rejects.toThrow('firestore down')
    })
  })

  describe('recentConnectAttempts', () => {
    const NOW = 2_000_000_000_000
    const ts = (ms: number) => ({ toMillis: () => ms })

    it('reads one bounded window of this workspace, newest first', async () => {
      await recentConnectAttempts('w1', NOW)
      expect(collectionNames).toEqual([CONNECT_ATTEMPTS_COLLECTION])
      expect(state.wheres[0]).toEqual(['workspaceId', '==', 'w1'])
      expect(state.wheres[1][0]).toBe('startedAt')
      expect(state.wheres[1][1]).toBe('>=')
      expect((state.wheres[1][2] as { toMillis: () => number }).toMillis()).toBe(NOW - 24 * 60 * 60 * 1000)
      expect(state.orderBy).toEqual(['startedAt'])
      expect(state.limit).toBe(30)
    })

    it('answers the latest attempt per platform with what fixes it', async () => {
      state.docs = [
        doc({ platform: 'facebook', status: 'failed', failureReason: 'no_facebook_pages_retry_business', startedAt: ts(NOW - 60_000), resolvedAt: ts(NOW - 30_000) }),
        doc({ platform: 'facebook', status: 'connected', startedAt: ts(NOW - 600_000), resolvedAt: ts(NOW - 500_000) }),
        doc({ platform: 'youtube', status: 'superseded', startedAt: ts(NOW - 70_000) }),
        doc({ platform: 'youtube', status: 'failed', failureReason: 'no_channel_found', startedAt: ts(NOW - 80_000), resolvedAt: ts(NOW - 75_000) }),
        doc({ platform: 'x', status: 'failed', failureReason: 'user_denied', startedAt: ts(NOW - 90_000), resolvedAt: ts(NOW - 85_000) }),
        doc({ platform: 'linkedin', status: 'failed', failureReason: 'state_expired', startedAt: ts(NOW - 95_000), resolvedAt: ts(NOW - 92_000) }),
        doc({ platform: 'instagram', status: 'abandoned', startedAt: ts(NOW - 99_000), resolvedAt: ts(NOW - 98_000) }),
        doc({ platform: 'threads', status: 'picker', startedAt: ts(NOW - 100_000) }),
        doc({ platform: 'tiktok', status: 'connected', startedAt: ts(NOW - 110_000), resolvedAt: ts(NOW - 105_000) }),
        doc({ platform: 'pinterest', status: 'failed', startedAt: ts(NOW - 120_000), resolvedAt: ts(NOW - 115_000) }),
      ]
      const out = await recentConnectAttempts('w1', NOW)
      const by = Object.fromEntries(out.map((a) => [a.platform, a]))
      expect(out.map((a) => a.platform)).toEqual(['facebook', 'youtube', 'x', 'linkedin', 'instagram', 'threads', 'tiktok', 'pinterest'])
      expect(by.facebook).toMatchObject({ outcome: 'failed', reason: 'no_facebook_pages_retry_business', at: new Date(NOW - 30_000).toISOString() })
      expect(by.facebook.nextStep).toContain('Business portfolio')
      expect(by.youtube).toMatchObject({ outcome: 'failed', reason: 'no_channel_found' })
      expect(by.youtube.nextStep).toContain('brand account')
      expect(by.x.nextStep).toContain('every permission')
      expect(by.linkedin.nextStep).toMatch(/15 minutes.*30/)
      expect(by.instagram).toMatchObject({ outcome: 'abandoned' })
      expect(by.threads).toMatchObject({ outcome: 'started', at: new Date(NOW - 100_000).toISOString() })
      expect(by.tiktok).toEqual({ platform: 'tiktok', outcome: 'connected', at: new Date(NOW - 105_000).toISOString() })
      expect(by.pinterest.reason).toBeUndefined()
      expect(by.pinterest.nextStep).toContain('requirements')
    })

    it('says what to pick in Meta\'s dialog after a Facebook decline (#3055)', async () => {
      state.docs = [
        doc({ platform: 'facebook', status: 'failed', failureReason: 'user_denied', startedAt: ts(NOW - 60_000), resolvedAt: ts(NOW - 30_000) }),
      ]
      const [fb] = await recentConnectAttempts('w1', NOW)
      expect(fb).toMatchObject({ platform: 'facebook', outcome: 'failed', reason: 'user_denied' })
      expect(fb.nextStep).toContain('Business portfolio')
      expect(fb.nextStep).toContain('every permission')
      expect(fb.nextStep).toContain('facebook.com/pages/create')
    })

    it('offers Instagram\'s own login after an Instagram decline (#3067)', async () => {
      state.docs = [
        doc({ platform: 'instagram', status: 'failed', failureReason: 'user_denied', startedAt: ts(NOW - 60_000), resolvedAt: ts(NOW - 30_000) }),
      ]
      const [ig] = await recentConnectAttempts('w1', NOW)
      expect(ig).toMatchObject({ platform: 'instagram', outcome: 'failed', reason: 'user_denied' })
      expect(ig.nextStep).toContain("Connect with Instagram's own login")
      expect(ig.nextStep).toContain('every permission')
    })

    it('points a declined creator-reads reconnect at that reconnect, not Instagram\'s own login (#496)', async () => {
      await recordConnectAttempt({ userId: 'u1', workspaceId: 'w1', platform: 'instagram', isReconnect: true, surface: 'mcp', creatorReads: true })
      expect(state.added[0]).toMatchObject({ creatorReads: true })
      state.docs = [
        doc({ platform: 'instagram', status: 'failed', failureReason: 'user_denied', creatorReads: true, startedAt: ts(NOW - 60_000), resolvedAt: ts(NOW - 30_000) }),
      ]
      const [ig] = await recentConnectAttempts('w1', NOW)
      expect(ig.nextStep).toContain('Reconnect with Facebook login')
      expect(ig.nextStep).toContain('Business portfolio that owns their Instagram account')
      expect(ig.nextStep).not.toContain("Connect with Instagram's own login")
    })

    it('says a YouTube connect that granted the channel already here, and how to pick the other one', async () => {
      state.docs = [
        doc({ platform: 'youtube', status: 'connected', connectedNote: 'same_channel_again', startedAt: ts(NOW - 60_000), resolvedAt: ts(NOW - 30_000) }),
      ]
      const [yt] = await recentConnectAttempts('w1', NOW)
      expect(yt).toMatchObject({ platform: 'youtube', outcome: 'connected', reason: 'same_channel_again' })
      expect(yt.nextStep).toContain('Brand Account')
    })

    it('says a TikTok connect that came back as an account already here, and how to add the other one', async () => {
      state.docs = [
        doc({ platform: 'tiktok', status: 'connected', connectedNote: 'same_account_again', startedAt: ts(NOW - 60_000), resolvedAt: ts(NOW - 30_000) }),
      ]
      const [tt] = await recentConnectAttempts('w1', NOW)
      expect(tt).toMatchObject({ platform: 'tiktok', outcome: 'connected', reason: 'same_account_again' })
      expect(tt.nextStep).toContain('tiktok.com')
      expect(tt.nextStep).toContain('get_connection_urls')
    })

    it('says a Facebook connect that added no new Page, with both causes', async () => {
      state.docs = [
        doc({ platform: 'facebook', status: 'connected', connectedNote: 'facebook_no_new_page', startedAt: ts(NOW - 60_000), resolvedAt: ts(NOW - 30_000) }),
      ]
      const [fb] = await recentConnectAttempts('w1', NOW)
      expect(fb).toMatchObject({ platform: 'facebook', outcome: 'connected', reason: 'facebook_no_new_page' })
      expect(fb.nextStep).toContain('not ticked')
      expect(fb.nextStep).toContain('full control')
      expect(fb.nextStep).toContain('get_connection_urls')
    })

    it('reads an unknown connected note as a plain connect', async () => {
      state.docs = [
        doc({ platform: 'facebook', status: 'connected', connectedNote: 'toString', startedAt: ts(NOW - 60_000), resolvedAt: ts(NOW - 30_000) }),
      ]
      const [fb] = await recentConnectAttempts('w1', NOW)
      expect(fb).toEqual({ platform: 'facebook', outcome: 'connected', at: expect.anything() })
    })

    it('says a Pinterest connect that Pinterest refuses app access to, without asking for a reconnect (#3434)', async () => {
      state.docs = [
        doc({ platform: 'pinterest', status: 'connected', connectedNote: 'pinterest_app_access', startedAt: ts(NOW - 60_000), resolvedAt: ts(NOW - 30_000) }),
      ]
      const [pin] = await recentConnectAttempts('w1', NOW)
      expect(pin).toMatchObject({ platform: 'pinterest', outcome: 'connected', reason: 'pinterest_app_access' })
      expect(pin.nextStep).toContain('reconnecting will not help')
      expect(pin.nextStep).toContain('directly on Pinterest')
    })

    it("says a TikTok abandon stopped on TikTok's own log-in, and how past it (#3547)", async () => {
      state.docs = [
        doc({ platform: 'tiktok', status: 'abandoned', startedAt: ts(NOW - 60_000), resolvedAt: ts(NOW - 30_000) }),
        doc({ platform: 'x', status: 'abandoned', startedAt: ts(NOW - 70_000), resolvedAt: ts(NOW - 65_000) }),
      ]
      const out = await recentConnectAttempts('w1', NOW)
      const by = Object.fromEntries(out.map((a) => [a.platform, a]))
      expect(by.tiktok).toMatchObject({ outcome: 'abandoned' })
      expect(by.tiktok.nextStep).toContain('never sent the user back')
      expect(by.tiktok.nextStep).toContain('tiktok.com')
      expect(by.tiktok.nextStep).toContain('get_connection_urls')
      expect(by.x.nextStep).not.toContain('tiktok.com')
      expect(by.x.nextStep).toContain('left the platform')
    })

    it('answers nothing, never throws, when the read fails', async () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
      state.failGet = true
      await expect(recentConnectAttempts('w1', NOW)).resolves.toEqual([])
      warn.mockRestore()
    })
  })
})
