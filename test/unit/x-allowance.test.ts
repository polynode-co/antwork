/**
 * The X allowance: paid plans post plain X posts up to a fair-use ceiling per
 * billing cycle, and link posts up to an included number, then a prepaid
 * credit each. X bills Antwork per post ($0.015, $0.20 with a link).
 */

let committed = 0
let committedLinks = 0
let stored: Record<string, unknown> | undefined

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => {
      const query = (linksOnly: boolean) => ({
        where(field: string) {
          return query(linksOnly || field === 'xLink')
        },
        count: () => ({ get: async () => ({ data: () => ({ count: linksOnly ? committedLinks : committed }) }) }),
      })
      return {
        ...query(false),
        doc: () => ({ get: async () => ({ data: () => stored }) }),
      }
    },
  }),
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn() }))
let creditsPriceId: string | null = 'price_credits'
jest.mock('@/lib/billing/plans-price-ids', () => ({
  ...jest.requireActual('@/lib/billing/plans-price-ids'),
  getXLinkCreditsPriceId: () => creditsPriceId,
}))

import { checkXAllowance, xCeilingWarning } from '@/lib/posts/x-allowance'
import { PLANS } from '@/lib/billing/entitlements'

const NOW = new Date('2026-11-10T12:00:00Z')
const pro = { billingModel: 'plans', proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'builder' }

const check = (over: Partial<Parameters<typeof checkXAllowance>[0]> = {}) =>
  checkXAllowance({ owner: pro, ownerCreatedAtMs: null, ownerId: 'u1', link: false, deliverAt: NOW, now: NOW, ...over })

beforeEach(() => {
  creditsPriceId = 'price_credits'
  committed = 0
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

  it('past it, spends a link credit when the owner holds one (#2725)', async () => {
    committed = ceiling
    const x = await check({ owner: { ...pro, xLinkCredits: 3 } })
    expect(x?.refusal).toBeNull()
    expect(x?.needsLinkCredit).toBe(true)
  })

  it('past it, never charges a post that already paid its credit', async () => {
    committed = ceiling + 1
    stored = { platform: 'x', status: 'scheduled', scheduledFor: new Date('2026-12-20T09:00:00Z'), xLinkCredit: true }
    const x = await check({ postId: 'p1', owner: { ...pro, xLinkCredits: 0 } })
    expect(x?.refusal).toBeNull()
    expect(x?.needsLinkCredit).toBe(false)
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
    expect(x?.needsLinkCredit).toBe(false)
  })

  it('past it, spend a credit when there is one', async () => {
    committedLinks = included
    const x = await check({ link: true, owner: { ...pro, xLinkCredits: 3 } })
    expect(x?.refusal).toBeNull()
    expect(x?.needsLinkCredit).toBe(true)
    expect(x?.linkCredits).toBe(3)
  })

  it('past it with no credit, are refused', async () => {
    committedLinks = included
    expect((await check({ link: true }))?.refusal).toBe('x_link_credits_needed')
  })

  it('past it, still post while this environment sells no credits', async () => {
    committedLinks = included
    creditsPriceId = null
    const x = await check({ link: true })
    expect(x?.refusal).toBeNull()
    expect(x?.needsLinkCredit).toBe(false)
  })

  it('never charge a second credit for a post that already paid one', async () => {
    committedLinks = included + 1
    stored = { platform: 'x', status: 'scheduled', scheduledFor: new Date('2026-11-12T09:00:00Z'), xLink: true, xLinkCredit: true }
    const x = await check({ link: true, postId: 'p1' })
    expect(x?.refusal).toBeNull()
    expect(x?.needsLinkCredit).toBe(false)
  })
})

describe('X ceiling warning (#2725)', () => {
  const at = (posts: number, over: Partial<Parameters<typeof xCeilingWarning>[0]> = {}) =>
    xCeilingWarning({ posts, ceiling: 150, linkCredits: 0, resetsAt: new Date('2026-12-01T00:00:00Z'), creditsOnSale: true, ...over })

  it('starts at 80% of the ceiling', () => {
    expect(at(119)).toBeUndefined()
    expect(at(120)).toEqual(expect.objectContaining({ level: 'near', used: 120, ceiling: 150 }))
    expect(at(150)?.level).toBe('reached')
  })

  it('names the credits path, or the wait when credits are not on sale', () => {
    expect(at(120)?.message).toMatch(/one X link credit/)
    expect(at(120, { linkCredits: 4 })?.message).toMatch(/4 left/)
    expect(at(120, { creditsOnSale: false })?.message).toMatch(/wait for the reset/)
  })

  it('says nothing without a ceiling (Free, comps)', () => {
    expect(at(1000, { ceiling: null })).toBeUndefined()
  })
})
