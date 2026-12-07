/**
 * The X allowance: paid plans post plain X posts up to a fair-use ceiling per
 * billing cycle, then a prepaid X post credit each; link posts up to an
 * included number, then a prepaid X link credit each (#2877, at cost). X bills
 * Antwork per post ($0.015, $0.20 with a link).
 */

let committed = 0
/** Replies of committed X thread chains in the cycle (`sum(xThreadReplies)`). */
let committedReplies = 0
let committedLinks = 0
let sumIndexMissing = false
let stored: Record<string, unknown> | undefined

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => {
      const query = (linksOnly: boolean) => ({
        where(field: string) {
          return query(linksOnly || field === 'xLink')
        },
        count: () => ({ get: async () => ({ data: () => ({ count: linksOnly ? committedLinks : committed }) }) }),
        aggregate: () => ({
          get: async () => {
            if (sumIndexMissing) throw Object.assign(new Error('9 FAILED_PRECONDITION: The query requires an index.'), { code: 9 })
            return { data: () => ({ replies: committedReplies }) }
          },
        }),
      })
      return {
        ...query(false),
        doc: () => ({ get: async () => ({ data: () => stored }) }),
      }
    },
  }),
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn() }))
let onSale = true
jest.mock('@/lib/billing/x-credits-rules', () => ({
  ...jest.requireActual('@/lib/billing/x-credits-rules'),
  xCreditsOnSale: () => onSale,
}))

import { checkXAllowance, creditsPassCeiling, X_CREDITS_PAST_CEILING, xCeilingWarning } from '@/lib/posts/x-allowance'
import { PLANS } from '@/lib/billing/entitlements'

const NOW = new Date('2026-11-10T12:00:00Z')
const pro = { billingModel: 'plans', proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'builder' }

const check = (over: Partial<Parameters<typeof checkXAllowance>[0]> = {}) =>
  checkXAllowance({ owner: pro, ownerCreatedAtMs: null, ownerId: 'u1', link: false, deliverAt: NOW, now: NOW, ...over })

beforeEach(() => {
  onSale = true
  committed = 0
  committedReplies = 0
  sumIndexMissing = false
  committedLinks = 0
  stored = undefined
})

describe('X fair-use ceiling', () => {
  const ceiling = PLANS.builder.x.fairUsePostsPerMonth as number

  it('lets a Pro owner post up to the ceiling', async () => {
    committed = ceiling - 1
    expect((await check())?.refusal).toBeNull()
  })

  it('refuses the post past it', async () => {
    committed = ceiling
    const x = await check()
    expect(x?.refusal).toBe('x_fair_use_reached')
    expect(x?.posts).toBe(ceiling)
  })

  it('past it, spends one X post credit when there is one (#2877)', async () => {
    committed = ceiling
    const x = await check({ owner: { ...pro, xPostCredits: 3 } })
    expect(x?.refusal).toBeNull()
    expect(x?.spend).toEqual({ post: 1, link: 0 })
    expect(x?.postCredits).toBe(3)
  })

  it('past it, link credits do not pay for a post without a link', async () => {
    committed = ceiling
    const x = await check({ owner: { ...pro, xLinkCredits: 3 } })
    expect(x?.refusal).toBe('x_fair_use_reached')
    expect(x?.spend).toBeNull()
  })

  it('past it, a link post spends a link credit, not a post credit', async () => {
    committed = ceiling
    expect((await check({ link: true, owner: { ...pro, xLinkCredits: 1 } }))?.spend).toEqual({ post: 0, link: 1 })
    expect((await check({ link: true, owner: { ...pro, xPostCredits: 5 } }))?.refusal).toBe('x_link_credits_needed')
  })

  it('past it, refuses while credits are not on sale', async () => {
    committed = ceiling
    onSale = false
    expect((await check({ owner: { ...pro, xPostCredits: 3 } }))?.refusal).toBe('x_fair_use_reached')
  })

  it('never charges again for a post that already paid post credits', async () => {
    committed = ceiling + 1
    stored = { platform: 'x', status: 'scheduled', scheduledFor: new Date('2026-11-12T09:00:00Z'), xPostCredits: 1 }
    const x = await check({ postId: 'p1' })
    expect(x?.refusal).toBeNull()
    expect(x?.spend).toBeNull()
  })

  it('does not count a post twice when it is rescheduled inside the cycle', async () => {
    committed = ceiling
    stored = { platform: 'x', status: 'scheduled', scheduledFor: new Date('2026-11-12T09:00:00Z') }
    expect((await check({ postId: 'p1' }))?.refusal).toBeNull()
  })

  it('does not apply to an owner who is not on the plans', async () => {
    committed = 10_000
    expect(await check({ owner: { billingModel: 'usage' } })).toBeNull()
  })

  it('does not apply to the unlimited comp', async () => {
    committed = 10_000
    expect(await check({ owner: { billingModel: 'plans', accountAllowance: null } })).toBeNull()
  })

  it('keeps grace users on Free, which has no ceiling (its post quota bounds it)', async () => {
    committed = 10_000
    const grace = { billingModel: 'plans', freeGraceEndsAt: new Date('2026-11-30T23:59:59Z') }
    expect(await check({ owner: grace })).toBeNull()
  })
})

