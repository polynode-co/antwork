/**
 * The media storage limit (`src/lib/media/storage-limit.ts`): `mediaStorageGb`
 * per plan, counted per billing owner across every workspace they own, the
 * trial plan's during a trial, measured as one `sum('size')` over the library
 * docs. Deleting a library doc frees its bytes; a doc without `size` counts 0.
 */

type Doc = Record<string, unknown>

const GB = 1024 ** 3
const NOW = Date.parse('2026-10-29T12:00:00Z')

let users: Record<string, Doc | undefined>
let workspaces: Array<{ id: string; ownerId: string; isActive: boolean }>
let media: Array<{ id: string; workspaceId: string; size?: unknown }>
let aggregateQueries: string[][]

jest.mock('firebase-admin/firestore', () => ({
  AggregateField: { sum: (field: string) => ({ sum: field }) },
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/workspace-access', () => ({
  workspaceBillingOwner: jest.fn(async (workspaceId: string, actorId: string) => {
    return workspaces.find((w) => w.id === workspaceId)?.ownerId ?? actorId
  }),
}))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => {
      if (name === 'users') {
        return {
          doc: (id: string) => ({
            get: async () => ({
              data: () => users[id],
              createTime: { toMillis: () => Date.parse('2026-10-01T00:00:00Z') },
            }),
          }),
        }
      }
      if (name === 'workspaces') {
        const filters: Array<[string, unknown]> = []
        const query = {
          where: (field: string, _op: string, value: unknown) => {
            filters.push([field, value])
            return query
          },
          select: () => query,
          get: async () => ({
            docs: workspaces
              .filter((w) => filters.every(([f, v]) => (w as unknown as Doc)[f] === v))
              .map((w) => ({ id: w.id })),
          }),
        }
        return query
      }
      if (name === 'media') {
        return {
          where: (field: string, op: string, ids: string[]) => {
            if (field !== 'workspaceId' || op !== 'in') throw new Error(`unexpected media query ${field} ${op}`)
            if (ids.length > 30) throw new Error('an `in` filter takes at most 30 values')
            return {
              aggregate: (spec: { bytes: { sum: string } }) => ({
                get: async () => {
                  aggregateQueries.push(ids)
                  // Firestore's sum() skips a doc whose field is missing or not a number.
                  const bytes = media
                    .filter((m) => ids.includes(m.workspaceId))
                    .reduce((total, m) => {
                      const v = (m as unknown as Doc)[spec.bytes.sum]
                      return typeof v === 'number' ? total + v : total
                    }, 0)
                  return { data: () => ({ bytes }) }
                },
              }),
            }
          },
        }
      }
      throw new Error(`unexpected collection ${name}`)
    },
  }),
}))

import { checkMediaStorage, mediaBytesInWorkspaces, workspaceOwnerStorage } from '@/lib/media/storage-limit'
import { PLANS } from '@/lib/billing/entitlements'
import { reportServerError } from '@/lib/server-error-reporting'
import { formatStorageGb } from '@/lib/media/storage-format'
import { ApiResponseError } from '@/lib/client-failure'
import { isStorageLimitError, storageLimitHref } from '@/lib/media/storage-limit-client'

const PAID = { billingModel: 'plans', proSubscriptionId: 'sub_1', proStatus: 'active' }

beforeAll(() => jest.spyOn(Date, 'now').mockReturnValue(NOW))
afterAll(() => jest.restoreAllMocks())
beforeEach(() => {
  jest.clearAllMocks()
  users = { owner: { billingModel: 'plans', proTrialEndsAt: new Date(NOW - 86_400_000) } }
  workspaces = [
    { id: 'ws-a', ownerId: 'owner', isActive: true },
    { id: 'ws-b', ownerId: 'owner', isActive: true },
    { id: 'ws-gone', ownerId: 'owner', isActive: false },
    { id: 'ws-other', ownerId: 'someone-else', isActive: true },
  ]
  media = []
  aggregateQueries = []
})

const check = (incomingBytes: number, actorId = 'owner', workspaceId = 'ws-a') =>
  checkMediaStorage({ workspaceId, actorId, incomingBytes })

