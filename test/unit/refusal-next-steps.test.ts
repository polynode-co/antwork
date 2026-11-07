/**
 * The agent's refusals name the next step, so a conversation recovers instead
 * of ending at the refusal.
 */

jest.mock('@/lib/firebase-admin', () => ({ adminDb: {}, getAdminDb: () => ({}) }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn() }))

process.env.APP_URL = 'https://antwork.io'

import { DailyCapRefusal, dailyCapMessage, dailyCapRefusalPayload } from '@/lib/posts/daily-cap'
import {
  POSTING_TOO_CLOSE_NEXT_STEP,
  PostingGuardRefusal,
  postingGuardMessage,
  postingGuardRefusalPayload,
} from '@/lib/posts/posting-guards'
import { OVER_LIMIT_NEXT_STEP, agentSendRefusal } from '@/lib/posts/send-refusal-payload'

const at = new Date('2026-11-08T10:00:00Z')

describe('posting_too_close', () => {
  const refusal = new PostingGuardRefusal({ code: 'posting_too_close', platform: 'x', nextAvailableAt: at })

  it('tells the agent to schedule this same post at the free time', () => {
    const payload = postingGuardRefusalPayload(refusal)
    expect(payload.nextAvailableAt).toBe(at.toISOString())
    expect(payload.message).toContain(POSTING_TOO_CLOSE_NEXT_STEP)
    expect(payload.message).toContain('schedule_post')
  })

  it('keeps the person-facing sentence (Compose, REST) free of tool names', () => {
    expect(postingGuardMessage(refusal)).not.toContain('schedule_post')
  })
})

describe('daily_cap_reached', () => {
  const free = (kind: 'day' | 'queue' | 'account' = 'day', tier: 'free' | 'paid' = 'free') =>
    new DailyCapRefusal({ kind, nextFreeAt: at, platform: 'x', cap: 5, tier, paidCap: 15 })

  it('offers a Free account both ways forward: the next free time and the upgrade', () => {
    const payload = dailyCapRefusalPayload(free()) as Record<string, unknown>
    expect(payload.upgradeUrl).toBe('https://antwork.io/billing?ref=mcp_daily_cap')
    expect(payload.userMessage).toContain('2026-11-08 10:00 UTC')
    expect(payload.userMessage).toContain('15 a day')
    expect(payload.userMessage).toContain('Free plan')
    expect(payload.userMessage).not.toMatch(/builder/i)
    expect(payload.message).toContain('`nextFreeAt`')
    expect(payload.nextFreeAt).toBe(at.toISOString())
  })

  it('offers no upgrade on a paid plan, a full queue or an owner-set limit', () => {
    for (const refusal of [free('day', 'paid'), free('queue'), free('account')]) {
      const payload = dailyCapRefusalPayload(refusal) as Record<string, unknown>
      expect(payload.upgradeUrl).toBeUndefined()
      expect(payload.userMessage).toBeUndefined()
    }
  })

  it('leaves the person-facing sentence unchanged', () => {
    expect(dailyCapMessage(free())).not.toContain('userMessage')
  })
})

describe('over_character_limit at send', () => {
  it('names update_post on the same post as the next step', async () => {
    const res = agentSendRefusal(
      { kind: 'dispatch', refusal: { error: 'over_character_limit', message: 'This text is 290 characters' } },
      'post-1',
      'published',
    )
    const body = await res.json()
    expect(body.nextStep).toBe(OVER_LIMIT_NEXT_STEP)
    expect(body.postId).toBe('post-1')
  })

  it('adds nothing to other dispatch refusals', async () => {
    const res = agentSendRefusal({ kind: 'dispatch', refusal: { error: 'media_required', message: 'x' } }, 'post-1', 'p')
    expect((await res.json()).nextStep).toBeUndefined()
  })
})