describe('X link posts', () => {
  const included = PLANS.builder.x.linkPostsPerMonth

  it('are included up to the plan number', async () => {
    committedLinks = included - 1
    const x = await check({ link: true })
    expect(x?.refusal).toBeNull()
    expect(x?.spend).toBeNull()
  })

  it('past it, spend a credit when there is one', async () => {
    committedLinks = included
    const x = await check({ link: true, owner: { ...pro, xLinkCredits: 3 } })
    expect(x?.refusal).toBeNull()
    expect(x?.spend).toEqual({ post: 0, link: 1 })
    expect(x?.linkCredits).toBe(3)
  })

  it('past it with no credit, are refused', async () => {
    committedLinks = included
    expect((await check({ link: true }))?.refusal).toBe('x_link_credits_needed')
  })

  it('past it, still post while credits are not on sale', async () => {
    committedLinks = included
    onSale = false
    const x = await check({ link: true })
    expect(x?.refusal).toBeNull()
    expect(x?.spend).toBeNull()
  })

  it('never charge a second credit for a post that already paid one', async () => {
    committedLinks = included + 1
    stored = { platform: 'x', status: 'scheduled', scheduledFor: new Date('2026-11-12T09:00:00Z'), xLink: true, xLinkCredit: true }
    const x = await check({ link: true, postId: 'p1' })
    expect(x?.refusal).toBeNull()
    expect(x?.spend).toBeNull()
  })
})

describe('X ceiling warning (#2725)', () => {
  const at = (posts: number, over: Partial<Parameters<typeof xCeilingWarning>[0]> = {}) =>
    xCeilingWarning({ posts, ceiling: 150, postCredits: 0, resetsAt: new Date('2026-12-01T00:00:00Z'), creditsOnSale: true, ...over })

  it('starts at 80% of the ceiling', () => {
    expect(at(119)).toBeUndefined()
    expect(at(120)).toEqual(expect.objectContaining({ level: 'near', used: 120, ceiling: 150 }))
    expect(at(150)?.level).toBe('reached')
  })

  it('names the credits path, or the wait when credits are not on sale', () => {
    expect(at(120)?.message).toMatch(/one X post credit/)
    expect(at(120, { postCredits: 4 })?.message).toMatch(/4 left/)
    expect(at(120, { creditsOnSale: false })?.message).toMatch(/wait for the reset/)
  })

  it('says nothing without a ceiling (Free, comps)', () => {
    expect(at(1000, { ceiling: null })).toBeUndefined()
  })
})

it('lets credits pass the ceiling (#2877, Iker 2026-11-13)', () => {
  expect(X_CREDITS_PAST_CEILING).toBe(true)
  expect(creditsPassCeiling()).toBe(true)
})

describe('X thread chains (#2722)', () => {
  const ceiling = PLANS.builder.x.fairUsePostsPerMonth as number

  it('a chain of N counts as N posts against the ceiling', async () => {
    committed = ceiling - 3
    expect((await check({ units: 3 }))?.refusal).toBeNull()
    expect((await check({ units: 4 }))?.refusal).toBe('x_fair_use_reached')
  })

  it('a chain past the ceiling spends a post credit for each post beyond it', async () => {
    committed = ceiling - 1
    expect((await check({ units: 3, owner: { ...pro, xPostCredits: 5 } }))?.spend).toEqual({ post: 2, link: 0 })
    expect((await check({ units: 3, owner: { ...pro, xPostCredits: 1 } }))?.refusal).toBe('x_fair_use_reached')
    expect((await check({ units: 3, link: true, owner: { ...pro, xPostCredits: 1, xLinkCredits: 1 } }))?.spend).toEqual({ post: 1, link: 1 })
  })

  it("committed chains' replies count toward the cycle", async () => {
    committed = ceiling - 5
    committedReplies = 4
    const x = await check()
    expect(x?.posts).toBe(ceiling - 1)
    expect(x?.refusal).toBeNull()
    expect((await check({ units: 2 }))?.refusal).toBe('x_fair_use_reached')
  })

  it('without the replies index, the ceiling still holds on the count alone', async () => {
    committed = ceiling
    committedReplies = 4
    sumIndexMissing = true
    const x = await check()
    expect(x?.posts).toBe(ceiling)
    expect(x?.refusal).toBe('x_fair_use_reached')
  })

  it('a rescheduled chain does not count its own posts twice', async () => {
    // The cycle is exactly full, this 3-post chain included (1 doc + 2 replies).
    committed = ceiling - 2
    committedReplies = 2
    stored = { platform: 'x', status: 'scheduled', scheduledFor: NOW, xThreadReplies: 2 }
    expect((await check({ postId: 'p1', units: 3 }))?.refusal).toBeNull()
  })
})

describe('a lifetime plan (#2878): every X post is a credit', () => {
  const ltd = { billingModel: 'plans', appsumoCodes: ['code0'] }

  it('refuses the first X post of the cycle without a credit', async () => {
    expect((await check({ owner: ltd }))?.refusal).toBe('x_fair_use_reached')
  })

  it('spends one X post credit for a plain post, one link credit for a link post', async () => {
    expect((await check({ owner: { ...ltd, xPostCredits: 1 } }))?.spend).toEqual({ post: 1, link: 0 })
    expect((await check({ link: true, owner: { ...ltd, xLinkCredits: 1 } }))?.spend).toEqual({ post: 0, link: 1 })
    expect((await check({ link: true, owner: { ...ltd, xPostCredits: 9 } }))?.refusal).toBe('x_link_credits_needed')
  })
})