describe('the limit per plan', () => {
  it.each([
    ['Free', { billingModel: 'plans' }, PLANS.free.mediaStorageGb],
    ['Pro', { ...PAID, proPlan: 'builder' }, PLANS.builder.mediaStorageGb],
    ['Business', { ...PAID, proPlan: 'business' }, PLANS.business.mediaStorageGb],
    ['Scale', { ...PAID, proPlan: 'scale' }, PLANS.scale.mediaStorageGb],
    ['Agency', { ...PAID, proPlan: 'agency' }, PLANS.agency.mediaStorageGb],
    ['a Pro trial', { billingModel: 'plans', proTrialEndsAt: new Date(NOW + 86_400_000) }, PLANS.builder.mediaStorageGb],
    [
      'a Scale trial',
      { billingModel: 'plans', proTrialEndsAt: new Date(NOW + 86_400_000), trialPlan: 'scale' },
      PLANS.scale.mediaStorageGb,
    ],
  ])('%s gets its plan’s storage', async (_name, user, gb) => {
    users.owner = user
    const storage = await workspaceOwnerStorage('ws-a', 'owner')
    expect(storage.limitGb).toBe(gb)
    expect(storage.limitBytes).toBe(gb * GB)
  })

  it('has no limit for a comp or anyone off the plans model', async () => {
    users.owner = { billingModel: 'plans', accountAllowance: null }
    expect((await workspaceOwnerStorage('ws-a', 'owner')).limitBytes).toBeNull()
    users.owner = { billingModel: 'usage' }
    expect((await workspaceOwnerStorage('ws-a', 'owner')).limitBytes).toBeNull()
    // Nothing to check against, so the upload check does not even measure.
    media.push({ id: 'm', workspaceId: 'ws-a', size: 500 * GB })
    aggregateQueries = []
    expect(await check(10 * GB)).toEqual({ ok: true })
    expect(aggregateQueries).toEqual([])
  })
})

describe('what counts', () => {
  it('sums every active workspace the billing owner owns, whoever uploads', async () => {
    media.push(
      { id: '1', workspaceId: 'ws-a', size: 0.4 * GB },
      { id: '2', workspaceId: 'ws-b', size: 0.4 * GB },
      { id: '3', workspaceId: 'ws-gone', size: 5 * GB },
      { id: '4', workspaceId: 'ws-other', size: 5 * GB },
    )
    const storage = await workspaceOwnerStorage('ws-a', 'a-teammate')
    expect(storage.ownerId).toBe('owner')
    expect(storage.usedBytes).toBeCloseTo(0.8 * GB)
    // A teammate's upload is held to the owner's Free 1 GB.
    expect((await check(0.3 * GB, 'a-teammate')).ok).toBe(false)
    expect((await check(0.1 * GB, 'a-teammate')).ok).toBe(true)
  })

  it('counts a file recorded without a size as 0, so old media is never refused for', async () => {
    media.push({ id: 'old', workspaceId: 'ws-a' }, { id: 'odd', workspaceId: 'ws-a', size: 'big' })
    expect((await workspaceOwnerStorage('ws-a', 'owner')).usedBytes).toBe(0)
  })

  it('asks 30 workspaces per aggregation, as Firestore allows', async () => {
    const ids = Array.from({ length: 65 }, (_, i) => `w${i}`)
    ids.forEach((id) => media.push({ id, workspaceId: id, size: 1 }))
    expect(await mediaBytesInWorkspaces(ids)).toBe(65)
    expect(aggregateQueries.map((q) => q.length)).toEqual([30, 30, 5])
  })
})

