/**
 * The review bonus (`src/lib/billing/review-bonus.ts`): who is offered it,
 * that the grant moves the trial's end once and never again, and the claim
 * route for external review sites.
 */

import { FieldValue, Timestamp } from 'firebase-admin/firestore'
import { NextResponse } from 'next/server'
import {
  REVIEW_BONUS_DAYS,
  parseReviewLink,
  reviewBonusEligibility,
  reviewBonusSites,
} from '@/lib/billing/review-bonus'
import { grantReviewBonus } from '@/lib/billing/review-bonus-server'
import { POST } from '@/app/api/billing/review-bonus/route'
import { captureServer } from '@/lib/server-analytics'
import { verifyAuthOrRespond } from '@/lib/api-auth'

const DAY = 86_400_000
const NOW = Date.UTC(2026, 11, 7, 12)

/** A sign-up trial that started `daysIn` days ago and runs 7 days. */
const trialUser = (daysIn: number, extra: Record<string, unknown> = {}) => ({
  email: 'someone@example.com',
  proTrialStartedAt: Timestamp.fromMillis(NOW - daysIn * DAY),
  proTrialEndsAt: Timestamp.fromMillis(NOW - daysIn * DAY + 7 * DAY),
  ...extra,
})

// A Firestore of two documents and one post count, enough for the grant.
let userDoc: Record<string, unknown> | undefined
let recordDoc: Record<string, unknown> | undefined
let publishedCount = 1
const updates: Record<string, unknown>[] = []

const ref = (kind: 'user' | 'record') => ({ kind })
const fakeDb = {
  collection: (name: string) => {
    if (name === 'posts') {
      const query = {
        where: () => query,
        limit: () => query,
        count: () => ({ get: async () => ({ data: () => ({ count: publishedCount }) }) }),
      }
      return query
    }
    return { doc: () => ref(name === 'users' ? 'user' : 'record') }
  },
  runTransaction: async <T,>(fn: (tx: unknown) => Promise<T>): Promise<T> =>
    fn({
      get: async (r: { kind: string }) => {
        const data = r.kind === 'user' ? userDoc : recordDoc
        return { exists: data !== undefined, data: () => data }
      },
      update: (_r: unknown, data: Record<string, unknown>) => {
        updates.push(data)
        userDoc = { ...userDoc, ...data }
      },
      set: (_r: unknown, data: Record<string, unknown>) => {
        recordDoc = data
      },
    }),
}

jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => fakeDb }))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))
jest.mock('@/lib/api-auth', () => ({ verifyAuthOrRespond: jest.fn(async () => ({ userId: 'uid-1' })) }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async () => new Response('{}', { status: 500 })),
}))

const SITES = JSON.stringify([{ id: 'g2', name: 'G2', url: 'https://example.com/g2/review' }])

beforeEach(() => {
  jest.clearAllMocks()
  jest.useFakeTimers().setSystemTime(NOW)
  userDoc = trialUser(3)
  recordDoc = undefined
  publishedCount = 1
  updates.length = 0
  delete process.env.REVIEW_BONUS_SITES
  delete process.env.ANTWORK_BILLING_OFF
})

afterEach(() => {
  jest.useRealTimers()
})

describe('reviewBonusEligibility', () => {
  it('offers it from the third trial day once a post is published', () => {
    expect(reviewBonusEligibility(trialUser(2), NOW, true)).toBe('eligible')
    expect(reviewBonusEligibility(trialUser(1.9), NOW, true)).toBe('too_early')
    expect(reviewBonusEligibility(trialUser(3), NOW, false)).toBe('no_published_post')
  })

  it('never offers it twice', () => {
    expect(reviewBonusEligibility(trialUser(3, { reviewBonusGrantedAt: Timestamp.fromMillis(NOW) }), NOW, true)).toBe(
      'already_granted'
    )
  })

  it('is for a running no-card trial only', () => {
    expect(reviewBonusEligibility(undefined, NOW, true)).toBe('not_in_trial')
    expect(reviewBonusEligibility(trialUser(8), NOW, true)).toBe('not_in_trial')
    expect(reviewBonusEligibility({}, NOW, true)).toBe('not_in_trial')
    // Paying (a live subscription), comped and lifetime accounts have no trial to extend.
    expect(
      reviewBonusEligibility(trialUser(3, { proSubscriptionId: 'sub_1', proStatus: 'active' }), NOW, true)
    ).toBe('not_in_trial')
    expect(reviewBonusEligibility(trialUser(3, { compPlan: 'builder' }), NOW, true)).toBe('not_in_trial')
    expect(reviewBonusEligibility(trialUser(3, { accountAllowance: null }), NOW, true)).toBe('not_in_trial')
  })

  it('reads the start from the end when the trial carries no start', () => {
    const noStart: Record<string, unknown> = trialUser(3)
    delete noStart.proTrialStartedAt
    expect(reviewBonusEligibility(noStart, NOW, true)).toBe('eligible')
  })
})

