import { buildMetricCells } from '@/lib/metrics/build-cells'
import { expandPostPlatforms, resolvePostPlatform, UNATTRIBUTED } from '@/lib/metrics/resolve-platform'
import type { PlatformMetrics, ScheduledPost, SocialAccount } from '@/types/database'

const accounts = [
  { id: 'acc_li', platform: 'linkedin' },
  { id: 'acc_x', platform: 'x' },
] as Pick<SocialAccount, 'id' | 'platform'>[]

type PostLike = Pick<ScheduledPost, 'platform' | 'accountId' | 'platformMetrics' | 'platformStatus'>

/**
 * Some production posts carry no `platform` field — legacy docs
 * from before the single-account migration. They are recoverable, because
 * `platformStatus` and `platformMetrics` are both keyed BY platform and
 * `accountId` resolves to an account that has one.
 *
 * The ladder resolves what it can and refuses the rest. Guessing an attribution
 * would undermine the entire premise of the rebuild.
 */
describe('resolvePostPlatform', () => {
  it('prefers the explicit field', () => {
    expect(resolvePostPlatform({ platform: 'linkedin', accountId: 'acc_x' } as PostLike, accounts))
      .toBe('linkedin')
  })

  it('falls back to the bound account', () => {
    expect(resolvePostPlatform({ accountId: 'acc_li' } as PostLike, accounts)).toBe('linkedin')
  })

  it('falls back to a single metrics key', () => {
    expect(
      resolvePostPlatform({ platformMetrics: { tiktok: {} } } as unknown as PostLike, accounts),
    ).toBe('tiktok')
  })

  it('falls back to a single successful publish', () => {
    expect(
      resolvePostPlatform({ platformStatus: { threads: 'success' } } as PostLike, accounts),
    ).toBe('threads')
  })

  it('refuses to guess when several platforms have metrics', () => {
    expect(
      resolvePostPlatform(
        { platformMetrics: { linkedin: {}, x: {} } } as unknown as PostLike,
        accounts,
      ),
    ).toBe(UNATTRIBUTED)
  })

  it('refuses to guess when nothing on the document says', () => {
    expect(resolvePostPlatform({} as PostLike, accounts)).toBe(UNATTRIBUTED)
  })

  it('ignores a failed publish when resolving', () => {
    expect(
      resolvePostPlatform(
        { platformStatus: { x: { status: 'failed', errorMessage: 'x', actionableAdvice: 'y' } } } as PostLike,
        accounts,
      ),
    ).toBe(UNATTRIBUTED)
  })
})

describe('expandPostPlatforms', () => {
  it('gives a legacy multi-platform post one row per platform', () => {
    // The current top-posts table SUMS across these keys, adding LinkedIn
    // impressions to TikTok views.
    expect(
      expandPostPlatforms(
        { platformMetrics: { linkedin: {}, tiktok: {} } } as unknown as PostLike,
        accounts,
      ),
    ).toEqual(['linkedin', 'tiktok'])
  })

  it('gives a normal post exactly one row', () => {
    expect(expandPostPlatforms({ platform: 'linkedin' } as PostLike, accounts)).toEqual(['linkedin'])
  })
})

/**
 * The stored value is exactly what cannot be trusted — years of hardcoded
 * zeros are sitting in Firestore. The capability table is consulted first.
 */
describe('buildMetricCells', () => {
  const stored = (metrics: Record<string, number>, extra: Partial<PlatformMetrics> = {}) =>
    ({ metrics, fetchedAt: new Date('2026-08-25T00:00:00Z'), platformPostId: 'p', ...extra }) as PlatformMetrics

  it('reports an unsupported field as a dash even when a zero is stored', () => {
    const cells = buildMetricCells('pinterest', stored({ likes: 0, comments: 0, shares: 0, impressions: 1200 }))

    expect(cells.likes.state).toBe('unsupported')
    expect(cells.likes.value).toBeNull()
    expect(cells.likes.reason).toBe('not_exposed_by_api')
    // The one thing Pinterest does report still comes through.
    expect(cells.impressions.value).toBe(1200)
  })

  it('labels Pinterest reach as the 30-day window it is', () => {
    const cells = buildMetricCells('pinterest', stored({ likes: 0, comments: 0, shares: 0, impressions: 900 }))
    expect(cells.impressions.basis).toBe('reach_30d')
  })

  it('marks a carried-forward counter unreadable, with its age', () => {
    const cells = buildMetricCells(
      'linkedin',
      stored({ likes: 3, comments: 0, shares: 0, impressions: 2716 }, { degradedFields: ['impressions'] }),
    )

    expect(cells.impressions.state).toBe('unreadable')
    // Still shown — a stale number beats a blank when the staleness is visible.
    expect(cells.impressions.value).toBe(2716)
    expect(cells.impressions.asOf).toBe('2026-08-25T00:00:00.000Z')
    expect(cells.likes.state).toBe('measured')
  })

  it('reports never_fetched when there is no stored row at all', () => {
    const cells = buildMetricCells('linkedin', undefined)
    expect(cells.impressions.state).toBe('never_fetched')
    expect(cells.impressions.value).toBeNull()
  })

  it("lets a row's own basis override the static table", () => {
    // X reports true impressions with elevated scope and nothing without, so
    // the row is the authority rather than the platform.
    const cells = buildMetricCells(
      'x',
      stored({ likes: 1, comments: 0, shares: 0, impressions: 583 }, { basis: { impressions: 'impressions' } }),
      'x:elevated',
    )
    expect(cells.impressions.basis).toBe('impressions')
    expect(cells.impressions.value).toBe(583)
  })

  it('reports X impressions as scope-gated, not zero, on a basic token', () => {
    const cells = buildMetricCells('x', stored({ likes: 8, comments: 2, shares: 1, impressions: 0 }), 'x:basic')
    expect(cells.impressions.state).toBe('unsupported')
    expect(cells.impressions.reason).toBe('requires_elevated_scope')
    expect(cells.likes.value).toBe(8)
  })

  it('does not report Facebook page reach twice', () => {
    // post_impressions_unique is reach; it was written into both fields.
    const cells = buildMetricCells(
      'facebook',
      stored({ likes: 4, comments: 0, shares: 0, impressions: 0, reach: 310 }),
      'facebook:page_post',
    )
    expect(cells.impressions.state).toBe('unsupported')
    expect(cells.reach.value).toBe(310)
    expect(cells.reach.basis).toBe('reach')
  })
})