describe('checkMediaStorage', () => {
  it('lets a file in that fits and refuses one that would go past the limit', async () => {
    media.push({ id: '1', workspaceId: 'ws-a', size: 0.9 * GB })
    expect(await check(0.05 * GB)).toEqual({ ok: true })
    const refused = await check(0.2 * GB)
    expect(refused.ok).toBe(false)
    if (refused.ok) return
    expect(refused.refusal).toMatchObject({
      code: 'storage_limit_reached',
      nextPlan: 'builder',
      upgradeHref: '/workspace/ws-a/settings?section=billing&plan=pro&reason=storage_limit',
      usedBytes: 0.9 * GB,
      limitBytes: 1 * GB,
      incomingBytes: 0.2 * GB,
    })
    expect(refused.refusal.userMessage).toContain('Your Free plan includes 1 GB of media storage')
    expect(refused.refusal.upgradeUrl).toContain(
      '/workspace/ws-a/settings?section=billing&plan=pro&reason=storage_limit&ref=mcp_storage',
    )
    expect(refused.refusal.message).toContain('0.9 GB used')
  })

  it('refuses an upload of unknown size only once the library is full', async () => {
    media.push({ id: '1', workspaceId: 'ws-a', size: 0.99 * GB })
    expect(await check(0)).toEqual({ ok: true })
    media.push({ id: '2', workspaceId: 'ws-b', size: 0.01 * GB })
    expect((await check(0)).ok).toBe(false)
  })

  it('frees space when a file is deleted', async () => {
    media.push({ id: 'big', workspaceId: 'ws-a', size: 0.8 * GB }, { id: 'small', workspaceId: 'ws-b', size: 0.1 * GB })
    expect((await check(0.5 * GB)).ok).toBe(false)
    media = media.filter((m) => m.id !== 'big')
    expect(await check(0.5 * GB)).toEqual({ ok: true })
  })

  it('names the next plan up from the trial plan during a trial', async () => {
    users.owner = { billingModel: 'plans', proTrialEndsAt: new Date(NOW + 86_400_000), trialPlan: 'business' }
    media.push({ id: '1', workspaceId: 'ws-a', size: 25 * GB })
    const refused = await check(1)
    expect(refused.ok).toBe(false)
    if (refused.ok) return
    expect(refused.refusal.nextPlan).toBe('scale')
    expect(refused.refusal.userMessage).toContain('Your Business plan includes 25 GB')
  })

  it('fails open, reported, when the owner cannot be read', async () => {
    users = new Proxy(
      {},
      {
        get: () => {
          throw new Error('firestore down')
        },
      },
    )
    expect(await check(10 * GB)).toEqual({ ok: true })
    expect(reportServerError).toHaveBeenCalledWith(expect.any(Error), 'media.storage_limit_check', expect.anything())
  })

  it('uses a storage read started earlier, and reports its failure the same way', async () => {
    media.push({ id: '1', workspaceId: 'ws-a', size: 0.9 * GB })
    const early = workspaceOwnerStorage('ws-a', 'owner', { measure: false })
    const refused = await checkMediaStorage({ workspaceId: 'ws-a', actorId: 'owner', incomingBytes: 0.2 * GB, storage: early })
    expect(refused.ok).toBe(false)

    const failed = Promise.reject(new Error('firestore down'))
    expect(await checkMediaStorage({ workspaceId: 'ws-a', actorId: 'owner', incomingBytes: 1, storage: failed })).toEqual({ ok: true })
    expect(reportServerError).toHaveBeenCalledWith(expect.any(Error), 'media.storage_limit_check', expect.anything())
  })
})

describe('how storage reads', () => {
  // Pure, browser-safe: `/billing`, the media page and the refusals print it.
  it.each([
    [0, '0'],
    [300 * 1024 ** 2, '0.3'],
    [1 * GB, '1'],
    [12.46 * GB, '12.5'],
    [250 * GB, '250'],
    [2 * 1024 ** 2, '0.01'],
  ])('%d bytes is %s GB', (bytes, text) => {
    expect(formatStorageGb(bytes)).toBe(text)
  })
})

describe('the browser side of a refusal', () => {
  it('is recognised by its code, and links to the plan the server named', () => {
    const refusal = new ApiResponseError('full', 402, 'full', 'storage_limit_reached', {
      upgradeHref: '/billing?plan=scale&reason=storage_limit',
    })
    expect(isStorageLimitError(refusal)).toBe(true)
    expect(storageLimitHref(refusal)).toBe('/billing?plan=scale&reason=storage_limit')
    expect(storageLimitHref(new ApiResponseError('full', 402, 'full', 'storage_limit_reached'))).toBe(
      '/billing?reason=storage_limit',
    )
    // The workspace's Plan & billing settings, as the server now names them.
    const section = '/workspace/ws1/settings?section=billing&plan=business&reason=storage_limit'
    expect(storageLimitHref(new ApiResponseError('full', 402, 'full', 'storage_limit_reached', { upgradeHref: section }))).toBe(section)
    // Anything else falls back to the generic link.
    for (const other of ['https://evil.test/billing', '/workspace/ws1/settings?section=profile', '/billingx']) {
      expect(storageLimitHref(new ApiResponseError('full', 402, 'full', 'storage_limit_reached', { upgradeHref: other }))).toBe(
        '/billing?reason=storage_limit',
      )
    }
    expect(isStorageLimitError(new ApiResponseError('nope', 403, 'nope', 'forbidden'))).toBe(false)
    expect(isStorageLimitError(new Error('storage_limit_reached'))).toBe(false)
  })
})