describe('reviewBonusSites', () => {
  it('is empty when unset, so the card offers the testimonial only', () => {
    expect(reviewBonusSites(undefined)).toEqual([])
    expect(reviewBonusSites('not json')).toEqual([])
  })

  it('keeps valid https sites and drops the rest', () => {
    const raw = JSON.stringify([
      { id: 'g2', name: 'G2', url: 'https://example.com/g2' },
      { id: 'capterra', name: 'Capterra', url: 'http://example.com/insecure' },
      { id: 'testimonial', name: 'Ours', url: 'https://example.com/t' },
      { id: 'g2', name: 'G2 again', url: 'https://example.com/g2b' },
      { id: 'Bad Id', name: 'X', url: 'https://example.com/x' },
    ])
    expect(reviewBonusSites(raw)).toEqual([{ id: 'g2', name: 'G2', url: 'https://example.com/g2' }])
  })
})

describe('parseReviewLink', () => {
  it('takes an http(s) link or nothing, and refuses anything else', () => {
    expect(parseReviewLink(undefined)).toBeNull()
    expect(parseReviewLink('  ')).toBeNull()
    expect(parseReviewLink('https://example.com/r/1')).toBe('https://example.com/r/1')
    expect(parseReviewLink('javascript:alert(1)')).toBeUndefined()
    expect(parseReviewLink('not a link')).toBeUndefined()
    expect(parseReviewLink(`https://example.com/${'x'.repeat(600)}`)).toBeUndefined()
  })
})

describe('grantReviewBonus', () => {
  it('moves the trial end by the bonus days, records it and clears the ending notice', async () => {
    const endBefore = (userDoc!.proTrialEndsAt as Timestamp).toMillis()
    const result = await grantReviewBonus('uid-1', { site: 'testimonial', link: null }, NOW)
    expect(result).toEqual({ ok: true, trialEndsAt: endBefore + REVIEW_BONUS_DAYS * DAY })
    expect(updates[0]).toMatchObject({
      proTrialEndsAt: Timestamp.fromMillis(endBefore + REVIEW_BONUS_DAYS * DAY),
      reviewBonusSite: 'testimonial',
      proTrialEndingNotifiedAt: FieldValue.delete(),
      proTrialEndingStakes: FieldValue.delete(),
    })
    expect(recordDoc).toMatchObject({ uid: 'uid-1', site: 'testimonial', link: null, days: REVIEW_BONUS_DAYS })
    expect(captureServer).toHaveBeenCalledWith(
      'uid-1',
      'review_bonus_granted',
      { site: 'testimonial', has_link: false, days: REVIEW_BONUS_DAYS },
      expect.anything()
    )
  })

  it('refuses a second claim', async () => {
    await grantReviewBonus('uid-1', { site: 'testimonial', link: null }, NOW)
    const again = await grantReviewBonus('uid-1', { site: 'g2', link: null }, NOW)
    expect(again).toEqual({ ok: false, reason: 'already_granted' })
    expect(updates).toHaveLength(1)
  })

  it('refuses when the record exists even if the user field is gone', async () => {
    recordDoc = { uid: 'uid-1' }
    expect(await grantReviewBonus('uid-1', { site: 'testimonial', link: null }, NOW)).toEqual({
      ok: false,
      reason: 'already_granted',
    })
  })

  it('refuses before anything is published', async () => {
    publishedCount = 0
    expect(await grantReviewBonus('uid-1', { site: 'testimonial', link: null }, NOW)).toEqual({
      ok: false,
      reason: 'no_published_post',
    })
    expect(captureServer).not.toHaveBeenCalled()
  })
})

describe('POST /api/billing/review-bonus', () => {
  const post = (body: unknown) =>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    POST({ json: async () => body, headers: new Headers() } as any)

  it('refuses a site that is not configured', async () => {
    const res = await post({ site: 'g2' })
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ code: 'invalid_site' })
  })

  it('grants for a configured site, keeping the link', async () => {
    process.env.REVIEW_BONUS_SITES = SITES
    const res = await post({ site: 'g2', link: 'https://example.com/g2/review/42' })
    expect(res.status).toBe(200)
    expect(recordDoc).toMatchObject({ site: 'g2', link: 'https://example.com/g2/review/42' })
    const again = await post({ site: 'g2' })
    expect(again.status).toBe(409)
    expect(await again.json()).toMatchObject({ code: 'already_granted' })
  })

  it('refuses a link that is not a web address', async () => {
    process.env.REVIEW_BONUS_SITES = SITES
    const res = await post({ site: 'g2', link: 'javascript:alert(1)' })
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ code: 'invalid_link' })
  })

  it('refuses a caller without a session', async () => {
    ;(verifyAuthOrRespond as jest.Mock).mockResolvedValueOnce(NextResponse.json({}, { status: 401 }))
    expect((await post({ site: 'g2' })).status).toBe(401)
  })
})
