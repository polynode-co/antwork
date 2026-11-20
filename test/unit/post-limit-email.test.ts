/**
 * The once-per-cycle "monthly post limit reached" email (#2932).
 *
 * Three halves have to agree: the event `commitPost` records on a refusal
 * carries what the email prints, the email reads those exact properties, and
 * it stays behind a workflow Iker switches on.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const captureServer = jest.fn().mockResolvedValue(undefined)
jest.mock('@/lib/server-analytics', () => ({ captureServer: (...args: unknown[]) => captureServer(...args) }))
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: jest.fn() }))
jest.mock('firebase-admin/firestore', () => ({ Timestamp: { now: jest.fn() }, FieldValue: { delete: jest.fn() } }))

import { LIFECYCLE_EMAILS } from '@/lib/emails/lifecycle'
import { postLimitReached } from '@/lib/emails/lifecycle/post-limit-reached'
import { PLANS } from '@/lib/billing/entitlements'
import { limitReply } from '@/lib/billing/limit-reply'
import { postLimitEmailProps, recordQuotaOutcome } from '@/lib/quota-helpers'

const P = 'event.properties'
const CYCLE = { start: new Date('2026-11-01T00:00:00Z'), end: new Date('2026-12-01T00:00:00Z') }

describe('quota_limit_reached, for the post limit', () => {
  beforeEach(() => captureServer.mockClear())

  it('carries the reset day in both languages and the plan the refusal offered', async () => {
    await recordQuotaOutcome({
      userId: 'owner-1',
      quota: 'posts_per_cycle',
      plan: 'free',
      used: 10,
      limit: 10,
      surface: 'internal_schedule',
      cycle: CYCLE,
      upgradePlan: 'business',
    })
    const [userId, event, props] = captureServer.mock.calls[0]
    expect(userId).toBe('owner-1')
    expect(event).toBe('quota_limit_reached')
    expect(props).toMatchObject({
      quota: 'posts_per_cycle',
      plan: 'free',
      limit: 10,
      // The mask key: one email per person per cycle.
      cycle_end: '2026-12-01T00:00:00.000Z',
      posts_reset_on_en: 'December 1',
      posts_reset_on_es: '1 de diciembre',
      upgrade_plan_id: 'business',
      upgrade_plan_name: 'Business',
      upgrade_plan_monthly_usd: PLANS.business.monthlyUsd,
    })
  })

  it('offers Pro, by its public id, to someone who never tried a plan', () => {
    expect(postLimitEmailProps(CYCLE, null)).toMatchObject({
      upgrade_plan_id: 'pro',
      upgrade_plan_name: 'Pro',
      upgrade_plan_monthly_usd: PLANS.builder.monthlyUsd,
    })
  })

  it('names the same day and plan the refusal gives the AI', () => {
    const reply = limitReply('posts', { limit: 10, cycleEnd: CYCLE.end, trialPlan: 'business' })
    const props = postLimitEmailProps(CYCLE, 'business')
    expect(reply.userMessage).toContain(`new posts fit again from ${props.posts_reset_on_en}`)
    expect(reply.userMessage).toContain(`${props.upgrade_plan_name} has no monthly post limit, for $${props.upgrade_plan_monthly_usd} a month`)
    expect(reply.upgradeUrl).toContain(`start=${props.upgrade_plan_id}&interval=month`)
  })

  it('adds nothing to the other quotas', async () => {
    await recordQuotaOutcome({ userId: 'owner-1', quota: 'workspaces', plan: 'free', used: 1, limit: 1 })
    const props = captureServer.mock.calls[0][2]
    expect(props).not.toHaveProperty('upgrade_plan_id')
    expect(props).not.toHaveProperty('posts_reset_on_en')
  })

  it('is recorded by commitPost with the plan the user tried', () => {
    const commit = readFileSync(join(process.cwd(), 'src/lib/posts/commit-post.ts'), 'utf8')
    const call = commit.slice(commit.indexOf('await recordQuotaOutcome({'), commit.indexOf('throw new PostQuotaExceededError'))
    expect(call).toContain("quota: 'posts_per_cycle'")
    expect(call).toContain('cycle: quota.cycle')
    expect(call).toContain('upgradePlan: quota.trialPlan ?? null')
  })
})

describe('the post limit reached email', () => {
  it('is registered, so it renders into the PostHog artifact', () => {
    expect(LIFECYCLE_EMAILS).toContain(postLimitReached)
  })

  it('reads only properties the event carries', () => {
    const sent = Object.keys(postLimitEmailProps(CYCLE, null)).concat('limit')
    for (const body of [postLimitReached.subject, postLimitReached.preheader, postLimitReached.html, postLimitReached.text]) {
      const read = [...body.matchAll(/event\.properties\.([a-z_]+)/g)].map((m) => m[1])
      for (const key of read) expect(sent).toContain(key)
    }
  })

  it('says the reset day and the upgrade, in both languages', () => {
    for (const body of [postLimitReached.html, postLimitReached.text]) {
      expect(body).toContain(`{{ ${P}.posts_reset_on_en }}`)
      expect(body).toContain(`{{ ${P}.posts_reset_on_es }}`)
      expect(body).toContain('has no monthly post limit')
      expect(body).toContain('no tiene límite mensual de posts')
    }
    expect(postLimitReached.subject).toContain(`{{ ${P}.limit }} posts on Antwork Free`)
    expect(postLimitReached.subject).toContain('en Antwork Free')
  })

  it('keeps the reset line behind a condition, so a missing date prints no blank', () => {
    for (const body of [postLimitReached.html, postLimitReached.text]) {
      const unguarded = body.replace(/{% if event\.properties\.posts_reset_on_e[ns] != blank %}[\s\S]*?{% endif %}/g, '')
      expect(unguarded).not.toContain('posts_reset_on')
    }
  })

  it('links a monthly checkout of the offered plan, tagged as this email', () => {
    const start = `/pricing?start={{ ${P}.upgrade_plan_id | default: 'pro' }}&interval=month&utm_source=antwork&utm_medium=email&utm_campaign=post-limit-reached&utm_content=upgrade`
    expect(postLimitReached.text).toContain(`https://antwork.io${start}`)
    expect(postLimitReached.text).toContain(`https://antwork.io/es${start}`)
    expect(postLimitReached.text).toContain('https://antwork.io/home?to=posts&')
  })

  it('falls back to Pro and its price for an event from before the properties', () => {
    expect(postLimitReached.text).toContain(`{{ ${P}.upgrade_plan_name | default: 'Pro' }}`)
    expect(postLimitReached.text).toContain(`{{ ${P}.upgrade_plan_monthly_usd | default: ${PLANS.builder.monthlyUsd} }}`)
  })

  it('is a billing notice with an unsubscribe link and no em dash', () => {
    expect(postLimitReached.sender).toBe('billing')
    expect(postLimitReached.html).toContain('{{ unsubscribe_url }}')
    expect(postLimitReached.text).not.toContain('—')
  })
})
